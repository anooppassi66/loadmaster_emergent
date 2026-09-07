from fastapi import FastAPI, APIRouter, HTTPException, Header
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import re
import uuid
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

app = FastAPI(title="GSM Suppliers API")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("gsm")


# ---------- Helpers ----------

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


def strip_mongo_id(d: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not d:
        return d
    d.pop("_id", None)
    return d


def norm_phone(p: str) -> str:
    return re.sub(r"\D", "", p or "")


# ---------- Models ----------

class UserPermissions(BaseModel):
    canAddCustomer: bool = True
    canAddVehicle: bool = True
    canAddDriver: bool = False
    canAddExpense: bool = True
    canMarkAttendance: bool = True


class User(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    phone: str
    pin: str
    role: str  # "super_admin" | "admin" | "supervisor"
    createdAt: str = Field(default_factory=now_iso)
    disabled: bool = False
    permissions: Optional[UserPermissions] = None
    updatedAt: str = Field(default_factory=now_iso)


class UserCreate(BaseModel):
    name: str
    phone: str
    pin: str
    role: str
    permissions: Optional[UserPermissions] = None


class UserPatch(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    pin: Optional[str] = None
    role: Optional[str] = None
    permissions: Optional[UserPermissions] = None
    disabled: Optional[bool] = None


class Customer(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    phone: Optional[str] = ""
    address: Optional[str] = ""
    openingBalance: Optional[float] = 0
    advanceBalance: Optional[float] = 0
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Material(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    unit: Optional[str] = "unit"
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Vehicle(BaseModel):
    id: str = Field(default_factory=new_id)
    number: str
    label: Optional[str] = ""
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Driver(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    phone: Optional[str] = ""
    monthlySalary: Optional[float] = 0
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Trip(BaseModel):
    id: str = Field(default_factory=new_id)
    customerId: str
    date: str
    dcNo: Optional[str] = ""
    billPhoto: Optional[str] = None
    siteLandmark: Optional[str] = ""
    materialId: str
    quantity: float = 0
    rate: float = 0
    amount: float = 0
    purchaseQuantity: Optional[float] = None
    purchaseRate: Optional[float] = None
    costPerUnit: Optional[float] = None
    vehicleId: Optional[str] = None
    driverId: Optional[str] = None
    status: Optional[str] = "published"  # "draft" | "published"
    createdByUserId: Optional[str] = None
    approvedByUserId: Optional[str] = None
    approvedAt: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Payment(BaseModel):
    id: str = Field(default_factory=new_id)
    customerId: str
    date: str
    amount: float
    method: Optional[str] = "Cash"
    note: Optional[str] = ""
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Expense(BaseModel):
    id: str = Field(default_factory=new_id)
    date: str
    amount: float
    category: Optional[str] = ""
    note: Optional[str] = ""
    driverId: Optional[str] = None
    vehicleId: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Attendance(BaseModel):
    id: str = Field(default_factory=new_id)
    driverId: str
    date: str  # YYYY-MM-DD
    status: str  # "present" | "absent" | "half"
    note: Optional[str] = ""
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


# ---------- Auth ----------

class SignInIn(BaseModel):
    role: str
    pin: str


class BootstrapIn(BaseModel):
    name: str
    phone: str
    pin: str


@api.get("/")
async def root():
    return {"service": "GSM Suppliers API", "time": now_iso()}


@api.get("/health")
async def health():
    return {"ok": True, "time": now_iso()}


@api.get("/bootstrap")
async def bootstrap_status():
    """Tells the client if a Super Admin exists yet."""
    exists = await db.users.count_documents({}) > 0
    return {"hasUsers": exists}


@api.post("/bootstrap")
async def bootstrap(body: BootstrapIn):
    """First-time setup: create the very first Super Admin."""
    if await db.users.count_documents({}) > 0:
        raise HTTPException(400, "Users already exist. Use /users to add more.")
    u = User(name=body.name, phone=body.phone, pin=body.pin, role="super_admin", permissions=None)
    await db.users.insert_one(u.model_dump())
    return u.model_dump()


@api.post("/signin")
async def signin(body: SignInIn):
    match = await db.users.find_one({"role": body.role, "pin": body.pin.strip()})
    if not match:
        raise HTTPException(401, "Incorrect password for the selected role")
    if match.get("disabled"):
        raise HTTPException(403, "This account is disabled. Contact your admin.")
    return strip_mongo_id(match)


# ---------- Users ----------

@api.get("/users")
async def list_users():
    users = await db.users.find({}).sort("createdAt", 1).to_list(1000)
    return [strip_mongo_id(u) for u in users]


@api.post("/users")
async def create_user(body: UserCreate):
    # Prevent duplicate phone
    p = norm_phone(body.phone)
    dup_phone = await db.users.find_one({"phoneNorm": p})
    if dup_phone:
        raise HTTPException(400, "A user with this phone already exists")
    # Prevent duplicate pin within role
    dup_pin = await db.users.find_one({"role": body.role, "pin": body.pin.strip()})
    if dup_pin:
        raise HTTPException(400, f"Another {body.role.replace('_', ' ')} already uses this password.")
    u = User(**body.model_dump())
    doc = u.model_dump()
    doc["phoneNorm"] = p
    await db.users.insert_one(doc)
    return strip_mongo_id(doc)


@api.patch("/users/{uid}")
async def update_user(uid: str, body: UserPatch):
    target = await db.users.find_one({"id": uid})
    if not target:
        raise HTTPException(404, "User not found")
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if "phone" in patch:
        patch["phoneNorm"] = norm_phone(patch["phone"])
    if "pin" in patch or "role" in patch:
        new_pin = patch.get("pin", target["pin"]).strip()
        new_role = patch.get("role", target["role"])
        dup = await db.users.find_one({"role": new_role, "pin": new_pin, "id": {"$ne": uid}})
        if dup:
            raise HTTPException(400, f"Another {new_role.replace('_', ' ')} already uses this password.")
    patch["updatedAt"] = now_iso()
    await db.users.update_one({"id": uid}, {"$set": patch})
    updated = await db.users.find_one({"id": uid})
    return strip_mongo_id(updated)


@api.delete("/users/{uid}")
async def delete_user(uid: str):
    await db.users.delete_one({"id": uid})
    return {"ok": True}


# ---------- Generic CRUD helper ----------

def make_crud(name: str, collection: str, ModelCls):
    """Register list/create/update/delete for a collection."""

    @api.get(f"/{name}", name=f"list_{name}")
    async def _list():
        rows = await db[collection].find({}).sort("createdAt", 1).to_list(5000)
        return [strip_mongo_id(r) for r in rows]

    @api.post(f"/{name}", name=f"create_{name}")
    async def _create(body: Dict[str, Any]):
        body.setdefault("id", new_id())
        body.setdefault("createdAt", now_iso())
        body["updatedAt"] = now_iso()
        obj = ModelCls(**body)
        await db[collection].insert_one(obj.model_dump())
        return obj.model_dump()

    @api.patch(f"/{name}/{{oid}}", name=f"update_{name}")
    async def _update(oid: str, body: Dict[str, Any]):
        target = await db[collection].find_one({"id": oid})
        if not target:
            raise HTTPException(404, f"{name[:-1]} not found")
        body.pop("id", None)
        body.pop("createdAt", None)
        body["updatedAt"] = now_iso()
        await db[collection].update_one({"id": oid}, {"$set": body})
        return strip_mongo_id(await db[collection].find_one({"id": oid}))

    @api.delete(f"/{name}/{{oid}}", name=f"delete_{name}")
    async def _delete(oid: str):
        await db[collection].delete_one({"id": oid})
        return {"ok": True}

    return _list, _create, _update, _delete


make_crud("customers", "customers", Customer)
make_crud("materials", "materials", Material)
make_crud("vehicles", "vehicles", Vehicle)
make_crud("drivers", "drivers", Driver)
make_crud("trips", "trips", Trip)
make_crud("payments", "payments", Payment)
make_crud("expenses", "expenses", Expense)
make_crud("attendances", "attendances", Attendance)


# ---------- Delta sync ----------

@api.get("/sync")
async def sync(since: Optional[str] = None):
    """Return all entities updated since given ISO timestamp (or all if not set).
    Frontend polls this every ~15s to keep devices in sync.
    """
    q: Dict[str, Any] = {}
    if since:
        q = {"updatedAt": {"$gt": since}}
    async def _fetch(coll: str) -> List[Dict[str, Any]]:
        rows = await db[coll].find(q).to_list(5000)
        return [strip_mongo_id(r) for r in rows]

    return {
        "serverTime": now_iso(),
        "users": await _fetch("users"),
        "customers": await _fetch("customers"),
        "materials": await _fetch("materials"),
        "vehicles": await _fetch("vehicles"),
        "drivers": await _fetch("drivers"),
        "trips": await _fetch("trips"),
        "payments": await _fetch("payments"),
        "expenses": await _fetch("expenses"),
        "attendances": await _fetch("attendances"),
    }


# ---------- Boot ----------

app.include_router(api)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def _shutdown():
    client.close()
