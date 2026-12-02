"""车库管家 · 车辆全生命周期管理系统

FastAPI + SQLite 单文件后端，前端为 static/ 下的原生单页应用。
"""
from __future__ import annotations

import asyncio
import base64
import calendar
import csv
import hashlib
import hmac
import io
import json
import os
import secrets
import sqlite3
import time
import urllib.parse
import urllib.request
import uuid
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Optional

from fastapi import Body, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

APP_VERSION = "1.0.6"

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = Path(os.environ.get("DATA_DIR") or (BASE_DIR / "data")).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
BACKUP_DIR = DATA_DIR / "backups"
DB_PATH = DATA_DIR / "garage.db"
MAX_UPLOAD = 12 * 1024 * 1024
ALLOWED_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".heic"}

# 登录保护
APP_PASSWORD = (os.environ.get("APP_PASSWORD") or "").strip()
SESSION_COOKIE = "gk_session"
SESSION_DAYS = 30
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "0") == "1"
PBKDF2_ITER = 210_000

for _d in (DATA_DIR, UPLOAD_DIR, BACKUP_DIR, STATIC_DIR):
    _d.mkdir(parents=True, exist_ok=True)

TODAY = lambda: date.today().isoformat()


# ---------------------------------------------------------------------------
# 数据库
# ---------------------------------------------------------------------------
SCHEMA = """
CREATE TABLE IF NOT EXISTS vehicles(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  year INTEGER,
  plate TEXT DEFAULT '',
  vin TEXT DEFAULT '',
  purchase_date TEXT,
  purchase_price REAL DEFAULT 0,
  purchase_mileage REAL DEFAULT 0,
  current_mileage REAL DEFAULT 0,
  engine TEXT DEFAULT '',
  transmission TEXT DEFAULT '',
  energy_type TEXT DEFAULT 'fuel',
  insurance_company TEXT DEFAULT '',
  insurance_no TEXT DEFAULT '',
  insurance_start TEXT,
  insurance_end TEXT,
  notes TEXT DEFAULT '',
  photo_url TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS vehicle_docs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  kind TEXT DEFAULT 'other',
  name TEXT DEFAULT '',
  url TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS expenses(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  category TEXT DEFAULT 'other',
  amount REAL DEFAULT 0,
  mileage REAL,
  merchant TEXT DEFAULT '',
  note TEXT DEFAULT '',
  volume REAL,
  unit_price REAL,
  fuel_grade TEXT DEFAULT '',
  unit TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS maintenance(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  mileage REAL,
  shop TEXT DEFAULT '',
  cost REAL DEFAULT 0,
  labor_cost REAL DEFAULT 0,
  parts_cost REAL DEFAULT 0,
  items_summary TEXT DEFAULT '',
  note TEXT DEFAULT '',
  photos TEXT DEFAULT '[]',
  condition_before TEXT DEFAULT '',
  condition_after TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS maintenance_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  maintenance_id INTEGER NOT NULL,
  vehicle_id INTEGER NOT NULL,
  name TEXT DEFAULT '',
  brand TEXT DEFAULT '',
  model_spec TEXT DEFAULT '',
  spec TEXT DEFAULT '',
  qty REAL DEFAULT 1,
  unit_price REAL DEFAULT 0,
  labor_cost REAL DEFAULT 0,
  amount REAL DEFAULT 0,
  category TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  name TEXT DEFAULT '',
  interval_km REAL,
  interval_months INTEGER,
  last_date TEXT,
  last_mileage REAL,
  remind_km REAL DEFAULT 500,
  remind_days INTEGER DEFAULT 30,
  enabled INTEGER DEFAULT 1,
  note TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS tires(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  brand TEXT DEFAULT '',
  model TEXT DEFAULT '',
  spec TEXT DEFAULT '',
  prod_date TEXT,
  purchase_date TEXT,
  install_date TEXT,
  install_mileage REAL,
  position TEXT DEFAULT '',
  quantity INTEGER DEFAULT 1,
  price REAL DEFAULT 0,
  replace_km REAL,
  life_months INTEGER,
  note TEXT DEFAULT '',
  status TEXT DEFAULT 'active',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS tire_rotations(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tire_id INTEGER NOT NULL,
  vehicle_id INTEGER NOT NULL,
  date TEXT,
  mileage REAL,
  from_pos TEXT DEFAULT '',
  to_pos TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS parts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  name TEXT DEFAULT '',
  brand TEXT DEFAULT '',
  spec TEXT DEFAULT '',
  purchase_date TEXT,
  install_date TEXT,
  install_mileage REAL,
  price REAL DEFAULT 0,
  life_months INTEGER,
  life_km REAL,
  note TEXT DEFAULT '',
  status TEXT DEFAULT 'active',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS fixed_costs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  category TEXT DEFAULT 'other',
  name TEXT DEFAULT '',
  amount REAL DEFAULT 0,
  pay_date TEXT,
  start_date TEXT,
  end_date TEXT,
  renew_date TEXT,
  cycle_months INTEGER DEFAULT 12,
  remind_days INTEGER DEFAULT 30,
  note TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS mileage_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  start_mileage REAL,
  end_mileage REAL,
  distance REAL,
  note TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS reminders(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  title TEXT DEFAULT '',
  due_date TEXT,
  due_mileage REAL,
  remind_days INTEGER DEFAULT 7,
  note TEXT DEFAULT '',
  done INTEGER DEFAULT 0,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS notification_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER,
  kind TEXT DEFAULT '',
  title TEXT DEFAULT '',
  body TEXT DEFAULT '',
  channel TEXT DEFAULT '',
  ok INTEGER DEFAULT 0,
  error TEXT DEFAULT '',
  dedupe_key TEXT UNIQUE,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS auth(
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  created_at TEXT,
  expires_at TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_exp_vehicle ON expenses(vehicle_id, date);
CREATE INDEX IF NOT EXISTS idx_maint_vehicle ON maintenance(vehicle_id, date);
CREATE INDEX IF NOT EXISTS idx_fixed_vehicle ON fixed_costs(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_mile_vehicle ON mileage_logs(vehicle_id, date);
CREATE INDEX IF NOT EXISTS idx_tire_vehicle ON tires(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_part_vehicle ON parts(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_plan_vehicle ON plans(vehicle_id);
"""

DEFAULT_SETTINGS = {
    "bark_url": "",
    "webhook_url": "",
    "auto_scan": "1",
    "remind_days": "30",
}


@contextmanager
def db():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def table_columns(c: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in c.execute(f"PRAGMA table_info({table})")}


# 老库补列：表名 -> {列名: 类型}
COLUMN_MIGRATIONS = {
    "tires": {"prod_date": "TEXT"},
}


def ensure_columns(c: sqlite3.Connection) -> None:
    for table, cols in COLUMN_MIGRATIONS.items():
        exist = table_columns(c, table)
        for col, typ in cols.items():
            if col not in exist:
                c.execute(f"ALTER TABLE {table} ADD COLUMN {col} {typ}")


def insert_row(c: sqlite3.Connection, table: str, data: dict) -> int:
    cols = table_columns(c, table) & set(data.keys())
    sql = f"INSERT INTO {table} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})"
    cur = c.execute(sql, [data[k] for k in cols])
    return int(cur.lastrowid)


def update_row(c: sqlite3.Connection, table: str, row_id: int, data: dict) -> None:
    cols = (table_columns(c, table) & set(data.keys())) - {"created_at"}
    if not cols:
        return
    sql = f"UPDATE {table} SET {','.join(k + '=?' for k in cols)} WHERE id=?"
    c.execute(sql, [data[k] for k in cols] + [row_id])


def rows(c: sqlite3.Connection, sql: str, params: tuple = ()) -> list[dict]:
    return [dict(r) for r in c.execute(sql, params).fetchall()]


def one(c: sqlite3.Connection, sql: str, params: tuple = ()) -> Optional[dict]:
    r = c.execute(sql, params).fetchone()
    return dict(r) if r else None


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def norm_date(value: Optional[str]) -> Optional[str]:
    """把输入规范成 YYYY-MM-DD；非法值返回 None。"""
    if value is None:
        return None
    value = str(value).strip()
    if not value:
        return None
    try:
        return datetime.strptime(value[:10], "%Y-%m-%d").date().isoformat()
    except ValueError:
        return None


def add_months(d: date, months: int) -> date:
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    day = min(d.day, calendar.monthrange(y, m)[1])
    return date(y, m, day)


def days_until(d: Optional[str]) -> Optional[int]:
    dd = norm_date(d)
    if not dd:
        return None
    return (date.fromisoformat(dd) - date.today()).days


def init_db() -> None:
    with db() as c:
        c.executescript(SCHEMA)
        ensure_columns(c)
        for k, v in DEFAULT_SETTINGS.items():
            c.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))
        c.commit()  # PRAGMA 不能在事务内执行，否则切不到 WAL
        c.execute("PRAGMA journal_mode=WAL")
        _sync_env_password(c)
    sync_all_mileage()


# ---------------------------------------------------------------------------
# 登录与会话
# ---------------------------------------------------------------------------
LOGIN_FAILS: dict[str, dict] = {}
MAX_LOGIN_FAILS = 5
LOCK_SECONDS = 60


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITER)
    return "pbkdf2_sha256${}${}${}".format(
        PBKDF2_ITER,
        base64.b64encode(salt).decode(),
        base64.b64encode(digest).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_b64, digest_b64 = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iters))
        return hmac.compare_digest(actual, expected)
    except Exception:  # noqa: BLE001
        return False


def get_auth_hash(c: sqlite3.Connection) -> Optional[str]:
    row = one(c, "SELECT password_hash FROM auth WHERE id=1")
    return row["password_hash"] if row else None


def has_password() -> bool:
    with db() as c:
        return bool(get_auth_hash(c))


def _sync_env_password(c: sqlite3.Connection) -> None:
    """设置 APP_PASSWORD 时以环境变量为准，并让旧会话失效。"""
    if not APP_PASSWORD:
        return
    current = get_auth_hash(c)
    if current and verify_password(APP_PASSWORD, current):
        return
    c.execute(
        "INSERT OR REPLACE INTO auth(id,password_hash,updated_at) VALUES(1,?,?)",
        (hash_password(APP_PASSWORD), now_iso()),
    )
    c.execute("DELETE FROM sessions")


def create_session(c: sqlite3.Connection, user_agent: str = "") -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now()
    expires = now + timedelta(days=SESSION_DAYS)
    c.execute(
        "INSERT INTO sessions(token,created_at,expires_at,user_agent) VALUES(?,?,?,?)",
        (token, now.strftime("%Y-%m-%d %H:%M:%S"), expires.strftime("%Y-%m-%d %H:%M:%S"), (user_agent or "")[:200]),
    )
    return token


def session_valid(c: sqlite3.Connection, token: str) -> bool:
    if not token:
        return False
    row = one(c, "SELECT expires_at FROM sessions WHERE token=?", (token,))
    if not row:
        return False
    return (row["expires_at"] or "") > datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
    )


def is_authenticated(request: Request) -> bool:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return False
    with db() as c:
        return session_valid(c, token)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def login_locked(ip: str) -> int:
    info = LOGIN_FAILS.get(ip)
    if not info:
        return 0
    until = float(info.get("until") or 0)
    if until <= 0:
        return 0
    remain = int(until - time.time())
    if remain > 0:
        return remain
    LOGIN_FAILS.pop(ip, None)
    return 0


def record_login_fail(ip: str) -> None:
    info = LOGIN_FAILS.setdefault(ip, {"count": 0, "until": 0})
    info["count"] = int(info.get("count", 0)) + 1
    if info["count"] >= MAX_LOGIN_FAILS:
        info["until"] = time.time() + LOCK_SECONDS
        info["count"] = 0


def clear_login_fail(ip: str) -> None:
    LOGIN_FAILS.pop(ip, None)


def sync_mileage(c: sqlite3.Connection, vid: int) -> float:
    v = one(c, "SELECT current_mileage FROM vehicles WHERE id=?", (vid,))
    if not v:
        return 0.0
    vals = [v["current_mileage"] or 0]
    for sql, col in (
        ("SELECT MAX(mileage) m FROM expenses WHERE vehicle_id=?", "m"),
        ("SELECT MAX(mileage) m FROM maintenance WHERE vehicle_id=?", "m"),
        ("SELECT MAX(end_mileage) m FROM mileage_logs WHERE vehicle_id=?", "m"),
        ("SELECT MAX(install_mileage) m FROM tires WHERE vehicle_id=?", "m"),
        ("SELECT MAX(install_mileage) m FROM parts WHERE vehicle_id=?", "m"),
    ):
        row = c.execute(sql, (vid,)).fetchone()
        if row and row[col]:
            vals.append(float(row[col]))
    mileage = round(max(vals), 1)
    c.execute("UPDATE vehicles SET current_mileage=? WHERE id=?", (mileage, vid))
    return mileage


def sync_all_mileage() -> None:
    with db() as c:
        for v in rows(c, "SELECT id FROM vehicles"):
            sync_mileage(c, v["id"])


# ---------------------------------------------------------------------------
# 数据模型
# ---------------------------------------------------------------------------
class VehicleIn(BaseModel):
    brand: str = ""
    model: str = ""
    year: Optional[int] = None
    plate: str = ""
    vin: str = ""
    purchase_date: Optional[str] = None
    purchase_price: float = 0
    purchase_mileage: float = 0
    current_mileage: float = 0
    engine: str = ""
    transmission: str = ""
    energy_type: str = "fuel"
    insurance_company: str = ""
    insurance_no: str = ""
    insurance_start: Optional[str] = None
    insurance_end: Optional[str] = None
    notes: str = ""
    photo_url: str = ""


class ExpenseIn(BaseModel):
    date: str = ""
    category: str = "other"
    amount: Optional[float] = None
    mileage: Optional[float] = None
    merchant: str = ""
    note: str = ""
    volume: Optional[float] = None
    unit_price: Optional[float] = None
    fuel_grade: str = ""
    unit: str = ""


class MaintItemIn(BaseModel):
    name: str = ""
    brand: str = ""
    model_spec: str = ""
    spec: str = ""
    qty: float = 1
    unit_price: float = 0
    labor_cost: float = 0
    category: str = ""


class MaintenanceIn(BaseModel):
    date: str = ""
    mileage: Optional[float] = None
    shop: str = ""
    items: list[MaintItemIn] = []
    cost: Optional[float] = None
    labor_cost: float = 0
    parts_cost: float = 0
    items_summary: str = ""
    note: str = ""
    photos: list[str] = []
    condition_before: str = ""
    condition_after: str = ""


class PlanIn(BaseModel):
    name: str = ""
    interval_km: Optional[float] = None
    interval_months: Optional[int] = None
    last_date: Optional[str] = None
    last_mileage: Optional[float] = None
    remind_km: float = 500
    remind_days: int = 30
    enabled: int = 1
    note: str = ""


class TireIn(BaseModel):
    brand: str = ""
    model: str = ""
    spec: str = ""
    prod_date: Optional[str] = None
    purchase_date: Optional[str] = None
    install_date: Optional[str] = None
    install_mileage: Optional[float] = None
    position: str = ""
    quantity: int = 1
    price: float = 0
    replace_km: Optional[float] = None
    life_months: Optional[int] = None
    note: str = ""
    status: str = "active"


class RotationIn(BaseModel):
    date: str = ""
    mileage: Optional[float] = None
    from_pos: str = ""
    to_pos: str = ""
    note: str = ""


class PartIn(BaseModel):
    name: str = ""
    brand: str = ""
    spec: str = ""
    purchase_date: Optional[str] = None
    install_date: Optional[str] = None
    install_mileage: Optional[float] = None
    price: float = 0
    life_months: Optional[int] = None
    life_km: Optional[float] = None
    note: str = ""
    status: str = "active"


class FixedIn(BaseModel):
    category: str = "other"
    name: str = ""
    amount: float = 0
    pay_date: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    renew_date: Optional[str] = None
    cycle_months: int = 12
    remind_days: int = 30
    note: str = ""


class MileageIn(BaseModel):
    date: str = ""
    start_mileage: Optional[float] = None
    end_mileage: Optional[float] = None
    note: str = ""


class ReminderIn(BaseModel):
    title: str = ""
    due_date: Optional[str] = None
    due_mileage: Optional[float] = None
    remind_days: int = 7
    note: str = ""
    done: int = 0


# ---------------------------------------------------------------------------
# 派生计算
# ---------------------------------------------------------------------------
def maintenance_total(m: dict) -> float:
    if m.get("cost") not in (None, 0):
        return float(m["cost"])
    return float(m.get("parts_cost") or 0) + float(m.get("labor_cost") or 0)


def derive_life(
    install_date: Optional[str],
    install_mileage: Optional[float],
    life_months: Optional[int],
    life_km: Optional[float],
    current_mileage: float,
) -> dict:
    next_date = None
    next_km = None
    d = norm_date(install_date)
    if d and life_months:
        next_date = add_months(date.fromisoformat(d), int(life_months)).isoformat()
    if install_mileage is not None and life_km:
        next_km = round(float(install_mileage) + float(life_km), 1)
    rem_days = days_until(next_date) if next_date else None
    rem_km = round(next_km - current_mileage, 1) if next_km is not None else None
    status = "ok"
    checks = []
    if rem_days is not None:
        checks.append(rem_days)
    if rem_km is not None:
        checks.append(rem_km / 50.0)  # 50km 约等于 1 天，用于统一排序
    if not checks:
        status = "nodata"
    elif (rem_days is not None and rem_days <= 0) or (rem_km is not None and rem_km <= 0):
        status = "overdue"
    elif (rem_days is not None and rem_days <= 30) or (rem_km is not None and rem_km <= 1000):
        status = "soon"
    return {
        "next_date": next_date,
        "next_mileage": next_km,
        "remaining_days": rem_days,
        "remaining_km": rem_km,
        "status": status,
    }


def latest_maintenance_for(c: sqlite3.Connection, vid: int, name: str) -> Optional[dict]:
    if not name:
        return None
    row = c.execute(
        """SELECT m.date, m.mileage FROM maintenance m
           WHERE m.vehicle_id=? AND (
             m.items_summary LIKE ? OR EXISTS(
               SELECT 1 FROM maintenance_items mi WHERE mi.maintenance_id=m.id AND mi.name LIKE ?
             ))
           ORDER BY m.date DESC, m.id DESC LIMIT 1""",
        (vid, f"%{name}%", f"%{name}%"),
    ).fetchone()
    return dict(row) if row else None


def derive_plan(p: dict, vehicle: dict, fallback: Optional[dict]) -> dict:
    out = dict(p)
    last_date = norm_date(p.get("last_date"))
    last_km = p.get("last_mileage")
    if (not last_date or last_km is None) and fallback:
        last_date = last_date or fallback.get("date")
        last_km = last_km if last_km is not None else fallback.get("mileage")
    out["last_date"] = last_date
    out["last_mileage"] = last_km
    interval_km = p.get("interval_km") or 0
    interval_months = p.get("interval_months") or 0
    next_km = round(float(last_km) + float(interval_km), 1) if last_km is not None and interval_km else None
    next_date = None
    if last_date and interval_months:
        next_date = add_months(date.fromisoformat(last_date[:10]), int(interval_months)).isoformat()
    current = float(vehicle.get("current_mileage") or 0)
    rem_km = round(next_km - current, 1) if next_km is not None else None
    rem_days = days_until(next_date) if next_date else None
    remind_km = float(p.get("remind_km") or 500)
    remind_days = int(p.get("remind_days") or 30)
    if not p.get("enabled", 1):
        status = "off"
    elif next_km is None and next_date is None:
        status = "nodata"
    elif (rem_km is not None and rem_km <= 0) or (rem_days is not None and rem_days <= 0):
        status = "overdue"
    elif (rem_km is not None and rem_km <= remind_km) or (rem_days is not None and rem_days <= remind_days):
        status = "soon"
    else:
        status = "ok"
    out.update(
        next_mileage=next_km,
        next_date=next_date,
        remaining_km=rem_km,
        remaining_days=rem_days,
        status=status,
    )
    return out


def energy_chain(exp: list[dict], category: str) -> list[dict]:
    """按里程严格递增筛出一条可计算的加油/充电链（跳过缺里程和重复里程）。"""
    rows_cat = [
        e for e in exp
        if e["category"] == category and (e.get("mileage") or 0) > 0
    ]
    rows_cat.sort(key=lambda e: (float(e["mileage"]), e["date"] or "", e["id"]))
    chain: list[dict] = []
    for e in rows_cat:
        if not chain or float(e["mileage"]) > float(chain[-1]["mileage"]):
            chain.append(e)
    return chain


def energy_metrics(exp: list[dict], category: str) -> dict[int, dict]:
    """每条加油/充电记录对应的区间行驶里程、百公里消耗与每公里成本。"""
    chain = energy_chain(exp, category)
    out: dict[int, dict] = {}
    for prev, cur in zip(chain, chain[1:]):
        distance = float(cur["mileage"]) - float(prev["mileage"])
        if distance <= 0:
            continue
        volume = float(cur.get("volume") or 0)
        amount = float(cur.get("amount") or 0)
        out[cur["id"]] = {
            "prev_mileage": round(float(prev["mileage"]), 1),
            "prev_date": prev.get("date"),
            "distance": round(distance, 1),
            "consumption": round(volume / distance * 100, 2) if volume > 0 else None,
            "cost_per_km": round(amount / distance, 3) if amount > 0 else None,
        }
    return out


def energy_stats(exp: list[dict], category: str) -> dict:
    """油/电统计：以首末次带里程的记录估算百公里消耗与每公里成本。"""
    rows_cat = [e for e in exp if e["category"] == category]
    amount = round(sum(float(e["amount"] or 0) for e in rows_cat), 2)
    volume = round(sum(float(e["volume"] or 0) for e in rows_cat), 2)
    chain = energy_chain(exp, category)
    distance = 0.0
    used_volume = 0.0
    used_amount = 0.0
    if len(chain) >= 2:
        distance = float(chain[-1]["mileage"]) - float(chain[0]["mileage"])
        used_volume = sum(float(e.get("volume") or 0) for e in chain[1:])
        used_amount = sum(float(e.get("amount") or 0) for e in chain[1:])
    consumption = round(used_volume / distance * 100, 2) if distance > 0 else 0.0
    cost_per_km = round(used_amount / distance, 3) if distance > 0 else 0.0
    # 平均单价只统计填了单价的记录，没填的跳过，避免用总额除升数把均价拉高
    priced_volume = 0.0
    priced_amount = 0.0
    for e in rows_cat:
        price = float(e.get("unit_price") or 0)
        if price <= 0:
            continue
        vol = float(e.get("volume") or 0)
        if vol <= 0:
            amt = float(e.get("amount") or 0)
            if amt <= 0:
                continue
            vol = amt / price
        priced_volume += vol
        priced_amount += price * vol
    unit_price = round(priced_amount / priced_volume, 3) if priced_volume > 0 else 0.0
    return {
        "count": len(rows_cat),
        "amount": amount,
        "volume": volume,
        "unit_price": unit_price,
        "priced_count": sum(1 for e in rows_cat if float(e.get("unit_price") or 0) > 0),
        "distance": round(distance, 1),
        "consumption": consumption,
        "cost_per_km": cost_per_km,
        "segments": max(len(chain) - 1, 0),
    }


def compute_stats(c: sqlite3.Connection, vid: int, start: Optional[str] = None, end: Optional[str] = None) -> dict:
    veh = one(c, "SELECT * FROM vehicles WHERE id=?", (vid,))
    if not veh:
        raise HTTPException(404, "车辆不存在")
    start = norm_date(start)
    end = norm_date(end)
    exp = rows(c, "SELECT * FROM expenses WHERE vehicle_id=? ORDER BY date", (vid,))
    maint = rows(c, "SELECT * FROM maintenance WHERE vehicle_id=? ORDER BY date", (vid,))
    fixed = rows(c, "SELECT * FROM fixed_costs WHERE vehicle_id=? ORDER BY COALESCE(pay_date,start_date)", (vid,))

    def in_range(d: Optional[str]) -> bool:
        if not start and not end:
            return True
        if not d:
            return False
        d = d[:10]
        return (not start or d >= start) and (not end or d <= end)

    exp_f = [e for e in exp if in_range(e["date"])]
    maint_f = [m for m in maint if in_range(m["date"])]
    fixed_f = [f for f in fixed if in_range(f.get("pay_date") or f.get("start_date"))]

    def sum_exp(cat: Optional[str] = None) -> float:
        items = exp_f if cat is None else [e for e in exp_f if e["category"] == cat]
        return round(sum(float(e["amount"] or 0) for e in items), 2)

    fuel_cost = sum_exp("fuel")
    charge_cost = sum_exp("charge")
    other_cost = round(
        sum_exp() - fuel_cost - charge_cost,
        2,
    )
    maint_cost = round(sum(maintenance_total(m) for m in maint_f), 2)
    fixed_cost = round(sum(float(f["amount"] or 0) for f in fixed_f), 2)
    purchase_cost = float(veh["purchase_price"] or 0)
    total_cost = round(purchase_cost + maint_cost + fuel_cost + charge_cost + fixed_cost + other_cost, 2)
    running_cost = round(total_cost - purchase_cost, 2)

    distance_total = max(float(veh["current_mileage"] or 0) - float(veh["purchase_mileage"] or 0), 0)
    filtered = bool(start or end)
    distance_period = 0.0
    if filtered:
        # 优先用里程记录求和；没有里程记录时用加油/充电记录的里程跨度估算
        log_where = ["vehicle_id=?"]
        log_params: list[Any] = [vid]
        if start:
            log_where.append("date>=?")
            log_params.append(start)
        if end:
            log_where.append("date<=?")
            log_params.append(end)
        log_sum = c.execute(
            f"SELECT COALESCE(SUM(distance),0) d FROM mileage_logs WHERE {' AND '.join(log_where)}",
            tuple(log_params),
        ).fetchone()
        distance_period = float(log_sum["d"] or 0)
        if distance_period <= 0:
            dist_rows = rows(
                c,
                "SELECT MIN(mileage) mn, MAX(mileage) mx FROM expenses WHERE vehicle_id=? AND mileage>0"
                + (" AND date>=?" if start else "")
                + (" AND date<=?" if end else ""),
                tuple(x for x in (vid, start, end) if x),
            )
            if dist_rows and dist_rows[0]["mn"] is not None:
                distance_period = float(dist_rows[0]["mx"]) - float(dist_rows[0]["mn"])
    else:
        distance_period = distance_total

    purchase_d = norm_date(veh.get("purchase_date"))
    months_owned = 1
    if purchase_d:
        pd = date.fromisoformat(purchase_d)
        months_owned = max((date.today().year - pd.year) * 12 + date.today().month - pd.month, 1)

    fuel_s = energy_stats(exp, "fuel")
    charge_s = energy_stats(exp, "charge")

    energy_cost = round(fuel_cost + charge_cost, 2)
    period_cost = round(maint_cost + fuel_cost + charge_cost + fixed_cost + other_cost, 2)
    ratio_base = period_cost if filtered else total_cost
    breakdown = [
        {"key": "purchase", "label": "购车", "amount": 0 if filtered else purchase_cost, "color": "#1d1d1f"},
        {"key": "maintenance", "label": "维修保养", "amount": maint_cost, "color": "#5e5ce6"},
        {"key": "fuel", "label": "燃油", "amount": fuel_cost, "color": "#0071e3"},
        {"key": "charge", "label": "充电", "amount": charge_cost, "color": "#30d158"},
        {"key": "fixed", "label": "保险/规费", "amount": fixed_cost, "color": "#ff9f0a"},
        {"key": "other", "label": "日常开销", "amount": other_cost, "color": "#ff375f"},
    ]
    for b in breakdown:
        b["ratio"] = round(b["amount"] / ratio_base * 100, 1) if ratio_base > 0 else 0

    # 每月趋势（按结束日期向前 12 个月）
    anchor = date.fromisoformat(end) if end else date.today()
    trend = []
    for i in range(11, -1, -1):
        m_first = add_months(anchor.replace(day=1), -i)
        prefix = m_first.strftime("%Y-%m")
        amount = 0.0
        amount += sum(float(e["amount"] or 0) for e in exp if (e["date"] or "").startswith(prefix))
        amount += sum(maintenance_total(m) for m in maint if (m["date"] or "").startswith(prefix))
        amount += sum(
            float(f["amount"] or 0)
            for f in fixed
            if (f.get("pay_date") or f.get("start_date") or "").startswith(prefix)
        )
        trend.append({"month": prefix, "amount": round(amount, 2)})

    return {
        "period": {"start": start, "end": end},
        "filtered": filtered,
        "purchase_cost": purchase_cost,
        "maintenance_cost": maint_cost,
        "fuel_cost": fuel_cost,
        "charge_cost": charge_cost,
        "fixed_cost": fixed_cost,
        "other_cost": other_cost,
        "energy_cost": energy_cost,
        "total_cost": total_cost,
        "running_cost": running_cost,
        "distance_total": round(distance_total, 1),
        "distance_period": round(distance_period, 1),
        "months_owned": months_owned,
        "monthly_avg": round(running_cost / months_owned, 2) if months_owned else 0,
        "cost_per_km": round(energy_cost / distance_total, 3) if distance_total > 0 else 0,
        "running_cost_per_km": round(running_cost / distance_total, 3) if distance_total > 0 else 0,
        "cost_per_km_all": round(total_cost / distance_total, 3) if distance_total > 0 else 0,
        "period_cost": period_cost,
        "period_cost_per_km": round(energy_cost / distance_period, 3) if distance_period > 0 else 0,
        "period_running_cost_per_km": round(period_cost / distance_period, 3) if distance_period > 0 else 0,
        "fuel": fuel_s,
        "charge": charge_s,
        "primary_energy": fuel_s if veh["energy_type"] != "electric" else charge_s,
        "breakdown": breakdown,
        "trend": trend,
    }


def vehicle_summary(c: sqlite3.Connection, veh: dict) -> dict:
    stats = compute_stats(c, veh["id"])
    count_plan = 0
    try:
        items = build_plans(c, veh)
        count_plan = sum(1 for p in items if p["status"] in ("overdue", "soon"))
    except Exception:
        pass
    return {
        "running_cost": stats["running_cost"],
        "total_cost": stats["total_cost"],
        "cost_per_km": stats["cost_per_km"],
        "distance": stats["distance_total"],
        "fuel_consumption": stats["fuel"]["consumption"],
        "charge_consumption": stats["charge"]["consumption"],
        "due_plans": count_plan,
    }


def build_plans(c: sqlite3.Connection, veh: dict) -> list[dict]:
    raw = rows(c, "SELECT * FROM plans WHERE vehicle_id=? ORDER BY id", (veh["id"],))
    out = []
    for p in raw:
        fallback = latest_maintenance_for(c, veh["id"], p["name"])
        out.append(derive_plan(p, veh, fallback))
    return out


def build_tires(c: sqlite3.Connection, veh: dict) -> list[dict]:
    items = rows(c, "SELECT * FROM tires WHERE vehicle_id=? ORDER BY status, id DESC", (veh["id"],))
    for t in items:
        t["rotations"] = rows(
            c, "SELECT * FROM tire_rotations WHERE tire_id=? ORDER BY date DESC, id DESC", (t["id"],)
        )
        t.update(
            derive_life(
                t.get("install_date"), t.get("install_mileage"), t.get("life_months"),
                t.get("replace_km"), float(veh["current_mileage"] or 0),
            )
        )
    return items


def build_parts(c: sqlite3.Connection, veh: dict) -> list[dict]:
    items = rows(c, "SELECT * FROM parts WHERE vehicle_id=? ORDER BY status, id DESC", (veh["id"],))
    for p in items:
        p.update(
            derive_life(
                p.get("install_date"), p.get("install_mileage"), p.get("life_months"),
                p.get("life_km"), float(veh["current_mileage"] or 0),
            )
        )
    return items


def build_fixed(c: sqlite3.Connection, veh: dict) -> list[dict]:
    items = rows(c, "SELECT * FROM fixed_costs WHERE vehicle_id=? ORDER BY id DESC", (veh["id"],))
    for f in items:
        rd = days_until(f.get("renew_date") or f.get("end_date"))
        f["days_left"] = rd
        if rd is None:
            f["status"] = "nodata"
        elif rd < 0:
            f["status"] = "overdue"
        elif rd <= int(f.get("remind_days") or 30):
            f["status"] = "soon"
        else:
            f["status"] = "ok"
    return items


def upcoming_items(c: sqlite3.Connection, veh: dict, horizon: int = 60) -> list[dict]:
    items: list[dict] = []
    current = float(veh["current_mileage"] or 0)

    for p in build_plans(c, veh):
        if p["status"] not in ("overdue", "soon", "ok"):
            continue
        rem_days = p["remaining_days"]
        rem_km = p["remaining_km"]
        if p["status"] == "ok":
            near_days = rem_days is not None and rem_days <= horizon
            near_km = rem_km is not None and rem_km <= 1000
            if not (near_days or near_km):
                continue
        items.append({
            "type": "plan",
            "ref_id": p["id"],
            "title": f"保养 · {p['name']}",
            "subtitle": _plan_subtitle(p),
            "date": p["next_date"],
            "mileage": p["next_mileage"],
            "remaining_days": rem_days,
            "remaining_km": rem_km,
            "status": p["status"],
            "score": _score(p["status"], rem_days, rem_km),
        })

    for f in build_fixed(c, veh):
        if f["days_left"] is None or f["days_left"] > horizon:
            continue
        items.append({
            "type": "fixed",
            "ref_id": f["id"],
            "title": f"续费 · {f['name'] or fixed_label(f['category'])}",
            "subtitle": f"{fixed_label(f['category'])} · {f.get('renew_date') or f.get('end_date') or '未设置'}",
            "date": f.get("renew_date") or f.get("end_date"),
            "remaining_days": f["days_left"],
            "status": f["status"],
            "score": _score(f["status"], f["days_left"], None),
        })

    ins_days = days_until(veh.get("insurance_end"))
    if ins_days is not None and ins_days <= horizon:
        items.append({
            "type": "insurance",
            "ref_id": veh["id"],
            "title": "保险到期",
            "subtitle": f"{veh.get('insurance_company') or '保险'} · {veh.get('insurance_end')}",
            "date": veh.get("insurance_end"),
            "remaining_days": ins_days,
            "status": "overdue" if ins_days < 0 else ("soon" if ins_days <= 30 else "ok"),
            "score": _score("overdue" if ins_days < 0 else "soon", ins_days, None),
        })

    for r in rows(c, "SELECT * FROM reminders WHERE vehicle_id=? AND done=0", (veh["id"],)):
        d = days_until(r.get("due_date"))
        rem_km = round(float(r["due_mileage"]) - current, 1) if r.get("due_mileage") else None
        if d is not None and d > horizon:
            continue
        status = "overdue" if (d is not None and d < 0) or (rem_km is not None and rem_km <= 0) else "soon"
        items.append({
            "type": "reminder",
            "ref_id": r["id"],
            "title": r["title"] or "自定义提醒",
            "subtitle": r.get("note") or (f"截止 {r['due_date']}" if r.get("due_date") else "待处理"),
            "date": r.get("due_date"),
            "mileage": r.get("due_mileage"),
            "remaining_days": d,
            "remaining_km": rem_km,
            "status": status,
            "score": _score(status, d, rem_km),
        })

    for t in build_tires(c, veh):
        if t["status"] not in ("overdue", "soon"):
            continue
        pos = t.get("position") or "轮胎"
        items.append({
            "type": "tire",
            "ref_id": t["id"],
            "title": f"轮胎更换 · {pos}",
            "subtitle": f"{t.get('brand','')} {t.get('spec','')}".strip() or "轮胎寿命提醒",
            "date": t.get("next_date"),
            "mileage": t.get("next_mileage"),
            "remaining_days": t.get("remaining_days"),
            "remaining_km": t.get("remaining_km"),
            "status": t["status"],
            "score": _score(t["status"], t.get("remaining_days"), t.get("remaining_km")),
        })

    for p in build_parts(c, veh):
        if p["status"] not in ("overdue", "soon"):
            continue
        items.append({
            "type": "part",
            "ref_id": p["id"],
            "title": f"易损件 · {p.get('name','')}",
            "subtitle": f"{p.get('brand','')} {p.get('spec','')}".strip() or "寿命提醒",
            "date": p.get("next_date"),
            "mileage": p.get("next_mileage"),
            "remaining_days": p.get("remaining_days"),
            "remaining_km": p.get("remaining_km"),
            "status": p["status"],
            "score": _score(p["status"], p.get("remaining_days"), p.get("remaining_km")),
        })

    items.sort(key=lambda x: (x["score"], x["title"]))
    return items


def _score(status: str, rem_days: Optional[int], rem_km: Optional[float]) -> float:
    score = 1000.0
    if status == "overdue":
        score = -1000.0
    if rem_days is not None:
        score = min(score, rem_days)
    if rem_km is not None:
        score = min(score, rem_km / 50.0)
    return score


def _plan_subtitle(p: dict) -> str:
    parts = []
    if p.get("remaining_km") is not None:
        parts.append(f"剩余 {int(max(p['remaining_km'], 0))} km" if p["remaining_km"] >= 0 else f"已超 {int(abs(p['remaining_km']))} km")
    if p.get("remaining_days") is not None:
        parts.append(f"{p['remaining_days']} 天" if p["remaining_days"] >= 0 else f"已逾期 {abs(p['remaining_days'])} 天")
    return " · ".join(parts) or "未设置周期"


EXPENSE_LABELS = {
    "fuel": "加油", "charge": "充电", "parking": "停车费", "wash": "洗车",
    "insurance": "保险",
    "toll": "高速/过路", "accessory": "汽车用品", "fine": "违章罚款", "other": "其他",
}
FIXED_LABELS = {
    "compulsory": "交强险", "commercial": "商业险", "tax": "车船税", "inspection": "年检",
    "parking_rent": "停车月租", "loan": "车辆贷款", "rescue": "道路救援", "other": "其他",
}


def fixed_label(key: str) -> str:
    return FIXED_LABELS.get(key, key)


# ---------------------------------------------------------------------------
# 车辆
# ---------------------------------------------------------------------------
def vehicle_out(c: sqlite3.Connection, v: dict) -> dict:
    out = dict(v)
    out["summary"] = vehicle_summary(c, v)
    return out


def get_vehicle(c: sqlite3.Connection, vid: int) -> dict:
    v = one(c, "SELECT * FROM vehicles WHERE id=?", (vid,))
    if not v:
        raise HTTPException(404, "车辆不存在")
    return v


def create_vehicle(payload: VehicleIn) -> dict:
    data = payload.model_dump()
    data["brand"] = data["brand"].strip()
    data["model"] = data["model"].strip()
    if not data["brand"] and not data["model"]:
        raise HTTPException(400, "请填写品牌或车型")
    for k in ("purchase_date", "insurance_start", "insurance_end"):
        data[k] = norm_date(data.get(k))
    data["created_at"] = now_iso()
    with db() as c:
        vid = insert_row(c, "vehicles", data)
        sync_mileage(c, vid)
        v = get_vehicle(c, vid)
        # 新车辆自动带一套常用保养计划模板，以购车日期/里程作为首次基准
        if not rows(c, "SELECT id FROM plans WHERE vehicle_id=?", (vid,)):
            base_date = data.get("purchase_date") or TODAY()
            base_km = float(data.get("purchase_mileage") or 0)
            if data.get("energy_type") == "electric":
                templates = (("空调滤芯", 15000, 12), ("刹车油", 40000, 24), ("轮胎换位", 10000, 12))
            else:
                templates = (("机油机滤", 8000, 12), ("空气滤芯", 20000, 24), ("空调滤芯", 15000, 12), ("刹车油", 40000, 24))
            for name, km, months in templates:
                insert_row(c, "plans", {
                    "vehicle_id": vid, "name": name, "interval_km": km, "interval_months": months,
                    "last_date": base_date, "last_mileage": base_km,
                    "remind_km": 500, "remind_days": 30, "enabled": 1, "created_at": now_iso(),
                })
        return vehicle_out(c, v)


# ---------------------------------------------------------------------------
# 提醒 / 通知
# ---------------------------------------------------------------------------
def get_settings(c: sqlite3.Connection) -> dict:
    vals = {r["key"]: r["value"] for r in c.execute("SELECT key,value FROM settings")}
    for k, v in DEFAULT_SETTINGS.items():
        vals.setdefault(k, v)
    return vals


def post_json(url: str, payload: dict) -> None:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        resp.read()


def send_message(title: str, body: str) -> dict:
    with db() as c:
        cfg = get_settings(c)
    results = []
    bark = (cfg.get("bark_url") or "").strip()
    webhook = (cfg.get("webhook_url") or "").strip()
    if not bark and not webhook:
        return {"ok": False, "error": "未配置通知渠道", "results": []}
    if bark:
        try:
            url = f"{bark.rstrip('/')}/{urllib.parse.quote(title)}/{urllib.parse.quote(body)}"
            with urllib.request.urlopen(url, timeout=10) as resp:
                resp.read()
            results.append({"channel": "bark", "ok": True})
        except Exception as exc:  # noqa: BLE001
            results.append({"channel": "bark", "ok": False, "error": str(exc)})
    if webhook:
        try:
            post_json(webhook, {"title": title, "body": body, "text": f"{title}\n{body}"})
            results.append({"channel": "webhook", "ok": True})
        except Exception as exc:  # noqa: BLE001
            results.append({"channel": "webhook", "ok": False, "error": str(exc)})
    return {"ok": any(r["ok"] for r in results), "results": results}


def collect_notifications() -> list[dict]:
    events: list[dict] = []
    with db() as c:
        for v in rows(c, "SELECT * FROM vehicles"):
            for item in upcoming_items(c, v, horizon=60):
                if item["status"] not in ("overdue", "soon"):
                    continue
                due = item.get("date") or ""
                dedupe = f"{v['id']}:{item['type']}:{item['ref_id']}:{due}"
                events.append({
                    "vehicle_id": v["id"],
                    "kind": item["type"],
                    "title": f"{v.get('plate') or v.get('model') or '车辆'} · {item['title']}",
                    "body": item.get("subtitle") or "",
                    "dedupe_key": dedupe,
                })
    return events


def run_scan(force: bool = False) -> dict:
    events = collect_notifications()
    sent, skipped, failed = [], [], []
    with db() as c:
        cfg = get_settings(c)
        channels_ready = bool(cfg.get("bark_url") or cfg.get("webhook_url"))
        if not channels_ready and not force:
            return {"events": events, "sent": [], "skipped": len(events), "failed": [], "configured": False}
        for ev in events:
            try:
                c.execute(
                    "INSERT INTO notification_log(vehicle_id,kind,title,body,channel,ok,error,dedupe_key,created_at)"
                    " VALUES(?,?,?,?,?,?,?,?,?)",
                    (ev["vehicle_id"], ev["kind"], ev["title"], ev["body"], "", 0, "", ev["dedupe_key"], now_iso()),
                )
            except sqlite3.IntegrityError:
                skipped.append(ev["title"])
                continue
            res = send_message(ev["title"], ev["body"])
            if res["ok"]:
                c.execute(
                    "UPDATE notification_log SET ok=1, channel=?, error='' WHERE dedupe_key=?",
                    (",".join(r["channel"] for r in res.get("results", [])), ev["dedupe_key"]),
                )
                sent.append(ev["title"])
            else:
                # 发送失败时移除去重记录，下一轮仍可重试
                c.execute("DELETE FROM notification_log WHERE dedupe_key=?", (ev["dedupe_key"],))
                failed.append(ev["title"])
    return {"events": events, "sent": sent, "skipped": len(skipped), "failed": failed, "configured": True}


def run_auto_scan() -> None:
    try:
        with db() as c:
            cfg = get_settings(c)
        if cfg.get("auto_scan") == "1":
            run_scan(force=False)
    except Exception:  # noqa: BLE001
        pass


# ---------------------------------------------------------------------------
# 备份
# ---------------------------------------------------------------------------
def make_backup() -> str:
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = BACKUP_DIR / f"garage-{stamp}.db"
    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    backups = sorted(BACKUP_DIR.glob("garage-*.db"))
    for old in backups[:-10]:
        try:
            old.unlink()
        except OSError:
            pass
    return target.name


def maybe_daily_backup() -> None:
    today = date.today().isoformat().replace("-", "")
    if not any(p.name.startswith(f"garage-{today}") for p in BACKUP_DIR.glob("garage-*.db")):
        try:
            make_backup()
        except Exception:  # noqa: BLE001
            pass


async def background_loop() -> None:
    await asyncio.sleep(15)
    while True:
        try:
            run_auto_scan()
            maybe_daily_backup()
        except Exception:  # noqa: BLE001
            pass
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    maybe_daily_backup()
    task = asyncio.create_task(background_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="车库管家", version=APP_VERSION, lifespan=lifespan)

if (STATIC_DIR / "icons").exists():
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "time": now_iso(), "version": APP_VERSION}


# ---------------------------------------------------------------------------
# 登录保护
# ---------------------------------------------------------------------------
PUBLIC_PATHS = {
    "/login", "/api/login", "/api/logout", "/api/auth/status", "/api/auth/setup",
    "/api/health", "/favicon.ico", "/manifest.webmanifest",
}


@app.middleware("http")
async def no_stale_frontend(request: Request, call_next):
    """前端资源与首页每次走协商缓存，避免升级后仍加载旧版 JS。"""
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/static/") or path in ("/", "/index.html"):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.middleware("http")
async def auth_guard(request: Request, call_next):
    path = request.url.path
    if path.startswith("/static/") or path in PUBLIC_PATHS:
        return await call_next(request)
    next_path = path + (("?" + request.url.query) if request.url.query else "")
    next_quoted = urllib.parse.quote(next_path, safe="/")

    token = request.cookies.get(SESSION_COOKIE)
    with db() as c:
        configured = bool(get_auth_hash(c))
        authed = bool(configured and session_valid(c, token))

    if not configured:
        if path.startswith("/api"):
            return JSONResponse({"detail": "请先设置访问密码", "setup_required": True}, status_code=401)
        return RedirectResponse("/login?setup=1", status_code=303)

    if authed:
        return await call_next(request)

    if path.startswith("/api/export/") or path.startswith("/api/backup/file/"):
        # 浏览器直接下载的场景：跳转登录而不是返回 JSON
        return RedirectResponse("/login?next=" + next_quoted, status_code=303)

    if path.startswith("/api"):
        return JSONResponse({"detail": "未登录或登录已过期"}, status_code=401)
    return RedirectResponse("/login?next=" + next_quoted, status_code=303)


class PasswordIn(BaseModel):
    password: str = ""


class ChangePasswordIn(BaseModel):
    old_password: str = ""
    new_password: str = ""


def _validate_password(password: str) -> None:
    if len(password) < 6:
        raise HTTPException(400, "密码至少需要 6 位")
    if len(password) > 128:
        raise HTTPException(400, "密码过长")


@app.get("/api/auth/status")
def api_auth_status(request: Request) -> dict:
    token = request.cookies.get(SESSION_COOKIE)
    with db() as c:
        configured = bool(get_auth_hash(c))
        authed = bool(configured and session_valid(c, token))
    return {
        "enabled": configured,
        "authenticated": authed,
        "env_locked": bool(APP_PASSWORD),
        "setup_required": not configured,
    }


@app.post("/api/auth/setup")
def api_auth_setup(payload: PasswordIn, request: Request, response: Response) -> dict:
    _validate_password(payload.password)
    with db() as c:
        if get_auth_hash(c):
            raise HTTPException(400, "访问密码已设置，请直接登录")
        c.execute(
            "INSERT OR REPLACE INTO auth(id,password_hash,updated_at) VALUES(1,?,?)",
            (hash_password(payload.password), now_iso()),
        )
        c.execute("DELETE FROM sessions")
        token = create_session(c, request.headers.get("user-agent", ""))
    set_session_cookie(response, token)
    return {"ok": True}


@app.post("/api/login")
def api_login(payload: PasswordIn, request: Request, response: Response) -> dict:
    ip = client_ip(request)
    locked = login_locked(ip)
    if locked:
        raise HTTPException(429, f"尝试次数过多，请 {locked} 秒后再试")
    with db() as c:
        stored = get_auth_hash(c)
    if not stored:
        raise HTTPException(400, "尚未设置访问密码")
    if not verify_password(payload.password, stored):
        record_login_fail(ip)
        remain = MAX_LOGIN_FAILS - int(LOGIN_FAILS.get(ip, {}).get("count", 0))
        if remain <= 0:
            raise HTTPException(429, f"尝试次数过多，请 {LOCK_SECONDS} 秒后再试")
        raise HTTPException(401, "密码不正确")
    clear_login_fail(ip)
    with db() as c:
        c.execute("DELETE FROM sessions WHERE expires_at<=?", (datetime.now().strftime("%Y-%m-%d %H:%M:%S"),))
        token = create_session(c, request.headers.get("user-agent", ""))
    set_session_cookie(response, token)
    return {"ok": True}


@app.post("/api/auth/change")
def api_auth_change(payload: ChangePasswordIn, request: Request, response: Response) -> dict:
    if APP_PASSWORD:
        raise HTTPException(400, "密码由环境变量 APP_PASSWORD 管理，请修改部署配置后重启")
    _validate_password(payload.new_password)
    with db() as c:
        stored = get_auth_hash(c)
        if not stored:
            raise HTTPException(400, "尚未设置访问密码")
        if not verify_password(payload.old_password, stored):
            raise HTTPException(401, "原密码不正确")
        c.execute(
            "UPDATE auth SET password_hash=?, updated_at=? WHERE id=1",
            (hash_password(payload.new_password), now_iso()),
        )
        c.execute("DELETE FROM sessions")
        token = create_session(c, request.headers.get("user-agent", ""))
    set_session_cookie(response, token)
    return {"ok": True}


@app.post("/api/logout")
def api_logout(request: Request, response: Response) -> dict:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with db() as c:
            c.execute("DELETE FROM sessions WHERE token=?", (token,))
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@app.get("/login")
def login_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "login.html")


# ---------------------------------------------------------------------------
# API：车辆
# ---------------------------------------------------------------------------
@app.get("/api/vehicles")
def list_vehicles() -> dict:
    with db() as c:
        items = []
        for v in rows(c, "SELECT * FROM vehicles ORDER BY id"):
            items.append(vehicle_out(c, v))
        return {"vehicles": items}


@app.post("/api/vehicles")
def api_create_vehicle(payload: VehicleIn) -> dict:
    return create_vehicle(payload)


@app.get("/api/vehicles/{vid}")
def api_get_vehicle(vid: int) -> dict:
    with db() as c:
        v = vehicle_out(c, get_vehicle(c, vid))
        v["docs"] = rows(c, "SELECT * FROM vehicle_docs WHERE vehicle_id=? ORDER BY id DESC", (vid,))
        return v


@app.put("/api/vehicles/{vid}")
def api_update_vehicle(vid: int, payload: VehicleIn) -> dict:
    data = payload.model_dump()
    for k in ("purchase_date", "insurance_start", "insurance_end"):
        data[k] = norm_date(data.get(k))
    with db() as c:
        get_vehicle(c, vid)
        update_row(c, "vehicles", vid, data)
        sync_mileage(c, vid)
        return vehicle_out(c, get_vehicle(c, vid))


@app.delete("/api/vehicles/{vid}")
def api_delete_vehicle(vid: int) -> dict:
    with db() as c:
        get_vehicle(c, vid)
        for table in ("expenses", "maintenance", "maintenance_items", "plans", "tires",
                      "tire_rotations", "parts", "fixed_costs", "mileage_logs", "reminders",
                      "vehicle_docs"):
            c.execute(f"DELETE FROM {table} WHERE vehicle_id=?", (vid,))
        c.execute("DELETE FROM vehicles WHERE id=?", (vid,))
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：文件
# ---------------------------------------------------------------------------
def save_upload(upload: UploadFile) -> dict:
    name = upload.filename or "file"
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(400, "仅支持 jpg/png/webp/gif/pdf/heic 文件")
    raw = upload.file.read()
    if not raw:
        raise HTTPException(400, "文件为空")
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(400, "文件不能超过 12MB")
    filename = f"{uuid.uuid4().hex}{ext}"
    (UPLOAD_DIR / filename).write_bytes(raw)
    return {"url": f"/uploads/{filename}", "name": name, "size": len(raw)}


@app.post("/api/upload")
def api_upload(file: UploadFile = File(...)) -> dict:
    return save_upload(file)


@app.post("/api/vehicles/{vid}/docs")
def api_add_doc(vid: int, file: UploadFile = File(...), kind: str = Form("other"), name: str = Form("")) -> dict:
    info = save_upload(file)
    with db() as c:
        get_vehicle(c, vid)
        doc_id = insert_row(c, "vehicle_docs", {
            "vehicle_id": vid, "kind": kind, "name": name or info["name"], "url": info["url"],
            "created_at": now_iso(),
        })
        return one(c, "SELECT * FROM vehicle_docs WHERE id=?", (doc_id,))


@app.get("/api/vehicles/{vid}/docs")
def api_list_docs(vid: int) -> dict:
    with db() as c:
        return {"items": rows(c, "SELECT * FROM vehicle_docs WHERE vehicle_id=? ORDER BY id DESC", (vid,))}


@app.delete("/api/docs/{doc_id}")
def api_delete_doc(doc_id: int) -> dict:
    with db() as c:
        c.execute("DELETE FROM vehicle_docs WHERE id=?", (doc_id,))
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：日常支出
# ---------------------------------------------------------------------------
def expense_payload(p: ExpenseIn) -> dict:
    data = p.model_dump()
    data["date"] = norm_date(data.get("date")) or TODAY()
    data["amount"] = round(float(data.get("amount") or 0), 2)
    amount = data["amount"]
    if data["category"] in ("fuel", "charge"):
        volume = data.get("volume")
        unit_price = data.get("unit_price")
        if amount and unit_price and not volume:
            data["volume"] = round(amount / float(unit_price), 2)
        if amount and volume and not unit_price:
            data["unit_price"] = round(amount / float(volume), 3)
        if not amount and volume and unit_price:
            data["amount"] = round(float(volume) * float(unit_price), 2)
    if data["category"] == "fuel" and not data.get("unit"):
        data["unit"] = "L"
    if data["category"] == "charge" and not data.get("unit"):
        data["unit"] = "kWh"
    data["created_at"] = now_iso()
    return data


@app.get("/api/vehicles/{vid}/expenses")
def api_list_expenses(
    vid: int,
    category: str = "",
    start: str = "",
    end: str = "",
    q: str = "",
    min_amount: Optional[float] = None,
    max_amount: Optional[float] = None,
    sort: str = "date_desc",
    limit: int = 200,
) -> dict:
    clauses = ["vehicle_id=?"]
    params: list[Any] = [vid]
    s, e = norm_date(start), norm_date(end)
    if s:
        clauses.append("date>=?")
        params.append(s)
    if e:
        clauses.append("date<=?")
        params.append(e)
    if q:
        clauses.append("(merchant LIKE ? OR note LIKE ? OR fuel_grade LIKE ?)")
        params += [f"%{q}%", f"%{q}%", f"%{q}%"]
    if min_amount is not None:
        clauses.append("amount>=?")
        params.append(min_amount)
    if max_amount is not None:
        clauses.append("amount<=?")
        params.append(max_amount)
    # 分类小计：不含分类条件，其余筛选（日期/关键词/金额）照常生效
    base_where = " AND ".join(clauses)
    base_params = list(params)
    if category:
        clauses.append("category=?")
        params.append(category)
    order = {
        "date_desc": "date DESC, id DESC",
        "date_asc": "date ASC, id ASC",
        "amount_desc": "amount DESC",
        "amount_asc": "amount ASC",
        "mileage_desc": "mileage DESC",
    }.get(sort, "date DESC, id DESC")
    where = " AND ".join(clauses)
    with db() as c:
        items = rows(c, f"SELECT * FROM expenses WHERE {where} ORDER BY {order} LIMIT ?", tuple(params + [max(1, min(limit, 2000))]))
        if any(i["category"] in ("fuel", "charge") for i in items):
            all_exp = rows(c, "SELECT * FROM expenses WHERE vehicle_id=?", (vid,))
            metrics = energy_metrics(all_exp, "fuel")
            metrics.update(energy_metrics(all_exp, "charge"))
            for i in items:
                i["energy"] = metrics.get(i["id"])
        agg = c.execute(f"SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM expenses WHERE {where}", tuple(params)).fetchone()
        cat_rows = c.execute(
            f"SELECT category, COUNT(*) n, COALESCE(SUM(amount),0) s FROM expenses WHERE {base_where} GROUP BY category",
            tuple(base_params),
        ).fetchall()
        category_totals = {
            r["category"]: {"count": r["n"], "total": round(float(r["s"] or 0), 2)}
            for r in cat_rows
        }
        grand_total = round(sum(v["total"] for v in category_totals.values()), 2)
        return {
            "items": items,
            "summary": {"count": agg["n"], "total": round(agg["s"], 2)},
            "category_totals": category_totals,
            "grand": {"count": sum(v["count"] for v in category_totals.values()), "total": grand_total},
        }


@app.post("/api/vehicles/{vid}/expenses")
def api_create_expense(vid: int, payload: ExpenseIn) -> dict:
    data = expense_payload(payload)
    data["vehicle_id"] = vid
    with db() as c:
        get_vehicle(c, vid)
        eid = insert_row(c, "expenses", data)
        sync_mileage(c, vid)
        return one(c, "SELECT * FROM expenses WHERE id=?", (eid,))


@app.put("/api/expenses/{eid}")
def api_update_expense(eid: int, payload: ExpenseIn) -> dict:
    data = expense_payload(payload)
    with db() as c:
        row = one(c, "SELECT * FROM expenses WHERE id=?", (eid,))
        if not row:
            raise HTTPException(404, "记录不存在")
        update_row(c, "expenses", eid, data)
        sync_mileage(c, row["vehicle_id"])
        return one(c, "SELECT * FROM expenses WHERE id=?", (eid,))


@app.delete("/api/expenses/{eid}")
def api_delete_expense(eid: int) -> dict:
    with db() as c:
        row = one(c, "SELECT vehicle_id FROM expenses WHERE id=?", (eid,))
        c.execute("DELETE FROM expenses WHERE id=?", (eid,))
        if row:
            sync_mileage(c, row["vehicle_id"])
        return {"ok": True}


@app.get("/api/vehicles/{vid}/energy")
def api_energy(vid: int, category: str = "fuel", limit: int = 50) -> dict:
    """加油/充电记录 + 单次区间油耗/电耗与整体统计。"""
    if category not in ("fuel", "charge"):
        raise HTTPException(400, "category 仅支持 fuel 或 charge")
    with db() as c:
        get_vehicle(c, vid)
        exp = rows(c, "SELECT * FROM expenses WHERE vehicle_id=?", (vid,))
    items = [e for e in exp if e["category"] == category]
    metrics = energy_metrics(exp, category)
    for e in items:
        e["energy"] = metrics.get(e["id"])
    items.sort(key=lambda e: ((e.get("date") or ""), e["id"]), reverse=True)
    return {
        "items": items[: max(1, min(limit, 500))],
        "summary": energy_stats(exp, category),
        "last": items[0] if items else None,
    }


# ---------------------------------------------------------------------------
# API：维修保养
# ---------------------------------------------------------------------------
def save_maintenance(c: sqlite3.Connection, vid: int, payload: MaintenanceIn, mid: Optional[int] = None) -> int:
    veh = get_vehicle(c, vid)
    items = [it.model_dump() for it in payload.items if (it.name or "").strip()]
    parts_cost = round(sum(float(it["qty"] or 1) * float(it["unit_price"] or 0) for it in items), 2)
    labor_cost = round(float(payload.labor_cost or 0), 2)
    total = payload.cost if payload.cost not in (None, 0) else round(parts_cost + labor_cost, 2)
    summary = payload.items_summary.strip() or "、".join(it["name"] for it in items)
    data = {
        "vehicle_id": vid,
        "date": norm_date(payload.date) or TODAY(),
        "mileage": payload.mileage,
        "shop": payload.shop,
        "cost": round(float(total or 0), 2),
        "labor_cost": labor_cost,
        "parts_cost": parts_cost,
        "items_summary": summary,
        "note": payload.note,
        "photos": json.dumps(payload.photos, ensure_ascii=False),
        "condition_before": payload.condition_before,
        "condition_after": payload.condition_after,
        "created_at": now_iso(),
    }
    if mid:
        update_row(c, "maintenance", mid, data)
        c.execute("DELETE FROM maintenance_items WHERE maintenance_id=?", (mid,))
    else:
        mid = insert_row(c, "maintenance", data)
    for it in items:
        it.update({
            "maintenance_id": mid, "vehicle_id": vid,
            "amount": round(float(it["qty"] or 1) * float(it["unit_price"] or 0), 2),
        })
        insert_row(c, "maintenance_items", it)
    # 自动推进同名保养计划
    for plan in rows(c, "SELECT * FROM plans WHERE vehicle_id=?", (vid,)):
        if plan["name"] and plan["name"] in (summary + " " + " ".join(i["name"] for i in items)):
            if plan["last_date"] and (plan["last_date"] or "") > data["date"]:
                continue
            c.execute(
                "UPDATE plans SET last_date=?, last_mileage=? WHERE id=?",
                (data["date"], data["mileage"] or veh["current_mileage"], plan["id"]),
            )
    sync_mileage(c, vid)
    return mid


@app.get("/api/vehicles/{vid}/maintenance")
def api_list_maintenance(vid: int, q: str = "", start: str = "", end: str = "") -> dict:
    clauses = ["vehicle_id=?"]
    params: list[Any] = [vid]
    if q:
        clauses.append("(items_summary LIKE ? OR shop LIKE ? OR note LIKE ?)")
        params += [f"%{q}%", f"%{q}%", f"%{q}%"]
    s, e = norm_date(start), norm_date(end)
    if s:
        clauses.append("date>=?")
        params.append(s)
    if e:
        clauses.append("date<=?")
        params.append(e)
    with db() as c:
        items = rows(c, f"SELECT * FROM maintenance WHERE {' AND '.join(clauses)} ORDER BY date DESC, id DESC", tuple(params))
        ids = [m["id"] for m in items]
        item_map: dict[int, list] = {}
        if ids:
            qs = ",".join("?" * len(ids))
            for mi in rows(c, f"SELECT * FROM maintenance_items WHERE maintenance_id IN ({qs})", tuple(ids)):
                item_map.setdefault(mi["maintenance_id"], []).append(mi)
        for m in items:
            m["photos"] = json.loads(m.get("photos") or "[]")
            m["items"] = item_map.get(m["id"], [])
        total = sum(maintenance_total(m) for m in items)
        return {"items": items, "summary": {"count": len(items), "total": round(total, 2)}}


def maint_out(c: sqlite3.Connection, mid: int) -> dict:
    m = one(c, "SELECT * FROM maintenance WHERE id=?", (mid,))
    if not m:
        raise HTTPException(404, "记录不存在")
    m["photos"] = json.loads(m.get("photos") or "[]")
    m["items"] = rows(c, "SELECT * FROM maintenance_items WHERE maintenance_id=?", (mid,))
    return m


@app.get("/api/maintenance/{mid}")
def api_get_maintenance(mid: int) -> dict:
    with db() as c:
        return maint_out(c, mid)


@app.post("/api/vehicles/{vid}/maintenance")
def api_create_maintenance(vid: int, payload: MaintenanceIn) -> dict:
    with db() as c:
        mid = save_maintenance(c, vid, payload)
        return maint_out(c, mid)


@app.put("/api/maintenance/{mid}")
def api_update_maintenance(mid: int, payload: MaintenanceIn) -> dict:
    with db() as c:
        m = one(c, "SELECT vehicle_id FROM maintenance WHERE id=?", (mid,))
        if not m:
            raise HTTPException(404, "记录不存在")
        save_maintenance(c, m["vehicle_id"], payload, mid=mid)
        return maint_out(c, mid)


@app.delete("/api/maintenance/{mid}")
def api_delete_maintenance(mid: int) -> dict:
    with db() as c:
        row = one(c, "SELECT vehicle_id FROM maintenance WHERE id=?", (mid,))
        c.execute("DELETE FROM maintenance_items WHERE maintenance_id=?", (mid,))
        c.execute("DELETE FROM maintenance WHERE id=?", (mid,))
        if row:
            sync_mileage(c, row["vehicle_id"])
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：保养计划
# ---------------------------------------------------------------------------
@app.get("/api/vehicles/{vid}/plans")
def api_list_plans(vid: int) -> dict:
    with db() as c:
        veh = get_vehicle(c, vid)
        return {"items": build_plans(c, veh)}


@app.post("/api/vehicles/{vid}/plans")
def api_create_plan(vid: int, payload: PlanIn) -> dict:
    data = payload.model_dump()
    data["last_date"] = norm_date(data.get("last_date"))
    data["vehicle_id"] = vid
    data["created_at"] = now_iso()
    if not data["name"].strip():
        raise HTTPException(400, "请填写保养项目名称")
    with db() as c:
        veh = get_vehicle(c, vid)
        pid = insert_row(c, "plans", data)
        p = one(c, "SELECT * FROM plans WHERE id=?", (pid,))
        return derive_plan(p, veh, latest_maintenance_for(c, vid, p["name"]))


@app.put("/api/plans/{pid}")
def api_update_plan(pid: int, payload: PlanIn) -> dict:
    data = payload.model_dump()
    data["last_date"] = norm_date(data.get("last_date"))
    with db() as c:
        p = one(c, "SELECT * FROM plans WHERE id=?", (pid,))
        if not p:
            raise HTTPException(404, "计划不存在")
        update_row(c, "plans", pid, data)
        veh = get_vehicle(c, p["vehicle_id"])
        p = one(c, "SELECT * FROM plans WHERE id=?", (pid,))
        return derive_plan(p, veh, latest_maintenance_for(c, p["vehicle_id"], p["name"]))


@app.post("/api/plans/{pid}/done")
def api_plan_done(pid: int, payload: dict = Body(default={})) -> dict:
    with db() as c:
        p = one(c, "SELECT * FROM plans WHERE id=?", (pid,))
        if not p:
            raise HTTPException(404, "计划不存在")
        d = norm_date(payload.get("date")) or TODAY()
        veh = get_vehicle(c, p["vehicle_id"])
        km = payload.get("mileage") or veh["current_mileage"]
        c.execute("UPDATE plans SET last_date=?, last_mileage=? WHERE id=?", (d, km, pid))
        p = one(c, "SELECT * FROM plans WHERE id=?", (pid,))
        return derive_plan(p, veh, None)


@app.delete("/api/plans/{pid}")
def api_delete_plan(pid: int) -> dict:
    with db() as c:
        c.execute("DELETE FROM plans WHERE id=?", (pid,))
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：轮胎 / 易损件
# ---------------------------------------------------------------------------
@app.get("/api/vehicles/{vid}/tires")
def api_list_tires(vid: int) -> dict:
    with db() as c:
        return {"items": build_tires(c, get_vehicle(c, vid))}


@app.post("/api/vehicles/{vid}/tires")
def api_create_tire(vid: int, payload: TireIn) -> dict:
    data = payload.model_dump()
    for k in ("prod_date", "purchase_date", "install_date"):
        data[k] = norm_date(data.get(k))
    data["vehicle_id"] = vid
    data["created_at"] = now_iso()
    with db() as c:
        get_vehicle(c, vid)
        tid = insert_row(c, "tires", data)
        sync_mileage(c, vid)
        return next(t for t in build_tires(c, get_vehicle(c, vid)) if t["id"] == tid)


@app.put("/api/tires/{tid}")
def api_update_tire(tid: int, payload: TireIn) -> dict:
    data = payload.model_dump()
    for k in ("prod_date", "purchase_date", "install_date"):
        data[k] = norm_date(data.get(k))
    with db() as c:
        t = one(c, "SELECT * FROM tires WHERE id=?", (tid,))
        if not t:
            raise HTTPException(404, "轮胎不存在")
        update_row(c, "tires", tid, data)
        sync_mileage(c, t["vehicle_id"])
        return next(x for x in build_tires(c, get_vehicle(c, t["vehicle_id"])) if x["id"] == tid)


@app.delete("/api/tires/{tid}")
def api_delete_tire(tid: int) -> dict:
    with db() as c:
        c.execute("DELETE FROM tire_rotations WHERE tire_id=?", (tid,))
        c.execute("DELETE FROM tires WHERE id=?", (tid,))
        return {"ok": True}


@app.post("/api/tires/{tid}/rotations")
def api_add_rotation(tid: int, payload: RotationIn) -> dict:
    with db() as c:
        t = one(c, "SELECT * FROM tires WHERE id=?", (tid,))
        if not t:
            raise HTTPException(404, "轮胎不存在")
        rid = insert_row(c, "tire_rotations", {
            "tire_id": tid, "vehicle_id": t["vehicle_id"],
            "date": norm_date(payload.date) or TODAY(),
            "mileage": payload.mileage, "from_pos": payload.from_pos or t.get("position", ""),
            "to_pos": payload.to_pos, "note": payload.note, "created_at": now_iso(),
        })
        if payload.to_pos:
            c.execute("UPDATE tires SET position=? WHERE id=?", (payload.to_pos, tid))
        sync_mileage(c, t["vehicle_id"])
        return one(c, "SELECT * FROM tire_rotations WHERE id=?", (rid,))


@app.get("/api/vehicles/{vid}/parts")
def api_list_parts(vid: int) -> dict:
    with db() as c:
        return {"items": build_parts(c, get_vehicle(c, vid))}


@app.post("/api/vehicles/{vid}/parts")
def api_create_part(vid: int, payload: PartIn) -> dict:
    data = payload.model_dump()
    for k in ("purchase_date", "install_date"):
        data[k] = norm_date(data.get(k))
    data["vehicle_id"] = vid
    data["created_at"] = now_iso()
    with db() as c:
        get_vehicle(c, vid)
        pid = insert_row(c, "parts", data)
        sync_mileage(c, vid)
        return next(p for p in build_parts(c, get_vehicle(c, vid)) if p["id"] == pid)


@app.put("/api/parts/{pid}")
def api_update_part(pid: int, payload: PartIn) -> dict:
    data = payload.model_dump()
    for k in ("purchase_date", "install_date"):
        data[k] = norm_date(data.get(k))
    with db() as c:
        p = one(c, "SELECT * FROM parts WHERE id=?", (pid,))
        if not p:
            raise HTTPException(404, "配件不存在")
        update_row(c, "parts", pid, data)
        sync_mileage(c, p["vehicle_id"])
        return next(x for x in build_parts(c, get_vehicle(c, p["vehicle_id"])) if x["id"] == pid)


@app.delete("/api/parts/{pid}")
def api_delete_part(pid: int) -> dict:
    with db() as c:
        c.execute("DELETE FROM parts WHERE id=?", (pid,))
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：固定支出
# ---------------------------------------------------------------------------
@app.get("/api/vehicles/{vid}/fixed")
def api_list_fixed(vid: int) -> dict:
    with db() as c:
        items = build_fixed(c, get_vehicle(c, vid))
        return {"items": items, "summary": {"total": round(sum(i["amount"] or 0 for i in items), 2)}}


@app.post("/api/vehicles/{vid}/fixed")
def api_create_fixed(vid: int, payload: FixedIn) -> dict:
    data = payload.model_dump()
    for k in ("pay_date", "start_date", "end_date", "renew_date"):
        data[k] = norm_date(data.get(k))
    data["vehicle_id"] = vid
    data["created_at"] = now_iso()
    with db() as c:
        get_vehicle(c, vid)
        fid = insert_row(c, "fixed_costs", data)
        return next(f for f in build_fixed(c, get_vehicle(c, vid)) if f["id"] == fid)


@app.put("/api/fixed/{fid}")
def api_update_fixed(fid: int, payload: FixedIn) -> dict:
    data = payload.model_dump()
    for k in ("pay_date", "start_date", "end_date", "renew_date"):
        data[k] = norm_date(data.get(k))
    with db() as c:
        f = one(c, "SELECT * FROM fixed_costs WHERE id=?", (fid,))
        if not f:
            raise HTTPException(404, "记录不存在")
        update_row(c, "fixed_costs", fid, data)
        return next(x for x in build_fixed(c, get_vehicle(c, f["vehicle_id"])) if x["id"] == fid)


@app.delete("/api/fixed/{fid}")
def api_delete_fixed(fid: int) -> dict:
    with db() as c:
        c.execute("DELETE FROM fixed_costs WHERE id=?", (fid,))
        return {"ok": True}


@app.post("/api/fixed/{fid}/renew")
def api_renew_fixed(fid: int, payload: dict = Body(default={})) -> dict:
    with db() as c:
        f = one(c, "SELECT * FROM fixed_costs WHERE id=?", (fid,))
        if not f:
            raise HTTPException(404, "记录不存在")
        months = int(payload.get("cycle_months") or f.get("cycle_months") or 12)
        base = norm_date(payload.get("date")) or TODAY()

        def shift(value: Optional[str]) -> Optional[str]:
            d = norm_date(value)
            return add_months(date.fromisoformat(d), months).isoformat() if d else None

        data = {
            "pay_date": base,
            "start_date": shift(f.get("start_date")) or base,
            "end_date": shift(f.get("end_date")),
            "renew_date": shift(f.get("renew_date") or f.get("end_date")),
            "amount": float(payload.get("amount") or f.get("amount") or 0),
        }
        update_row(c, "fixed_costs", fid, data)
        return next(x for x in build_fixed(c, get_vehicle(c, f["vehicle_id"])) if x["id"] == fid)


# ---------------------------------------------------------------------------
# API：里程
# ---------------------------------------------------------------------------
@app.get("/api/vehicles/{vid}/mileage")
def api_list_mileage(vid: int) -> dict:
    with db() as c:
        items = rows(c, "SELECT * FROM mileage_logs WHERE vehicle_id=? ORDER BY date DESC, id DESC", (vid,))
        return {"items": items}


@app.post("/api/vehicles/{vid}/mileage")
def api_create_mileage(vid: int, payload: MileageIn) -> dict:
    if payload.end_mileage is None:
        raise HTTPException(400, "请填写结束里程")
    start_km = payload.start_mileage
    distance = round(float(payload.end_mileage) - float(start_km), 1) if start_km is not None else None
    if distance is not None and distance < 0:
        raise HTTPException(400, "结束里程不能小于起始里程")
    with db() as c:
        veh = get_vehicle(c, vid)
        data = {
            "vehicle_id": vid, "date": norm_date(payload.date) or TODAY(),
            "start_mileage": start_km, "end_mileage": payload.end_mileage,
            "distance": distance if distance is not None else round(float(payload.end_mileage) - float(veh["current_mileage"] or 0), 1),
            "note": payload.note, "created_at": now_iso(),
        }
        lid = insert_row(c, "mileage_logs", data)
        sync_mileage(c, vid)
        return one(c, "SELECT * FROM mileage_logs WHERE id=?", (lid,))


@app.put("/api/mileage/{lid}")
def api_update_mileage(lid: int, payload: MileageIn) -> dict:
    with db() as c:
        row = one(c, "SELECT * FROM mileage_logs WHERE id=?", (lid,))
        if not row:
            raise HTTPException(404, "记录不存在")
        distance = None
        if payload.start_mileage is not None and payload.end_mileage is not None:
            distance = round(float(payload.end_mileage) - float(payload.start_mileage), 1)
            if distance < 0:
                raise HTTPException(400, "结束里程不能小于起始里程")
        update_row(c, "mileage_logs", lid, {
            "date": norm_date(payload.date) or row["date"],
            "start_mileage": payload.start_mileage,
            "end_mileage": payload.end_mileage,
            "distance": distance if distance is not None else row["distance"],
            "note": payload.note,
        })
        sync_mileage(c, row["vehicle_id"])
        return one(c, "SELECT * FROM mileage_logs WHERE id=?", (lid,))


@app.delete("/api/mileage/{lid}")
def api_delete_mileage(lid: int) -> dict:
    with db() as c:
        row = one(c, "SELECT vehicle_id FROM mileage_logs WHERE id=?", (lid,))
        c.execute("DELETE FROM mileage_logs WHERE id=?", (lid,))
        if row:
            sync_mileage(c, row["vehicle_id"])
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：自定义提醒
# ---------------------------------------------------------------------------
@app.get("/api/vehicles/{vid}/reminders")
def api_list_reminders(vid: int) -> dict:
    with db() as c:
        items = rows(c, "SELECT * FROM reminders WHERE vehicle_id=? ORDER BY done, COALESCE(due_date,'9999')", (vid,))
        for r in items:
            r["days_left"] = days_until(r.get("due_date"))
        return {"items": items}


@app.post("/api/vehicles/{vid}/reminders")
def api_create_reminder(vid: int, payload: ReminderIn) -> dict:
    data = payload.model_dump()
    data["due_date"] = norm_date(data.get("due_date"))
    data["vehicle_id"] = vid
    data["created_at"] = now_iso()
    if not data["title"].strip():
        raise HTTPException(400, "请填写提醒标题")
    with db() as c:
        get_vehicle(c, vid)
        rid = insert_row(c, "reminders", data)
        return one(c, "SELECT * FROM reminders WHERE id=?", (rid,))


@app.put("/api/reminders/{rid}")
def api_update_reminder(rid: int, payload: ReminderIn) -> dict:
    data = payload.model_dump()
    data["due_date"] = norm_date(data.get("due_date"))
    with db() as c:
        if not one(c, "SELECT id FROM reminders WHERE id=?", (rid,)):
            raise HTTPException(404, "提醒不存在")
        update_row(c, "reminders", rid, data)
        return one(c, "SELECT * FROM reminders WHERE id=?", (rid,))


@app.delete("/api/reminders/{rid}")
def api_delete_reminder(rid: int) -> dict:
    with db() as c:
        c.execute("DELETE FROM reminders WHERE id=?", (rid,))
        return {"ok": True}


# ---------------------------------------------------------------------------
# API：单条读取（编辑表单回填）
# ---------------------------------------------------------------------------
@app.get("/api/expenses/{eid}")
def api_get_expense(eid: int) -> dict:
    with db() as c:
        row = one(c, "SELECT * FROM expenses WHERE id=?", (eid,))
        if not row:
            raise HTTPException(404, "记录不存在")
        return row


@app.get("/api/plans/{pid}")
def api_get_plan(pid: int) -> dict:
    with db() as c:
        p = one(c, "SELECT * FROM plans WHERE id=?", (pid,))
        if not p:
            raise HTTPException(404, "计划不存在")
        veh = get_vehicle(c, p["vehicle_id"])
        return derive_plan(p, veh, latest_maintenance_for(c, p["vehicle_id"], p["name"]))


@app.get("/api/tires/{tid}")
def api_get_tire(tid: int) -> dict:
    with db() as c:
        t = one(c, "SELECT * FROM tires WHERE id=?", (tid,))
        if not t:
            raise HTTPException(404, "轮胎不存在")
        t["rotations"] = rows(c, "SELECT * FROM tire_rotations WHERE tire_id=? ORDER BY date DESC, id DESC", (tid,))
        return t


@app.get("/api/parts/{pid}")
def api_get_part(pid: int) -> dict:
    with db() as c:
        p = one(c, "SELECT * FROM parts WHERE id=?", (pid,))
        if not p:
            raise HTTPException(404, "配件不存在")
        return p


@app.get("/api/fixed/{fid}")
def api_get_fixed(fid: int) -> dict:
    with db() as c:
        f = one(c, "SELECT * FROM fixed_costs WHERE id=?", (fid,))
        if not f:
            raise HTTPException(404, "记录不存在")
        f["days_left"] = days_until(f.get("renew_date") or f.get("end_date"))
        return f


@app.get("/api/mileage/{lid}")
def api_get_mileage(lid: int) -> dict:
    with db() as c:
        m = one(c, "SELECT * FROM mileage_logs WHERE id=?", (lid,))
        if not m:
            raise HTTPException(404, "记录不存在")
        return m


@app.get("/api/reminders/{rid}")
def api_get_reminder(rid: int) -> dict:
    with db() as c:
        r = one(c, "SELECT * FROM reminders WHERE id=?", (rid,))
        if not r:
            raise HTTPException(404, "提醒不存在")
        return r


# ---------------------------------------------------------------------------
# API：仪表盘 / 时间线 / 统计
# ---------------------------------------------------------------------------
@app.get("/api/vehicles/{vid}/dashboard")
def api_dashboard(vid: int) -> dict:
    with db() as c:
        veh = get_vehicle(c, vid)
        stats = compute_stats(c, vid)
        month_start = date.today().replace(day=1).isoformat()
        month_stats = compute_stats(c, vid, month_start, date.today().isoformat())
        plans = build_plans(c, veh)
        plans.sort(key=lambda p: {"overdue": 0, "soon": 1, "ok": 2}.get(p["status"], 3))
        mileage = rows(c, "SELECT date, end_mileage FROM mileage_logs WHERE vehicle_id=? ORDER BY date DESC LIMIT 12", (vid,))
        mileage = list(reversed(mileage))
        exp = rows(c, "SELECT * FROM expenses WHERE vehicle_id=? ORDER BY date DESC, id DESC LIMIT 6", (vid,))
        month_events = (
            c.execute("SELECT COUNT(*) n FROM expenses WHERE vehicle_id=? AND date>=?", (vid, month_start)).fetchone()["n"]
            + c.execute("SELECT COUNT(*) n FROM maintenance WHERE vehicle_id=? AND date>=?", (vid, month_start)).fetchone()["n"]
            + c.execute(
                "SELECT COUNT(*) n FROM fixed_costs WHERE vehicle_id=? AND COALESCE(pay_date,start_date)>=?",
                (vid, month_start),
            ).fetchone()["n"]
        )
        return {
            "vehicle": veh,
            "stats": stats,
            "month": {"cost": month_stats["period_cost"], "count": month_events},
            "upcoming": upcoming_items(c, veh)[:8],
            "plans": plans[:5],
            "recent_expenses": exp,
            "mileage_trend": mileage,
            "energy": stats["primary_energy"],
        }


@app.get("/api/vehicles/{vid}/timeline")
def api_timeline(vid: int, limit: int = 150) -> dict:
    with db() as c:
        veh = get_vehicle(c, vid)
        items: list[dict] = []
        for e in rows(c, "SELECT * FROM expenses WHERE vehicle_id=?", (vid,)):
            items.append({
                "date": e["date"], "type": "expense", "category": e["category"],
                "title": EXPENSE_LABELS.get(e["category"], e["category"]),
                "subtitle": e.get("merchant") or e.get("note") or "",
                "amount": e["amount"], "mileage": e.get("mileage"), "ref_id": e["id"],
            })
        for m in rows(c, "SELECT * FROM maintenance WHERE vehicle_id=?", (vid,)):
            items.append({
                "date": m["date"], "type": "maintenance", "category": "maintenance",
                "title": "维修保养", "subtitle": m.get("items_summary") or m.get("shop") or "",
                "amount": maintenance_total(m), "mileage": m.get("mileage"), "ref_id": m["id"],
            })
        for f in rows(c, "SELECT * FROM fixed_costs WHERE vehicle_id=?", (vid,)):
            items.append({
                "date": f.get("pay_date") or f.get("start_date") or "", "type": "fixed",
                "category": "fixed", "title": f.get("name") or fixed_label(f["category"]),
                "subtitle": fixed_label(f["category"]), "amount": f["amount"], "ref_id": f["id"],
            })
        for t in rows(c, "SELECT * FROM tires WHERE vehicle_id=?", (vid,)):
            if t.get("install_date"):
                items.append({
                    "date": t["install_date"], "type": "tire", "category": "tire",
                    "title": f"安装轮胎 {t.get('position') or ''}".strip(),
                    "subtitle": f"{t.get('brand','')} {t.get('model','')}".strip(),
                    "amount": t.get("price") or 0, "mileage": t.get("install_mileage"), "ref_id": t["id"],
                })
        for p in rows(c, "SELECT * FROM parts WHERE vehicle_id=?", (vid,)):
            if p.get("install_date"):
                items.append({
                    "date": p["install_date"], "type": "part", "category": "part",
                    "title": f"更换 {p.get('name','')}", "subtitle": f"{p.get('brand','')} {p.get('spec','')}".strip(),
                    "amount": p.get("price") or 0, "mileage": p.get("install_mileage"), "ref_id": p["id"],
                })
        items.sort(key=lambda x: (x["date"] or "", x.get("ref_id") or 0), reverse=True)
        return {"items": items[: max(1, min(limit, 1000))]}


@app.get("/api/vehicles/{vid}/stats")
def api_stats(vid: int, start: str = "", end: str = "", period: str = "all") -> dict:
    today = date.today()
    if period == "month":
        start = today.replace(day=1).isoformat()
        end = today.isoformat()
    elif period == "quarter":
        q_start_month = (today.month - 1) // 3 * 3 + 1
        start = date(today.year, q_start_month, 1).isoformat()
        end = today.isoformat()
    elif period == "year":
        start = date(today.year, 1, 1).isoformat()
        end = today.isoformat()
    with db() as c:
        return compute_stats(c, vid, start or None, end or None)


# ---------------------------------------------------------------------------
# API：导出
# ---------------------------------------------------------------------------
def dataset_rows(c: sqlite3.Connection, vid: Optional[int]) -> dict[str, list[dict]]:
    flt = " WHERE vehicle_id=?" if vid else ""
    params = (vid,) if vid else ()
    return {
        "expenses": rows(c, f"SELECT * FROM expenses{flt} ORDER BY date DESC", params),
        "maintenance": rows(c, f"SELECT * FROM maintenance{flt} ORDER BY date DESC", params),
        "fixed_costs": rows(c, f"SELECT * FROM fixed_costs{flt} ORDER BY id DESC", params),
        "mileage_logs": rows(c, f"SELECT * FROM mileage_logs{flt} ORDER BY date DESC", params),
        "tires": rows(c, f"SELECT * FROM tires{flt} ORDER BY id DESC", params),
        "parts": rows(c, f"SELECT * FROM parts{flt} ORDER BY id DESC", params),
    }


def csv_response(filename: str, header: list[str], data: list[list[Any]]) -> StreamingResponse:
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(header)
    for row in data:
        writer.writerow(row)
    content = buf.getvalue().encode("utf-8")
    return StreamingResponse(
        io.BytesIO(content),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(filename)}"},
    )


@app.get("/api/export/csv")
def api_export_csv(vid: Optional[int] = None, kind: str = "expenses") -> StreamingResponse:
    with db() as c:
        data = dataset_rows(c, vid)
        if kind == "timeline":
            header = ["日期", "类型", "项目", "金额", "里程", "备注"]
            rows_out = []
            for e in data["expenses"]:
                rows_out.append([e["date"], EXPENSE_LABELS.get(e["category"], e["category"]), e.get("merchant") or "", e["amount"], e.get("mileage") or "", e.get("note") or ""])
            for m in data["maintenance"]:
                rows_out.append([m["date"], "维修保养", m.get("items_summary") or "", maintenance_total(m), m.get("mileage") or "", m.get("shop") or ""])
            for f in data["fixed_costs"]:
                rows_out.append([f.get("pay_date") or f.get("start_date") or "", "固定支出", f.get("name") or fixed_label(f["category"]), f["amount"], "", f.get("note") or ""])
            rows_out.sort(key=lambda r: r[0], reverse=True)
            return csv_response("车辆时间线.csv", header, rows_out)
        if kind == "maintenance":
            header = ["日期", "里程", "项目", "配件费", "工时费", "总费用", "门店", "备注"]
            return csv_response("保养记录.csv", header, [
                [m["date"], m.get("mileage") or "", m.get("items_summary") or "", m.get("parts_cost") or 0,
                 m.get("labor_cost") or 0, maintenance_total(m), m.get("shop") or "", m.get("note") or ""]
                for m in data["maintenance"]
            ])
        if kind == "fixed":
            header = ["类别", "名称", "金额", "缴费日期", "开始日期", "结束日期", "续费日期", "备注"]
            return csv_response("固定支出.csv", header, [
                [fixed_label(f["category"]), f.get("name") or "", f["amount"], f.get("pay_date") or "",
                 f.get("start_date") or "", f.get("end_date") or "", f.get("renew_date") or "", f.get("note") or ""]
                for f in data["fixed_costs"]
            ])
        if kind == "mileage":
            header = ["日期", "起始里程", "结束里程", "行驶距离", "备注"]
            return csv_response("里程记录.csv", header, [
                [m["date"], m.get("start_mileage") or "", m.get("end_mileage") or "", m.get("distance") or "", m.get("note") or ""]
                for m in data["mileage_logs"]
            ])
        header = ["日期", "类别", "金额", "里程", "商家", "数量", "单价", "油品", "备注"]
        return csv_response("日常支出.csv", header, [
            [e["date"], EXPENSE_LABELS.get(e["category"], e["category"]), e["amount"], e.get("mileage") or "",
             e.get("merchant") or "", e.get("volume") or "", e.get("unit_price") or "", e.get("fuel_grade") or "", e.get("note") or ""]
            for e in data["expenses"]
        ])


@app.get("/api/export/xlsx")
def api_export_xlsx(vid: Optional[int] = None) -> StreamingResponse:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    wb.remove(wb.active)
    with db() as c:
        data = dataset_rows(c, vid)
        veh = one(c, "SELECT * FROM vehicles WHERE id=?", (vid,)) if vid else None
        stats = compute_stats(c, vid) if vid else None

    head_font = Font(bold=True, color="FFFFFF")
    head_fill = PatternFill("solid", fgColor="1D1D1F")

    def sheet(title: str, headers: list[str], rows_in: list[list[Any]]):
        ws = wb.create_sheet(title)
        ws.append(headers)
        for cell in ws[1]:
            cell.font = head_font
            cell.fill = head_fill
            cell.alignment = Alignment(horizontal="center")
        for r in rows_in:
            ws.append(r)
        for idx, h in enumerate(headers, start=1):
            width = max(12, min(28, len(str(h)) * 3))
            ws.column_dimensions[ws.cell(row=1, column=idx).column_letter].width = width
        ws.freeze_panes = "A2"

    if stats:
        sheet("概览", ["指标", "数值"], [
            ["车辆", f"{veh['brand']} {veh['model']} {veh['year'] or ''}".strip()],
            ["车牌", veh.get("plate") or ""],
            ["当前里程", veh.get("current_mileage") or 0],
            ["购车成本", stats["purchase_cost"]],
            ["累计养车成本", stats["running_cost"]],
            ["累计总花费", stats["total_cost"]],
            ["保养维修", stats["maintenance_cost"]],
            ["燃油", stats["fuel_cost"]],
            ["充电", stats["charge_cost"]],
            ["保险规费", stats["fixed_cost"]],
            ["其他日常", stats["other_cost"]],
            ["每公里油电成本", stats["cost_per_km"]],
            ["每公里养车成本", stats["running_cost_per_km"]],
            ["月均养车", stats["monthly_avg"]],
            ["平均油耗 L/100km", stats["fuel"]["consumption"]],
            ["平均电耗 kWh/100km", stats["charge"]["consumption"]],
        ])

    sheet("日常支出", ["日期", "类别", "金额", "里程", "商家", "数量", "单价", "油品", "备注"], [
        [e["date"], EXPENSE_LABELS.get(e["category"], e["category"]), e["amount"], e.get("mileage"),
         e.get("merchant"), e.get("volume"), e.get("unit_price"), e.get("fuel_grade"), e.get("note")]
        for e in data["expenses"]
    ])
    sheet("维修保养", ["日期", "里程", "项目", "配件费", "工时费", "总费用", "门店", "备注"], [
        [m["date"], m.get("mileage"), m.get("items_summary"), m.get("parts_cost"), m.get("labor_cost"),
         maintenance_total(m), m.get("shop"), m.get("note")]
        for m in data["maintenance"]
    ])
    sheet("固定支出", ["类别", "名称", "金额", "缴费日期", "开始", "结束", "续费日期"], [
        [fixed_label(f["category"]), f.get("name"), f["amount"], f.get("pay_date"), f.get("start_date"),
         f.get("end_date"), f.get("renew_date")]
        for f in data["fixed_costs"]
    ])
    sheet("里程记录", ["日期", "起始里程", "结束里程", "行驶距离", "备注"], [
        [m["date"], m.get("start_mileage"), m.get("end_mileage"), m.get("distance"), m.get("note")]
        for m in data["mileage_logs"]
    ])
    sheet("轮胎", ["品牌", "型号", "规格", "位置", "安装日期", "安装里程", "价格", "更换周期km"], [
        [t.get("brand"), t.get("model"), t.get("spec"), t.get("position"), t.get("install_date"),
         t.get("install_mileage"), t.get("price"), t.get("replace_km")]
        for t in data["tires"]
    ])
    sheet("易损件", ["名称", "品牌", "规格", "安装日期", "安装里程", "价格"], [
        [p.get("name"), p.get("brand"), p.get("spec"), p.get("install_date"), p.get("install_mileage"), p.get("price")]
        for p in data["parts"]
    ])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    name = "车辆报表.xlsx" if not veh else f"{veh.get('plate') or veh.get('model')}_车辆报表.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(name)}"},
    )


@app.get("/api/export/pdf")
def api_export_pdf(vid: int) -> StreamingResponse:
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_LEFT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    with db() as c:
        veh = get_vehicle(c, vid)
        stats = compute_stats(c, vid)
        exp = rows(c, "SELECT * FROM expenses WHERE vehicle_id=? ORDER BY date DESC LIMIT 20", (vid,))
        maint = rows(c, "SELECT * FROM maintenance WHERE vehicle_id=? ORDER BY date DESC LIMIT 12", (vid,))
        fixed = rows(c, "SELECT * FROM fixed_costs WHERE vehicle_id=? ORDER BY id DESC", (vid,))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                            topMargin=16 * mm, bottomMargin=16 * mm)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=styles["Title"], fontName="STSong-Light", fontSize=20, leading=26, alignment=TA_LEFT, textColor=colors.HexColor("#1d1d1f"))
    h2 = ParagraphStyle("h2", parent=styles["Heading2"], fontName="STSong-Light", fontSize=13, leading=20, textColor=colors.HexColor("#1d1d1f"), spaceBefore=10, spaceAfter=6)
    body = ParagraphStyle("body", parent=styles["Normal"], fontName="STSong-Light", fontSize=9, leading=14, textColor=colors.HexColor("#3a3a3c"))

    story = [
        Paragraph("车辆全生命周期报告", h1),
        Paragraph(f"{veh.get('brand','')} {veh.get('model','')} {(str(veh.get('year')) if veh.get('year') else '')} · {veh.get('plate','')}", body),
        Spacer(1, 6),
    ]

    summary = [
        ["当前里程", f"{float(veh.get('current_mileage') or 0):,.0f} km"],
        ["购车成本", f"¥{stats['purchase_cost']:,.2f}"],
        ["累计养车成本", f"¥{stats['running_cost']:,.2f}"],
        ["累计总花费", f"¥{stats['total_cost']:,.2f}"],
        ["每公里油电成本", f"¥{stats['cost_per_km']:.3f}/km"],
        ["每公里养车总成本", f"¥{stats['running_cost_per_km']:.3f}/km"],
        ["月均养车成本", f"¥{stats['monthly_avg']:,.2f}"],
        ["平均油耗", f"{stats['fuel']['consumption']:.2f} L/100km"],
        ["平均电耗", f"{stats['charge']['consumption']:.2f} kWh/100km"],
    ]
    t = Table([[Paragraph(a, body), Paragraph(b, body)] for a, b in summary], colWidths=[55 * mm, 55 * mm])
    t.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e5e5ea")),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f5f5f7")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story += [Paragraph("费用概览", h2), t]

    if exp:
        story.append(Paragraph("近期支出", h2))
        rows_pdf = [["日期", "类别", "金额", "商家/备注"]]
        for e in exp:
            rows_pdf.append([e["date"], EXPENSE_LABELS.get(e["category"], e["category"]), f"¥{float(e['amount']):,.2f}", (e.get("merchant") or e.get("note") or "")[:18]])
        t2 = Table([[Paragraph(str(x), body) for x in r] for r in rows_pdf], colWidths=[30 * mm, 30 * mm, 32 * mm, 60 * mm])
        t2.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e5e5ea")),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f5f5f7")),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(t2)

    if maint:
        story.append(Paragraph("保养记录", h2))
        rows_pdf = [["日期", "里程", "项目", "费用"]]
        for m in maint:
            rows_pdf.append([m["date"], f"{float(m.get('mileage') or 0):,.0f}", (m.get("items_summary") or "")[:22], f"¥{maintenance_total(m):,.2f}"])
        t3 = Table([[Paragraph(str(x), body) for x in r] for r in rows_pdf], colWidths=[30 * mm, 30 * mm, 78 * mm, 30 * mm])
        t3.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e5e5ea")),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f5f5f7")),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(t3)

    if fixed:
        story.append(Paragraph("固定支出", h2))
        rows_pdf = [["类别", "名称", "金额", "到期"]]
        for f in fixed:
            rows_pdf.append([fixed_label(f["category"]), (f.get("name") or "")[:16], f"¥{float(f['amount']):,.2f}", f.get("renew_date") or f.get("end_date") or ""])
        t4 = Table([[Paragraph(str(x), body) for x in r] for r in rows_pdf], colWidths=[35 * mm, 60 * mm, 35 * mm, 40 * mm])
        t4.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e5e5ea")),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f5f5f7")),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(t4)

    story.append(Spacer(1, 10))
    story.append(Paragraph(f"由车库管家生成 · {now_iso()}", body))
    doc.build(story)
    buf.seek(0)
    name = f"{veh.get('plate') or veh.get('model')}_车辆报告.pdf"
    return StreamingResponse(
        buf, media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(name)}"},
    )


# ---------------------------------------------------------------------------
# API：设置 / 通知 / 备份 / 导入导出
# ---------------------------------------------------------------------------
@app.get("/api/settings")
def api_get_settings() -> dict:
    with db() as c:
        return get_settings(c)


@app.put("/api/settings")
def api_put_settings(payload: dict = Body(...)) -> dict:
    allowed = {"bark_url", "webhook_url", "auto_scan", "remind_days"}
    with db() as c:
        for k, v in payload.items():
            if k in allowed:
                c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)", (k, str(v)))
        return get_settings(c)


@app.post("/api/notify/test")
def api_notify_test() -> dict:
    return send_message("车库管家", f"测试通知 · {now_iso()}")


@app.post("/api/notify/scan")
def api_notify_scan(force: bool = True) -> dict:
    with db() as c:
        cfg = get_settings(c)
        configured = bool(cfg.get("bark_url") or cfg.get("webhook_url"))
    res = run_scan(force=force and configured)
    res["configured"] = configured
    return res


@app.get("/api/notify/logs")
def api_notify_logs(limit: int = 30) -> dict:
    with db() as c:
        return {"items": rows(c, "SELECT * FROM notification_log ORDER BY id DESC LIMIT ?", (max(1, min(limit, 200)),))}


@app.get("/api/backup/download")
def api_backup_download() -> FileResponse:
    name = make_backup()
    return FileResponse(BACKUP_DIR / name, filename=name, media_type="application/octet-stream")


@app.post("/api/backup/run")
def api_backup_run() -> dict:
    return {"ok": True, "file": make_backup()}


@app.get("/api/backup/list")
def api_backup_list() -> dict:
    files = sorted(BACKUP_DIR.glob("garage-*.db"), reverse=True)
    return {"items": [{"name": p.name, "size": p.stat().st_size,
                       "time": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M")} for p in files]}


@app.get("/api/backup/file/{name}")
def api_backup_file(name: str) -> FileResponse:
    if "/" in name or "\\" in name or ".." in name:
        raise HTTPException(400, "非法文件名")
    path = BACKUP_DIR / name
    if not path.exists():
        raise HTTPException(404, "备份不存在")
    return FileResponse(path, filename=name, media_type="application/octet-stream")


@app.post("/api/backup/restore")
def api_backup_restore(file: UploadFile = File(...)) -> dict:
    raw = file.file.read()
    if not raw.startswith(b"SQLite format 3\x00"):
        raise HTTPException(400, "不是有效的 SQLite 备份文件")
    tmp = DATA_DIR / "restore.tmp"
    tmp.write_bytes(raw)
    make_backup()
    for suffix in ("-wal", "-shm"):
        p = Path(str(DB_PATH) + suffix)
        if p.exists():
            try:
                p.unlink()
            except OSError:
                pass
    os.replace(tmp, DB_PATH)
    init_db()
    return {"ok": True}


@app.get("/api/export/json")
def api_export_json() -> Response:
    tables = ["vehicles", "vehicle_docs", "expenses", "maintenance", "maintenance_items", "plans",
              "tires", "tire_rotations", "parts", "fixed_costs", "mileage_logs", "reminders"]
    with db() as c:
        data = {t: rows(c, f"SELECT * FROM {t}") for t in tables}
    payload = json.dumps({"app": "garage-keeper", "version": 1, "exported_at": now_iso(), "data": data},
                         ensure_ascii=False, indent=2)
    return Response(
        payload.encode("utf-8"), media_type="application/json",
        headers={"Content-Disposition": "attachment; filename*=UTF-8''" + urllib.parse.quote("车库管家数据.json")},
    )


@app.post("/api/import/json")
def api_import_json(file: UploadFile = File(...)) -> dict:
    try:
        payload = json.loads(file.file.read().decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(400, f"JSON 解析失败：{exc}") from exc
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict) or not data.get("vehicles"):
        raise HTTPException(400, "文件中没有可导入的车辆数据")
    tables = ["notification_log", "tire_rotations", "tires", "parts", "reminders", "mileage_logs",
              "fixed_costs", "plans", "maintenance_items", "maintenance", "expenses", "vehicle_docs", "vehicles"]
    with db() as c:
        for t in tables:
            c.execute(f"DELETE FROM {t}")
        veh_map: dict[int, int] = {}
        maint_map: dict[int, int] = {}
        tire_map: dict[int, int] = {}

        for v in data.get("vehicles", []):
            old = v.get("id")
            new_id = insert_row(c, "vehicles", {k: val for k, val in v.items() if k != "id"})
            if old is not None:
                veh_map[int(old)] = new_id

        for m in data.get("maintenance", []):
            old = m.get("id")
            vid = veh_map.get(int(m.get("vehicle_id") or 0))
            if not vid:
                continue
            new_id = insert_row(c, "maintenance", {**{k: val for k, val in m.items() if k != "id"}, "vehicle_id": vid})
            if old is not None:
                maint_map[int(old)] = new_id

        for t in data.get("tires", []):
            old = t.get("id")
            vid = veh_map.get(int(t.get("vehicle_id") or 0))
            if not vid:
                continue
            new_id = insert_row(c, "tires", {**{k: val for k, val in t.items() if k != "id"}, "vehicle_id": vid})
            if old is not None:
                tire_map[int(old)] = new_id

        for t in ["vehicle_docs", "expenses", "plans", "parts", "fixed_costs", "mileage_logs", "reminders"]:
            for row in data.get(t, []):
                row = {k: val for k, val in row.items() if k != "id"}
                vid = veh_map.get(int(row.get("vehicle_id") or 0))
                if not vid:
                    continue
                row["vehicle_id"] = vid
                insert_row(c, t, row)

        for row in data.get("maintenance_items", []):
            mid = maint_map.get(int(row.get("maintenance_id") or 0))
            vid = veh_map.get(int(row.get("vehicle_id") or 0))
            if not mid or not vid:
                continue
            row = {k: val for k, val in row.items() if k != "id"}
            row.update(maintenance_id=mid, vehicle_id=vid)
            insert_row(c, "maintenance_items", row)

        for row in data.get("tire_rotations", []):
            tid = tire_map.get(int(row.get("tire_id") or 0))
            vid = veh_map.get(int(row.get("vehicle_id") or 0))
            if not tid or not vid:
                continue
            row = {k: val for k, val in row.items() if k != "id"}
            row.update(tire_id=tid, vehicle_id=vid)
            insert_row(c, "tire_rotations", row)

        sync_all_mileage_locked(c)
    return {"ok": True, "vehicles": len(veh_map)}


def sync_all_mileage_locked(c: sqlite3.Connection) -> None:
    for v in rows(c, "SELECT id FROM vehicles"):
        sync_mileage(c, v["id"])


# ---------------------------------------------------------------------------
# 静态首页
# ---------------------------------------------------------------------------
@app.get("/manifest.webmanifest")
def manifest() -> FileResponse:
    path = STATIC_DIR / "manifest.webmanifest"
    if not path.exists():
        raise HTTPException(404, "manifest 不存在")
    return FileResponse(path, media_type="application/manifest+json")


@app.get("/favicon.ico")
def favicon() -> FileResponse:
    path = STATIC_DIR / "icons" / "favicon.ico"
    if path.exists():
        return FileResponse(path)
    raise HTTPException(404, "favicon 不存在")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/{full_path:path}")
def spa(full_path: str) -> FileResponse:
    if full_path.startswith("api/"):
        raise HTTPException(404, "接口不存在")
    target = STATIC_DIR / full_path
    if target.is_file():
        return FileResponse(target)
    return FileResponse(STATIC_DIR / "index.html")
