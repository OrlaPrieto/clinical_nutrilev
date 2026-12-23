import json
import os
import sys
import unittest
from unittest.mock import MagicMock, patch

API_PYTHON_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if API_PYTHON_DIR not in sys.path:
    sys.path.insert(0, API_PYTHON_DIR)

from services.ai_service import (
    _classify_ingredient_rule,
    _ensure_shopping_list_completeness,
    build_shopping_list_from_parsed_menu,
    extract_canonical_ingredients,
    generate_shopping_list_from_parsed_menu_ai,
)


def _flatten_names(categories: list) -> list:
    return [
        item["name"].lower()
        for cat in categories
        for item in cat.get("items", [])
    ]


class TestShoppingListAccuracy(unittest.TestCase):
    def test_recovers_frijoles_de_la_olla_even_when_cebolla_is_present(self):
        """
        Regression test for the exact production bug:
        'olla' in 'frijoles de la olla' falsely matched substring 'cebolla' in AI output,
        causing frijoles to be permanently dropped from the shopping list.
        """
        parsed_menu = {
            "secciones": [
                {
                    "nombre": "Lunes",
                    "tiempos_comida": [
                        {
                            "tiempo": "Comida",
                            "platillo": "Pollo entomatado",
                            "ingredientes": [
                                {"nombre": "Pechuga de pollo en cubos", "cantidad": "150 g"},
                                {"nombre": "Ejotes", "cantidad": "1.5 tzas (180 g)"},
                                {"nombre": "Frijoles de la olla integrados", "cantidad": "1 tza (170 g)"},
                                {"nombre": "Arroz integral", "cantidad": "1/2 tza (70 g)"},
                            ],
                        },
                        {
                            "tiempo": "Cena",
                            "platillo": "Molletes",
                            "ingredientes": [
                                {"nombre": "Pan tostado", "cantidad": "2 pzas"},
                                {"nombre": "Frijoles graneados", "cantidad": "1/2 taza"},
                                {"nombre": "Tomate", "cantidad": "al gusto"},
                                {"nombre": "Cebolla", "cantidad": "al gusto"},
                                {"nombre": "Cilantro", "cantidad": "al gusto"},
                            ],
                        },
                    ],
                }
            ]
        }

        # Simulate Gemini omitting both frijoles entries while including cebolla and tostadas
        ai_categories = [
            {
                "category": "🥩 PROTEÍNAS Y CARNES",
                "items": [{"icon": "🍗", "name": "Pechuga de pollo", "amount": "150 g", "tip": "Sin piel."}],
            },
            {
                "category": "🥦 VERDURAS Y HORTALIZAS",
                "items": [
                    {"icon": "🥦", "name": "Ejotes", "amount": "180 g", "tip": "Frescos."},
                    {"icon": "🍅", "name": "Tomate", "amount": "2 piezas", "tip": "Maduros."},
                    {"icon": "🧅", "name": "Cebolla", "amount": "1 pieza", "tip": "Blanca."},
                ],
            },
            {
                "category": "🍞 CEREALES Y TUBÉRCULOS",
                "items": [
                    {"icon": "🍚", "name": "Arroz integral", "amount": "70 g", "tip": "Integral."},
                    {"icon": "🌮", "name": "Tostadas horneadas", "amount": "1 paquete", "tip": "Horneadas."},
                ],
            },
            {
                "category": "🧂 DESPENSA Y CONDIMENTOS",
                "items": [{"icon": "🌿", "name": "Cilantro", "amount": "1 manojo", "tip": "Fresco."}],
            },
        ]

        result = _ensure_shopping_list_completeness(ai_categories, parsed_menu)
        names = _flatten_names(result)

        # Frijoles MUST be recovered (and consolidated into a single frijoles item)
        frijol_items = [n for n in names if "frijol" in n]
        self.assertEqual(len(frijol_items), 1, f"Expected 1 consolidated frijoles item, got: {names}")

        # Pan tostado MUST NOT be falsely considered covered by Tostadas horneadas
        self.assertTrue(
            any("pan tostado" in n for n in names),
            f"Expected 'Pan tostado' to be recovered despite 'Tostadas horneadas', got: {names}",
        )

    def test_does_not_confuse_similar_modifier_pairs(self):
        """
        Ensures generic modifiers ('queso', 'aceite', 'agua', 'verde') do not cause
        distinct ingredients to mask each other.
        """
        parsed_menu = {
            "secciones": [
                {
                    "nombre": "Martes",
                    "tiempos_comida": [
                        {
                            "tiempo": "Comida",
                            "platillo": "Combo",
                            "ingredientes": [
                                {"nombre": "Queso panela", "cantidad": "150 g"},
                                {"nombre": "Queso cottage", "cantidad": "100 g"},
                                {"nombre": "Aceite de oliva", "cantidad": "1 cdita"},
                                {"nombre": "Aceite en aerosol", "cantidad": "al gusto"},
                                {"nombre": "Manzana verde", "cantidad": "1 pieza"},
                                {"nombre": "Salsa verde", "cantidad": "1/2 taza"},
                                {"nombre": "Agua de jamaica s/a", "cantidad": "1 vaso"},
                                {"nombre": "Agua de limón s/a", "cantidad": "1 vaso"},
                            ],
                        }
                    ],
                }
            ]
        }

        # AI only returned the first item of each pair
        ai_categories = [
            {
                "category": "🥩 PROTEÍNAS Y CARNES",
                "items": [{"icon": "🧀", "name": "Queso panela", "amount": "150 g", "tip": "Bajo en grasa."}],
            },
            {
                "category": "🥜 GRASAS Y SEMILLAS",
                "items": [{"icon": "🫒", "name": "Aceite de oliva", "amount": "1 botella", "tip": "Extra virgen."}],
            },
            {
                "category": "🍎 FRUTAS FRESCAS",
                "items": [{"icon": "🍏", "name": "Manzana verde", "amount": "1 pieza", "tip": "Firme."}],
            },
            {
                "category": "🥛 LÁCTEOS Y BEBIDAS",
                "items": [{"icon": "🌺", "name": "Agua de jamaica", "amount": "1 bolsa", "tip": "Sin azúcar."}],
            },
        ]

        result = _ensure_shopping_list_completeness(ai_categories, parsed_menu)
        names = _flatten_names(result)

        self.assertTrue(any("cottage" in n for n in names), f"Missing Queso cottage in {names}")
        self.assertTrue(any("aerosol" in n for n in names), f"Missing Aceite en aerosol in {names}")
        self.assertTrue(any("salsa verde" in n for n in names), f"Missing Salsa verde in {names}")
        self.assertTrue(any("limon" in n or "limón" in n for n in names), f"Missing Agua de limón in {names}")

    def test_extract_canonical_ingredients_splits_compounds_and_merges_synonyms(self):
        parsed_menu = {
            "secciones": [
                {
                    "nombre": "Lunes",
                    "tiempos_comida": [
                        {
                            "tiempo": "Comida",
                            "platillo": "Salpicón y Pollo",
                            "ingredientes": [
                                {"nombre": "lechuga, rábano, zanahoria", "cantidad": "3 tazas (120 g)"},
                                {"nombre": "brócoli y ejotes", "cantidad": "2 tazas (200 g)"},
                                {"nombre": "Frijoles de la olla integrados", "cantidad": "1 taza (170 g)"},
                                {"nombre": "Frijoles graneados", "cantidad": "1/2 taza"},
                                {"nombre": "Agua natural", "cantidad": "1 vaso"},
                            ],
                        }
                    ],
                }
            ]
        }

        canonical = extract_canonical_ingredients(parsed_menu)
        names = [c["name"].lower() for c in canonical]

        self.assertTrue(all(c.get("id") for c in canonical))
        self.assertIn("lechuga", names)
        self.assertIn("rábano", names)
        self.assertIn("zanahoria", names)
        self.assertIn("brócoli", names)
        self.assertIn("ejotes", names)
        self.assertNotIn("agua natural", names)

        frijoles_entries = [c for c in canonical if "frijol" in c["name"].lower()]
        self.assertEqual(len(frijoles_entries), 1)
        self.assertEqual(frijoles_entries[0]["name"], "Frijoles")
        self.assertIn("1.5 tazas", frijoles_entries[0]["amount"])

    @patch("google.genai.Client")
    def test_generate_shopping_list_ai_recovers_missing_source_ids_and_strips_internal_fields(
        self, mock_client_cls
    ):
        parsed_menu = {
            "secciones": [
                {
                    "nombre": "Lunes",
                    "tiempos_comida": [
                        {
                            "tiempo": "Cena",
                            "platillo": "Molletes",
                            "ingredientes": [
                                {"nombre": "Cebolla", "cantidad": "al gusto"},
                                {"nombre": "Frijoles de la olla", "cantidad": "1 taza"},
                            ],
                        }
                    ],
                }
            ]
        }

        canonical = extract_canonical_ingredients(parsed_menu)
        cebolla_id = next(c["id"] for c in canonical if "cebolla" in c["name"].lower())

        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        # Gemini returns ONLY cebolla_id, omitting frijoles
        ai_payload = {
            "categories": [
                {
                    "category": "🥦 VERDURAS Y HORTALIZAS",
                    "items": [
                        {
                            "icon": "🧅",
                            "name": "Cebolla",
                            "amount": "1 pieza",
                            "tip": "Firme y seca.",
                            "source_ids": [cebolla_id],
                        }
                    ],
                }
            ]
        }
        ok_resp = MagicMock()
        ok_resp.text = json.dumps(ai_payload)
        mock_client.models.generate_content.return_value = ok_resp

        with patch("services.ai_service._resolve_model", return_value=["gemini-2.5-flash"]):
            result = generate_shopping_list_from_parsed_menu_ai(parsed_menu, "fake-key")

        names = _flatten_names(result)
        self.assertTrue(any("cebolla" in n for n in names))
        self.assertTrue(any("frijol" in n for n in names), f"Expected frijoles recovered by ID check, got {names}")

        # Internal source_ids must NOT leak into the public API response
        for cat in result:
            for item in cat["items"]:
                self.assertNotIn("source_ids", item)

    def test_classifies_legumes_and_common_mexican_menu_items(self):
        for food in ["Frijol", "Frijoles de la olla", "Lentejas cocidas", "Garbanzos"]:
            cat, _, _ = _classify_ingredient_rule(food)
            self.assertEqual(cat, "🥩 PROTEÍNAS Y CARNES")

        cat_pop, _, _ = _classify_ingredient_rule("Palomitas de maíz naturales")
        self.assertEqual(cat_pop, "🍞 CEREALES Y TUBÉRCULOS")

        cat_jam, _, _ = _classify_ingredient_rule("Agua de jamaica s/a")
        self.assertEqual(cat_jam, "🥛 LÁCTEOS Y BEBIDAS")

    def test_deterministic_fallback_merges_frijoles_variants(self):
        parsed_menu = {
            "secciones": [
                {
                    "nombre": "Lunes",
                    "tiempos_comida": [
                        {
                            "tiempo": "Comida",
                            "platillo": "Pollo entomatado",
                            "ingredientes": [
                                {"nombre": "Frijoles de la olla integrados", "cantidad": "1 taza"},
                            ],
                        },
                        {
                            "tiempo": "Cena",
                            "platillo": "Molletes",
                            "ingredientes": [
                                {"nombre": "Frijoles graneados", "cantidad": "1/2 taza"},
                            ],
                        },
                    ],
                }
            ]
        }
        result = build_shopping_list_from_parsed_menu(parsed_menu)
        names = _flatten_names(result)
        self.assertEqual([n for n in names if "frijol" in n], ["frijoles"])


if __name__ == "__main__":
    unittest.main()
