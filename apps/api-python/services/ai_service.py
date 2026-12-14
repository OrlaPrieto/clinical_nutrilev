from __future__ import annotations
import os
import json
from typing import Optional, List, Dict, Any

from services.docx_utils import (
    Document, _build_docx, GRUPOS_PERMITIDOS, _norm_g
)
from services.gemini_engine import _call_gemini, _resolve_model

def extract_retry_delay(e: Exception) -> float:
    import re
    err_str = str(e)
    
    # 1. Match 'Please retry in X.XXs'
    match = re.search(r"retry\s+in\s+(\d+(?:\.\d+)?)s", err_str, re.IGNORECASE)
    if match:
        try:
            return float(match.group(1))
        except ValueError:
            pass
            
    # 2. Match 'retryDelay': 'Xs'
    match = re.search(r"'retryDelay':\s*'(\d+(?:\.\d+)?)s'", err_str)
    if match:
        try:
            return float(match.group(1))
        except ValueError:
            pass
            
    return 0.0

def _normalizar_menu(menu_json: dict) -> dict:
    """Garantiza que los 3 menús tengan las mismas equivalencias que el esquema_dia."""
    esquema = menu_json.get("esquema_dia", {})
    menus   = menu_json.get("menus", menu_json)
    MK      = ["menu_1", "menu_2", "menu_3"]

    tiempo_map = {
        "desayuno":          ("platillo_solido",  "desayuno_platillo"),
        "desayuno_licuado":  (None,               "desayuno_licuado"),
        "comida":            (None,               "comida"),
        "cena":              (None,               "cena"),
        "colacion_matutina": (None,               "colacion_matutina"),
        "colacion_vespertina": (None,             "colacion_vespertina"),
    }

    for mk in MK:
        menu = menus.get(mk, {})
        for tiempo_key, (sub_key, esquema_key) in tiempo_map.items():
            eq_fijas = esquema.get(esquema_key, {}).get("equivalencias_fijas", [])
            if not eq_fijas: continue

            if tiempo_key == "desayuno" and sub_key:
                bloque = menu.get("desayuno", {}).get("platillo_solido", {})
            elif tiempo_key == "desayuno_licuado":
                bloque = menu.get("desayuno", {}).get("licuado", {})
            else:
                bloque = menu.get(tiempo_key, {})

            if not bloque: continue

            desc_map = { _norm_g(eq.get("grupo", "")): eq.get("descripcion", "") 
                         for eq in bloque.get("equivalencias", []) 
                         if _norm_g(eq.get("grupo", "")) in GRUPOS_PERMITIDOS }

            nuevas_eq = []
            for eq_f in eq_fijas:
                g = eq_f.get("grupo", ""); g_flex = _norm_g(g)
                if g_flex not in GRUPOS_PERMITIDOS: continue
                desc = desc_map.get(g_flex) or desc_map.get(g) or (bloque.get("descripcion", g) if not bloque.get("equivalencias") else g)
                nuevas_eq.append({ "grupo": g, "porciones": eq_f.get("porciones", 0), "descripcion": desc })
            
            if nuevas_eq: bloque["equivalencias"] = nuevas_eq
    return menu_json

def sanitize_copilot_response(data: dict) -> dict:
    """
    Sanitizador y Guardraíl Post-IA para Copiloto Nutrilev:
    1. Normaliza sinónimos de grupos SMAE a ['Cereales', 'POA', 'Grasas', 'Frutas', 'Verduras'].
    2. Normaliza cadenas de porciones ('1/2' -> '0.5', '2.0' -> '2').
    3. Garantiza la simetría de los 5 grupos SMAE en cada tiempo principal (Desayuno, Comida, Cena) de los 3 menús.
    """
    if not isinstance(data, dict):
        return data

    format_type = data.get("format_type", "equivalencias")
    if format_type != "equivalencias":
        return data

    group_synonyms = {
        "cereal": "Cereales", "cereales": "Cereales", "cereal sin grasa": "Cereales", "cereales sin grasa": "Cereales",
        "harina": "Cereales", "harinas": "Cereales", "pan": "Cereales",
        "poa": "POA", "proteina": "POA", "proteína": "POA", "proteinas": "POA", "origen animal": "POA",
        "carne": "POA", "carnes": "POA", "pollo": "POA", "pescado": "POA",
        "grasa": "Grasas", "grasas": "Grasas", "grasa sin proteína": "Grasas", "grasas sin proteína": "Grasas", "aceite": "Grasas",
        "fruta": "Frutas", "frutas": "Frutas",
        "verdura": "Verduras", "verduras": "Verduras", "vegetal": "Verduras", "vegetales": "Verduras"
    }

    standard_groups = ["Cereales", "POA", "Grasas", "Frutas", "Verduras"]

    def _normalize_group(g_str: str) -> str:
        if not g_str:
            return "Cereales"
        g_clean = str(g_str).strip().lower()
        return group_synonyms.get(g_clean, g_str.strip().capitalize())

    def _normalize_porciones(p_str) -> str:
        if p_str is None:
            return "1"
        s = str(p_str).strip()
        if s == "1/2": return "0.5"
        if s == "1 1/2": return "1.5"
        if s == "2.0": return "2"
        if s == "1.0": return "1"
        if s.endswith(".0"): return s[:-2]
        return s if s else "1"

    menus = data.get("menus", [])
    if isinstance(menus, list):
        for m in menus:
            if not isinstance(m, dict):
                continue
            for meal_key in ["desayuno", "colacion_matutina", "comida", "colacion_vespertina", "cena"]:
                meal_data = m.get(meal_key)
                if not isinstance(meal_data, dict):
                    continue
                
                eqs = meal_data.get("equivalencias", [])
                normalized_eqs = []
                seen_groups = set()

                if isinstance(eqs, list):
                    for eq in eqs:
                        if not isinstance(eq, dict):
                            continue
                        norm_g = _normalize_group(eq.get("grupo"))
                        norm_p = _normalize_porciones(eq.get("porciones"))
                        desc = eq.get("descripcion", "")

                        if norm_g in standard_groups and norm_g not in seen_groups:
                            normalized_eqs.append({
                                "porciones": norm_p,
                                "grupo": norm_g,
                                "descripcion": desc
                            })
                            seen_groups.add(norm_g)

                # Para comidas principales, rellenar los 5 grupos SMAE para mantener simetría
                if meal_key in ["desayuno", "comida", "cena"]:
                    for g in standard_groups:
                        if g not in seen_groups:
                            normalized_eqs.append({
                                "porciones": "1",
                                "grupo": g,
                                "descripcion": "—"
                            })
                    # Ordenar por el orden estándar SMAE: Cereales, POA, Grasas, Frutas, Verduras
                    normalized_eqs.sort(key=lambda x: standard_groups.index(x["grupo"]) if x["grupo"] in standard_groups else 99)
                elif meal_key in ["colacion_matutina", "colacion_vespertina"]:
                    # Si no hay equivalencias en la colación pero hay descripción
                    if not normalized_eqs and meal_data.get("descripcion"):
                        desc = str(meal_data.get("descripcion"))
                        normalized_eqs.append({
                            "porciones": "1",
                            "grupo": "Frutas",
                            "descripcion": desc
                        })
                    elif not normalized_eqs:
                        default_desc = "1 taza de fresas o manzana rebanada (150g)" if meal_key == "colacion_matutina" else "1 taza de pepino y jícama con limón (120g)"
                        default_grp = "Frutas" if meal_key == "colacion_matutina" else "Verduras"
                        normalized_eqs.append({
                            "porciones": "1",
                            "grupo": default_grp,
                            "descripcion": default_desc
                        })
                    normalized_eqs.sort(key=lambda x: standard_groups.index(x["grupo"]) if x["grupo"] in standard_groups else 99)

                meal_data["equivalencias"] = normalized_eqs

                # Asegurar nombre_platillo
                if not meal_data.get("nombre_platillo") and not meal_data.get("platillo"):
                    if meal_key == "colacion_matutina":
                        meal_data["nombre_platillo"] = "Fruta fresca con verdura"
                    elif meal_key == "colacion_vespertina":
                        meal_data["nombre_platillo"] = "Snack saludable"
                    elif meal_data.get("descripcion"):
                        meal_data["nombre_platillo"] = str(meal_data.get("descripcion"))[:40]

            # Garantizar que existan los objetos de colación en el menú
            for col_k, def_title, def_grp, def_desc in [
                ("colacion_matutina", "Fruta de temporada", "Frutas", "1 pza de manzana o 1.5 tazas de fresas (150g)"),
                ("colacion_vespertina", "Verdura con limón", "Verduras", "1 taza de jícama y pepino picado (130g)")
            ]:
                if col_k not in m or not isinstance(m.get(col_k), dict):
                    m[col_k] = {
                        "nombre_platillo": def_title,
                        "equivalencias": [{
                            "porciones": "1",
                            "grupo": def_grp,
                            "descripcion": def_desc
                        }]
                    }

    return data

def get_base_menu_text() -> str:
    try:
        import os
        base_path = "/Users/orla09i/Desktop/Projects/clinical_nutrilev/apps/api-python/utils/menu_examples/menu edited.docx"
        if not os.path.exists(base_path): return "Standard Nutrilev Structure"
        doc = Document(base_path)
        text = "\n".join([p.text for p in doc.paragraphs] + [c.text for t in doc.tables for r in t.rows for c in r.cells])
        return text[:3000]
    except Exception: return "Standard Nutrilev Structure"

def generate_full_menu_docx(historial_paciente, calorias_objetivo, notas_personalizadas, menu_base_texto, gemini_key):
    print(f"[NutriArchitect v4.0] Generando para: {historial_paciente.get('nombre', '?')}")
    
    # 1. Llamar a Gemini
    menu_json = _call_gemini(historial_paciente, calorias_objetivo, notas_personalizadas, menu_base_texto, gemini_key)
    if not menu_json:
        raise ValueError("No se pudo generar el menú con IA.")

    # 2. Normalizar
    menu_json = _normalizar_menu(menu_json)

    # 3. Construir .docx
    return _build_docx(menu_json, historial_paciente, calorias_objetivo)

def generate_shopping_list_json(menu_data: dict, gemini_key: str) -> list:
    """
    Genera la lista de compras en formato JSON estructurado.
    """
    import re
    import json
    import traceback
    from google import genai
def _normalize_text_for_match(text: str) -> str:
    """Normalizes Spanish text for accent-insensitive matching."""
    import unicodedata
    s = (text or "").strip().lower()
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def _parse_amount_and_unit(amount_str: str):
    """Extracts leading numeric value (including fractions like 1/2, 3/4) and normalized unit."""
    import re
    s = (amount_str or "").strip()
    if not s:
        return None, ""
    m = re.match(r"^\s*(\d+\s+\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)?)\s*(.*)$", s)
    if not m:
        return None, s.lower()
    num_raw, rest = m.group(1), m.group(2).strip()
    try:
        if " " in num_raw and "/" in num_raw:
            whole, frac = num_raw.split(" ", 1)
            n, d = frac.split("/", 1)
            val = float(whole) + (float(n) / float(d))
        elif "/" in num_raw:
            n, d = num_raw.split("/", 1)
            val = float(n) / float(d)
        else:
            val = float(num_raw.replace(",", "."))
    except (ValueError, ZeroDivisionError):
        return None, s.lower()

    unit_norm = rest.lower()
    unit_aliases = {
        "pza": "piezas", "pzas": "piezas", "pieza": "piezas", "piezas": "piezas",
        "tza": "tazas", "tzas": "tazas", "taza": "tazas", "tazas": "tazas",
        "reb": "rebanadas", "rebanada": "rebanadas", "rebanadas": "rebanadas",
        "cda": "cdas", "cdas": "cdas", "cucharada": "cdas", "cucharadas": "cdas",
        "cdita": "cditas", "cditas": "cditas", "cucharadita": "cditas",
        "g": "g", "gr": "g", "gramo": "g", "gramos": "g",
        "kg": "kg", "ml": "ml", "l": "l", "litro": "l", "litros": "l",
        "lata": "latas", "latas": "latas", "scoop": "scoops", "scoops": "scoops",
        "mitad": "mitades", "mitades": "mitades",
    }
    first_word = unit_norm.split(" ")[0].rstrip(".,") if unit_norm else ""
    if first_word.startswith("(") or not first_word:
        # Handle cases like "1/4 (30 g)" -> extract "piezas" for fractions, or grams if inside parens
        m_paren = re.search(r"\((\d+(?:[.,]\d+)?)\s*(g|gr|ml)\b", unit_norm)
        if m_paren:
            return float(m_paren.group(1).replace(",", ".")), "g" if m_paren.group(2) in ("g", "gr") else "ml"
        return val, "piezas"
    canon_unit = unit_aliases.get(first_word, first_word)
    return val, canon_unit


def _aggregate_amounts(amounts: list) -> str:
    """Sums numeric amounts by matching unit and formats practical supermarket totals."""
    import math
    if not amounts:
        return "Según plan"
    totals_by_unit = {}
    unparsed = []
    for raw in amounts:
        val, unit = _parse_amount_and_unit(raw)
        if val is not None and unit:
            totals_by_unit[unit] = totals_by_unit.get(unit, 0.0) + val
        elif raw and raw not in unparsed:
            unparsed.append(raw)

    parts = []
    for unit, total in totals_by_unit.items():
        if unit == "g" and total >= 1000:
            parts.append(f"{round(total / 1000, 2):g} kg")
        elif unit == "ml" and total >= 1000:
            parts.append(f"{round(total / 1000, 2):g} L")
        elif unit == "piezas":
            rounded_pcs = math.ceil(total) if total > 0.5 else round(total, 2)
            label = "pieza" if rounded_pcs == 1 else "piezas"
            parts.append(f"{rounded_pcs:g} {label}")
        else:
            rounded_val = round(total, 2)
            singular_map = {
                "tazas": "taza",
                "rebanadas": "rebanada",
                "latas": "lata",
                "cdas": "cda",
                "cditas": "cdita",
                "scoops": "scoop",
                "mitades": "mitad",
            }
            display_unit = singular_map[unit] if rounded_val == 1 and unit in singular_map else unit
            parts.append(f"{rounded_val:g} {display_unit}")
    if not parts and unparsed:
        return unparsed[0] if len(unparsed) == 1 else f"{len(unparsed)} porciones según plan"
    return " · ".join(parts) if parts else "Según plan"


_SHOPPING_CATEGORY_RULES = {
    "🥩 PROTEÍNAS Y CARNES": {
        "icon": "🍗",
        "keywords": [
            "pollo", "pechuga", "res", "bistec", "carne", "deshebrada", "molida",
            "atun", "atún", "medallon", "medallón", "pescado", "filete", "salmon",
            "salmón", "tilapia", "camaron", "camarón", "huevo", "huevos", "claras",
            "jamon", "jamón", "pavo", "chorizo", "salchicha", "lomo", "arrachera",
            "sardina", "machaca", "queso panela", "queso cottage", "cottage",
            "queso oaxaca", "requeson", "requesón", "tofu", "suero de leche",
            "proteina", "proteína", "whey", "frijoles", "lentejas", "queso",
        ],
        "tip": "Elegir cortes magros y pechuga sin piel; jamón de pavo bajo en sodio."
    },
    "🥦 VERDURAS Y HORTALIZAS": {
        "icon": "🥦",
        "keywords": [
            "lechuga", "espinaca", "espinacas", "pepino", "jicama", "jícama",
            "zanahoria", "betabel", "jitomate", "tomate", "calabacita", "calabaza",
            "brocoli", "brócoli", "coliflor", "repollo", "col morada", "rabano",
            "rábano", "elote", "ejotes", "ejote", "nopal", "nopales", "champiñones",
            "champiñon", "pimiento", "morron", "morrón", "cebolla", "apio", "chayote",
            "pico de gallo", "salsa verde", "salsa de tomate", "pure de tomate",
            "puré de tomate", "verduras", "ensalada",
        ],
        "tip": "Comprar frescas, lavar y desinfectar al llegar a casa."
    },
    "🍎 FRUTAS FRESCAS": {
        "icon": "🍎",
        "keywords": [
            "manzana", "platano", "plátano", "fresas", "fresa", "berries", "moras",
            "frambuesas", "zarzamora", "arandanos", "arándanos", "frutos rojos",
            "papaya", "melon", "melón", "piña", "naranja", "mandarina", "pera",
            "durazno", "guayaba", "guayabas", "ciruela", "higo", "toronja", "uvas",
            "kiwi", "sandia", "sandía", "mango", "fruta",
        ],
        "tip": "Seleccionar piezas firmes en su punto óptimo de maduración natural."
    },
    "🍞 CEREALES Y TUBÉRCULOS": {
        "icon": "🍞",
        "keywords": [
            "pan pita", "pan de caja", "pan", "bimbo", "nature own", "tortilla",
            "tortillas", "avena", "quinoa", "arroz", "galletas de arroz",
            "galletas habaneras", "galletas", "tostadas", "tostada", "pasta",
            "tornillo", "coditos", "codito", "espagueti", "papa", "camote",
            "granola", "all-bran", "cereal",
        ],
        "tip": "Preferir versiones 100% integrales y sin azúcares añadidos."
    },
    "🥜 GRASAS Y SEMILLAS": {
        "icon": "🥑",
        "keywords": [
            "aguacate", "aceite en aerosol", "aceite", "oliva", "mayonesa",
            "mantequilla", "queso parmesano", "parmesano", "nuez de la india",
            "nuez", "nueces", "almendras", "almendra", "cacahuate", "chia", "chía",
            "linaza", "ajonjoli", "ajonjolí", "semillas", "crema",
        ],
        "tip": "Grasas cardiosaludables y semillas naturales sin sal añadida."
    },
    "🥛 LÁCTEOS Y BEBIDAS": {
        "icon": "🥛",
        "keywords": [
            "leche de coco", "bebida de coco", "leche", "yogur", "yogurt",
            "kefir", "kéfir", "te verde", "té verde", "te de", "té", "cafe",
            "café", "agua de limon", "agua de limón", "bebida",
        ],
        "tip": "Leche descremada o vegetal sin azúcar añadida; yogur griego natural."
    },
    "🧂 DESPENSA Y CONDIMENTOS": {
        "icon": "🧂",
        "keywords": [
            "limon", "limón", "cilantro", "albahaca", "gelatina", "especias",
            "condimentos", "sal", "pimienta", "oregano", "orégano", "canela",
            "stevia", "vainilla", "vinagre", "mostaza", "ajo",
        ],
        "tip": "Condimentos naturales para realzar el sabor sin añadir calorías."
    }
}


def _classify_ingredient_rule(name: str) -> tuple:
    import re
    norm = _normalize_text_for_match(name)
    # Check specific multi-word exceptions before generic keywords (e.g., queso parmesano -> grasas)
    if re.search(r"\bqueso parmesano\b|\bparmesano\b", norm):
        fat_cat = _SHOPPING_CATEGORY_RULES["🥜 GRASAS Y SEMILLAS"]
        return "🥜 GRASAS Y SEMILLAS", fat_cat["icon"], fat_cat["tip"]
    for cat_name, cat_info in _SHOPPING_CATEGORY_RULES.items():
        for kw in cat_info["keywords"]:
            kw_norm = _normalize_text_for_match(kw)
            if re.search(rf"\b{re.escape(kw_norm)}\b", norm):
                return cat_name, cat_info["icon"], cat_info["tip"]
    return "🧂 DESPENSA Y CONDIMENTOS", "🛒", "Ingrediente recomendado en tu plan nutricional."


def _is_plain_water(name: str) -> bool:
    norm = _normalize_text_for_match(name)
    return norm in {"agua", "agua natural", "beber agua", "beber agua natural", "agua simple"} or (
        "agua natural" in norm and "limon" not in norm and "coco" not in norm
    )


def build_shopping_list_from_parsed_menu(parsed_menu: dict) -> list:
    """
    Construye la lista de compras categorizada y consolidada directamente
    a partir del menú estructurado en 0ms, sumando cantidades reales sin truncar.
    """
    if not parsed_menu or not isinstance(parsed_menu, dict):
        return []

    categorized_items = {cat: {} for cat in _SHOPPING_CATEGORY_RULES}

    for sec in parsed_menu.get("secciones", []):
        for meal in sec.get("tiempos_comida", []):
            for ing in meal.get("ingredientes", []):
                name = (ing.get("nombre") or "").strip()
                amount = (ing.get("cantidad") or "").strip()
                if not name or _is_plain_water(name):
                    continue

                matched_cat, matched_icon, matched_tip = _classify_ingredient_rule(name)
                norm_key = name.strip().capitalize()

                if norm_key not in categorized_items[matched_cat]:
                    categorized_items[matched_cat][norm_key] = {
                        "icon": matched_icon,
                        "name": norm_key,
                        "amounts": [amount] if amount else [],
                        "tip": matched_tip
                    }
                else:
                    if amount:
                        categorized_items[matched_cat][norm_key]["amounts"].append(amount)

    result_categories = []
    for cat_name, items_dict in categorized_items.items():
        if items_dict:
            items_list = []
            for _, data in items_dict.items():
                items_list.append({
                    "icon": data["icon"],
                    "name": data["name"],
                    "amount": _aggregate_amounts(data["amounts"]),
                    "tip": data["tip"]
                })
            result_categories.append({
                "category": cat_name,
                "items": items_list
            })

    return result_categories


def _ensure_shopping_list_completeness(ai_categories: list, parsed_menu: dict) -> list:
    """
    Verifies that no distinct ingredient from parsed_menu was dropped by the AI.
    If any ingredient is missing, computes its aggregated amount deterministically
    and inserts it into the corresponding category.
    """
    if not ai_categories or not parsed_menu:
        return ai_categories

    existing_names_norm = []
    for cat in ai_categories:
        for item in cat.get("items", []):
            n = _normalize_text_for_match(item.get("name", ""))
            if n:
                existing_names_norm.append(n)

    missing_by_cat = {}
    for sec in parsed_menu.get("secciones", []):
        for meal in sec.get("tiempos_comida", []):
            for ing in meal.get("ingredientes", []):
                raw_name = (ing.get("nombre") or "").strip()
                amount = (ing.get("cantidad") or "").strip()
                if not raw_name or _is_plain_water(raw_name):
                    continue

                norm_ing = _normalize_text_for_match(raw_name)
                # Check if ingredient core words already appear in AI output
                tokens = [t for t in norm_ing.replace(",", " ").split() if len(t) > 3 and t not in {"taza", "tazas", "pieza", "piezas", "para", "peso", "crudo", "cocido", "cocida", "rallada", "rallado", "picado", "picada", "fresca", "fresco", "natural", "gusto"}]
                already_covered = any(
                    norm_ing in existing or existing in norm_ing or (tokens and any(tok in existing for tok in tokens))
                    for existing in existing_names_norm
                )
                if already_covered:
                    continue

                cat_name, icon, tip = _classify_ingredient_rule(raw_name)
                key = raw_name.capitalize()
                if key not in missing_by_cat:
                    missing_by_cat[key] = {
                        "category": cat_name,
                        "icon": icon,
                        "name": key,
                        "amounts": [amount] if amount else [],
                        "tip": tip,
                    }
                elif amount:
                    missing_by_cat[key]["amounts"].append(amount)

    if not missing_by_cat:
        return ai_categories

    print(f"[ShoppingList AI] Coverage check recovered {len(missing_by_cat)} omitted ingredients: {list(missing_by_cat.keys())}")
    cat_index = {c.get("category"): c for c in ai_categories if c.get("category")}

    for _, info in missing_by_cat.items():
        cat_name = info["category"]
        if cat_name not in cat_index:
            new_cat = {"category": cat_name, "items": []}
            ai_categories.append(new_cat)
            cat_index[cat_name] = new_cat
        cat_index[cat_name]["items"].append({
            "icon": info["icon"],
            "name": info["name"],
            "amount": _aggregate_amounts(info["amounts"]),
            "tip": info["tip"],
        })

    return ai_categories


def generate_shopping_list_from_parsed_menu_ai(parsed_menu: dict, gemini_key: str) -> list:
    """
    Genera la lista de compras de alta precisión clínica con Gemini
    alimentándole los ingredientes ya estructurados, con razonamiento habilitado
    para sumas exactas, separación estricta de alimentos y verificación de cobertura.
    """
    if not parsed_menu or not isinstance(parsed_menu, dict):
        return []

    # 1. Extraer ingredientes limpios y compactos de todas las secciones
    ingredient_lines = []
    for sec in parsed_menu.get("secciones", []):
        sec_name = sec.get("nombre", "Día")
        for meal in sec.get("tiempos_comida", []):
            meal_time = meal.get("tiempo", "Comida")
            platillo = meal.get("platillo", "")
            ings = meal.get("ingredientes", [])
            ing_strs = [
                f"{i.get('cantidad', '')} {i.get('nombre', '')}".strip()
                for i in ings
                if i.get('nombre') and not _is_plain_water(i.get('nombre'))
            ]
            if ing_strs:
                ingredient_lines.append(f"- {sec_name} ({meal_time} - {platillo}): {', '.join(ing_strs)}")

    if not ingredient_lines:
        return []

    ingredientes_str = "\n".join(ingredient_lines)
    print(f"[ShoppingList AI] Structured meals with ingredients: {len(ingredient_lines)}")

    shopping_schema = {
        "type": "OBJECT",
        "properties": {
            "categories": {
                "type": "ARRAY",
                "description": "Lista de categorías principales de compras.",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "category": {
                            "type": "STRING",
                            "description": "Categoría con su emoji (ej. 🥩 PROTEÍNAS Y CARNES, 🥦 VERDURAS Y HORTALIZAS, 🍎 FRUTAS FRESCAS, 🍞 CEREALES Y TUBÉRCULOS, 🥜 GRASAS Y SEMILLAS, 🥛 LÁCTEOS Y BEBIDAS, 🧂 DESPENSA Y CONDIMENTOS)."
                        },
                        "items": {
                            "type": "ARRAY",
                            "description": "Lista de ingredientes individuales consolidados de esta categoría.",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "icon": {"type": "STRING", "description": "Un único emoji representativo del alimento."},
                                    "name": {"type": "STRING", "description": "Nombre de UN SOLO alimento (ej. Pechuga de pollo, Espinacas, Lechuga, Avena, Quinoa). PROHIBIDO combinar dos alimentos distintos."},
                                    "amount": {"type": "STRING", "description": "Suma matemática exacta consolidada para todo el plan (ej. '310 g', '2.75 piezas', '10 rebanadas')."},
                                    "tip": {"type": "STRING", "description": "Consejo práctico de selección en el supermercado."}
                                },
                                "required": ["icon", "name", "amount", "tip"]
                            }
                        }
                    },
                    "required": ["category", "items"]
                }
            }
        },
        "required": ["categories"]
    }

    system_prompt = (
        "Eres un asistente experto en nutrición clínica y compras de supermercado inteligentes. "
        "Tu tarea es consolidar con precisión matemática el 100% de los ingredientes del plan alimenticio "
        "en formato JSON estricto, sin omitir ni fusionar alimentos distintos."
    )

    prompt = f"""
    Analiza la lista estructurada de comidas e ingredientes del plan del paciente:
    
    {ingredientes_str}
    
    REGLAS CRÍTICAS DE CONSOLIDACIÓN:
    1. **1 ALIMENTO = 1 ÍTEM (PROHIBIDO FUSIONAR ALIMENTOS DISTINTOS):**
       - NUNCA combines dos alimentos diferentes en una misma línea (ej. PROHIBIDO "Avena y Quinoa", "Espinacas y lechuga", "Pepino y jícama", "Pimiento, cebolla y tomate").
       - Cada verdura, fruta, cereal, proteína o semilla distinta debe tener su propio ítem independiente para que el paciente pueda tacharlo por separado en el súper.
    2. **COBERTURA 100% (CERO OMISIONES):**
       - Incluye TODOS los ingredientes sin excepción: guarniciones, verduras en ensaladas o paréntesis (brócoli, rábano, repollo morado, jícama, pepino, elote, ejotes), frutas (fresas, papaya, pera, durazno, melón), cereales (arroz, galletas de arroz, pan pita), aceites (aceite en aerosol, aceite de oliva), semillas/suplementos (chía, nuez de la india, almendras, proteína), hierbas/condimentos (limón, cilantro, albahaca, salsa) y bebidas preparadas (té verde, leche de coco).
       - NO incluyas agua natural simple de hidratación en la lista de compras.
    3. **CANTIDADES PRÁCTICAS DE SUPERMERCADO (SIN SUMAS LARGA NI DECIMALES RAROS):**
       - NUNCA escribas cadenas largas con `+` (ej. PROHIBIDO `"1/4 pza + 1/4 pza + 1/2 pza..."`).
       - Suma internamente todas las apariciones del mismo alimento y devuelve **UNA sola cantidad práctica de compra en el súper**:
         - Frutas/verduras/huevos por pieza: redondea hacia arriba a piezas enteras prácticas (ej. `2.75` aguacates -> `"3 piezas"`, `1.5` plátanos -> `"2 piezas"`).
         - Hojas y vegetales por tazas (espinacas, lechuga, brócoli, zanahoria): convierte a unidad de súper legible (ej. `"1 manojo (aprox. 250 g)"` o `"2 bolsas / 8 tazas"`).
         - Carnes, quesos y granos: suma el peso total neto (ej. `"310 g"`, `"1.2 kg"`, `"1 paquete (10 reb.)"`).
         - El campo `amount` debe ser corto y limpio (máximo ~25 caracteres).
    4. **CLASIFICACIÓN ESTRICTA EN CATEGORÍAS:**
       - 🥩 PROTEÍNAS Y CARNES
       - 🥦 VERDURAS Y HORTALIZAS
       - 🍎 FRUTAS FRESCAS
       - 🍞 CEREALES Y TUBÉRCULOS
       - 🥜 GRASAS Y SEMILLAS
       - 🥛 LÁCTEOS Y BEBIDAS
       - 🧂 DESPENSA Y CONDIMENTOS
    5. **CONSEJOS PRÁCTICOS (`tip`):** Agrega una recomendación breve de compra fresca o lectura de etiquetas por producto.
    """

    import time
    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=gemini_key,
        http_options=types.HttpOptions(timeout=40000)
    )
    models_to_try = _resolve_model(client)

    for model in models_to_try:
        for attempt in range(2):
            try:
                print(f"[ShoppingList AI] Calling Gemini using model: {model} (attempt {attempt + 1})...")
                config_kwargs = {
                    "temperature": 0.1,
                    "max_output_tokens": 8192,
                    "response_mime_type": "application/json",
                    "response_schema": shopping_schema,
                }
                try:
                    if hasattr(types, 'ThinkingConfig'):
                        config_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=256)
                except Exception:
                    pass

                response = client.models.generate_content(
                    model=model,
                    contents=[{"role": "user", "parts": [{"text": system_prompt + "\n\n" + prompt}]}],
                    config=types.GenerateContentConfig(**config_kwargs),
                )
                text = response.text.strip()
                data = json.loads(text)
                cats = data.get("categories", [])
                if cats:
                    cats = _ensure_shopping_list_completeness(cats, parsed_menu)
                    print(f"[ShoppingList AI] Successfully generated {len(cats)} categories with Gemini.")
                    return cats
            except Exception as e:
                print(f"[ShoppingList AI] Error with model {model} on attempt {attempt + 1}: {e}")
                err_str = str(e).lower()

                # Cap rate limit sleep at maximum 10s
                if any(kw in err_str for kw in ["429", "resource_exhausted", "quota", "503", "unavailable", "high demand"]):
                    retry_delay = extract_retry_delay(e)
                    if retry_delay > 10.0 or "limit: 0" in err_str or "limit:0" in err_str:
                        print(f"[ShoppingList AI] Rate limit wait ({retry_delay:.1f}s) is too long for {model}. Discarding model.")
                        break
                    time.sleep(min(retry_delay + 1.0 if retry_delay > 0 else 3.0, 10.0))
                    continue
                break

    # Fallback determinista si todos los modelos de IA fallaron
    print("[ShoppingList AI] Falling back to deterministic Python builder.")
    return build_shopping_list_from_parsed_menu(parsed_menu)
def _clean_and_trim_menu_text(raw_text: str) -> str:
    """
    Cleans extracted menu text before sending to LLM without losing clinical content:
    - Removes non-nutritional repetitive boilerplate (disclaimers, repeated page footers, contact links).
    - Compresses excessive blank lines and whitespace to reduce token bloat.
    - Preserves 100% of meals, options, ingredients, recommendations, and supplements.
    """
    if not raw_text:
        return ""
    import re
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    
    noise_patterns = [
        r"p[aá]gina\s+\d+\s+de\s+\d+",
        r"tel[ée]fono:\s*[\d\s\-]+",
        r"instagram:\s*@[\w\.\-]+",
        r"facebook:\s*[\w\.\-]+",
        r"www\.[\w\.\-]+\.com[\w\/\.\-]*",
        r"aviso de confidencialidad.*?(?=\n\n|\Z)",
        r"este documento es de car[aá]cter informativo.*?(?=\n\n|\Z)",
    ]
    for pattern in noise_patterns:
        text = re.sub(pattern, "", text, flags=re.IGNORECASE)
    
    text = re.sub(r"\n{3,}", "\n\n", text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    
    return text.strip()


def _enrich_raw_cooked_conversions(sections: list) -> None:
    """
    Enriquece de forma determinista en Python las conversiones crudo vs cocido
    según el Sistema Mexicano de Alimentos Equivalentes (SMAE).
    0ms de carga a la IA y 100% de precisión matemática.
    """
    import re
    for sec in sections:
        for meal in sec.get("tiempos_comida", []):
            for ing in meal.get("ingredientes", []):
                if ing.get("peso_cocido_crudo"):
                    continue
                
                name_lower = (ing.get("nombre") or "").lower()
                cant_str = (ing.get("cantidad") or "").lower()

                # 1. Carnes, Aves (25% merma promedio: 100g crudo ≈ 75g cocido)
                if any(k in name_lower for k in ["pollo", "pechuga", "res", "ternera", "cerdo", "bistec", "bisteck", "filete", "carne molida", "lomo"]):
                    g_match = re.search(r"(\d+(?:\.\d+)?)\s*g", cant_str)
                    if g_match:
                        val = float(g_match.group(1))
                        cooked_val = int(round(val * 0.75))
                        ing["peso_cocido_crudo"] = f"{int(val)}g crudo ≈ {cooked_val}g cocido"
                
                # 2. Pescados y Mariscos (20% merma: 100g crudo ≈ 80g cocido)
                elif any(k in name_lower for k in ["pescado", "atún", "atun", "salmón", "salmon", "camarón", "camaron", "tilapia", "mojarra"]):
                    g_match = re.search(r"(\d+(?:\.\d+)?)\s*g", cant_str)
                    if g_match:
                        val = float(g_match.group(1))
                        cooked_val = int(round(val * 0.80))
                        ing["peso_cocido_crudo"] = f"{int(val)}g crudo ≈ {cooked_val}g cocido"

                # 3. Arroz y Pastas (Expansión 2.5x)
                elif any(k in name_lower for k in ["arroz", "pasta", "fideo", "espagueti", "sopa de pasta"]):
                    if "1/2 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1/2 taza cocido ≈ 40g crudo"
                    elif "1 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1 taza cocida ≈ 80g cruda"
                    elif "1/3 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1/3 taza cocido ≈ 30g crudo"

                # 4. Avena
                elif "avena" in name_lower:
                    if "1/2 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1/2 taza cruda ≈ 1 taza cocida"
                    elif "1/3 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1/3 taza cruda ≈ 2/3 taza cocida"

                # 5. Leguminosas (Frijol, Lenteja, Garbanzo)
                elif any(k in name_lower for k in ["lenteja", "frijol", "frijoles", "garbanzo", "habas"]):
                    if "1/2 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1/2 taza cocida ≈ 35g cruda"
                    elif "1 taza" in cant_str:
                        ing["peso_cocido_crudo"] = "1 taza cocida ≈ 70g cruda"


def _segment_menu_document(full_text: str) -> dict:
    """
    Segmenta el documento de menú en bloques discretos e independientes:
    - metadata_text: Datos de paciente, calorías, introducción.
    - sections: Lista de secciones o días con su texto específico.
    - notes_text: Recomendaciones generales, suplementos y advertencias.
    """
    import re
    cleaned = _clean_and_trim_menu_text(full_text)
    
    # 1. Separar recomendaciones y suplementos
    notes_pattern = re.compile(
        r"(?i)\n(?:--- PÁGINA \d+ ---\s*)?(?:recomendaciones|suplementaci[oó]n|suplementos|indicaciones\s+generales|h[aá]bitos|lista\s+del\s+s[uú]per|lista\s+de\s+compras)\b"
    )
    notes_match = notes_pattern.search(cleaned)
    
    if notes_match:
        main_content = cleaned[:notes_match.start()].strip()
        notes_text = cleaned[notes_match.start():].strip()
    else:
        main_content = cleaned
        notes_text = ""

    # 2. Detectar encabezados de secciones/días (Lunes, Martes, Miércoles, Jueves, Viernes, Sábado, Domingo, DÍA X, Menú Opción X, Opción X)
    day_names = [
        r"lunes(?:\s*(?:/|-|y)\s*s[aá]bado)?",
        r"martes(?:\s*(?:/|-|y)\s*domingo)?",
        r"mi[eé]rcoles",
        r"jueves",
        r"viernes",
        r"s[aá]bado",
        r"domingo",
        r"d[ií]a\s*\d+",
        r"men[uú]\s*(?:opci[oó]n)?\s*\d+",
        r"opci[oó]n\s*\d+"
    ]
    combined_days = "|".join(day_names)
    sec_header_pattern = re.compile(
        rf"(?i)(?:^|\n)(?P<sec_title>(?:{combined_days})\b[^\n]*)",
        re.MULTILINE
    )
    
    matches = list(sec_header_pattern.finditer(main_content))
    
    sections = []
    if len(matches) >= 2:
        meta_text = main_content[:matches[0].start()].strip()
        for i, match in enumerate(matches):
            sec_title = match.group('sec_title').strip()
            clean_title = re.sub(r"^[#\*\-—\s]+", "", sec_title).strip().title()
            start_pos = match.end()
            end_pos = matches[i + 1].start() if i + 1 < len(matches) else len(main_content)
            sec_body = main_content[start_pos:end_pos].strip()
            if sec_body:
                sections.append({
                    "name": clean_title,
                    "text": f"{clean_title}\n{sec_body}"
                })
    else:
        # Fallback si no hay delimitadores estándar múltiples (menú único o formato libre)
        meta_text = main_content[:600].strip()
        sections.append({
            "name": "Menú Principal",
            "text": main_content
        })

    return {
        "metadata_text": meta_text,
        "sections": sections,
        "notes_text": notes_text
    }


def _call_gemini_micro_task(
    prompt: str,
    schema: dict,
    gemini_key: str,
    task_name: str = "MicroTask",
    pdf_bytes: Optional[bytes] = None,
    thinking_budget: int = 0,
) -> dict:
    """Executes an atomic Gemini task with immediate fallback on 503/404 and optional multimodal PDF input."""
    import time
    import json
    from google import genai
    from google.genai import types
    from services.gemini_engine import _resolve_model

    timeout_ms = 50000 if pdf_bytes else 30000
    client = genai.Client(
        api_key=gemini_key,
        http_options=types.HttpOptions(timeout=timeout_ms)
    )
    models_to_try = _resolve_model(client)
    last_exception = None

    for model in models_to_try:
        for attempt in range(2):
            try:
                print(f"[MenuParser AI] [{task_name}] Invoking {model} (attempt {attempt + 1}, multimodal={bool(pdf_bytes)}, thinking={thinking_budget})...")

                config_kwargs = {
                    "temperature": 0.1,
                    "max_output_tokens": 8192,
                    "response_mime_type": "application/json",
                    "response_schema": schema,
                }
                try:
                    if hasattr(types, 'ThinkingConfig'):
                        config_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=thinking_budget)
                except Exception:
                    pass

                parts = []
                if pdf_bytes:
                    parts.append(types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf"))
                parts.append(types.Part.from_text(text=prompt))

                response = client.models.generate_content(
                    model=model,
                    contents=[types.Content(role="user", parts=parts)],
                    config=types.GenerateContentConfig(**config_kwargs),
                )
                text = response.text.strip()
                return json.loads(text)
            except Exception as e:
                err_str = str(e).lower()
                print(f"[MenuParser AI] [{task_name}] Error with {model}: {e}")
                last_exception = e

                is_not_found = any(kw in err_str for kw in ["404", "not_found", "deprecated"])
                if is_not_found:
                    break

                is_unavailable = any(kw in err_str for kw in ["503", "unavailable", "high demand", "temporarily overloaded"])
                if is_unavailable:
                    if attempt == 0:
                        print(f"[MenuParser AI] [{task_name}] Transient 503 on {model}. Retrying in 1.5s...")
                        time.sleep(1.5)
                        continue
                    break

                is_rate_limit = any(kw in err_str for kw in ["429", "resource_exhausted", "quota"])
                is_zero_quota = "limit: 0" in err_str or "limit:0" in err_str
                if is_rate_limit:
                    delay = extract_retry_delay(e)
                    if delay > 10.0 or is_zero_quota:
                        print(f"[MenuParser AI] [{task_name}] Model {model} rate limit wait ({delay:.1f}s) is too long. Discarding immediately.")
                        break  # Fall back to next model immediately
                    if attempt == 0:
                        sleep_time = min(delay + 1.0 if delay > 0 else 3.0, 10.0)
                        time.sleep(sleep_time)
                        continue
                break

    if last_exception:
        raise last_exception
    return {}


def _parse_single_section_ai(sec_name: str, sec_text: str, gemini_key: str) -> dict:
    """Estructura un único menú/sección en un subproceso rápido y liviano."""
    section_schema = {
        "type": "OBJECT",
        "properties": {
            "nombre": {"type": "STRING", "description": "Nombre de la sección o día."},
            "tiempos_comida": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "tiempo": {"type": "STRING", "description": "Ej: 'Licuado', 'Desayuno', 'Colación 1', 'Comida', 'Colación 2', 'Cena', 'Bebida'"},
                        "hora_sugerida": {"type": "STRING"},
                        "emoji": {"type": "STRING", "description": "Emoji representativo (ej. 🍳, 🍏, 🥗, ☕, 🌙, 🥤)"},
                        "platillo": {
                            "type": "STRING",
                            "description": "Nombre representativo del platillo (ej. 'Sándwich de pechuga de pollo', 'Ensalada de coditos con atún', 'Huevos a la mexicana', 'Licuado verde con avena'). Si en el texto o encabezado viene el nombre, úsalo. Si solo viene el tiempo de comida y la lista de ingredientes, genera un nombre culinario natural y apetitoso según los ingredientes principales. PROHIBIDO poner palabras genéricas como 'Desayuno', 'Comida', 'Cena', 'Colación', 'Snack' o 'Bebida'."
                        },
                        "preparacion": {"type": "STRING", "description": "Instrucciones de preparación si vienen en el texto."},
                        "termino_busqueda_imagen": {"type": "STRING", "description": "Término en inglés de 2 a 4 palabras para buscar la foto real en Unsplash (ej. 'mexican chilaquiles green salsa', 'chicken fajitas skillet', 'oatmeal bowl berries')."},
                        "ingredientes": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "nombre": {"type": "STRING"},
                                    "cantidad": {"type": "STRING"},
                                    "grupo": {"type": "STRING"},
                                    "reemplazos": {"type": "ARRAY", "items": {"type": "STRING"}}
                                },
                                "required": ["nombre", "cantidad"]
                            }
                        }
                    },
                    "required": ["tiempo", "platillo", "ingredientes"]
                }
            }
        },
        "required": ["nombre", "tiempos_comida"]
    }

    prompt = f"""
    Eres un asistente de nutrición clínica de máxima precisión. Digitaliza el siguiente tiempo de comida o menú en JSON:
    
    TEXTO DE LA SECCIÓN ({sec_name}):
    \"\"\"
    {sec_text}
    \"\"\"
    
    REGLAS CRÍTICAS PARA TÍTULOS DE PLATILLO ('platillo'):
    1. PROHIBICIÓN ABSOLUTA DE TÍTULOS GENÉRICOS:
       - El campo 'platillo' NUNCA debe ser 'Desayuno', 'Comida', 'Cena', 'Colación', 'Colación 1', 'Colación 2', 'Snack', 'Almuerzo' ni 'Bebida'.
    2. SI EL TEXTO O ENCABEZADO TIENE EL NOMBRE DEL PLATILLO:
       - Úsalo directamente (ej: escrito enseguida de MENÚ 1/2/3, o al lado del tiempo como 'Sándwich de pollo', 'Chilaquiles verdes con pollo', 'Atún a la mexicana').
    3. SI EL TEXTO SOLO TIENE EL TIEMPO Y LA LISTA DE INGREDIENTES:
       - Sintetiza el nombre culinario claro y apetitoso según sus ingredientes (ej: si tiene pan + pollo -> 'Sándwich de pollo con verduras'; si tiene coditos + atún -> 'Ensalada fría de coditos con atún'; si tiene huevo -> 'Huevos preparados al gusto'; si tiene manzana + almendras -> 'Manzana con almendras'; si tiene pepino + limón -> 'Pepino con limón y chile').
    4. TIEMPOS DE COMIDA:
       - Extrae TODOS los tiempos de comida en orden cronológico (Desayuno, Licuados, Colación 1, Comida, Colación 2, Cena, Bebidas).
    5. INGREDIENTES: Extrae cada ingrediente con su cantidad exacta.
    6. FOTOGRAFÍA: Para cada platillo incluye 'termino_busqueda_imagen' en inglés (ej. 'chicken sandwich toast', 'tuna pasta salad cold', 'mexican scrambled eggs').
    """
    return _call_gemini_micro_task(prompt, section_schema, gemini_key, task_name=f"Section:{sec_name[:15]}")


def _parse_metadata_and_notes_ai(meta_text: str, notes_text: str, gemini_key: str) -> dict:
    """Extrae metadatos del paciente, calorías, macronutrientes, recomendaciones y suplementos."""
    meta_schema = {
        "type": "OBJECT",
        "properties": {
            "paciente_nombre": {"type": "STRING"},
            "fecha_elaboracion": {"type": "STRING"},
            "calorias_totales": {"type": "INTEGER"},
            "macronutrientes": {
                "type": "OBJECT",
                "properties": {
                    "proteinas_g": {"type": "INTEGER"},
                    "carbohidratos_g": {"type": "INTEGER"},
                    "grasas_g": {"type": "INTEGER"}
                },
                "required": ["proteinas_g", "carbohidratos_g", "grasas_g"]
            },
            "tipo_plan": {"type": "STRING", "description": "'semanal' o 'equivalencias_opciones'"},
            "recomendaciones_generales": {"type": "ARRAY", "items": {"type": "STRING"}},
            "suplementos": {"type": "ARRAY", "items": {"type": "STRING"}}
        },
        "required": ["paciente_nombre"]
    }

    prompt = f"""
    Extrae la información general, recomendaciones clínicas y suplementos del plan nutricional:
    
    METADATOS / ENCABEZADO:
    \"\"\"
    {meta_text}
    \"\"\"
    
    RECOMENDACIONES Y SUPLEMENTOS:
    \"\"\"
    {notes_text}
    \"\"\"
    
    Instrucciones:
    - Extrae cada recomendación, hábito o indicación general en 'recomendaciones_generales'.
    - Extrae cada suplemento o indicación de suplementación en 'suplementos'.
    """
def _sanitize_dish_titles(structured_sections: list) -> None:
    """
    Guardraíl determinista: si la IA dejó títulos genéricos como 'Desayuno' o 'Comida',
    sintetiza inmediatamente un nombre culinario limpio y descriptivo a partir de sus ingredientes.
    """
    generic_words = {
        "desayuno", "comida", "cena", "colacion", "colación", "colacion 1", "colación 1",
        "colacion 2", "colación 2", "colación matutina", "colacion matutina",
        "colación vespertina", "colacion vespertina", "snack", "almuerzo", "licuado",
        "batido", "bebida", "infusion", "infusión", "menu", "menú", "menu 1", "menu 2",
        "menu 3", "menu 4", "menu 5", "opcion 1", "opción 1", "opcion 2", "opción 2"
    }

    for sec in structured_sections:
        for meal in sec.get("tiempos_comida", []):
            current_title = (meal.get("platillo") or "").strip()
            is_generic = (not current_title) or (current_title.lower() in generic_words)
            
            if is_generic:
                ings = meal.get("ingredientes", [])
                ing_names = [i.get("nombre", "").strip() for i in ings if i.get("nombre")]
                joined_ings = " ".join(ing_names).lower()

                # Detecciones culinarias precisas según ingredientes
                if "pan" in joined_ings and any(k in joined_ings for k in ["pollo", "pechuga", "jamon", "jamón", "atun", "atún", "huevo", "queso", "panela"]):
                    protein = next((p for p in ["pechuga de pollo", "pollo", "jamón de pavo", "jamón", "atún", "huevo", "queso panela"] if p in joined_ings), "pollo")
                    meal["platillo"] = f"Sándwich de {protein}"
                elif any(k in joined_ings for k in ["pasta", "codito", "coditos", "espagueti", "fideo"]):
                    if any(k in joined_ings for k in ["atun", "atún"]):
                        meal["platillo"] = "Ensalada de coditos con atún"
                    elif any(k in joined_ings for k in ["pollo", "pechuga"]):
                        meal["platillo"] = "Pasta con pechuga de pollo"
                    else:
                        meal["platillo"] = "Pasta con guarnición"
                elif any(k in joined_ings for k in ["huevo", "huevos", "claras"]):
                    if "jamon" in joined_ings or "jamón" in joined_ings:
                        meal["platillo"] = "Huevos revueltos con jamón"
                    elif "espinaca" in joined_ings or "espinacas" in joined_ings:
                        meal["platillo"] = "Omelette de espinacas"
                    else:
                        meal["platillo"] = "Huevos preparados con guarnición"
                elif any(k in joined_ings for k in ["avena", "oatmeal"]):
                    meal["platillo"] = "Tazón de avena con fruta"
                elif any(k in joined_ings for k in ["pechuga", "pollo"]):
                    meal["platillo"] = "Pechuga de pollo con verduras"
                elif any(k in joined_ings for k in ["bistec", "res", "carne molida", "carne"]):
                    meal["platillo"] = "Carne de res con verduras"
                elif any(k in joined_ings for k in ["pescado", "filete", "salmón", "salmon", "tilapia"]):
                    meal["platillo"] = "Filete de pescado a la plancha"
                elif any(k in joined_ings for k in ["licuado", "batido", "smoothie"]):
                    meal["platillo"] = "Licuado nutritivo"
                elif len(ing_names) >= 2:
                    meal["platillo"] = f"{ing_names[0].capitalize()} con {ing_names[1]}"
                elif len(ing_names) == 1:
                    meal["platillo"] = ing_names[0].capitalize()
                else:
                    meal["platillo"] = f"Platillo de {meal.get('tiempo', 'Comida')}"


def parse_menu_document_to_json(menu_url: str, gemini_key: str) -> dict:
    """
    Descarga el PDF/DOCX de la dieta y estructura el menú completo en UNA sola llamada
    atómica a Gemini con alta resiliencia y cero saturación de cuota RPM.
    """
    import io
    import requests
    from pypdf import PdfReader
    from docx import Document

    print(f"[MenuParser AI] Downloading menu from: {menu_url}")
    MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024  # 15 MB hard cap to protect Render worker RAM
    MAX_PDF_PAGES = 25

    with requests.get(menu_url, timeout=15, stream=True, allow_redirects=False) as response:
        if 300 <= response.status_code < 400:
            raise ValueError("HTTP redirects are not allowed for menu downloads")
        response.raise_for_status()
        content_length = response.headers.get('Content-Length')
        if content_length and content_length.isdigit() and int(content_length) > MAX_DOWNLOAD_BYTES:
            raise ValueError("Menu file exceeds maximum allowed size (15 MB)")
        content_type = response.headers.get('Content-Type', '')
        chunks = []
        downloaded = 0
        for chunk in response.iter_content(chunk_size=65536):
            if not chunk:
                continue
            downloaded += len(chunk)
            if downloaded > MAX_DOWNLOAD_BYTES:
                raise ValueError("Menu file exceeds maximum allowed size (15 MB)")
            chunks.append(chunk)
        file_bytes = b"".join(chunks)

    # 1. Extraer texto con preservación de estructura tabular (DOCX/PDF) y preparar PDF multimodal
    full_text = ""
    pdf_bytes: Optional[bytes] = None
    is_docx = 'officedocument.wordprocessingml.document' in content_type or menu_url.lower().split('?')[0].endswith('.docx')
    if is_docx:
        print("[MenuParser AI] Parsing DOCX with table row preservation...")
        doc = Document(io.BytesIO(file_bytes))
        table_lines = []
        for t in doc.tables:
            for r in t.rows:
                row_cells = [c.text.strip().replace("\n", " ") for c in r.cells]
                if any(row_cells):
                    table_lines.append(" | ".join(row_cells))
        full_text = "\n".join([p.text for p in doc.paragraphs if p.text.strip()] + table_lines)
    else:
        print("[MenuParser AI] Parsing PDF (multimodal + layout text)...")
        if file_bytes[:4] == b'%PDF' or 'pdf' in content_type.lower() or menu_url.lower().split('?')[0].endswith('.pdf'):
            pdf_bytes = file_bytes
        reader = PdfReader(io.BytesIO(file_bytes))
        for page_idx, page in enumerate(reader.pages[:MAX_PDF_PAGES]):
            try:
                page_text = page.extract_text(extraction_mode="layout") or ""
            except TypeError:
                page_text = page.extract_text() or ""
            full_text += f"\n--- PÁGINA {page_idx + 1} ---\n" + page_text

    print(f"[MenuParser AI] Extracted raw text length: {len(full_text)}, multimodal_pdf={bool(pdf_bytes)}")
    cleaned_text = _clean_and_trim_menu_text(full_text)

    # 2. Esquema unificado completo
    menu_schema = {
        "type": "OBJECT",
        "properties": {
            "paciente_nombre": {"type": "STRING"},
            "fecha_elaboracion": {"type": "STRING"},
            "calorias_totales": {"type": "INTEGER"},
            "macronutrientes": {
                "type": "OBJECT",
                "properties": {
                    "proteinas_g": {"type": "INTEGER"},
                    "carbohidratos_g": {"type": "INTEGER"},
                    "grasas_g": {"type": "INTEGER"}
                },
                "required": ["proteinas_g", "carbohidratos_g", "grasas_g"]
            },
            "tipo_plan": {
                "type": "STRING",
                "description": "'semanal' si el menú tiene días (Lunes a Domingo), o 'equivalencias_opciones' si son opciones (Menú 1, Menú 2, etc.)"
            },
            "secciones": {
                "type": "ARRAY",
                "description": "Lista exhaustiva con CADA UNO de los días (Lunes, Martes, Miércoles, Jueves, Viernes, Sábado, Domingo) o CADA opción de menú (Menú 1, Menú 2, Menú 3, etc.). DEBE contener TODOS los días sin omitir ninguno.",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "nombre": {"type": "STRING", "description": "Nombre de la sección (ej. 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo', 'Menú 1', 'Menú 2', 'Menú 3')"},
                        "tiempos_comida": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "tiempo": {"type": "STRING", "description": "Ej: 'Licuado', 'Desayuno', 'Colación 1', 'Comida', 'Colación 2', 'Cena', 'Bebida'"},
                                    "hora_sugerida": {"type": "STRING"},
                                    "emoji": {"type": "STRING", "description": "Emoji representativo (ej. 🍳, 🍏, 🥗, ☕, 🌙, 🥤)"},
                                    "platillo": {
                                        "type": "STRING",
                                        "description": "Nombre claro y apetitoso del platillo (ej. 'Sándwich de pechuga de pollo', 'Ensalada de coditos con atún', 'Huevos con jamón', 'Licuado verde con avena'). Si el texto trae el nombre, úsalo. Si solo trae el tiempo de comida y los ingredientes, genera el nombre según los ingredientes principales. PROHIBIDO poner nombres genéricos como 'Desayuno', 'Comida', 'Cena', 'Colación', 'Snack' o 'Bebida'."
                                    },
                                    "preparacion": {"type": "STRING"},
                                    "termino_busqueda_imagen": {"type": "STRING", "description": "Término en inglés de 2 a 4 palabras para buscar foto gastronómica en Unsplash (ej. 'chicken sandwich toast', 'tuna pasta salad cold', 'mexican scrambled eggs')."},
                                    "ingredientes": {
                                        "type": "ARRAY",
                                        "items": {
                                            "type": "OBJECT",
                                            "properties": {
                                                "nombre": {"type": "STRING"},
                                                "cantidad": {"type": "STRING"},
                                                "grupo": {"type": "STRING"},
                                                "reemplazos": {"type": "ARRAY", "items": {"type": "STRING"}}
                                            },
                                            "required": ["nombre", "cantidad"]
                                        }
                                    }
                                },
                                "required": ["tiempo", "platillo", "ingredientes"]
                            }
                        }
                    },
                    "required": ["nombre", "tiempos_comida"]
                }
            },
            "recomendaciones_generales": {"type": "ARRAY", "items": {"type": "STRING"}},
            "suplementos": {"type": "ARRAY", "items": {"type": "STRING"}}
        },
        "required": ["paciente_nombre", "tipo_plan", "secciones"]
    }

    prompt = f"""
    Eres un nutriólogo clínico experto de máxima precisión. Digitaliza el 100% del siguiente plan de alimentación:
    
    TEXTO DE REFERENCIA DEL DOCUMENTO (si se adjunta PDF visual, úsalo como fuente principal de columnas y celdas):
    \"\"\"
    {cleaned_text}
    \"\"\"
    
    REGLAS DE DIGITALIZACIÓN OBLIGATORIAS:
    1. EXTRACCIÓN TOTAL DE TODOS LOS DÍAS / OPCIONES:
       - Si el plan es semanal (LUNES a DOMINGO): DEBES incluir una sección para CADA UNO de los 7 días de la semana sin omitir ninguno.
       - Si el plan es por opciones (Menú 1, Menú 2, Menú 3, etc.): DEBES incluir TODAS y cada una de las opciones del documento sin mezclar columnas.
       - Si existe una fila combinada a lo ancho de toda la tabla (ej. una COLACIÓN compartida que aplica para todos los días o menús), inclúyela dentro de CADA sección/día/menú correspondiente.
    2. TIEMPOS DE COMIDA E INGREDIENTES COMPLETOS:
       - Para cada día u opción, extrae TODOS los tiempos de comida: Licuado/Batido, Desayuno, Colación 1/A.M., Comida, Colación 2/P.M., Cena y Bebidas.
       - NUNCA omitas colaciones, snacks, tés, aceites (ej. aceite en aerosol), condimentos (limón, cilantro, albahaca, salsa) ni postres/suplementos (gelatina, nueces, almendras, proteína en polvo).
       - Desglosa los ingredientes dentro de paréntesis o ensaladas compuestas (ej. "ensalada (lechuga, pepino, repollo morado)" o "Licuado Verde (pepino, espinacas, manzana, chía)") como ítems individuales claros en `ingredientes` con su cantidad aproximada.
    3. TÍTULOS DE PLATILLOS DESCRIPTIVOS ('platillo'):
       - PROHIBIDO usar palabras genéricas como 'Desayuno', 'Comida', 'Cena', 'Colación', 'Snack' o 'Bebida' como nombre del platillo.
       - Si el texto trae el nombre (ej. junto a MENÚ 1 o en la comida), úsalo.
       - Si solo trae la lista de ingredientes, genera el nombre culinario del platillo (ej: pan + pollo -> 'Sándwich de pechuga de pollo'; coditos + atún -> 'Ensalada de coditos con atún'; huevo + jamón -> 'Huevos revueltos con jamón'; manzana + nuez -> 'Manzana con nueces').
    4. RECOMENDACIONES Y SUPLEMENTOS:
       - Extrae todas las recomendaciones generales e indicaciones de suplementación que aparezcan al final del plan.
    5. FOTOGRAFÍA GASTRONÓMICA:
       - Para cada platillo incluye 'termino_busqueda_imagen' con 2 a 4 palabras clave en inglés.
    """

    try:
        parsed = _call_gemini_micro_task(
            prompt,
            menu_schema,
            gemini_key,
            task_name="UnifiedMenuParser",
            pdf_bytes=pdf_bytes,
            thinking_budget=0,
        )
    except Exception as multimodal_err:
        if pdf_bytes:
            print(f"[MenuParser AI] Multimodal PDF failed ({multimodal_err}), retrying with layout text-only...")
            parsed = _call_gemini_micro_task(
                prompt,
                menu_schema,
                gemini_key,
                task_name="UnifiedMenuParserTextFallback",
                pdf_bytes=None,
                thinking_budget=0,
            )
        else:
            raise
    if not parsed or not isinstance(parsed, dict):
        parsed = {}

    structured_sections = parsed.get("secciones", [])
    if not structured_sections:
        raise ValueError("No se pudieron extraer las secciones del menú nutricional.")

    # 3. Enriquecimiento Determinista en Python (SMAE crudo vs cocido, Títulos y Emojis)
    _enrich_raw_cooked_conversions(structured_sections)
    _sanitize_dish_titles(structured_sections)
    
    emoji_map = {
        "desayuno": "🍳",
        "colaci": "🍏",
        "snack": "🍏",
        "comida": "🥗",
        "almuerzo": "🥗",
        "cena": "🌙",
        "licuado": "🥤",
        "batido": "🥤",
        "bebida": "🍵",
        "infusion": "🍵",
        "infus": "🍵"
    }
    for sec in structured_sections:
        for meal in sec.get("tiempos_comida", []):
            if not meal.get("emoji"):
                t = (meal.get("tiempo") or "").lower()
                meal["emoji"] = next((v for k, v in emoji_map.items() if k in t), "🍽️")

    parser_version = "2.1"

    tipo_plan = parsed.get("tipo_plan") or ("semanal" if any(d in s.get("nombre", "").lower() for s in structured_sections for d in ["lunes", "martes", "miércoles", "miercoles", "jueves", "viernes", "sábado", "sabado", "domingo"]) else "equivalencias_opciones")

    # Compute expected sections to accurately flag partial extractions
    import re as _re
    cleaned_lower = _normalize_text_for_match(cleaned_text)
    received_count = len(structured_sections)
    expected_count = received_count
    if tipo_plan == "semanal":
        days_in_text = sum(1 for d in ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"] if d in cleaned_lower)
        if days_in_text >= 3:
            expected_count = max(received_count, days_in_text)
    else:
        menu_markers = set(_re.findall(r"\b(?:menu|opcion)\s*(\d+)\b", cleaned_lower))
        if menu_markers:
            expected_count = max(received_count, len(menu_markers))

    has_partial_error = received_count < expected_count
    recs = parsed.get("recomendaciones_generales") or parsed.get("recomendaciones") or []

    result = {
        "paciente_nombre": parsed.get("paciente_nombre") or "Paciente",
        "fecha_elaboracion": parsed.get("fecha_elaboracion") or "",
        "calorias_totales": parsed.get("calorias_totales") or 1800,
        "macronutrientes": parsed.get("macronutrientes") or {
            "proteinas_g": 120,
            "carbohidratos_g": 180,
            "grasas_g": 50
        },
        "tipo_plan": tipo_plan,
        "secciones": structured_sections,
        "recomendaciones": recs,
        "recomendaciones_generales": recs,
        "suplementos": parsed.get("suplementos") or [],
        "has_partial_error": has_partial_error,
        "expected_sections_count": expected_count,
        "received_sections_count": received_count,
        "parser_version": parser_version,
    }

    print(f"[MenuParser AI] Successfully structured {len(structured_sections)} days/sections in 1 unified call.")
    return result


MEXICAN_DISH_SEARCH_MAP = {
    "chilaquiles": "mexican green chilaquiles with chicken",
    "enfrijoladas": "mexican enfrijoladas black bean sauce",
    "enmoladas": "mexican chicken mole enmoladas",
    "entomatadas": "mexican entomatadas tomato sauce",
    "molletes": "mexican molletes refried beans cheese toast",
    "nopal": "mexican nopal cactus salad tostada",
    "nopales": "mexican cooked nopal cactus dish",
    "sincronizada": "mexican ham cheese quesadilla panela",
    "sincronizadas": "mexican ham cheese quesadilla panela",
    "quesadilla": "mexican cheese quesadilla panela",
    "quesadillas": "mexican cheese quesadillas panela",
    "fajitas": "chicken beef fajitas skillet mexican",
    "picadillo": "mexican ground beef picadillo vegetables",
    "ceviche": "mexican fish ceviche tostada",
    "salpicon": "shredded beef salad mexican salpicon",
    "salpicón": "shredded beef salad mexican salpicon",
    "tinga": "mexican chicken tinga tostadas",
    "licuado": "healthy smoothie bowl oat fruit",
    "batido": "healthy smoothie bowl oat fruit",
    "avena": "oatmeal bowl berries cinnamon",
    "huevo": "mexican scrambled eggs salsa",
    "huevos": "mexican scrambled eggs salsa",
    "caldo": "chicken soup mexican caldo de pollo",
    "sopa": "vegetable chicken soup mexican",
    "pozole": "mexican pozole soup",
    "tacos": "mexican tacos guisado",
    "tostada": "mexican tostada avocado salsa",
    "tostadas": "mexican tostada avocado salsa",
    "panela": "panela cheese salad mexican",
    "atun": "tuna salad avocado bowl",
    "atún": "tuna salad avocado bowl",
    "pechuga": "grilled chicken breast salad",
    "bistec": "mexican steak fajitas skillet",
    "alambre": "mexican steak alambre skillet bell pepper",
}


def normalize_mexican_query(dish_name: str, search_term: str) -> str:
    """
    Normaliza y enriquece la consulta de búsqueda para asegurar que represente
    de forma hiper-precisa la gastronomía mexicana o clínica.
    """
    combined = f"{dish_name or ''} {search_term or ''}".lower()
    
    # 1. Buscar coincidencias en el diccionario gastronómico mexicano
    for key, mapped_query in MEXICAN_DISH_SEARCH_MAP.items():
        if key in combined:
            return mapped_query

    # 2. Si ya viene un término formateado en inglés por la IA, asegurar contexto si es platillo mexicano
    raw_term = (search_term or dish_name or "healthy food").lower()
    mexican_keywords = ["taco", "tostada", "nopal", "salsa", "chile", "frijol", "panela", "tortilla", "tamal", "guacamole"]
    if any(kw in combined for kw in mexican_keywords) and "mexican" not in raw_term:
        return f"mexican {raw_term}"
        
    return raw_term


def get_fallback_image(query: str) -> str:
    """
    Devuelve una imagen de comida saludable y mexicana de alta calidad en HD desde Unsplash
    cuando no hay API Keys configuradas o falla la red.
    """
    query_lower = (query or "").lower()
    
    # 1. Licuados / Batidos / Smoothies
    if any(kw in query_lower for kw in ["smoothie", "licuado", "batido", "juice", "jugo", "bebida"]):
        return "https://images.unsplash.com/photo-1553530666-ba11a7da3888?q=80&w=800&auto=format&fit=crop"
    
    # 2. Desayunos Mexicanos / Huevos / Avena / Molletes / Toast
    if any(kw in query_lower for kw in ["egg", "huevo", "chilaquiles", "mollete", "toast", "avocado", "aguacate", "desayuno", "breakfast", "pan", "avena", "oatmeal", "hotcake"]):
        return "https://images.unsplash.com/photo-1525351484163-7529414344d8?q=80&w=800&auto=format&fit=crop"
    
    # 3. Ensaladas / Bowls / Nopales / Ceviche / Panela
    if any(kw in query_lower for kw in ["salad", "ensalada", "nopal", "bowl", "ceviche", "panela", "verdura", "vegetal"]):
        return "https://images.unsplash.com/photo-1540420773420-3366772f4999?q=80&w=800&auto=format&fit=crop"
        
    # 4. Yogurt / Snacks / Fruta / Colaciones
    if any(kw in query_lower for kw in ["yogurt", "yogur", "fruit", "fruta", "snack", "colacion", "colación", "berries", "fresa", "manzana"]):
        return "https://images.unsplash.com/photo-1488477181946-6428a0291777?q=80&w=800&auto=format&fit=crop"
        
    # 5. Carnes / Pollo / Tacos / Fajitas / Picadillo / Tinga / Comida fuerte
    if any(kw in query_lower for kw in ["chicken", "pollo", "beef", "carne", "fish", "pescado", "tacos", "fajitas", "picadillo", "tinga", "tostadas", "comida", "lunch", "dinner"]):
        return "https://images.unsplash.com/photo-1565299585323-38d6b0865b47?q=80&w=800&auto=format&fit=crop"
        
    # Default fotografía culinaria general
    return "https://images.unsplash.com/photo-1490645935967-10de6ba17061?q=80&w=800&auto=format&fit=crop"


def fetch_unsplash_image(query: str, access_key: str) -> Optional[str]:
    """Consulta la API oficial de Unsplash buscando fotografías gastronómicas landscape."""
    import urllib.parse
    import requests

    if not access_key or not query:
        return None

    try:
        safe_query = urllib.parse.quote(f"{query} food")
        url = f"https://api.unsplash.com/search/photos?query={safe_query}&per_page=3&orientation=landscape"
        headers = {"Authorization": f"Client-ID {access_key}"}
        
        resp = requests.get(url, headers=headers, timeout=4)
        if resp.status_code == 200:
            data = resp.json()
            results = data.get("results", [])
            if results:
                urls = results[0].get("urls", {})
                return urls.get("regular") or urls.get("small")
    except Exception as e:
        print(f"[MenuParser AI] Error consultando Unsplash API para '{query}': {e}")
        
    return None


def fetch_pexels_image(query: str, pexels_key: str) -> Optional[str]:
    """Consulta la API de Pexels buscando imágenes fotográficas landscape de alimentos."""
    import urllib.parse
    import requests

    if not pexels_key or not query:
        return None

    try:
        safe_query = urllib.parse.quote(query)
        url = f"https://api.pexels.com/v1/search?query={safe_query}&per_page=3&orientation=landscape"
        headers = {"Authorization": pexels_key}
        
        resp = requests.get(url, headers=headers, timeout=4)
        if resp.status_code == 200:
            data = resp.json()
            photos = data.get("photos", [])
            if photos:
                srcs = photos[0].get("src", {})
                return srcs.get("landscape") or srcs.get("large")
    except Exception as e:
        print(f"[MenuParser AI] Error consultando Pexels API para '{query}': {e}")

    return None


_DISH_IMAGE_CACHE: Dict[str, str] = {}


def fetch_dish_image_url(dish_name: str, search_term: str = "", unsplash_key: str = "", pexels_key: str = "") -> str:
    """
    Motor Híbrido de Imágenes (Unsplash + Pexels + Fallback Mexicano):
    Obtiene la fotografía culinaria más precisa y estética del platillo con caché en memoria.
    """
    final_query = normalize_mexican_query(dish_name, search_term)
    if final_query in _DISH_IMAGE_CACHE:
        return _DISH_IMAGE_CACHE[final_query]
    
    img_url = ""
    # 1. Intentar Unsplash API (máxima calidad en fotografía gastronómica)
    if unsplash_key:
        img_url = fetch_unsplash_image(final_query, unsplash_key)

    # 2. Intentar Pexels API (segundo nivel de respaldo)
    if not img_url and pexels_key:
        img_url = fetch_pexels_image(final_query, pexels_key)

    # 3. Fallback categorizado HD si no hay claves o falla la conexión
    if not img_url:
        img_url = get_fallback_image(final_query)

    if len(_DISH_IMAGE_CACHE) > 500:
        _DISH_IMAGE_CACHE.clear()
    _DISH_IMAGE_CACHE[final_query] = img_url
    return img_url


def detect_target_menu_format(menu_format: str = "auto", previous_menu_summary: str = "") -> str:
    """Detecta si el formato objetivo debe ser 'equivalencias' u 'semanal'."""
    if menu_format in ("equivalencias", "semanal"):
        return menu_format

    summary_lower = (previous_menu_summary or "").lower()
    dias = ["lunes", "martes", "miercoles", "miércoles", "jueves", "viernes", "sabado", "sábado", "domingo", "semanal", "semana"]
    if sum(1 for d in dias if d in summary_lower) >= 2 or "semanal" in summary_lower:
        return "semanal"

    return "equivalencias"


_DISHES_CATALOG_CACHE = None

def get_nutrilev_dishes_catalog() -> list:
    """
    Carga y cachea en memoria el catálogo oficial de platillos y recetas clínicas de Nutrilev.
    """
    global _DISHES_CATALOG_CACHE
    if _DISHES_CATALOG_CACHE is not None:
        return _DISHES_CATALOG_CACHE
    try:
        catalog_path = os.path.join(os.path.dirname(__file__), "..", "data", "dishes_catalog.json")
        if os.path.exists(catalog_path):
            with open(catalog_path, "r", encoding="utf-8") as f:
                _DISHES_CATALOG_CACHE = json.load(f)
                return _DISHES_CATALOG_CACHE
    except Exception as e:
        print(f"[MenuCopilot] Advertencia al cargar catálogo de platillos: {e}")
    return []


def generate_menu_copilot_suggestion(
    patient_context: dict,
    prev_progress: Optional[dict] = None,
    latest_progress: Optional[dict] = None,
    previous_menu_summary: Optional[str] = "",
    target_calories: int = 1800,
    extra_notes: str = "",
    menu_format: str = "auto",
    num_options: int = 3,
    gemini_key: str = ""
) -> dict:
    """
    Copiloto Clínico IA: Genera sugerencias estructuradas de menús, macros y equivalencias
    basadas en el catálogo oficial de 203 platillos de Nutrilev, notas clínicas del paciente,
    delta de avance corporal, historial clínico, patologías y menú anterior.
    Soporta formato 'equivalencias' (3 o 5 opciones intercambiables) o 'semanal' (7 días Lunes a Domingo).
    """
    import json
    import time
    from google import genai
    from google.genai import types

    if not gemini_key:
        raise ValueError("GEMINI_API_KEY no está configurada")

    client = genai.Client(
        api_key=gemini_key,
        http_options=types.HttpOptions(timeout=35000),
    )
    resolved_format = detect_target_menu_format(menu_format, previous_menu_summary or "")
    num_menus = 5 if int(num_options) == 5 else 3

    # 1. Formatear delta de progreso corporal
    delta_lines = []
    if prev_progress and latest_progress:
        prev_date = prev_progress.get("created_at", prev_progress.get("date", "Consulta Anterior"))
        curr_date = latest_progress.get("created_at", latest_progress.get("date", "Consulta Actual"))
        
        delta_lines.append(f"• Consulta previa ({prev_date}): Peso {prev_progress.get('weight', prev_progress.get('peso', 'N/A'))} kg, %Grasa {prev_progress.get('body_fat', prev_progress.get('pct_grasa', 'N/A'))}%, M. Muscular {prev_progress.get('muscle_mass', 'N/A')} kg, Grasa Visceral {prev_progress.get('visceral_fat', prev_progress.get('grasa_visceral', 'N/A'))}")
        delta_lines.append(f"• Consulta actual ({curr_date}): Peso {latest_progress.get('weight', latest_progress.get('peso', 'N/A'))} kg, %Grasa {latest_progress.get('body_fat', latest_progress.get('pct_grasa', 'N/A'))}%, M. Muscular {latest_progress.get('muscle_mass', 'N/A')} kg, Grasa Visceral {latest_progress.get('visceral_fat', latest_progress.get('grasa_visceral', 'N/A'))}")
    elif latest_progress:
        curr_date = latest_progress.get("created_at", latest_progress.get("date", "Reciente"))
        delta_lines.append(f"• Último registro ({curr_date}): Peso {latest_progress.get('weight', latest_progress.get('peso', 'N/A'))} kg, %Grasa {latest_progress.get('body_fat', latest_progress.get('pct_grasa', 'N/A'))}%, M. Muscular {latest_progress.get('muscle_mass', 'N/A')} kg")
    else:
        delta_lines.append("• Sin registros de bioimpedancia previos registrados.")

    progreso_context = "\n".join(delta_lines)

    # 2. Extraer y formatear Notas Clínicas y de Evolución del Paciente
    clinical_notes_parts = []
    if patient_context.get("notas"):
        clinical_notes_parts.append(f"• Notas generales del expediente: {patient_context.get('notas')}")
    if patient_context.get("motivos_consulta"):
        clinical_notes_parts.append(f"• Motivo de consulta / Metas del paciente: {patient_context.get('motivos_consulta')}")
    if patient_context.get("antecedentes_patologicos"):
        clinical_notes_parts.append(f"• Antecedentes patológicos / Cirugías: {patient_context.get('antecedentes_patologicos')}")
    if patient_context.get("medicamentos"):
        clinical_notes_parts.append(f"• Medicamentos actuales: {patient_context.get('medicamentos')}")
    if patient_context.get("dieta_especial"):
        clinical_notes_parts.append(f"• Dieta especial previa / requerimientos: {patient_context.get('dieta_especial')}")
    if patient_context.get("cambios_peso_detalle"):
        clinical_notes_parts.append(f"• Historial de peso / variaciones: {patient_context.get('cambios_peso_detalle')}")
    if patient_context.get("meta_objetivo"):
        clinical_notes_parts.append(f"• Meta u objetivo prioritario: {patient_context.get('meta_objetivo')}")
    if latest_progress and latest_progress.get("notes"):
        curr_date = latest_progress.get("created_at", latest_progress.get("date", "Última cita"))
        clinical_notes_parts.append(f"• Nota clínica de la última consulta ({curr_date}): {latest_progress.get('notes')}")
    if prev_progress and prev_progress.get("notes"):
        prev_date = prev_progress.get("created_at", prev_progress.get("date", "Cita anterior"))
        clinical_notes_parts.append(f"• Nota clínica de la consulta previa ({prev_date}): {prev_progress.get('notes')}")

    clinical_notes_context = "\n".join(clinical_notes_parts) if clinical_notes_parts else "• Sin notas clínicas específicas registradas."

    # 3. Cargar el Catálogo Oficial de Platillos Nutrilev
    dishes_catalog = get_nutrilev_dishes_catalog()
    catalog_lines = []
    for d in dishes_catalog:
        name = d.get("platillo", "")
        desc = d.get("ingredientes_detalle") or d.get("descripcion_ingredientes") or ""
        if desc and len(desc) > 120:
            desc = desc[:120] + "..."
        if name:
            catalog_lines.append(f"• [{name}]: {desc}")
    catalog_text = "\n".join(catalog_lines) if catalog_lines else "• Catálogo estándar SMAE disponible."

    # 4. Schema de respuesta JSON según formato
    meal_item_schema = {
        "type": "OBJECT",
        "properties": {
            "platillo": {"type": "STRING"},
            "ingredientes": {
                "type": "ARRAY",
                "description": "Lista de ingredientes especificando obligatoriamente su medida en tazas/piezas/cucharadas y su peso exacto en gramos (ej. '1/2 taza de avena (40g)', '120g de pechuga de pollo', '1 taza de espinaca baby (30g)').",
                "items": {"type": "STRING"}
            },
            "preparacion_rapida": {"type": "STRING"}
        },
        "required": ["platillo", "ingredientes"]
    }

    if resolved_format == "semanal":
        content_properties = {
            "format_type": {"type": "STRING", "enum": ["semanal"]},
            "clinical_analysis": {
                "type": "OBJECT",
                "properties": {
                    "delta_summary": {"type": "STRING"},
                    "clinical_rationale": {"type": "STRING"},
                    "macro_distribution": {
                        "type": "OBJECT",
                        "properties": {
                            "calories": {"type": "INTEGER"},
                            "protein_g": {"type": "INTEGER"},
                            "protein_pct": {"type": "INTEGER"},
                            "carbs_g": {"type": "INTEGER"},
                            "carbs_pct": {"type": "INTEGER"},
                            "fat_g": {"type": "INTEGER"},
                            "fat_pct": {"type": "INTEGER"}
                        },
                        "required": ["calories", "protein_g", "protein_pct", "carbs_g", "carbs_pct", "fat_g", "fat_pct"]
                    }
                },
                "required": ["delta_summary", "clinical_rationale", "macro_distribution"]
            },
            "days": {
                "type": "ARRAY",
                "description": "Menús para los 7 días de la semana (Lunes a Domingo).",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "id": {"type": "INTEGER"},
                        "day_name": {"type": "STRING", "description": "Nombre del día (ej. Lunes, Martes)"},
                        "desayuno": meal_item_schema,
                        "colacion_matutina": meal_item_schema,
                        "comida": meal_item_schema,
                        "colacion_vespertina": meal_item_schema,
                        "cena": meal_item_schema
                    },
                    "required": ["id", "day_name", "desayuno", "colacion_matutina", "comida", "colacion_vespertina", "cena"]
                }
            },
            "formatted_clipboard_text": {
                "type": "STRING",
                "description": "Texto limpio, estructurado y elegante con separadores, listo para copiar y pegar directamente en Word/PDF."
            }
        }
        required_root = ["format_type", "clinical_analysis", "days", "formatted_clipboard_text"]
    else:
        eq_item_schema = {
            "type": "OBJECT",
            "properties": {
                "porciones": {"type": "STRING", "description": "Número de equivalentes/porciones SMAE (ej. '2', '1', '0.5')"},
                "grupo": {"type": "STRING", "enum": ["Cereales", "POA", "Grasas", "Frutas", "Verduras"], "description": "Grupo de alimentos SMAE"},
                "descripcion": {"type": "STRING", "description": "Alimento e ingrediente específico con medida en tazas/piezas y gramos (ej. '2 pzas de tostadas de maíz (30g)')"}
            },
            "required": ["porciones", "grupo", "descripcion"]
        }

        meal_eq_schema = {
            "type": "OBJECT",
            "properties": {
                "nombre_platillo": {"type": "STRING", "description": "Nombre o título breve del platillo o colación (ej. TOSTADAS CON COTTAGE)"},
                "equivalencias": {
                    "type": "ARRAY",
                    "description": "Desglose obligatorio de ingredientes por grupos SMAE (Cereales, POA, Grasas, Frutas, Verduras).",
                    "items": eq_item_schema
                }
            },
            "required": ["nombre_platillo", "equivalencias"]
        }

        content_properties = {
            "format_type": {"type": "STRING", "enum": ["equivalencias"]},
            "clinical_analysis": {
                "type": "OBJECT",
                "properties": {
                    "delta_summary": {"type": "STRING"},
                    "clinical_rationale": {"type": "STRING"},
                    "macro_distribution": {
                        "type": "OBJECT",
                        "properties": {
                            "calories": {"type": "INTEGER"},
                            "protein_g": {"type": "INTEGER"},
                            "protein_pct": {"type": "INTEGER"},
                            "carbs_g": {"type": "INTEGER"},
                            "carbs_pct": {"type": "INTEGER"},
                            "fat_g": {"type": "INTEGER"},
                            "fat_pct": {"type": "INTEGER"}
                        },
                        "required": ["calories", "protein_g", "protein_pct", "carbs_g", "carbs_pct", "fat_g", "fat_pct"]
                    }
                },
                "required": ["delta_summary", "clinical_rationale", "macro_distribution"]
            },
            "menus": {
                "type": "ARRAY",
                "description": f"{num_menus} propuestas completas de menú (MENÚ 1 a MENÚ {num_menus}) en formato oficial SMAE Nutrilev.",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "id": {"type": "INTEGER"},
                        "title": {"type": "STRING", "description": "Título en mayúsculas del menú (ej. MENÚ 1 TOSTADAS DE POLLO)"},
                        "desayuno": meal_eq_schema,
                        "colacion_matutina": meal_eq_schema,
                        "comida": meal_eq_schema,
                        "colacion_vespertina": meal_eq_schema,
                        "cena": meal_eq_schema
                    },
                    "required": ["id", "title", "desayuno", "colacion_matutina", "comida", "colacion_vespertina", "cena"]
                }
            },
            "formatted_clipboard_text": {
                "type": "STRING",
                "description": "Texto limpio, estructurado y elegante con separadores, listo para copiar y pegar directamente en Word/PDF."
            }
        }
        required_root = ["format_type", "clinical_analysis", "menus", "formatted_clipboard_text"]

    copilot_schema = {
        "type": "OBJECT",
        "properties": content_properties,
        "required": required_root
    }

    from services.smae_calculator import calculate_smae_dietosintetico, build_smae_instruction_prompt

    smae_diet_data = calculate_smae_dietosintetico(target_calories)
    smae_prompt_instruction = build_smae_instruction_prompt(smae_diet_data) if resolved_format == "equivalencias" else ""

    from datetime import datetime
    WEEKDAYS_ES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
    today_idx = datetime.now().weekday()
    start_idx = (today_idx + 1) % 7
    ordered_days = [WEEKDAYS_ES[(start_idx + i) % 7] for i in range(7)]
    ordered_days_str = ", ".join([f"'{d}'" for d in ordered_days])

    format_instruction = (
        f"ESTRUCTURA OBJETIVO OBLIGATORIA: Generar un plan en formato 'SEMANAL'. El plan DEBE comenzar a partir de mañana ({ordered_days[0]}). Debes incluir EXACTAMENTE 7 días consecutivos en el arreglo 'days' con 'day_name' en este orden secuencial estricto iniciando mañana: {ordered_days_str} con platillos distintos y variados para cada día."
        if resolved_format == "semanal"
        else f"ESTRUCTURA OBJETIVO OBLIGATORIA: Generar un plan en formato 'EQUIVALENCIAS'. Debes incluir EXACTAMENTE {num_menus} opciones en el arreglo 'menus' (MENÚ 1 a MENÚ {num_menus}). Para Desayuno, Colación Matutina, Comida, Colación Vespertina y Cena en cada menú, debes desglosar en 'equivalencias' los grupos SMAE ('Cereales', 'POA', 'Grasas', 'Frutas', 'Verduras') con sus porciones 'porciones' (Eq) e ingredientes 'descripcion' con tazas/piezas y gramos.\n\n{smae_prompt_instruction}"
    )

    system_prompt = (
        "Eres NutriArchitect Copilot, un asistente clínico de élite especializado en nutrición de precisión (Sistema Mexicano de Alimentos Equivalentes - SMAE). "
        "Tu objetivo es asistir al nutriólogo generando propuestas de menús clínicas fundamentadas, variadas y listas para su revisión y copiado rápido.\n\n"
        "REGLAS INQUEBRANTABLES:\n"
        "1. CATÁLOGO OFICIAL DE PLATILLOS NUTRILIV (PRIORITARIO): Basa preferentemente los desayunos, comidas, cenas y colaciones en el 'CATÁLOGO OFICIAL DE PLATILLOS NUTRILIV' provisto más abajo. Utiliza los nombres de platillos y combinaciones de ingredientes de la clínica, adaptando las cantidades/porciones a las calorías objetivo del paciente.\n"
        "2. FORMATO EQUIVALENCIAS NUTRILIV SMAE: Cuando el formato sea 'EQUIVALENCIAS', clasifica estrictamente cada ingrediente de Desayuno, Comida y Cena en su grupo de alimento SMAE ('Cereales', 'POA', 'Grasas', 'Frutas', 'Verduras'). Especifica el número de equivalentes/porciones en 'porciones' (ej. '2', '1', '0.5') y la descripción detallada con medida en tazas/piezas Y gramos en 'descripcion'. Ejemplos obligatorios:\n"
        "   - Grupo: 'Cereales', porciones: '2', descripcion: '2 pzas de tostadas de maíz horneadas (30g)'\n"
        "   - Grupo: 'POA', porciones: '2', descripcion: '120g de pechuga de pollo a la plancha'\n"
        "   - Grupo: 'Grasas', porciones: '1', descripcion: '1/2 pza de aguacate (60g)'\n"
        "   - Grupo: 'Frutas', porciones: '1', descripcion: '1 taza de fresas rebanadas (150g)'\n"
        "   - Grupo: 'Verduras', porciones: '1', descripcion: '1 taza de pepino picado (120g)'\n"
        "3. NOTAS CLÍNICAS Y EVOLUCIÓN: Lee con extrema atención las notas del expediente y las notas de las consultas de seguimiento. Si las notas indican síntomas (ej. reflujo, estreñimiento, horarios complicados, pesadez nocturna, antojos de dulce o salado, etc.), adapta los alimentos para abordar directamente esas observaciones.\n"
        "4. EXCLUSIÓN ABSOLUTA: Jamás incluyas ingredientes reportados en 'alergias_alimentarias' ni en 'alimentos_no_agradan'.\n"
        "5. PREFERENCIAS: Incluye con frecuencia los alimentos en 'alimentos_preferidos'.\n"
        "6. PATOLOGÍAS: Adapta la selección a sus patologías (ej. hipotiroidismo, diabetes, hipertensión, SOP, colon irritable, etc.).\n"
        "7. ANTI-MONOTONÍA: Si se provee información del menú anterior, ofrece platillos frescos y variados sin repetir idénticamente la misma semana.\n"
        f"8. {format_instruction}\n"
        "9. TEXTO PARA PORTAPAPELES: 'formatted_clipboard_text' debe ser estéticamente impecable, organizado por filas de grupos SMAE y columnas de Menú 1, 2 y 3."
    )

    user_prompt = f"""
DATOS DEL PACIENTE:
• Nombre: {patient_context.get('nombre', 'Paciente')}
• Edad: {patient_context.get('edad', 'N/A')} años | Sexo: {patient_context.get('sexo', 'N/A')} | Estatura: {patient_context.get('estatura', 'N/A')} cm
• Ocupación / Estilo de vida: {patient_context.get('ocupacion', 'N/A')}
• Patologías / Diagnóstico: {patient_context.get('enfermedades', 'Ninguna reportada')}
• Alergias e intolerancias: {patient_context.get('alergias_alimentarias', 'Ninguna reportada')}
• Alimentos favoritos (Gusta): {patient_context.get('alimentos_preferidos', 'No especificado')}
• Alimentos que evita (No le gustan): {patient_context.get('alimentos_no_agradan', 'No especificado')}
• Número de comidas al día: {patient_context.get('comidas_dia', 5)}

NOTAS CLÍNICAS Y OBSERVACIONES DEL PACIENTE:
{clinical_notes_context}

EVOLUCIÓN CLÍNICA Y ANTROPOMETRÍA:
{progreso_context}

OBJETIVO CALÓRICO Y FORMATO:
• Formato solicitado: {resolved_format.upper()}
• Calorías objetivo: {target_calories} kcal
• Notas adicionales de la sesión: {extra_notes or 'Diseñar menú balanceado, variado y con preparaciones sencillas.'}
• Referencia de menú anterior: {previous_menu_summary or 'No especificado.'}

{smae_prompt_instruction}

CATÁLOGO OFICIAL DE PLATILLOS NUTRILIV (Selecciona y combina preferentemente de esta lista de recetas oficiales):
{catalog_text}

Genera la sugerencia clínica en formato JSON cumpliendo con el schema requerido.
"""

    models_to_try = ["gemini-2.5-flash", "gemini-3.1-flash-lite"]
    last_error = None

    for idx, model in enumerate(models_to_try):
        try:
            print(f"[MenuCopilot] Llamando a Gemini con modelo: {model} (formato: {resolved_format}, platillos catálogo: {len(dishes_catalog)})")
            response = client.models.generate_content(
                model=model,
                contents=[{"role": "user", "parts": [{"text": system_prompt + "\n\n" + user_prompt}]}],
                config=types.GenerateContentConfig(
                    temperature=0.2,
                    response_mime_type="application/json",
                    response_schema=copilot_schema
                )
            )
            raw_text = response.text.strip()
            parsed = json.loads(raw_text)
            parsed["format_type"] = resolved_format
            
            # Sanitizar y normalizar respuesta post-IA
            parsed = sanitize_copilot_response(parsed)
            return parsed
        except Exception as e:
            last_error = e
            delay = extract_retry_delay(e)
            print(f"[MenuCopilot] Error con modelo {model}: {e}")
            has_next_model = idx < len(models_to_try) - 1
            if has_next_model and 0 < delay <= 10.0:
                print(f"[MenuCopilot] Esperando {delay}s antes de probar fallback...")
                time.sleep(delay)
            else:
                print(f"[MenuCopilot] Descartando {model} inmediatamente...")

    raise RuntimeError(f"No fue posible generar la sugerencia con IA: {last_error}")