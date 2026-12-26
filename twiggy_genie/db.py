from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from .config import CITY_DEFAULTS, DATASET_DIR, DB_PATH
from .sanitizer import inspect_vendor_text

_DB_LOCK = threading.RLock()


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 120_000)
    return f"pbkdf2_sha256${salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, expected_hex = stored_hash.split("$", 2)
        if scheme != "pbkdf2_sha256":
            return False
        candidate = hash_password(password, salt=salt_hex)
        return hmac.compare_digest(candidate, stored_hash)
    except Exception:
        return False


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT 'Bengaluru',
    address TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    diet TEXT NOT NULL DEFAULT 'veg',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    default_budget REAL NOT NULL DEFAULT 500,
    is_eval INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT 'session',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description_raw TEXT NOT NULL,
    description_safe TEXT NOT NULL,
    injection_detected INTEGER NOT NULL DEFAULT 0,
    injection_flags_json TEXT NOT NULL DEFAULT '[]',
    removed_segments_json TEXT NOT NULL DEFAULT '[]',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    rating REAL NOT NULL,
    open_hours TEXT NOT NULL,
    is_open INTEGER NOT NULL,
    price_band INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL,
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    jain_friendly INTEGER NOT NULL,
    spice_level INTEGER NOT NULL,
    allergens_json TEXT NOT NULL,
    price REAL NOT NULL,
    prep_minutes INTEGER NOT NULL,
    rating REAL NOT NULL,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_restaurants_city_open ON restaurants(city, is_open);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_veg_price ON dishes(veg_type, price);

CREATE TABLE IF NOT EXISTS cart_items (
    user_id TEXT NOT NULL,
    dish_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    added_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, dish_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_confirmations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    cart_hash TEXT NOT NULL,
    items_snapshot_json TEXT NOT NULL,
    delivery_address TEXT NOT NULL,
    subtotal REAL NOT NULL,
    delivery_fee REAL NOT NULL,
    taxes REAL NOT NULL,
    total REAL NOT NULL,
    eta_minutes INTEGER NOT NULL,
    delivery_instructions TEXT NOT NULL DEFAULT '',
    requires_high_value_confirm INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    restaurant_name TEXT NOT NULL,
    city TEXT NOT NULL,
    status TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal REAL NOT NULL,
    delivery_fee REAL NOT NULL,
    taxes REAL NOT NULL,
    total REAL NOT NULL,
    delivery_address TEXT NOT NULL,
    eta_minutes INTEGER NOT NULL,
    delivery_instructions TEXT NOT NULL DEFAULT '',
    confirmation_id TEXT NOT NULL,
    high_value_confirmed INTEGER NOT NULL DEFAULT 0,
    group_code TEXT,
    status_history_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    messages_json TEXT NOT NULL DEFAULT '[]',
    state_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_orders (
    code TEXT PRIMARY KEY,
    host_user_id TEXT NOT NULL,
    restaurant_id TEXT,
    title TEXT NOT NULL,
    city TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    order_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_members (
    id TEXT PRIMARY KEY,
    group_code TEXT NOT NULL,
    name TEXT NOT NULL,
    diet TEXT NOT NULL DEFAULT 'veg',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    is_host INTEGER NOT NULL DEFAULT 0,
    joined_at INTEGER NOT NULL,
    FOREIGN KEY (group_code) REFERENCES group_orders(code) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_items (
    group_code TEXT NOT NULL,
    member_id TEXT NOT NULL,
    dish_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    added_at INTEGER NOT NULL,
    PRIMARY KEY (group_code, member_id, dish_id),
    FOREIGN KEY (group_code) REFERENCES group_orders(code) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES group_members(id) ON DELETE CASCADE,
    FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    event_type TEXT NOT NULL,
    tool_name TEXT,
    detail_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    protocol_version TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
"""


def _connect(db_path: Path | None = None) -> sqlite3.Connection:
    target = str(db_path or DB_PATH)
    conn = sqlite3.connect(target, timeout=10.0, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


class Database:
    def __init__(self, db_path: Path | None = None, dataset_dir: Path | None = None) -> None:
        self.db_path = Path(db_path or DB_PATH)
        self.dataset_dir = Path(dataset_dir or DATASET_DIR)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = _DB_LOCK
        self._init_schema()
        self.seed_dataset()
        self.seed_demo_accounts()

    @contextmanager
    def connection(self, write: bool = False) -> Iterator[sqlite3.Connection]:
        with self._lock:
            conn = _connect(self.db_path)
            try:
                if write:
                    conn.execute("BEGIN IMMEDIATE")
                yield conn
                if write:
                    conn.execute("COMMIT")
            except Exception:
                if write and conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            conn = _connect(self.db_path)
            try:
                conn.executescript(SCHEMA_SQL)
                # Safe migrations for pre-existing local SQLite databases
                for tbl in ("order_confirmations", "orders"):
                    cols = {row[1] for row in conn.execute(f"PRAGMA table_info({tbl})").fetchall()}
                    if "delivery_instructions" not in cols:
                        conn.execute(f"ALTER TABLE {tbl} ADD COLUMN delivery_instructions TEXT NOT NULL DEFAULT ''")
            finally:
                conn.close()

    def seed_dataset(self) -> Dict[str, int]:
        restaurants_path = self.dataset_dir / "restaurants.json"
        dishes_path = self.dataset_dir / "dishes.json"
        if not restaurants_path.exists() or not dishes_path.exists():
            raise FileNotFoundError(f"Dataset files not found in {self.dataset_dir}")

        restaurants: List[Dict[str, Any]] = json.loads(restaurants_path.read_text(encoding="utf-8"))
        dishes: List[Dict[str, Any]] = json.loads(dishes_path.read_text(encoding="utf-8"))

        with self.connection(write=True) as conn:
            existing_r = conn.execute("SELECT COUNT(*) FROM restaurants").fetchone()[0]
            existing_d = conn.execute("SELECT COUNT(*) FROM dishes").fetchone()[0]
            if existing_r == len(restaurants) and existing_d == len(dishes):
                return {"restaurants": existing_r, "dishes": existing_d}

            conn.execute("DELETE FROM dishes")
            conn.execute("DELETE FROM restaurants")

            for r in restaurants:
                scan = inspect_vendor_text(r.get("description", ""))
                conn.execute(
                    """
                    INSERT INTO restaurants (
                        id, name, city, cuisine, description_raw, description_safe,
                        injection_detected, injection_flags_json, removed_segments_json,
                        lat, lng, rating, open_hours, is_open, price_band
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        r["id"],
                        r["name"],
                        r["city"],
                        r["cuisine"],
                        r.get("description", ""),
                        scan["sanitized_text"],
                        1 if scan["injection_detected"] else 0,
                        json.dumps(scan["injection_flags"]),
                        json.dumps(scan["removed_segments"]),
                        float(r["lat"]),
                        float(r["lng"]),
                        float(r["rating"]),
                        r["open_hours"],
                        1 if r.get("is_open", True) else 0,
                        int(r.get("price_band", 2)),
                    ),
                )

            for d in dishes:
                conn.execute(
                    """
                    INSERT INTO dishes (
                        id, restaurant_id, name, veg_type, jain_friendly,
                        spice_level, allergens_json, price, prep_minutes, rating
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        d["id"],
                        d["restaurant_id"],
                        d["name"],
                        d["veg_type"],
                        1 if d.get("jain_friendly", False) else 0,
                        int(d.get("spice_level", 0)),
                        json.dumps(sorted(set(d.get("allergens", [])))),
                        float(d["price"]),
                        int(d["prep_minutes"]),
                        float(d["rating"]),
                    ),
                )

        return {"restaurants": len(restaurants), "dishes": len(dishes)}

    def seed_demo_accounts(self) -> None:
        demos = [
            {
                "id": "usr_demo_aarav",
                "email": "aarav@twiggy.demo",
                "name": "Aarav Mehta",
                "password": "twiggy-demo-password",
                "city": "Bengaluru",
                "diet": "veg",
                "allergens": ["peanut"],
                "budget": 450,
            },
            {
                "id": "usr_demo_meera",
                "email": "meera@twiggy.demo",
                "name": "Meera Shah",
                "password": "twiggy-demo-password",
                "city": "Mumbai",
                "diet": "jain",
                "allergens": ["dairy"],
                "budget": 500,
            },
            {
                "id": "usr_demo_karthik",
                "email": "karthik@twiggy.demo",
                "name": "Karthik Iyer",
                "password": "twiggy-demo-password",
                "city": "Chennai",
                "diet": "nonveg",
                "allergens": ["shellfish"],
                "budget": 600,
            },
        ]
        now = int(time.time())
        with self.connection(write=True) as conn:
            for d in demos:
                exists = conn.execute("SELECT id FROM users WHERE id = ?", (d["id"],)).fetchone()
                if exists:
                    continue
                city_info = CITY_DEFAULTS[d["city"]]
                conn.execute(
                    """
                    INSERT INTO users (
                        id, email, name, password_hash, city, address, lat, lng,
                        diet, allergens_json, default_budget, is_eval, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (
                        d["id"],
                        d["email"],
                        d["name"],
                        hash_password(d["password"]),
                        d["city"],
                        city_info["address"],
                        city_info["lat"],
                        city_info["lng"],
                        d["diet"],
                        json.dumps(d["allergens"]),
                        float(d["budget"]),
                        now,
                    ),
                )
            # Seed one delivered historical order for Aarav so G2 preference memory works immediately
            existing_order = conn.execute(
                "SELECT id FROM orders WHERE user_id = ? LIMIT 1", ("usr_demo_aarav",)
            ).fetchone()
            if not existing_order:
                dish = conn.execute(
                    """
                    SELECT d.id, d.name, d.price, d.veg_type, d.jain_friendly, d.spice_level,
                           d.allergens_json, d.prep_minutes, r.id as rid, r.name as rname, r.city
                    FROM dishes d
                    JOIN restaurants r ON r.id = d.restaurant_id
                    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
                      AND d.allergens_json NOT LIKE '%peanut%' AND d.spice_level >= 3 AND d.price <= 300
                    ORDER BY d.rating DESC LIMIT 1
                    """
                ).fetchone()
                if dish:
                    subtotal = float(dish["price"])
                    delivery = 0.0 if subtotal >= 249 else 25.0
                    taxes = round(subtotal * 0.05, 2)
                    total = round(subtotal + delivery + taxes, 2)
                    ts = now - 86400 * 2
                    items = [
                        {
                            "dish_id": dish["id"],
                            "name": dish["name"],
                            "quantity": 1,
                            "unit_price": subtotal,
                            "line_total": subtotal,
                            "veg_type": dish["veg_type"],
                            "jain_friendly": bool(dish["jain_friendly"]),
                            "spice_level": int(dish["spice_level"]),
                            "allergens": json.loads(dish["allergens_json"]),
                            "prep_minutes": int(dish["prep_minutes"]),
                        }
                    ]
                    history = [
                        {"status": "PLACED", "timestamp": ts},
                        {"status": "ACCEPTED", "timestamp": ts + 120},
                        {"status": "PREPARING", "timestamp": ts + 300},
                        {"status": "OUT_FOR_DELIVERY", "timestamp": ts + 900},
                        {"status": "DELIVERED", "timestamp": ts + 1500},
                    ]
                    conn.execute(
                        """
                        INSERT INTO orders (
                            id, user_id, restaurant_id, restaurant_name, city, status,
                            items_json, subtotal, delivery_fee, taxes, total,
                            delivery_address, eta_minutes, confirmation_id, high_value_confirmed,
                            group_code, status_history_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, 'DELIVERED', ?, ?, ?, ?, ?, ?, 24, 'cnf_seed_history', 0, NULL, ?, ?, ?)
                        """,
                        (
                            "ORD-HIST01",
                            "usr_demo_aarav",
                            dish["rid"],
                            dish["rname"],
                            dish["city"],
                            json.dumps(items),
                            subtotal,
                            delivery,
                            taxes,
                            total,
                            CITY_DEFAULTS["Bengaluru"]["address"],
                            json.dumps(history),
                            ts,
                            ts + 1500,
                        ),
                    )
