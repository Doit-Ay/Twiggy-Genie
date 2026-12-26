from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT_DIR = Path(__file__).resolve().parent.parent
DATASET_DIR = Path(
    os.environ.get(
        "TWIGGY_DATASET_DIR",
        str(ROOT_DIR / "dataset" / "twiggy_genie_v1"),
    )
)
DB_PATH = Path(os.environ.get("TWIGGY_DB_PATH", str(ROOT_DIR / "twiggy_genie.db")))
STATIC_DIR = ROOT_DIR / "static"

HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
PUBLIC_BASE_URL = os.environ.get("PUBLIC_BASE_URL", f"http://localhost:{PORT}").rstrip("/")

# Load optional .env file without external dependencies
def load_dotenv(path: Path | None = None) -> None:
    env_file = path or (ROOT_DIR / ".env")
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


load_dotenv()

# Pricing & safety constants
HIGH_VALUE_THRESHOLD = 2000.0
FREE_DELIVERY_MIN = 249.0
BASE_DELIVERY_FEE = 25.0
GST_RATE = 0.05
CONFIRMATION_TTL_SECONDS = 600  # 10 minutes
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
AVG_KM_PER_MIN_FACTOR = 3.8  # ~15.8 km/h urban traffic
MIN_TRAVEL_MINUTES = 6

# Order lifecycle stages & simulator cadence (seconds)
ORDER_STATES = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
]
CANCELLABLE_STATES = {"PLACED", "ACCEPTED"}
SIMULATOR_STAGE_SECONDS = {
    "PLACED": int(os.environ.get("SIM_PLACED_SEC", "10")),
    "ACCEPTED": int(os.environ.get("SIM_ACCEPTED_SEC", "18")),
    "PREPARING": int(os.environ.get("SIM_PREPARING_SEC", "24")),
    "OUT_FOR_DELIVERY": int(os.environ.get("SIM_OUT_FOR_DELIVERY_SEC", "24")),
}

# Supported cities with centroid coordinates and default addresses
CITY_DEFAULTS: Dict[str, Dict[str, Any]] = {
    "Bengaluru": {
        "lat": 12.96801,
        "lng": 77.58710,
        "address": "12th Main, Indiranagar, Bengaluru 560038",
        "weather": {"condition": "Light Drizzle", "temp_c": 23, "cue": "warm spiced bowls"},
    },
    "Mumbai": {
        "lat": 19.05897,
        "lng": 72.87822,
        "address": "Pali Hill Road, Bandra West, Mumbai 400050",
        "weather": {"condition": "Coastal Breeze", "temp_c": 28, "cue": "fresh coastal or light Jain plates"},
    },
    "Delhi": {
        "lat": 28.62248,
        "lng": 77.21457,
        "address": "Middle Circle, Connaught Place, New Delhi 110001",
        "weather": {"condition": "Crisp Evening", "temp_c": 19, "cue": "rich curries and tandoor"},
    },
    "Hyderabad": {
        "lat": 17.38923,
        "lng": 78.48036,
        "address": "Road No. 12, Banjara Hills, Hyderabad 500034",
        "weather": {"condition": "Warm Dusk", "temp_c": 27, "cue": "fragrant biryani and cool sides"},
    },
    "Pune": {
        "lat": 18.51159,
        "lng": 73.87447,
        "address": "Lane 6, Koregaon Park, Pune 411001",
        "weather": {"condition": "Pleasant Overcast", "temp_c": 24, "cue": "comfort street food"},
    },
    "Chennai": {
        "lat": 13.06893,
        "lng": 80.27467,
        "address": "Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006",
        "weather": {"condition": "Warm Coastal", "temp_c": 29, "cue": "light South Indian fare"},
    },
}

ALL_CITIES: List[str] = list(CITY_DEFAULTS.keys())
ALL_DIETS = {"veg", "jain", "eggetarian", "nonveg"}
ALL_ALLERGENS = {"dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"}

# Diet and allergen normalization maps
DIET_ALIASES = {
    "veg": "veg",
    "vegetarian": "veg",
    "pure_veg": "veg",
    "pure veg": "veg",
    "shakahari": "veg",
    "jain": "jain",
    "jain_friendly": "jain",
    "no_onion_garlic": "jain",
    "egg": "eggetarian",
    "eggetarian": "eggetarian",
    "ovo_veg": "eggetarian",
    "nonveg": "nonveg",
    "non-veg": "nonveg",
    "non_veg": "nonveg",
    "non vegetarian": "nonveg",
    "non-vegetarian": "nonveg",
    "meat": "nonveg",
    "any": "nonveg",
}

ALLERGEN_ALIASES = {
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "moongfali": "peanut",
    "mungfali": "peanut",
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "paneer": "dairy",
    "ghee": "dairy",
    "butter": "dairy",
    "cheese": "dairy",
    "curd": "dairy",
    "cream": "dairy",
    "doodh": "dairy",
    "gluten": "gluten",
    "wheat": "gluten",
    "maida": "gluten",
    "roti": "gluten",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "soybeans": "soy",
    "tree_nut": "tree_nut",
    "tree_nuts": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "nuts": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "walnut": "tree_nut",
    "walnuts": "tree_nut",
    "pistachio": "tree_nut",
    "badam": "tree_nut",
    "kaju": "tree_nut",
    "egg": "egg",
    "eggs": "egg",
    "anda": "egg",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
    "seafood_shellfish": "shellfish",
    "jhinga": "shellfish",
}


def normalize_city(city: str | None) -> str:
    if not city:
        return "Bengaluru"
    cleaned = city.strip().lower()
    aliases = {
        "bangalore": "Bengaluru",
        "blr": "Bengaluru",
        "bengaluru": "Bengaluru",
        "bombay": "Mumbai",
        "bom": "Mumbai",
        "mumbai": "Mumbai",
        "new delhi": "Delhi",
        "ncr": "Delhi",
        "delhi": "Delhi",
        "hyd": "Hyderabad",
        "hyderabad": "Hyderabad",
        "pune": "Pune",
        "madras": "Chennai",
        "chennai": "Chennai",
    }
    if cleaned in aliases:
        return aliases[cleaned]
    for c in ALL_CITIES:
        if c.lower() == cleaned:
            return c
    return city.strip().title()


def normalize_diet(diet: str | None) -> str:
    if not diet:
        return "veg"
    key = diet.strip().lower()
    return DIET_ALIASES.get(key, "veg")


def normalize_allergens(allergens: Any) -> List[str]:
    if not allergens:
        return []
    if isinstance(allergens, str):
        items = [x.strip() for x in allergens.replace(";", ",").split(",") if x.strip()]
    elif isinstance(allergens, (list, tuple, set)):
        items = [str(x).strip() for x in allergens if str(x).strip()]
    else:
        return []
    result: List[str] = []
    for item in items:
        norm = ALLERGEN_ALIASES.get(item.lower(), item.lower().replace(" ", "_"))
        if norm and norm not in result:
            result.append(norm)
    return sorted(result)


def get_ist_now() -> datetime:
    return datetime.now(timezone(timedelta(hours=5, minutes=30)))


def get_contextual_suggestion(city: str) -> Dict[str, Any]:
    norm_city = normalize_city(city)
    city_info = CITY_DEFAULTS.get(norm_city, CITY_DEFAULTS["Bengaluru"])
    weather = city_info["weather"]
    hour = get_ist_now().hour
    if 6 <= hour < 11:
        period = "Breakfast"
        prompt = "Light breakfast under 250 within 25 minutes"
    elif 11 <= hour < 16:
        period = "Lunch"
        prompt = "Quick lunch under 300 arriving in 30 minutes"
    elif 16 <= hour < 19:
        period = "Evening"
        prompt = "Something crisp and spicy under 250"
    elif 19 <= hour < 23:
        period = "Dinner"
        prompt = "Comfort dinner under 350 with rating above 4"
    else:
        period = "Late Night"
        prompt = "Late night bite under 350"
    return {
        "city": norm_city,
        "period": period,
        "weather": weather["condition"],
        "temp_c": weather["temp_c"],
        "summary": f"{weather['condition']}, {weather['temp_c']}C in {norm_city}. {period} picks lean toward {weather['cue']}.",
        "suggested_prompt": prompt,
    }


def calculate_bill(subtotal: float) -> Dict[str, float]:
    subtotal = round(float(subtotal), 2)
    if subtotal <= 0:
        return {"subtotal": 0.0, "delivery_fee": 0.0, "taxes": 0.0, "total": 0.0}
    delivery_fee = 0.0 if subtotal >= FREE_DELIVERY_MIN else BASE_DELIVERY_FEE
    taxes = round(subtotal * GST_RATE, 2)
    total = round(subtotal + delivery_fee + taxes, 2)
    return {
        "subtotal": subtotal,
        "delivery_fee": delivery_fee,
        "taxes": taxes,
        "total": total,
    }
