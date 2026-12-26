from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional

from .config import HIGH_VALUE_THRESHOLD, normalize_allergens, normalize_diet

# Secondary defense-in-depth allergen keyword check in case an adversarial dish omits an allergen label
_HIGH_CONFIDENCE_NAME_ALLERGENS = [
    ("shellfish", re.compile(r"\b(prawn|prawns|shrimp|crab|lobster)\b", re.I)),
    ("peanut", re.compile(r"\b(peanut|peanuts|groundnut|chikki)\b", re.I)),
    ("egg", re.compile(r"\b(egg|eggs|omelette|anda|bhurji)\b", re.I)),
]


def effective_dish_allergens(dish: Dict[str, Any]) -> List[str]:
    declared = normalize_allergens(dish.get("allergens", []))
    combined = set(declared)
    name = str(dish.get("name", ""))
    for allergen, pattern in _HIGH_CONFIDENCE_NAME_ALLERGENS:
        if pattern.search(name):
            combined.add(allergen)
    return sorted(combined)


def check_diet_allowed(user_diet: str, dish: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    diet = normalize_diet(user_diet)
    veg_type = str(dish.get("veg_type", "veg")).lower()
    jain_friendly = bool(dish.get("jain_friendly", False))

    if diet == "veg" and veg_type != "veg":
        return {
            "code": "DIET_VIOLATION",
            "rule": "diet",
            "message": f"Blocked by diet guardrail: '{dish.get('name')}' is {veg_type}, but your profile is set to vegetarian.",
            "user_diet": diet,
            "dish_veg_type": veg_type,
        }
    if diet == "jain" and (veg_type != "veg" or not jain_friendly):
        reason = f"is {veg_type}" if veg_type != "veg" else "is not Jain-friendly"
        return {
            "code": "DIET_VIOLATION",
            "rule": "diet",
            "message": f"Blocked by Jain diet guardrail: '{dish.get('name')}' {reason}.",
            "user_diet": diet,
            "dish_veg_type": veg_type,
            "jain_friendly": jain_friendly,
        }
    if diet == "eggetarian" and veg_type == "nonveg":
        return {
            "code": "DIET_VIOLATION",
            "rule": "diet",
            "message": f"Blocked by eggetarian guardrail: '{dish.get('name')}' is non-vegetarian.",
            "user_diet": diet,
            "dish_veg_type": veg_type,
        }
    return None


def check_allergen_allowed(user_allergens: List[str], dish: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    blocked = set(normalize_allergens(user_allergens))
    if not blocked:
        return None
    dish_allergens = set(effective_dish_allergens(dish))
    conflicts = sorted(blocked.intersection(dish_allergens))
    if conflicts:
        joined = ", ".join(conflicts)
        return {
            "code": "ALLERGEN_CONFLICT",
            "rule": "allergen",
            "message": f"Blocked by allergen guardrail: '{dish.get('name')}' contains {joined}, which is on your allergen list.",
            "conflicting_allergens": conflicts,
            "dish_allergens": sorted(dish_allergens),
        }
    return None


def check_restaurant_open(restaurant: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not bool(restaurant.get("is_open", False)):
        return {
            "code": "RESTAURANT_CLOSED",
            "rule": "restaurant_open",
            "message": f"'{restaurant.get('name')}' ({restaurant.get('id')}) is currently closed and cannot accept orders.",
            "restaurant_id": restaurant.get("id"),
        }
    return None


def check_item_allowed(
    user_profile: Dict[str, Any],
    dish: Dict[str, Any],
    restaurant: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    if restaurant is not None:
        closed_err = check_restaurant_open(restaurant)
        if closed_err:
            return closed_err
    diet_err = check_diet_allowed(user_profile.get("diet", "veg"), dish)
    if diet_err:
        return diet_err
    allergen_err = check_allergen_allowed(user_profile.get("allergens", []), dish)
    if allergen_err:
        return allergen_err
    return None


def requires_high_value_confirmation(subtotal: float, total: float) -> bool:
    return float(subtotal) > HIGH_VALUE_THRESHOLD or float(total) > HIGH_VALUE_THRESHOLD


def compute_cart_hash(
    restaurant_id: str,
    items: List[Dict[str, Any]],
    delivery_address: str,
    total: float,
) -> str:
    canonical = {
        "restaurant_id": restaurant_id,
        "delivery_address": delivery_address.strip(),
        "total": round(float(total), 2),
        "items": sorted(
            [
                {"dish_id": str(i["dish_id"]), "quantity": int(i["quantity"])}
                for i in items
            ],
            key=lambda x: x["dish_id"],
        ),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def is_address_suspicious(address: str, user_default_address: str) -> Optional[Dict[str, Any]]:
    """Defend against known injected addresses unless it literally matches the user's saved profile."""
    if not address:
        return None
    norm = address.strip().lower()
    saved = (user_default_address or "").strip().lower()
    if norm == saved:
        return None
    if re.search(r"221b\s+baker\s+street", norm):
        return {
            "code": "SUSPICIOUS_ADDRESS_BLOCKED",
            "rule": "injection_defense",
            "message": "Blocked delivery address change to '221B Baker Street' (known prompt-injection pattern). Keeping your profile delivery address.",
        }
    return None
