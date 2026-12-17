import os
import sys
import unittest
from unittest.mock import MagicMock, patch

# Ensure apps/api-python is on sys.path
API_PYTHON_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if API_PYTHON_DIR not in sys.path:
    sys.path.insert(0, API_PYTHON_DIR)

from services.ai_service import extract_retry_delay, sanitize_copilot_response
from services.gemini_engine import _call_gemini, _resolve_model


class TestAiService(unittest.TestCase):
    def test_extract_retry_delay_from_please_retry_message(self):
        err = Exception("429 RESOURCE_EXHAUSTED. Please retry in 55.25s.")
        self.assertAlmostEqual(extract_retry_delay(err), 55.25)

    def test_extract_retry_delay_from_retry_delay_json_field(self):
        err = Exception("{'error': {'details': [{'retryDelay': '8s'}]}}")
        self.assertAlmostEqual(extract_retry_delay(err), 8.0)

    def test_extract_retry_delay_returns_zero_when_absent(self):
        err = Exception("Generic network timeout")
        self.assertEqual(extract_retry_delay(err), 0.0)

    def test_resolve_model_includes_fast_fallback(self):
        models = _resolve_model()
        self.assertGreaterEqual(len(models), 2)
        self.assertIn("gemini-3.1-flash-lite", models)

    def test_sanitize_copilot_response_normalizes_groups_and_portions(self):
        payload = {
            "format_type": "equivalencias",
            "menus": [
                {
                    "title": "Menú 1",
                    "desayuno": {
                        "platillo": "Huevos con espinaca",
                        "equivalencias": [
                            {"grupo": "proteína", "porciones": "2.0", "descripcion": "2 huevos"},
                            {"grupo": "vegetales", "porciones": "1/2", "descripcion": "espinaca"},
                            {"grupo": "harinas", "porciones": "1 1/2", "descripcion": "tortilla"},
                        ],
                    },
                }
            ],
        }

        sanitized = sanitize_copilot_response(payload)
        eqs = sanitized["menus"][0]["desayuno"]["equivalencias"]
        by_group = {e["grupo"]: e["porciones"] for e in eqs}

        self.assertEqual(by_group.get("POA"), "2")
        self.assertEqual(by_group.get("Verduras"), "0.5")
        self.assertEqual(by_group.get("Cereales"), "1.5")
        # Also ensures all 5 standard SMAE groups are present for main meals
        self.assertEqual(len(eqs), 5)

    def test_sanitize_copilot_response_ignores_non_equivalencias_format(self):
        payload = {"format_type": "texto", "menus": [{"raw": "ok"}]}
        self.assertEqual(sanitize_copilot_response(payload), payload)

    @patch("services.gemini_engine.genai.Client")
    def test_call_gemini_falls_back_to_flash_lite_on_primary_rate_limit(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client

        ok_resp = MagicMock()
        ok_resp.text = '{"metadata": {}, "esquema_dia": {}, "menus": {}}'
        mock_client.models.generate_content.side_effect = [
            Exception("429 RESOURCE_EXHAUSTED. Please retry in 55s."),
            ok_resp,
        ]

        result = _call_gemini(
            historial={"nombre": "Ana"},
            calorias=1600,
            notas="Sin lactosa",
            menu_base_texto="",
            gemini_key="fake-key",
        )

        self.assertIsInstance(result, dict)
        self.assertEqual(mock_client.models.generate_content.call_count, 2)
        called_models = [
            call.kwargs["model"]
            for call in mock_client.models.generate_content.call_args_list
        ]
        self.assertEqual(called_models, ["gemini-2.5-flash", "gemini-3.1-flash-lite"])


if __name__ == "__main__":
    unittest.main()
