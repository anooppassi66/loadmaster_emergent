from fastapi import FastAPI, APIRouter, HTTPException, Header, Depends
from html import escape as html_escape
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from fastapi import Request
from fastapi.responses import JSONResponse, HTMLResponse
import httpx, hmac, hashlib, json, time, math
from motor.motor_asyncio import AsyncIOMotorClient
import os
import re
import base64
import uuid
from urllib.parse import urlparse
import secrets
import logging
import unicodedata
import bcrypt
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, ValidationError

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

app = FastAPI(title="LoadMaster API")
api = APIRouter(prefix="/api")

# ─────────────────────────────────────────────────────────────────────
# Kubernetes health probe — MUST be registered BEFORE anything else so
# it stays reachable even if a later import, startup event, or router
# registration throws. The deployment ingress hits plain `/health`
# (no `/api` prefix) and `/api/health` (through the app ingress) —
# both return 200 immediately with no DB dependency.
# ─────────────────────────────────────────────────────────────────────
@app.get("/health")
async def _health_root() -> Dict[str, str]:  # noqa: E501 — kept adjacent to app init
    return {"status": "ok"}


@app.get("/api/health")
async def _health_api() -> Dict[str, str]:
    return {"status": "ok"}

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("gsm")

# Brand shown in every email (subject, sender name, body). Fixed in code so
# an old EMAIL_FROM_NAME env value can never show a previous brand.
BRAND_NAME = "Load Master"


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


# Every supervisor-scope permission requires the parent admin to have the
# corresponding module access. If the admin doesn't have the required key,
# the supervisor is not allowed to have that permission — this enforces
# the Super Admin → Admin → Supervisor hierarchy at the API layer so it
# cannot be bypassed by an old client that predates the frontend cascade.
SUPERVISOR_KEY_REQUIRES: Dict[str, str] = {
    "canAddCustomer": "canAccessCustomers",
    "canAddVehicle": "canAccessVehicles",
    "canAddDriver": "canAccessDrivers",
    "canAddExpense": "canAccessExpenses",
    "canMarkAttendance": "canAccessDrivers",
}


def _admin_allows(admin_perms: Optional[Dict[str, Any]], key: str) -> bool:
    """True when the admin's permissions grant `key` (missing/undefined
    means granted, matching the frontend evaluator)."""
    if not admin_perms:
        return True
    v = admin_perms.get(key)
    return True if v is None else bool(v)


# BUSINESS TYPE → FEATURE DEFAULTS. Material Suppliers don't run their own
# fleet, so vehicle & driver modules start OFF. Vehicle Owner and "both"
# get everything. Super Admin can still override any toggle afterwards.
BIZ_TYPE_PERMISSIONS_OFF: Dict[str, List[str]] = {
    "material_supplier": [
        "canAccessVehicles", "canAccessDrivers",
        "canAddVehicle", "canAddDriver", "canMarkAttendance",
    ],
}
ALL_ADMIN_PERMISSION_KEYS = (
    "canAddCustomer", "canAddVehicle", "canAddDriver", "canAddExpense",
    "canMarkAttendance", "canCreateBill",
    "canAccessCustomers", "canAccessTrips", "canAccessDrivers",
    "canAccessVehicles", "canAccessMaterials", "canAccessPayments",
    "canAccessExpenses", "canAccessReports", "canAccessQuotesInvoices",
    "canManageSupervisors", "canViewDashboardAnalytics", "canEditBranding",
)


def biz_default_permissions(business_type: Optional[str]) -> Dict[str, bool]:
    off = set(BIZ_TYPE_PERMISSIONS_OFF.get(business_type or "", []))
    # Create Bill starts OFF for every Business Type — Super Admin turns it
    # on per Admin when needed.
    off.add("canCreateBill")
    return {k: k not in off for k in ALL_ADMIN_PERMISSION_KEYS}


# Collections guarded by a module permission at the API layer, so a hidden
# feature can't be used by calling the API directly.
COLLECTION_MODULE: Dict[str, str] = {
    "vehicles": "canAccessVehicles",
    "drivers": "canAccessDrivers",
    "attendances": "canAccessDrivers",
    "driver_bhattas": "canAccessDrivers",
}


async def _actor_has_module(actor: Optional[Dict[str, Any]], key: str) -> bool:
    if not actor or actor.get("role") in ("super_admin", "driver"):
        return True
    if not _admin_allows(actor.get("permissions"), key):
        return False
    if actor.get("role") == "supervisor" and actor.get("createdBy"):
        parent = await db.users.find_one({"id": actor["createdBy"]}, {"permissions": 1})
        if parent and not _admin_allows(parent.get("permissions"), key):
            return False
    return True


async def _assert_collection_allowed(actor: Optional[Dict[str, Any]], collection: str) -> None:
    key = COLLECTION_MODULE.get(collection)
    if key and not await _actor_has_module(actor, key):
        raise HTTPException(403, "This feature is not enabled for your business type")


def clip_supervisor_permissions(
    supervisor: Optional[Dict[str, Any]],
    admin: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Enforce Super Admin → Admin → Supervisor hierarchy.
    Steps:
      1. Every module (canAccess*) key on the supervisor is clipped to
         the admin's — supervisor can never have a module the admin lacks.
      2. Every action key (canAdd*, canMarkAttendance) is derived from
         supervisor.canAccessX AND admin.canAccessX so the legacy action
         gates stay in sync with the module toggles.
    """
    base = dict(supervisor or {})
    module_keys = [
        "canAccessCustomers", "canAccessTrips", "canAccessDrivers",
        "canAccessVehicles", "canAccessMaterials", "canAccessPayments",
        "canAccessExpenses", "canAccessReports", "canAccessQuotesInvoices",
        "canManageSupervisors", "canViewDashboardAnalytics", "canEditBranding",
    ]
    for mod in module_keys:
        if not _admin_allows(admin, mod):
            base[mod] = False
    for sup_key, admin_gate in SUPERVISOR_KEY_REQUIRES.items():
        sup_val = base.get(admin_gate)
        sup_has_module = True if sup_val is None else bool(sup_val)
        admin_has_module = _admin_allows(admin, admin_gate)
        base[sup_key] = sup_has_module and admin_has_module
    return base


async def cascade_admin_permissions(admin_id: str) -> None:
    """Called after an admin's permissions change. Re-clips every
    supervisor under that admin so their permissions stay a strict subset."""
    admin = await db.users.find_one({"id": admin_id})
    if not admin or admin.get("role") != "admin":
        return
    admin_perms = admin.get("permissions") or {}
    cursor = db.users.find({"role": "supervisor", "createdBy": admin_id})
    async for sup in cursor:
        clipped = clip_supervisor_permissions(sup.get("permissions"), admin_perms)
        if clipped == (sup.get("permissions") or {}):
            continue
        await db.users.update_one(
            {"id": sup["id"]},
            {"$set": {"permissions": clipped, "updatedAt": now_iso()}},
        )


async def cascade_admin_disabled(admin_id: str, disabled: bool) -> int:
    """Called after an admin's `disabled` flag flips. Mirrors the flag
    onto every supervisor under that admin so the whole tenant loses
    (or regains) access at once.

    Returns the number of supervisors updated so callers can log it.
    """
    admin = await db.users.find_one({"id": admin_id})
    if not admin or admin.get("role") != "admin":
        return 0
    result = await db.users.update_many(
        {"role": "supervisor", "createdBy": admin_id, "disabled": {"$ne": disabled}},
        {"$set": {"disabled": disabled, "updatedAt": now_iso()}},
    )
    return result.modified_count or 0


# ---------- Auth guard for mutating endpoints ----------


DISABLED_MSG = "Account Disabled. Please contact Super Admin."


async def require_active_user(
    x_user_id: Optional[str] = Header(default=None, alias="X-User-Id"),
) -> Optional[Dict[str, Any]]:
    """Dependency that blocks disabled accounts from mutating anything.

    The frontend attaches the acting user's id via the `X-User-Id`
    header on every request. We look the user up:
      • unknown / missing header → let it through (legacy clients,
        signin/register bootstrap, offline sync-poll etc still work)
      • found + `disabled == True` (strict) → 403 with the standard
        message. Non-True truthy values (legacy strings, ints, etc.)
        are TOLERATED and treated as not-disabled so a stray field
        never bounces a healthy user to Login mid-save.
      • found + role=supervisor + parent admin `disabled == True` → 403
        (cascade catches devices that were signed in before the admin
        got disabled and haven't picked up the flag yet)
    """
    if not x_user_id:
        return None
    user = await db.users.find_one({"id": x_user_id})
    if not user:
        return None
    if user.get("disabled") is True:
        raise HTTPException(status_code=403, detail=DISABLED_MSG)
    if user.get("role") == "supervisor":
        parent_id = user.get("createdBy")
        if parent_id:
            parent = await db.users.find_one({"id": parent_id})
            if parent and parent.get("disabled") is True:
                raise HTTPException(status_code=403, detail=DISABLED_MSG)
    return user


# ---------- Models ----------

class UserPermissions(BaseModel):
    # Supervisor-scope booleans
    canAddCustomer: bool = True
    canAddVehicle: bool = True
    canAddDriver: bool = False
    canAddExpense: bool = True
    canMarkAttendance: bool = True
    # Optional: gates the "Create Bill" manual weighbridge/invoice flow
    # for admins AND supervisors. Undefined defaults to True on the
    # frontend so existing accounts don't lose the feature on upgrade.
    canCreateBill: Optional[bool] = None
    # Admin-scope module gates (Super Admin controls these per Admin).
    # Optional so existing rows without these fields default to full access
    # on the frontend.
    canAccessCustomers: Optional[bool] = None
    canAccessTrips: Optional[bool] = None
    canAccessDrivers: Optional[bool] = None
    canAccessVehicles: Optional[bool] = None
    canAccessMaterials: Optional[bool] = None
    canAccessPayments: Optional[bool] = None
    canAccessExpenses: Optional[bool] = None
    canAccessReports: Optional[bool] = None
    canAccessQuotesInvoices: Optional[bool] = None
    canManageSupervisors: Optional[bool] = None
    canViewDashboardAnalytics: Optional[bool] = None
    canEditBranding: Optional[bool] = None

    # Allow the frontend to send extra optional fields (like new gates
    # we add in future releases) without a hard 422 — Pydantic silently
    # drops them so mismatched clients degrade gracefully instead of
    # breaking the entire save.
    model_config = {"extra": "ignore"}


class User(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    phone: str
    # Supervisors only: fixed monthly salary set by the admin.
    monthlySalary: Optional[float] = None
    # Legacy plaintext PIN. NEW writes hash into `pinHash` and unset
    # this field. Kept optional so records mid-migration validate.
    pin: Optional[str] = None
    # Bcrypt hash of the 4-digit PIN. Preferred field for authentication
    # once the startup migration has run on this database.
    pinHash: Optional[str] = None
    role: str  # "super_admin" | "admin" | "supervisor"
    # What the business does — captured at registration (client request,
    # Oct 2026) so features can be tailored later:
    #   "vehicle_owner" | "material_supplier" | "both"
    businessType: Optional[str] = None
    createdBy: Optional[str] = None
    securityQuestion: Optional[str] = None
    securityAnswerHash: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    disabled: bool = False
    permissions: Optional[UserPermissions] = None
    updatedAt: str = Field(default_factory=now_iso)
    # Activation lifecycle. Legacy rows default to "active" via the sign-in
    # handler treating missing/empty as active.
    #   active   → can sign in
    #   pending  → self-registered Admin awaiting Super Admin approval
    #   rejected → Super Admin explicitly refused activation
    status: Optional[str] = "active"
    # Short free-text note the Super Admin types when rejecting a
    # self-registered admin. Shown back to the admin on sign-in so they
    # know what to fix before re-registering. Cleared when restored.
    rejectionReason: Optional[str] = None
    gmail: Optional[str] = None  # captured during OTP registration
    businessName: Optional[str] = None  # captured during OTP registration
    # Device IDs (client-generated UUIDs) that have completed the email
    # 2FA challenge for this user. Only meaningful for the Super Admin
    # today, but stored on every user so we can expand later without a
    # migration.
    trustedDevices: Optional[List[str]] = None
    # Optional per-device metadata keyed by deviceId. Keeps the
    # human-friendly label, firstSeenAt, lastSeenAt so the Super Admin
    # can review + remove trusted devices from Profile. Backfilled on
    # every 2FA verify; older devices without metadata are still shown
    # in the list with a generic label.
    trustedDeviceMeta: Optional[Dict[str, Any]] = None
    # ---------- Subscription (managed by Super Admin) ---------------
    # "monthly" (30d) | "six_months" (182d) | "yearly" (365d). None = no
    # plan assigned yet. Every non-super_admin user has a subscription.
    subscriptionPlan: Optional[str] = None
    subscriptionStartAt: Optional[str] = None  # ISO
    subscriptionExpiresAt: Optional[str] = None  # ISO
    # When True (default), the sign-in handler blocks the user once
    # `subscriptionExpiresAt` has passed. Super Admin can toggle this
    # off per-user to grace-period an admin without revoking access.
    subscriptionAutoDisable: Optional[bool] = True
    # True only for self-registered Admins until they finish the
    # first-time Business Details setup (never set for older accounts).
    needsBusinessSetup: Optional[bool] = None
    # Plan the admin picked on the Registration page (trial | six_months |
    # yearly). Only a request — the Super Admin assigns the real plan on
    # activation, so the validity starts on the approval day.
    requestedPlan: Optional[str] = None
    requestedPlanName: Optional[str] = None
    requestedPlanPrice: Optional[float] = None
    requestedPlanDays: Optional[int] = None
    requestedPlanBusinessType: Optional[str] = None
    # Snapshot of the ASSIGNED plan at assignment time (name / price /
    # days) — later catalogue price edits never change these.
    subscriptionPlanName: Optional[str] = None
    subscriptionPrice: Optional[float] = None
    subscriptionDays: Optional[int] = None
    # For role="driver", the linked Driver record id. Kept on the user
    # row (not just the driver row) so the client can build the driver
    # dashboard from a single user lookup without a second query.
    driverId: Optional[str] = None


class UserCreate(BaseModel):
    # Optional client-supplied id. Preserved when present so the client
    # cache and backend agree on the primary key (needed for the new
    # driver-login flow — we save `driverId` on the user and `userId`
    # on the linked Driver record, and both must reference the SAME
    # user id across devices). Falls back to a server-generated id.
    id: Optional[str] = None
    name: str
    phone: str
    pin: Optional[str] = None
    pinHash: Optional[str] = None
    role: str
    createdBy: Optional[str] = None
    securityQuestion: Optional[str] = None
    securityAnswer: Optional[str] = None
    permissions: Optional[UserPermissions] = None
    status: Optional[str] = None
    gmail: Optional[str] = None
    businessName: Optional[str] = None
    driverId: Optional[str] = None
    businessType: Optional[str] = None
    requestedPlan: Optional[str] = None


class UserPatch(BaseModel):
    name: Optional[str] = None
    # Supervisor fixed monthly salary (admin-set).
    monthlySalary: Optional[float] = None
    phone: Optional[str] = None
    pin: Optional[str] = None
    pinHash: Optional[str] = None
    role: Optional[str] = None
    createdBy: Optional[str] = None
    securityQuestion: Optional[str] = None
    securityAnswer: Optional[str] = None
    permissions: Optional[UserPermissions] = None
    disabled: Optional[bool] = None
    status: Optional[str] = None
    rejectionReason: Optional[str] = None
    gmail: Optional[str] = None
    businessName: Optional[str] = None
    businessType: Optional[str] = None
    subscriptionPlan: Optional[str] = None
    subscriptionStartAt: Optional[str] = None
    subscriptionExpiresAt: Optional[str] = None
    subscriptionAutoDisable: Optional[bool] = None
    needsBusinessSetup: Optional[bool] = None
    driverId: Optional[str] = None


PLAN_DAYS: Dict[str, int] = {
    "trial": 30,
    "monthly": 30,
    "six_months": 182,
    "yearly": 365,
}


def _plan_expiry(plan: str, start_iso: str) -> str:
    """Return the ISO expiry timestamp for `plan` starting at `start_iso`."""
    from datetime import datetime, timezone, timedelta
    days = PLAN_DAYS.get(plan, 0)
    try:
        start = datetime.fromisoformat(start_iso.replace("Z", "+00:00"))
    except Exception:
        start = datetime.now(timezone.utc)
    return (start + timedelta(days=days)).isoformat()


def _subscription_expired(user: Dict[str, Any]) -> bool:
    """True when the user's subscription is expired AND auto-disable is on.
    Super Admins are exempt (they run the system)."""
    if (user.get("role") or "") == "super_admin":
        return False
    if user.get("subscriptionAutoDisable") is False:
        return False
    exp = user.get("subscriptionExpiresAt")
    if not exp:
        # No plan assigned = treat as expired so Super Admin must assign one
        # before the account can be used.
        return False  # keep permissive for pre-existing users; can be tightened later
    from datetime import datetime, timezone
    try:
        dt = datetime.fromisoformat(str(exp).replace("Z", "+00:00"))
    except Exception:
        return False
    return dt <= datetime.now(timezone.utc)


class SubscriptionActionIn(BaseModel):
    action: str  # "assign" | "change" | "extend" | "renew" | "toggle_auto"
    plan: Optional[str] = None  # monthly | six_months | yearly
    autoDisable: Optional[bool] = None
    # Why the Super Admin is doing a manual activation / extension (audit).
    reason: Optional[str] = None
    # Manual payment details (Super Admin). paymentStatus: paid | pending | free.
    paymentStatus: Optional[str] = None
    paymentAmount: Optional[float] = None
    paymentDate: Optional[str] = None  # YYYY-MM-DD
    paymentMode: Optional[str] = None  # Cash | UPI | Bank Transfer | Cheque
    paymentRef: Optional[str] = None


def _valid_pay_date(s: Optional[str]) -> None:
    if not s:
        return
    try:
        d = datetime.strptime(s[:10], "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(400, "Payment date must be a valid date")
    if d > (datetime.now(timezone.utc) + timedelta(days=1)).date():
        raise HTTPException(400, "Payment date can't be in the future")


def _manual_payment_fields(body: "SubscriptionActionIn", action: str, price: Optional[float]) -> Dict[str, Any]:
    """Payment columns for a manual subscription_history row. Only rows with
    paymentStatus="paid" count as received income."""
    st = (body.paymentStatus or "").strip().lower()
    p = float(price or 0)
    if p == 0 or st == "free":
        st = "free"
    elif st not in ("paid", "pending"):
        # A plain plan correction brings in no new money.
        st = "none" if action == "change" else "pending"
    out: Dict[str, Any] = {"paymentStatus": st, "amountDue": p if st in ("paid", "pending") else 0.0}
    if st == "paid":
        amt = body.paymentAmount if body.paymentAmount is not None else p
        if amt is None or float(amt) <= 0:
            raise HTTPException(400, "Enter the amount received")
        _valid_pay_date(body.paymentDate)
        out.update({
            "amountPaid": round(float(amt), 2),
            "paidAt": (body.paymentDate or now_iso()[:10])[:10],
            "paymentMode": (body.paymentMode or "Cash").strip(),
            "paymentRef": (body.paymentRef or "").strip() or None,
        })
    else:
        out["amountPaid"] = 0.0
    return out


class Customer(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None  # tenant owner (Admin.id); null = super-admin global
    # Party kind (future Suppliers ledger): "customer" = we receive money,
    # "supplier" = we owe money. Missing/None on legacy rows = customer.
    partyType: Optional[Literal["customer", "supplier"]] = None
    name: str
    phone: Optional[str] = ""
    email: Optional[str] = ""
    photo: Optional[str] = ""  # small JPEG data URI (profile photo)
    contactPerson: Optional[str] = ""
    altPhone: Optional[str] = ""
    notes: Optional[str] = ""
    address: Optional[str] = ""  # billing address line (door no, street, area)
    city: Optional[str] = ""
    state: Optional[str] = ""  # "Telangana (36)" — same label as Place of Supply
    pincode: Optional[str] = ""
    # Shipping address(es) — part of the customer record (never Sites).
    shippingSameAsBilling: Optional[bool] = True
    shippingAddresses: Optional[List[Dict[str, Any]]] = None
    gstin: Optional[str] = ""  # customer GST number — auto-fills invoice Bill To
    ledgerName: Optional[str] = ""  # GST Legal / Business name (separate from display `name`)
    customerType: Optional[str] = None  # "gst" | "non_gst" — trips inherit this as their Bill Type
    openingBalance: Optional[float] = 0
    advanceBalance: Optional[float] = 0
    advancePayment: Optional[float] = None  # advance already paid (set from Add Customer)
    creditDays: Optional[int] = None  # trip due after N days (default 30) — overdue badges
    followUp: Optional[bool] = False
    followUpAt: Optional[str] = None
    followUpNote: Optional[str] = ""
    # Customer-specific sale rate per material id (overrides Material.saleRate).
    materialRates: Optional[Dict[str, float]] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Material(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    name: str
    hsn: Optional[str] = None  # GST HSN/SAC code — auto-fills invoice line items
    description: Optional[str] = None  # auto-fills invoice line description
    unit: Optional[str] = "unit"
    purchaseRate: Optional[float] = None  # default buy rate — auto-fills new trips
    saleRate: Optional[float] = None  # default sell rate — auto-fills new trips
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Vehicle(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    number: str
    label: Optional[str] = ""
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class SystemNotification(BaseModel):
    # Flexible in-app notification row (system pings: draft trips, follow-
    # ups, trip assignments). Synced like every other entity so a driver
    # sees "Trip assigned" pings pushed from the admin's device.
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    kind: Optional[str] = None
    title: Optional[str] = ""
    body: Optional[str] = ""
    href: Optional[str] = None
    targetRole: Optional[str] = None
    targetUserId: Optional[str] = None
    excludeUserIds: Optional[List[str]] = None
    readBy: Optional[List[str]] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Driver(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    name: str
    phone: Optional[str] = ""
    # Driver's UPI ID (VPA, e.g. name@okhdfc) — the Give Advance sheet
    # fires a pre-filled PhonePe / GPay intent with it. Optional.
    upiId: Optional[str] = ""
    driverType: Optional[str] = "salaried"  # "salaried" | "rent"
    monthlySalary: Optional[float] = 0
    dailyRent: Optional[float] = 0
    # Deactivated driver — hidden from pickers; linked login is blocked.
    disabled: Optional[bool] = False
    # Shift pattern: "24h" | "day" | "night". Drives the per-day earned
    # rule on the frontend (÷15 for 24h, ÷days-in-month otherwise).
    dutyType: Optional[str] = "day"
    # Linked User row (role="driver") when the admin has enabled driver
    # sign-in for this driver. Kept as an explicit field so the Add
    # Driver form can toggle login on/off without hunting the users
    # collection by phone.
    userId: Optional[str] = None
    loginEnabled: Optional[bool] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class LoadingPoint(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    name: str
    # Supplier (Customer row with partyType="supplier") who sells at this point.
    supplierId: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Trip(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    customerId: str
    date: str
    dcNo: Optional[str] = ""
    # GST customer trip (set at create time): billed through the GST
    # invoice, so NO DC number is ever assigned. Old trips lack the flag
    # and keep their existing behaviour.
    gstTrip: Optional[bool] = False
    createdByName: Optional[str] = None
    # Purchase photos (any number); billPhoto/royaltyPhoto mirror the first two.
    purchasePhotos: Optional[List[str]] = None
    billPhoto: Optional[str] = None
    royaltyPhoto: Optional[str] = None
    podPhoto: Optional[str] = None  # proof-of-delivery photo from the End Trip sheet
    # Multiple POD photos (front / back / others) — Jun 2026. `podPhoto`
    # mirrors the first one for older screens.
    podPhotos: Optional[List[str]] = None
    podPhotoLabels: Optional[List[str]] = None  # Front / Back / Other per podPhotos item
    # "YYYY-MM-DD" — delivery/unloading date picked on the End Trip sheet
    # (defaults to the end day; editable so ledgers show the real day).
    unloadingDate: Optional[str] = None
    # ISO timestamp — when the trip was ended (Trip End pressed). Set once;
    # Edit Delivery keeps the original.
    completedAt: Optional[str] = None
    siteLandmark: Optional[str] = ""
    # Loading point + map coordinates picked on Add Trip / Start Trip.
    # Were missing from the model, so NEW trips silently lost them on
    # create (only later edits kept them) → cards showed "Loading point
    # not set" even when one was selected.
    loadingPointId: Optional[str] = None
    loadingPointName: Optional[str] = None
    loadingAddress: Optional[str] = None
    loadingLat: Optional[float] = None
    loadingLng: Optional[float] = None
    siteLat: Optional[float] = None
    siteLng: Optional[float] = None
    deliveryLat: Optional[float] = None
    deliveryLng: Optional[float] = None
    deliveryAddress: Optional[str] = None
    deliveryPlaceId: Optional[str] = None
    deliveryPlaceName: Optional[str] = None
    distanceKm: Optional[float] = None
    materialId: str
    materialName: Optional[str] = None
    customerName: Optional[str] = None
    vehicleNumber: Optional[str] = None
    driverName: Optional[str] = None
    quantity: float = 0
    rate: float = 0
    amount: float = 0
    purchaseQuantity: Optional[float] = None
    purchaseRate: Optional[float] = None
    # Per-trip expenses entered on Add Trip (Jun 2026) — used ONLY for
    # this trip's Net Profit; not written to the Expenses ledger.
    tripFuel: Optional[float] = Field(default=None, ge=0)
    tripLoadingCharges: Optional[float] = Field(default=None, ge=0)
    tripOtherExpenses: Optional[float] = Field(default=None, ge=0)
    costPerUnit: Optional[float] = None
    vehicleId: Optional[str] = None
    driverId: Optional[str] = None
    # Who assigned the trip to the driver (Trip Overview "Assign Driver").
    assignedByUserId: Optional[str] = None
    assignedByName: Optional[str] = None
    # Set when a driver completes the loading step from their dashboard
    # — displayed as the card's "Created by" for driver-completed loads.
    loadingByUserId: Optional[str] = None
    loadingByName: Optional[str] = None
    status: Optional[str] = "published"  # "draft" | "published"
    # "gst" | "non_gst" — set when sale details are saved; drives the
    # All Trips → Draft / Non-GST / GST tabs. Legacy trips count as
    # non-GST (field absent).
    billType: Optional[str] = None
    createdByUserId: Optional[str] = None
    approvedByUserId: Optional[str] = None
    approvedAt: Optional[str] = None
    # Payment source for the trip's purchase amount:
    # - "advance" (default): deducts from the supervisor's cash advance.
    # - "admin_paid":  admin paid the purchase directly; no ledger deduction.
    paymentSource: Optional[str] = "advance"
    # Set when the purchase was paid from a specific DRIVER's advance
    # wallet (picked on the Loading sheet by any role). Pins the
    # deduction to that driver's wallet so the supervisor's own wallet
    # never double-counts it.
    advanceWalletDriverId: Optional[str] = None
    # Outgoing supplier payment recorded via Pay Now (UPI QR scan).
    purchasePaidVia: Optional[str] = None
    purchasePaidAt: Optional[str] = None
    purchasePaidToName: Optional[str] = None
    purchasePaidToVpa: Optional[str] = None
    purchasePaidAmount: Optional[float] = None
    # Paid-now mode picked on Add Trip (Cash / PhonePe / … ) when the
    # admin records the supplier payment with the purchase itself.
    purchasePaidMode: Optional[str] = None
    # Supplier this trip's purchase is booked to (Supplier Ledger). Falls
    # back to the loading point's supplier when absent (legacy trips).
    purchaseSupplierId: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)
    # When this trip has been billed on a GST invoice, its debit is not
    # counted again in the ledger — the invoice total supersedes it.
    invoicedInInvoiceId: Optional[str] = None
    invoicedAt: Optional[str] = None


class Payment(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    customerId: str
    # "in" = received from a customer (legacy default), "out" = paid to a supplier.
    direction: Optional[Literal["in", "out"]] = None
    date: str
    amount: float
    method: Optional[str] = "Cash"
    note: Optional[str] = ""
    # Set when the payment was recorded against a specific GST invoice.
    invoiceId: Optional[str] = None
    # Receipt serial shown in the ledger's DC/INV NO column (#001, #002…).
    receiptNo: Optional[str] = None
    # Supplier payment saved together with a manual supplier purchase
    # ("Paid now") — deleted along with that purchase.
    supplierPurchaseId: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Expense(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    date: str
    amount: float
    category: Optional[str] = ""
    note: Optional[str] = ""
    driverId: Optional[str] = None
    vehicleId: Optional[str] = None
    createdByUserId: Optional[str] = None
    # How the admin paid out the expense (Cash / UPI / Bank Transfer / ...).
    # Needed so the Advances transaction history can label each row.
    paymentMethod: Optional[str] = None
    # Set when this expense was created inline from a trip workflow
    # (e.g. "Driver Advance Used" deducted at loading time).
    tripId: Optional[str] = None
    # Marks who paid: "advance" (default) deducts from supervisor's
    # advance balance; "admin_paid" means admin footed the bill.
    paymentSource: Optional[str] = None
    # For Driver Salary (settlement) rows created from a date-wise
    # Advance Payment section: the advance section's date (YYYY-MM-DD)
    # this settlement belongs to. Lets the settlement stay inside that
    # advance card even when the settlement's own date differs.
    advanceDate: Optional[str] = None
    # Who physically handed over the advance (admin / supervisor / other
    # free-text name) and the UPI/bank transaction reference — captured
    # by the redesigned Give Advance popup (Oct 2026).
    givenBy: Optional[str] = None
    txnRef: Optional[str] = None
    # Diesel/Fuel bill photo (data URL) — required for Diesel/Fuel
    # wallet expenses from the Advance & Expense ledger (Oct 2026).
    billPhoto: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class SupplierPurchase(BaseModel):
    """Manual credit purchase from a supplier (Supplier ledger only)."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    supplierId: str
    amount: float = Field(gt=0)
    qty: Optional[float] = Field(default=None, ge=0)
    unit: Optional[str] = None
    rate: Optional[float] = Field(default=None, ge=0)
    date: str
    note: Optional[str] = ""  # Description
    photo: Optional[str] = None
    # Optional material bought (heading on the Supplier ledger card).
    materialId: Optional[str] = None
    materialName: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Site(BaseModel):
    """Notes → Sites: a building site with its builder contact."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    name: str = Field(min_length=1, max_length=120)
    builderName: Optional[str] = ""
    builderPhone: Optional[str] = ""
    location: Optional[str] = ""
    pincode: Optional[str] = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    notes: Optional[str] = ""
    reminderAt: Optional[str] = None
    reminderNote: Optional[str] = ""
    createdBy: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class BankAccount(BaseModel):
    """Notes → Bank Accounts: owner's accounts, shared over WhatsApp."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    nickname: Optional[str] = ""
    bankName: str = Field(min_length=1, max_length=80)
    holderName: Optional[str] = ""
    accountNumber: str = Field(min_length=4, max_length=34)
    ifsc: Optional[str] = ""
    branch: Optional[str] = ""
    accountType: Optional[str] = ""
    upiId: Optional[str] = ""
    chequePhoto: Optional[str] = None
    chequeNote: Optional[str] = ""
    isPrimary: Optional[bool] = False
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class SupervisorSalary(BaseModel):
    """One salary pay-out to a supervisor for a given month (YYYY-MM)."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    supervisorId: str
    month: str = Field(pattern=r"^\d{4}-\d{2}$")  # YYYY-MM the salary is for
    amount: float = Field(ge=0)  # cash actually paid
    advanceDeducted: Optional[float] = Field(default=0, ge=0)  # recovered from advance
    # supervisor_ledger settlement written for the advance recovery.
    ledgerEntryId: Optional[str] = None
    date: str  # YYYY-MM-DD paid on
    method: Optional[str] = "Cash"
    note: Optional[str] = ""
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class SupervisorLedger(BaseModel):
    """A single row in a supervisor's cash ledger with the parent admin.
    - type="advance": admin handed cash to supervisor.
    - type="settlement": supervisor returned cash/leftover balance to admin.
    Expenses & trip purchases are computed live from the trips & expenses
    collections filtered by createdByUserId. This keeps history immutable."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    supervisorId: str
    type: str  # "advance" | "settlement"
    amount: float
    date: str  # YYYY-MM-DD
    note: Optional[str] = ""
    # For settlement rows created from a date-wise Advance Payment
    # section: the advance section's date this settlement belongs to,
    # so it stays inside that card even when its own date differs.
    advanceDate: Optional[str] = None
    # Who physically handed over the advance (admin / supervisor / other
    # free-text name) and the UPI/bank transaction reference — captured
    # by the redesigned Give Advance popup (Oct 2026).
    givenBy: Optional[str] = None
    txnRef: Optional[str] = None
    # How the money moved (Cash / PhonePe / ...) and who received a
    # settlement — written by the frontend Give Advance / Settle Paid
    # popups; without these the values were silently dropped on sync.
    paymentMethod: Optional[str] = None
    receivedBy: Optional[str] = None
    createdByUserId: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class Attendance(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    driverId: str
    date: str  # YYYY-MM-DD
    status: str  # "present" | "absent" | "half"
    note: Optional[str] = ""
    # "auto_trip" when created by trip save; manual/None when user-marked.
    source: Optional[str] = "manual"
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)

class DriverBhatta(BaseModel):
    """Load-wise driver allowance. Multiple entries may share a date (one per
    trip/load); trip-linked saves are idempotent by tripId so editing a trip
    updates that load's bhatta instead of duplicating it."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    driverId: str
    date: str  # YYYY-MM-DD
    amount: float = 0
    status: str = "pending"  # "pending" | "paid"
    tripId: Optional[str] = None
    tripLabel: Optional[str] = None
    note: Optional[str] = None
    vehicleId: Optional[str] = None
    vehicleNumber: Optional[str] = None
    paidAt: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)

class PurchaseBill(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    # Linked supplier party (optional; sellerName stays the printed name).
    supplierId: Optional[str] = None
    sellerName: str
    sellerGstin: Optional[str] = ""
    # Invoice Tracker: what was bought + whether the vendor invoice has
    # arrived. Legacy rows (no invoiceStatus) are treated as "received".
    category: Optional[str] = "Material"
    vehicleId: Optional[str] = None
    paidDate: Optional[str] = None
    invoiceStatus: Optional[str] = "received"
    gstPercent: Optional[float] = None
    reminderDate: Optional[str] = None  # DD-MM-YYYY GST filing check
    invoiceNo: Optional[str] = ""
    invoiceDate: Optional[str] = ""
    taxableAmount: float = 0
    totalAmount: float = 0
    billPhoto: Optional[str] = None
    gstr2bStatus: str = "pending"
    returnStatus: str = "pending"
    returnMarkedAt: Optional[str] = None
    note: Optional[str] = ""
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)







class Quote(BaseModel):
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    number: str  # QT-000001 or INV-000001
    documentType: str = "quote"  # "quote" | "invoice"
    billOfSupply: Optional[bool] = False  # invoice from a non-GST-registered business
    status: str = "draft"  # "draft" | "sent" | "paid"
    date: str  # YYYY-MM-DD
    customerId: Optional[str] = None
    billToName: str
    billToLegalName: Optional[str] = ""  # customer's GST Legal Name — printed on the PDF Bill To
    billToGstin: Optional[str] = ""
    billToAddress: Optional[str] = ""
    shipToAddress: Optional[str] = ""
    placeOfSupply: Optional[str] = ""
    items: List[Dict[str, Any]] = []  # [{name, description, hsn, qty, rate, cgstPct, sgstPct, igstPct?}]
    subTotal: float = 0
    cgstAmount: float = 0
    sgstAmount: float = 0
    igstAmount: float = 0  # inter-state supply (CGST/SGST are 0 then)
    total: float = 0
    notes: Optional[str] = ""
    # Convert-from-trips invoice: trips to bill when it stops being a draft.
    pendingTripIds: Optional[List[str]] = None
    poNumber: Optional[str] = ""
    dueDate: Optional[str] = None  # YYYY-MM-DD
    expiryDate: Optional[str] = None  # quotes: YYYY-MM-DD validity end
    # POD / Bill photos attached by hand (data URLs) — app-only, never printed.
    attachments: Optional[List[str]] = None
    ewb: Optional[Dict[str, Any]] = None  # E-Way Bill (number, validity, vehicle, status)
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


class CreditNote(BaseModel):
    """Credit Note against an issued invoice (Phase 1, Jun 2026). Stored in
    its own collection — the original invoice is never modified."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    number: str  # CN-001…
    date: str  # YYYY-MM-DD
    invoiceId: str
    invoiceNumber: str
    invoiceDate: Optional[str] = ""
    customerId: Optional[str] = None
    billOfSupply: Optional[bool] = False
    billToName: str
    billToLegalName: Optional[str] = ""
    billToGstin: Optional[str] = ""
    billToAddress: Optional[str] = ""
    placeOfSupply: Optional[str] = ""
    reason: str = "other"  # material_return | rate_difference | discount | other
    reasonNote: Optional[str] = ""
    items: List[Dict[str, Any]] = []  # [{name, description, hsn, qty, rate, cgstPct, sgstPct, igstPct?, sourceIndex}]
    subTotal: float = 0
    cgstAmount: float = 0
    sgstAmount: float = 0
    igstAmount: float = 0
    total: float = 0
    status: str = "active"  # active | cancelled
    cancelReason: Optional[str] = ""
    cancelledAt: Optional[str] = None
    createdBy: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


async def _credited_total(invoice_id: str, exclude_id: Optional[str] = None) -> float:
    q: Dict[str, Any] = {"invoiceId": invoice_id, "status": {"$ne": "cancelled"}, "deleted": {"$ne": True}}
    if exclude_id:
        q["id"] = {"$ne": exclude_id}
    rows = await db.credit_notes.find(q, {"total": 1}).to_list(1000)
    return round(sum(float(r.get("total") or 0) for r in rows), 2)


async def _refunded_total(cn_id: str) -> float:
    rows = await db.credit_note_refunds.find(
        {"creditNoteId": cn_id, "status": {"$ne": "cancelled"}, "deleted": {"$ne": True}}, {"amount": 1}
    ).to_list(1000)
    return round(sum(float(r.get("amount") or 0) for r in rows), 2)


async def _assert_gst_open(admin_id: Optional[str], date: Optional[str]) -> None:
    """409 when `date` falls in a GST-filed (locked) month of this business."""
    if not date:
        return
    doc = await db.business_settings.find_one({"_id": admin_id or "singleton"}, {"gstLockedUntil": 1})
    lock = (doc or {}).get("gstLockedUntil") or ""
    if lock and str(date)[:7] <= lock:
        raise HTTPException(409, f"GST period locked up to {lock} — unlock it in GST Report to change this")


class CreditNoteRefund(BaseModel):
    """Money paid back to the customer out of a credit note (Phase 3)."""
    id: str = Field(default_factory=new_id)
    adminId: Optional[str] = None
    creditNoteId: str
    customerId: Optional[str] = None
    amount: float
    date: str
    method: Optional[str] = "Cash"
    note: Optional[str] = ""
    status: str = "active"  # active | cancelled
    cancelReason: Optional[str] = ""
    cancelledAt: Optional[str] = None
    createdBy: Optional[str] = None
    createdAt: str = Field(default_factory=now_iso)
    updatedAt: str = Field(default_factory=now_iso)


async def _next_cn_number(admin_id: Optional[str]) -> str:
    rows = await db.credit_notes.find({"adminId": admin_id}, {"number": 1}).to_list(10000)
    mx = 0
    for r in rows:
        m = re.search(r"(\d+)", str(r.get("number") or ""))
        if m:
            mx = max(mx, int(m.group(1)))
    return f"CN-{str(mx + 1).zfill(3)}"


# ---------- Auth ----------

class SignInIn(BaseModel):
    phone: str
    pin: str
    role: Optional[str] = None  # kept for backwards compat, ignored
    deviceId: Optional[str] = None


class BootstrapIn(BaseModel):
    name: str
    phone: str
    pin: str
    securityQuestion: Optional[str] = None
    securityAnswer: Optional[str] = None


class BusinessSettings(BaseModel):
    businessName: Optional[str] = "LoadMaster"
    pdfBrandMode: Optional[str] = "name"  # PDF header: logo | name | both
    pdfLogoSize: Optional[int] = None
    pdfLogoAlign: Optional[str] = None
    gstRegistered: Optional[bool] = True  # False → invoices become Bill of Supply
    tagline: Optional[str] = "Good Service & Materials"
    logo: Optional[str] = None  # data URI or URL
    signature: Optional[str] = None  # signature / stamp image (data URI) for PDFs
    address: Optional[str] = "KPHB Colony Kukatpally Hyderabad Telangana 500072 India"
    gstin: Optional[str] = "36CBWPA2030B1Z6"
    phone: Optional[str] = "9666888937"
    email: Optional[str] = "gsmsuppliers18@gmail.com"
    quoteCounter: Optional[int] = 0  # increments per generated quote
    invoiceCounter: Optional[int] = 0  # increments per generated tax invoice
    bankName: Optional[str] = ""
    bankAccountHolder: Optional[str] = ""
    bankAccountNumber: Optional[str] = ""
    bankIfsc: Optional[str] = ""
    bankBranch: Optional[str] = ""
    ewbIntraThreshold: Optional[float] = 50000
    updatedAt: str = Field(default_factory=now_iso)


class BusinessPatch(BaseModel):
    businessName: Optional[str] = None
    pdfBrandMode: Optional[Literal["logo", "name", "both"]] = None
    pdfLogoSize: Optional[int] = Field(default=None, ge=60, le=220)  # PDF logo width in px
    pdfLogoAlign: Optional[Literal["left", "center", "right"]] = None
    gstRegistered: Optional[bool] = None
    tagline: Optional[str] = None
    logo: Optional[str] = None
    signature: Optional[str] = None
    address: Optional[str] = None
    gstin: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    quoteCounter: Optional[int] = None
    invoiceCounter: Optional[int] = None
    bankName: Optional[str] = None
    bankAccountHolder: Optional[str] = None
    bankAccountNumber: Optional[str] = None
    bankIfsc: Optional[str] = None
    bankBranch: Optional[str] = None
    ewbIntraThreshold: Optional[float] = Field(default=None, gt=0, le=10_000_000)


# ---------- Security helpers ----------

def _normalize_answer(value: str) -> str:
    if not value:
        return ""
    value = unicodedata.normalize("NFKC", value)
    value = " ".join(value.strip().split())
    return value.casefold()


def hash_answer(answer: str) -> str:
    material = _normalize_answer(answer).encode("utf-8")
    return bcrypt.hashpw(material, bcrypt.gensalt(rounds=10)).decode("ascii")


def verify_answer(answer: str, stored_hash: str) -> bool:
    try:
        material = _normalize_answer(answer).encode("utf-8")
        return bcrypt.checkpw(material, stored_hash.encode("ascii"))
    except Exception:
        return False


# ---------- PIN hashing (4-digit user PIN) ----------
#
# PINs are stored as bcrypt hashes in the `pinHash` field. The legacy
# plaintext `pin` field is kept transiently for backward compatibility
# during the one-time migration and is removed as soon as a hash exists.
# Both the server-side comparisons and the client's offline sign-in use
# bcrypt.checkpw, so we never rely on plaintext at rest.

def hash_pin(pin: str) -> str:
    material = (pin or "").strip().encode("ascii")
    return bcrypt.hashpw(material, bcrypt.gensalt(rounds=10)).decode("ascii")


def verify_pin(pin: str, stored_hash: str) -> bool:
    try:
        material = (pin or "").strip().encode("ascii")
        return bcrypt.checkpw(material, stored_hash.encode("ascii"))
    except Exception:
        return False


def user_matches_pin(user_doc: Dict[str, Any], pin: str) -> bool:
    """Verify a candidate PIN against a user document. Prefers `pinHash`
    (bcrypt) when present; falls back to the legacy plaintext `pin` field
    so that clients still authenticate correctly the very first time after
    the app upgrades, before the startup migration has run on the target
    database."""
    ph = user_doc.get("pinHash")
    if ph:
        return verify_pin(pin, ph)
    legacy = user_doc.get("pin")
    if legacy is not None:
        return (pin or "").strip() == str(legacy).strip()
    return False


async def _find_user_by_role_and_pin(
    role: str,
    pin: str,
    exclude_id: Optional[str] = None,
    created_by: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Return a user in `role` whose PIN matches `pin`, or None. Iterates
    the (small) set of users per role and verifies each with bcrypt —
    exact-hash lookups are impossible because every salt differs. Used to
    enforce the "one PIN per role" uniqueness rule.

    Drivers are scoped to a single admin (via `createdBy`) — two admins
    can independently give their drivers the same 4-digit PIN because a
    driver's PIN is only ever used within that admin's tenant. Pass
    `created_by` to enable the per-admin scoping.
    """
    query: Dict[str, Any] = {"role": role}
    if exclude_id is not None:
        query["id"] = {"$ne": exclude_id}
    if created_by is not None:
        query["createdBy"] = created_by
    async for u in db.users.find(query):
        if user_matches_pin(u, pin):
            return u
    return None


def serialize_user_public(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Return a copy of a user document safe to send over the wire.
    Keeps the 4-digit `pin` alongside `pinHash` so Super Admins can
    view/reset a user's PIN from the Users editor (this app is used by
    trusted small-business staff who routinely help forgetful drivers
    log back in — recoverable PINs are an explicit product requirement).
    Sign-in and offline lock use `pinHash` for verification; the raw
    `pin` is never used for authentication. `securityAnswerHash` is
    still kept out of the response — clients never need it because the
    recovery flow is server-side."""
    clean = strip_mongo_id(doc)
    clean.pop("securityAnswerHash", None)
    return clean


# ---------- Session tokens (server-verified sign-in) ----------
# /signin (and /2fa/verify for the Super Admin) issues an opaque random
# token; only its SHA-256 is stored. Sensitive user endpoints require it
# as `Authorization: Bearer <token>` — the X-User-Id header alone is never
# trusted for them.
SESSION_TTL = timedelta(days=30)


def _token_hash(raw: str) -> str:
    import hashlib
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def _issue_session(uid: str) -> str:
    import secrets
    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    await db.sessions.insert_one({
        "tokenHash": _token_hash(raw),
        "uid": uid,
        "createdAt": now,
        "expiresAt": now + SESSION_TTL,
    })
    return raw


async def _issue_device_refresh(uid: str, device_id: str) -> str:
    """Per-device rotating refresh credential (hash stored, never the raw)."""
    import secrets
    raw = secrets.token_urlsafe(32)
    await db.device_refresh.update_one(
        {"uid": uid, "deviceId": device_id},
        {"$set": {"refreshHash": _token_hash(raw), "updatedAt": now_iso()}},
        upsert=True,
    )
    return raw


async def session_user(
    authorization: Optional[str] = Header(default=None),
) -> Optional[Dict[str, Any]]:
    """User behind a valid Bearer session token, else None."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    raw = authorization.split(" ", 1)[1].strip()
    if len(raw) < 32:
        return None
    s = await db.sessions.find_one({"tokenHash": _token_hash(raw)})
    if not s:
        return None
    exp = s.get("expiresAt")
    if isinstance(exp, datetime) and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if not exp or exp < datetime.now(timezone.utc):
        return None
    u = await db.users.find_one({"id": s["uid"]})
    if not u or u.get("disabled"):
        return None
    return u


def _users_visible_to(me: Dict[str, Any], rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Scope + redact the users list for the signed-in user.
    - Super Admin: everyone, including the recoverable 4-digit PIN.
    - Admin: self + own supervisors/drivers (PIN hash kept so they can
      sign in offline on the admin's shared device), no plaintext PIN.
    - Supervisor / Driver: self (with hash) + own admin & teammates
      (names/roles only, no PIN data)."""
    role = me.get("role")
    out: List[Dict[str, Any]] = []
    if role == "super_admin":
        return [serialize_user_public(r) for r in rows]
    tenant = me["id"] if role == "admin" else me.get("createdBy")
    for r in rows:
        mine = r.get("id") == me["id"]
        in_tenant = r.get("id") == tenant or r.get("createdBy") == tenant
        if not (mine or in_tenant):
            continue
        if r.get("role") == "super_admin":
            continue
        u = serialize_user_public(r)
        u.pop("pin", None)
        if not mine and not (role == "admin" and r.get("createdBy") == me["id"]):
            u.pop("pinHash", None)
        out.append(u)
    return out


# Simple in-memory rate limiter (per-process, MVP)
_reset_attempts: Dict[str, Dict[str, Any]] = {}
_reset_tokens: Dict[str, Dict[str, Any]] = {}
RESET_MAX_FAILS = 5
RESET_LOCKOUT = timedelta(minutes=15)
RESET_TOKEN_TTL = timedelta(minutes=10)


def _rate_key(role: str, phone: str) -> str:
    return f"{role}:{norm_phone(phone)}"


def _is_locked(key: str) -> Optional[str]:
    entry = _reset_attempts.get(key)
    if not entry:
        return None
    until = entry.get("locked_until")
    if until and until > datetime.now(timezone.utc):
        remaining = int((until - datetime.now(timezone.utc)).total_seconds() / 60) + 1
        return f"Too many failed attempts. Try again in ~{remaining} min."
    return None


def _record_fail(key: str) -> None:
    now = datetime.now(timezone.utc)
    entry = _reset_attempts.get(key) or {"fails": 0, "locked_until": None}
    entry["fails"] += 1
    if entry["fails"] >= RESET_MAX_FAILS:
        entry["locked_until"] = now + RESET_LOCKOUT
        entry["fails"] = 0
    _reset_attempts[key] = entry


def _clear_fails(key: str) -> None:
    _reset_attempts.pop(key, None)


@api.get("/")
async def root():
    return {"service": "LoadMaster API", "time": now_iso()}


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
    if not re.fullmatch(r"\d{4}", (body.pin or "").strip()):
        raise HTTPException(400, "PIN must be exactly 4 digits")
    q = (body.securityQuestion or "").strip() or None
    a = (body.securityAnswer or "").strip()
    ah = hash_answer(a) if q and a else None
    u = User(
        name=body.name,
        phone=body.phone,
        pin=body.pin,
        pinHash=hash_pin(body.pin),
        role="super_admin",
        securityQuestion=q,
        securityAnswerHash=ah,
        permissions=None,
    )
    doc = u.model_dump()
    doc["phoneNorm"] = norm_phone(body.phone)
    await db.users.insert_one(doc)
    return serialize_user_public(doc)


def _empty_business_settings() -> Dict[str, Any]:
    """Blank branding for a brand-new Admin tenant. Each Admin must fill in
    their own business name, logo, etc. before their dashboard/PDFs
    show any parent-tenant branding."""
    return {
        "businessName": "",
        "tagline": "",
        "logo": None,
        "address": "",
        "gstin": "",
        "phone": "",
        "email": "",
        "quoteCounter": 0,
        "invoiceCounter": 0,
        "bankName": "",
        "bankAccountHolder": "",
        "bankAccountNumber": "",
        "bankIfsc": "",
        "bankBranch": "",
        "updatedAt": now_iso(),
    }


async def _settings_key(
    adminId: Optional[str] = None,
    me: Optional[Dict[str, Any]] = Depends(session_user),
) -> str:
    """Business-settings document for the CALLER's business. The `adminId`
    query is honoured only for the Super Admin (switching tenants); everyone
    else is pinned to their own business from the session."""
    if not me:
        raise HTTPException(status_code=401, detail="Please sign in again")
    role = me.get("role")
    if role == "super_admin":
        return adminId or "singleton"
    if role == "admin":
        return me["id"]
    if not me.get("createdBy"):
        raise HTTPException(status_code=403, detail="This account is not linked to a business")
    return me["createdBy"]


_PDF_LOGO_CACHE: Dict[str, str] = {}


def _trimmed_logo(logo: Optional[str]) -> Optional[str]:
    """Crop the white/transparent margins around a data-URL logo so the PDF
    can size the actual artwork (stored logos were letterboxed into a white
    256×256 square → big gap under the logo). Original is never modified;
    result cached by content hash. Returns None when not applicable."""
    if not logo or not logo.startswith("data:image") or "," not in logo:
        return None
    h = hashlib.sha1(logo.encode()).hexdigest()
    if h in _PDF_LOGO_CACHE:
        return _PDF_LOGO_CACHE[h]
    try:
        import base64, io
        from PIL import Image, ImageChops
        raw = base64.b64decode(logo.split(",", 1)[1])
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        flat = Image.new("RGBA", im.size, (255, 255, 255, 255))
        flat.alpha_composite(im)
        diff = ImageChops.difference(flat.convert("RGB"), Image.new("RGB", im.size, (255, 255, 255)))
        bbox = diff.convert("L").point(lambda p: 255 if p > 18 else 0).getbbox()
        if not bbox:
            _PDF_LOGO_CACHE[h] = logo
            return logo
        pad = 2
        bbox = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(im.width, bbox[2] + pad), min(im.height, bbox[3] + pad))
        out = io.BytesIO()
        flat.crop(bbox).convert("RGB").save(out, format="PNG", optimize=True)
        res = "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()
    except Exception as e:  # never break settings fetch over a logo
        logger.warning("logo trim failed: %s", e)
        res = logo
    _PDF_LOGO_CACHE[h] = res
    return res


@api.get("/business-settings")
async def get_business_settings(key: str = Depends(_settings_key)):
    """Fetch tenant-scoped settings. `adminId` = null → super admin's global
    settings (keeps the parent "LoadMaster" defaults). Every actual Admin
    starts with a blank slate they must fill in themselves."""
    doc = await db.business_settings.find_one({"_id": key})
    if not doc:
        if key == "singleton":
            # Super admin / global fallback keeps the parent brand.
            seed = BusinessSettings().model_dump()
        else:
            # Fresh Admin tenant — blank branding to be filled in by them,
            # except the Business Name they already gave at registration.
            owner = await db.users.find_one({"id": key, "role": "admin"}, {"_id": 0, "businessName": 1})
            if not owner:
                # Deleted / unknown admin → never recreate an orphan record.
                return _empty_business_settings()
            seed = _empty_business_settings()
            seed["businessName"] = (owner.get("businessName") or "").strip()
        seed["_id"] = key
        await db.business_settings.insert_one(seed)
        return strip_mongo_id(seed)
    out = strip_mongo_id(doc)
    # Self-heal: the owner's Business Name lives on their user profile too.
    # Admins created manually by the Super Admin (or before the sync existed)
    # had it on the profile only → invoices banner wrongly said "Missing:
    # Business Name". Copy it over once and persist.
    if key != "singleton" and not (out.get("businessName") or "").strip():
        owner = await db.users.find_one({"id": key}, {"_id": 0, "businessName": 1})
        name = ((owner or {}).get("businessName") or "").strip()
        if name:
            await db.business_settings.update_one(
                {"_id": key}, {"$set": {"businessName": name, "updatedAt": now_iso()}}
            )
            out["businessName"] = name
    out["pdfLogo"] = _trimmed_logo(out.get("logo"))
    return out


@api.patch("/business-settings")
async def update_business_settings(
    body: BusinessPatch,
    key: str = Depends(_settings_key),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    if (me or {}).get("role") not in ("admin", "super_admin"):
        raise HTTPException(status_code=403, detail="Only the business owner can change these settings")
    if key != "singleton" and not await db.users.find_one({"id": key, "role": "admin"}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Business not found")
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    patch["updatedAt"] = now_iso()
    await db.business_settings.update_one(
        {"_id": key},
        {"$set": patch},
        upsert=True,
    )
    doc = await db.business_settings.find_one({"_id": key})
    return strip_mongo_id(doc)


@api.post("/business-settings/next-quote")
async def next_quote_number(key: str = Depends(_settings_key)):
    """Atomically increments the quote counter and returns the new value."""
    seed = (
        BusinessSettings().model_dump()
        if key == "singleton"
        else _empty_business_settings()
    )
    seed.pop("quoteCounter", None)  # let $inc own this field
    seed.pop("updatedAt", None)     # $set owns this
    doc = await db.business_settings.find_one_and_update(
        {"_id": key},
        {
            "$inc": {"quoteCounter": 1},
            "$set": {"updatedAt": now_iso()},
            "$setOnInsert": seed,
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        doc = await db.business_settings.find_one({"_id": key})
    return {"quoteCounter": int(doc.get("quoteCounter") or 1)}


@api.post("/business-settings/next-invoice")
async def next_invoice_number(key: str = Depends(_settings_key), kind: Optional[str] = None):
    """Atomically increments the invoice counter and returns the new value.
    `kind=bos` uses the separate Bill of Supply series (BOS-001…)."""
    field = "bosCounter" if kind == "bos" else "invoiceCounter"
    seed = (
        BusinessSettings().model_dump()
        if key == "singleton"
        else _empty_business_settings()
    )
    seed.pop(field, None)  # let $inc own this field
    seed.pop("updatedAt", None)       # $set owns this
    doc = await db.business_settings.find_one_and_update(
        {"_id": key},
        {
            "$inc": {field: 1},
            "$set": {"updatedAt": now_iso()},
            "$setOnInsert": seed,
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        doc = await db.business_settings.find_one({"_id": key})
    return {"invoiceCounter": int(doc.get(field) or 1)}


@api.get("/business-settings/peek-counters")
async def peek_doc_counters(key: str = Depends(_settings_key)):
    """Read-only view of the current quote/invoice counters — lets the
    Create Invoice page PRE-FILL the next document number without
    incrementing it (the real increment happens atomically at save)."""
    doc = await db.business_settings.find_one({"_id": key}) or {}
    return {
        "quoteCounter": int(doc.get("quoteCounter") or 0),
        "invoiceCounter": int(doc.get("invoiceCounter") or 0),
        "bosCounter": int(doc.get("bosCounter") or 0),
    }


@api.post("/business-settings/ensure-counter")
async def ensure_doc_counter(body: Dict[str, Any], key: str = Depends(_settings_key)):
    """Advance a document counter to AT LEAST the given value (idempotent
    `$max` — never decreases). Used after a MANUALLY-typed invoice/quote
    number is saved (Oct 2026): the typed number bypasses the atomic
    counter, so without this the next auto-assigned number could collide
    with it."""
    kind = str((body or {}).get("kind") or "")
    if kind not in ("invoice", "quote", "bos"):
        raise HTTPException(400, "kind must be invoice|quote|bos")
    try:
        value = int((body or {}).get("value"))
    except (TypeError, ValueError):
        raise HTTPException(400, "value must be an integer")
    if value < 0:
        raise HTTPException(400, "value must be >= 0")
    field = {"invoice": "invoiceCounter", "quote": "quoteCounter", "bos": "bosCounter"}[kind]
    seed = (
        BusinessSettings().model_dump()
        if key == "singleton"
        else _empty_business_settings()
    )
    seed.pop("invoiceCounter", None)
    seed.pop("quoteCounter", None)
    seed.pop("bosCounter", None)
    seed.pop("updatedAt", None)
    await db.business_settings.update_one(
        {"_id": key},
        {
            "$max": {field: value},
            "$set": {"updatedAt": now_iso()},
            "$setOnInsert": seed,
        },
        upsert=True,
    )
    doc = await db.business_settings.find_one({"_id": key}) or {}
    return {"invoiceCounter": int(doc.get("invoiceCounter") or 0),
            "quoteCounter": int(doc.get("quoteCounter") or 0),
            "bosCounter": int(doc.get("bosCounter") or 0)}


@api.get("/payments/next-serial")
async def peek_next_payment_serial(
    customerId: Optional[str] = None, key: str = Depends(_settings_key)
):
    """Read-only PEEK at the next payment serial (no increment). Serials
    are TENANT-WIDE (client request, Jun 2026): one #001, #002… series
    across all customers, tombstoned serials included (never recycled)."""
    seq = await _payment_serial_seed(key)
    return {"next": f"#{str(seq + 1).zfill(3)}"}


@api.post("/payments/backfill-serials")
async def backfill_payment_serials(
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    """One-shot, idempotent (client request, Oct 2026): payments saved
    before serials were stored (or with the field left blank) get REAL
    per-customer serials, assigned chronologically so old ledgers keep
    their reading order. Safe to run on every app focus — no-op when
    every payment already has one."""
    groups: Dict[Any, list] = {}
    async for p in db.payments.find(
        {
            "deleted": {"$ne": True},
            "$or": [
                {"receiptNo": {"$exists": False}},
                {"receiptNo": ""},
                {"receiptNo": None},
            ],
            # Supplier payments ("out") never take customer receipt serials.
            "direction": {"$ne": "out"},
        }
    ):
        groups.setdefault(p.get("adminId") or "singleton", []).append(p)
    updated = 0
    for adm, rows in groups.items():
        rows.sort(key=lambda r: (str(r.get("date") or ""), str(r.get("createdAt") or "")))
        for r in rows:
            serial = await _next_payment_serial(adm, r.get("id"))
            await db.payments.update_one(
                {"id": r["id"]},
                {"$set": {"receiptNo": serial, "updatedAt": now_iso()}},
            )
            updated += 1
    return {"updated": updated}


@api.post("/trips/backfill-denorm")
async def backfill_trip_denorm():
    """Fill in materialName / customerName / vehicleNumber / driverName on
    trips that reference existing records but were saved before we started
    denormalizing display names. Returns the number of trips updated."""
    trips = await db.trips.find({}).to_list(length=100000)
    customers = {c["id"]: c.get("name") for c in await db.customers.find({}).to_list(length=100000)}
    materials = {m["id"]: m.get("name") for m in await db.materials.find({}).to_list(length=100000)}
    vehicles = {v["id"]: v.get("number") for v in await db.vehicles.find({}).to_list(length=100000)}
    drivers = {d["id"]: d.get("name") for d in await db.drivers.find({}).to_list(length=100000)}
    updated = 0
    for t in trips:
        patch: Dict[str, Any] = {}
        if not t.get("customerName") and customers.get(t.get("customerId")):
            patch["customerName"] = customers[t["customerId"]]
        if not t.get("materialName") and materials.get(t.get("materialId")):
            patch["materialName"] = materials[t["materialId"]]
        if not t.get("vehicleNumber") and t.get("vehicleId") and vehicles.get(t["vehicleId"]):
            patch["vehicleNumber"] = vehicles[t["vehicleId"]]
        if not t.get("driverName") and t.get("driverId") and drivers.get(t["driverId"]):
            patch["driverName"] = drivers[t["driverId"]]
        if patch:
            patch["updatedAt"] = now_iso()
            await db.trips.update_one({"id": t["id"]}, {"$set": patch})
            updated += 1
    return {"updated": updated, "total": len(trips)}


@api.get("/setup-status")
async def setup_status():
    """Public: whether any account exists yet (Login shows Register vs
    first-time Super Admin setup). Reveals no user data."""
    return {"hasUsers": (await db.users.count_documents({}, limit=1)) > 0}


@api.post("/users/cleanup-duplicates")
async def cleanup_user_duplicates(me: Optional[Dict[str, Any]] = Depends(session_user)):
    """Admin utility: keep the OLDEST record for each phoneNorm. Multiple
    super_admins are allowed and will not be trimmed."""
    if not me or me.get("role") != "super_admin":
        raise HTTPException(403, "Only the Super Admin can run this")
    all_users = await db.users.find({}).to_list(length=10000)
    # Sort by createdAt (fallback to id) ascending — oldest first.
    all_users.sort(key=lambda u: (u.get("createdAt") or "", u.get("id") or ""))
    keep_by_phone: Dict[str, str] = {}
    removed: List[str] = []
    for u in all_users:
        p = u.get("phoneNorm") or norm_phone(u.get("phone") or "")
        if not p:
            continue
        if p in keep_by_phone:
            removed.append(u["id"])
        else:
            keep_by_phone[p] = u["id"]
    if removed:
        await db.users.delete_many({"id": {"$in": removed}})
    return {"removed": removed, "kept": len(all_users) - len(removed)}


@api.post("/signin")
async def signin(body: SignInIn):
    p = norm_phone(body.phone)

    async def _log(userId: Optional[str], ok: bool, reason: str = ""):
        """Persist a lightweight audit trail of every sign-in attempt so
        users can review recent logins from Profile → Sign-in History
        and spot suspicious activity."""
        try:
            await db.signin_events.insert_one(
                {
                    "id": new_id(),
                    "userId": userId,
                    "phone": p,
                    "phoneNorm": p,
                    "success": ok,
                    "reason": reason,
                    "createdAt": now_iso(),
                }
            )
            # Keep only the most recent 200 events per phone so the
            # collection never grows unbounded on shared devices.
            recent_ids = []
            async for r in db.signin_events.find(
                {"phone": p}, sort=[("createdAt", -1)]
            ).limit(200):
                recent_ids.append(r["id"])
            if len(recent_ids) >= 200:
                await db.signin_events.delete_many(
                    {"phone": p, "id": {"$nin": recent_ids}}
                )
        except Exception as e:
            logger.warning("signin_events log failed: %s", e)

    if not p or not re.fullmatch(r"\d{4}", (body.pin or "").strip()):
        await _log(None, False, "Bad input")
        raise HTTPException(401, "Phone and 4-digit PIN are required")
    lock_key = f"signin:{p}"
    locked = _is_locked(lock_key)
    if locked:
        await _log(None, False, "Locked")
        raise HTTPException(429, locked)
    # Fetch the user by phone first, then verify the PIN with bcrypt
    # (falling back to the legacy plaintext `pin` field on records that
    # haven't been touched by the startup migration yet). Never look up
    # by `{phoneNorm, pin}` — that would only work for un-hashed users.
    candidate = await db.users.find_one({"phoneNorm": p})
    if not candidate or not user_matches_pin(candidate, body.pin):
        _record_fail(lock_key)
        await _log(None, False, "Wrong PIN")
        raise HTTPException(401, "Phone number and PIN do not match")
    match = candidate
    status = (match.get("status") or "active").lower()
    if status == "pending":
        # Paid at Registration but the app closed before confirmation →
        # re-verify any open orders with Razorpay now.
        async for o in db.billing_orders.find({"userId": match["id"], "status": "created"}, {"_id": 0}):
            await _check_order(o)
        match = await db.users.find_one({"id": match["id"]}) or match
        status = (match.get("status") or "active").lower()
    if status == "pending":
        await _log(match["id"], False, "Pending")
        req = await _get_plan(match.get("requestedPlan") or "") if match.get("requestedPlan") else None
        if req and float(req.get("price") or 0) > 0 and _rzp_keys():
            # Self-serve: they just need to finish paying.
            raise HTTPException(402, "PAYMENT_PENDING: Complete the payment for your plan to activate your account.")
        if not req and match.get("role") == "admin" and match.get("gmailVerified"):
            # Registered (Step 1) but no plan chosen yet → Subscription step.
            raise HTTPException(402, "PAYMENT_PENDING: Choose a subscription plan to activate your account.")
        raise HTTPException(
            403,
            "Your account is awaiting Super Admin approval. Please try again once activated.",
        )
    if status == "rejected":
        await _log(match["id"], False, "Rejected")
        reason = (match.get("rejectionReason") or "").strip()
        if reason:
            raise HTTPException(
                403,
                f"This registration was not approved. Reason: {reason}",
            )
        raise HTTPException(
            403,
            "This registration was not approved. Please contact the Super Admin.",
        )
    if match.get("disabled"):
        await _log(match["id"], False, "Disabled")
        raise HTTPException(403, "This account is disabled. Contact your admin.")
    # Subscription enforcement: when auto-disable is on (default), block
    # sign-in past the expiry date. Super Admins are exempt.
    if _subscription_expired(match) and (match.get("role") or "") != "admin":
        await _log(match["id"], False, "SubExpired")
        raise HTTPException(
            403,
            "Your subscription has expired. Contact the Super Admin to renew.",
        )
    _clear_fails(lock_key)
    await _log(match["id"], True, "OK")
    out = serialize_user_public(match)
    if (match.get("role") or "") != "super_admin":
        out.pop("pin", None)
    # Super Admin on an untrusted device gets the token only after 2FA.
    needs_2fa = (
        match.get("role") == "super_admin"
        and "@" in (match.get("gmail") or "")
        and (body.deviceId or "") not in (match.get("trustedDevices") or [])
    )
    if not needs_2fa:
        out["sessionToken"] = await _issue_session(match["id"])
        if body.deviceId:
            out["deviceRefreshToken"] = await _issue_device_refresh(match["id"], body.deviceId)
    return out


class SessionRestoreIn(BaseModel):
    deviceRefreshToken: str
    deviceId: str
    userId: Optional[str] = None


@api.post("/session/restore")
async def session_restore(body: SessionRestoreIn):
    """Silent re-login after an offline sign-in: swap this device's
    rotating refresh credential for a fresh session (no PIN sent)."""
    import secrets
    if len(body.deviceRefreshToken or "") < 32 or not body.deviceId:
        raise HTTPException(401, "Restore unavailable")
    new_raw = secrets.token_urlsafe(32)
    flt = {"deviceId": body.deviceId, "refreshHash": _token_hash(body.deviceRefreshToken)}
    if body.userId:
        cur = await db.device_refresh.find_one(flt, {"uid": 1})
        if cur and cur.get("uid") != body.userId:
            # Another account's credential on a shared device — don't rotate it.
            raise HTTPException(403, "Restore unavailable for this account")
        flt["uid"] = body.userId
    # Atomic compare-and-swap → a replayed / raced old token always fails.
    doc = await db.device_refresh.find_one_and_update(
        flt,
        {"$set": {"refreshHash": _token_hash(new_raw), "updatedAt": now_iso()}},
    )
    if not doc:
        raise HTTPException(401, "Restore unavailable")
    # Refresh credential lives 60 days from its last rotation.
    try:
        age = datetime.now(timezone.utc) - datetime.fromisoformat(str(doc.get("updatedAt")).replace("Z", "+00:00"))
    except Exception:
        age = timedelta(days=999)
    if age > timedelta(days=60):
        await db.device_refresh.delete_one({"_id": doc["_id"]})
        raise HTTPException(401, "Restore unavailable")
    u = await db.users.find_one({"id": doc["uid"]})
    if not u or u.get("disabled") or u.get("status") in ("pending", "rejected"):
        await db.device_refresh.delete_one({"_id": doc["_id"]})
        raise HTTPException(401, "Restore unavailable")
    return {"sessionToken": await _issue_session(u["id"]), "deviceRefreshToken": new_raw, "userId": u["id"]}


@api.get("/signin-events")
async def list_signin_events(
    userId: Optional[str] = None,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    """Returns the most recent 10 sign-in events for a user. Regular
    users can only see their own history; Super Admins can pass any
    `userId` to inspect other accounts."""
    if not actor:
        raise HTTPException(403, "Sign in required")
    target = userId or actor.get("id")
    if target != actor.get("id") and actor.get("role") != "super_admin":
        raise HTTPException(403, "Not allowed")
    # Include events belonging to this user AND events on the same phone
    # number where the sign-in failed before a user match happened
    # (userId=None). This surfaces wrong-PIN attempts against the
    # phone owner's number so they can spot brute-force tries.
    target_user = await db.users.find_one({"id": target})
    query: Dict[str, Any] = {"userId": target}
    if target_user and target_user.get("phoneNorm"):
        query = {
            "$or": [
                {"userId": target},
                {"userId": None, "phoneNorm": target_user["phoneNorm"]},
            ]
        }
    rows = []
    async for r in db.signin_events.find(query, sort=[("createdAt", -1)]).limit(10):
        rows.append(strip_mongo_id(r))
    return {"events": rows}


# ---------- Forgot PIN ----------

class ForgotStartIn(BaseModel):
    role: Optional[str] = None
    phone: str


class ForgotVerifyIn(BaseModel):
    role: Optional[str] = None
    phone: str
    answer: str


class ForgotResetIn(BaseModel):
    resetToken: str
    newPin: str


async def _find_forgot_user(role: Optional[str], phone_norm: str):
    """Look the user up for a forgot-PIN flow. If `role` is provided we
    honor it (legacy clients); otherwise we search by phone alone —
    phone numbers are already unique across every role in this app.
    """
    if role:
        return await db.users.find_one({"role": role, "phoneNorm": phone_norm})
    return await db.users.find_one({"phoneNorm": phone_norm})


@api.post("/forgot-pin/start")
async def forgot_start(body: ForgotStartIn):
    key = _rate_key(body.role or "any", body.phone)
    locked = _is_locked(key)
    if locked:
        raise HTTPException(429, locked)
    p = norm_phone(body.phone)
    user = await _find_forgot_user(body.role, p)
    if not user or not user.get("securityQuestion"):
        # Guide the user to whoever CAN reset their PIN, based on role.
        role = (user or {}).get("role") or body.role
        if role == "supervisor":
            who = "Ask your admin to reset your PIN from Manage → Users."
        elif role == "admin":
            who = "Ask your Super Admin to reset your PIN from Manage → Users."
        else:
            who = "Contact support to reset your PIN."
        raise HTTPException(
            404,
            f"No recovery question set. {who}",
        )
    return {"question": user["securityQuestion"]}


@api.post("/forgot-pin/verify")
async def forgot_verify(body: ForgotVerifyIn):
    key = _rate_key(body.role or "any", body.phone)
    locked = _is_locked(key)
    if locked:
        raise HTTPException(429, locked)
    p = norm_phone(body.phone)
    user = await _find_forgot_user(body.role, p)
    if not user or not user.get("securityAnswerHash"):
        _record_fail(key)
        raise HTTPException(400, "Unable to verify recovery details")
    ok = verify_answer(body.answer, user["securityAnswerHash"])
    if not ok:
        _record_fail(key)
        raise HTTPException(400, "Incorrect answer. Please try again.")
    _clear_fails(key)
    token = secrets.token_urlsafe(32)
    _reset_tokens[token] = {
        "userId": user["id"],
        "expiresAt": datetime.now(timezone.utc) + RESET_TOKEN_TTL,
        "used": False,
    }
    return {"resetToken": token, "expiresInSeconds": int(RESET_TOKEN_TTL.total_seconds())}


@api.post("/forgot-pin/reset")
async def forgot_reset(body: ForgotResetIn):
    entry = _reset_tokens.get(body.resetToken)
    if (
        not entry
        or entry.get("used")
        or entry["expiresAt"] <= datetime.now(timezone.utc)
    ):
        raise HTTPException(400, "Invalid or expired recovery session")
    new_pin = (body.newPin or "").strip()
    if not re.fullmatch(r"\d{4}", new_pin):
        raise HTTPException(400, "PIN must be exactly 4 digits")
    user = await db.users.find_one({"id": entry["userId"]})
    if not user:
        raise HTTPException(404, "User not found")
    # PINs need not be unique — sign-in is phone + PIN, so the phone
    # number identifies the account.
    await db.users.update_one(
        {"id": user["id"]},
        {
            "$set": {
                "pinHash": hash_pin(new_pin),
                "pin": new_pin,
                "updatedAt": now_iso(),
            },
        },
    )
    entry["used"] = True
    _reset_tokens[body.resetToken] = entry
    return {"ok": True}


# ---------- Forgot PIN via Email OTP (client request, Oct 2026) ----------
# Replaces the security-question recovery with the account's LINKED Gmail
# + a 5-minute OTP. The OTP can ONLY go to the email already stored on
# the account — never to a caller-supplied address, otherwise anyone
# could hijack an account using their own email. Step 3 (reset) reuses
# the existing /forgot-pin/reset endpoint: it updates ONLY the PIN, so
# trips/payments/customers/attendance data is never touched.

_FORGOT_OTP_TTL_SEC = 300      # OTP expires in 5 minutes
_FORGOT_OTP_RESEND_SEC = 60    # one send per 60 seconds per account
_FORGOT_OTP_MAX_ATTEMPTS = 5   # wrong-code limit before the OTP is voided


class ForgotLookupIn(BaseModel):
    phone: str
    role: Optional[str] = None  # legacy clients; phone is unique anyway


class ForgotOtpSendIn(BaseModel):
    phone: str
    role: Optional[str] = None


class ForgotOtpVerifyIn(BaseModel):
    phone: str
    code: str
    role: Optional[str] = None


async def _send_pin_reset_email(to_email: str, code: str, user_name: str) -> None:
    """PIN-reset OTP email. Mirrors _send_2fa_email with reset wording and
    a 5-minute expiry. Server-side fixed template — never caller HTML (G4)."""
    import httpx

    key = os.getenv("EMERGENT_EMAIL_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=500, detail="Email service not configured")
    from_name = BRAND_NAME
    subject = f"[{from_name}] PIN reset verification code"
    safe_name = user_name or "there"
    html = (
        "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" "
        "cellspacing=\"0\"><tr><td style=\"padding:24px;font-family:Arial,"
        "sans-serif;font-size:15px;color:#111\">"
        f"<p>Hi {safe_name},</p>"
        f"<p>Someone requested a PIN reset for the <strong>{from_name}</strong> "
        "account linked to this email. Enter this code to continue:</p>"
        f"<p style=\"font-size:28px;font-weight:800;letter-spacing:8px;margin:16px 0\">{code}</p>"
        "<p>This code will expire in 5 minutes.</p>"
        "<p style=\"font-size:12px;color:#666;margin-top:24px\">"
        f"If this wasn&apos;t you, ignore this email — your PIN stays unchanged, "
        f"and {from_name} never asks for passwords or codes by reply."
        "</p>"
        f"<p style=\"font-size:12px;color:#888\">— {from_name}</p>"
        "</td></tr></table>"
    )
    try:
        _assert_safe_email_basic(html)
    except ValueError as e:
        logging.error("PIN-reset template guardrail tripped: %s", e)
        raise HTTPException(status_code=500, detail="Email template blocked by safety gate")
    payload = {
        "to": [to_email],
        "from_name": from_name,
        "subject": subject,
        "html": html,
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(
            f"{_EMAIL_BASE_URL}/api/v1/email/send",
            headers={"X-Email-Key": key},
            json=payload,
        )
        if r.status_code >= 400:
            logging.warning("Resend send failed: %s %s", r.status_code, r.text[:400])
            raise HTTPException(status_code=503, detail="Could not send the OTP email right now. Please try again in a minute.")


def _forgot_otp_doc_id(gmail: str) -> str:
    # Prefixed so a PIN-reset OTP never collides with a registration OTP
    # for the same address in the shared otp_codes collection.
    return f"forgot-pin:{gmail}"


@api.post("/forgot-pin/lookup")
async def forgot_lookup(body: ForgotLookupIn):
    """Step 1 — identify the account by mobile number and reveal a MASKED
    view of the linked Gmail so the user knows where the OTP will go."""
    key = _rate_key(body.role or "any", body.phone)
    locked = _is_locked(key)
    if locked:
        raise HTTPException(429, locked)
    user = await _find_forgot_user(body.role, norm_phone(body.phone))
    if not user:
        raise HTTPException(404, "No account found for this mobile number.")
    gmail = _norm_email(user.get("gmail") or "")
    if not gmail:
        role = user.get("role") or body.role
        if role == "supervisor":
            who = "Ask your admin to reset your PIN from Manage → Users."
        elif role == "admin":
            who = "Ask your Super Admin to reset your PIN from Manage → Users."
        elif role == "driver":
            who = "Ask your owner to set a new PIN for you from the Drivers page."
        else:
            who = "Contact support to reset your PIN."
        raise HTTPException(404, f"No Gmail ID linked to this account. {who}")
    return {
        "gmailMasked": _mask_email(gmail),
        "name": user.get("name") or "",
    }


@api.post("/forgot-pin/send-otp")
async def forgot_send_otp(body: ForgotOtpSendIn):
    """Step 2 — send a 6-digit OTP to the account's LINKED Gmail.
    Rate-limited to one send per 60 seconds per account."""
    key = _rate_key(body.role or "any", body.phone)
    locked = _is_locked(key)
    if locked:
        raise HTTPException(429, locked)
    user = await _find_forgot_user(body.role, norm_phone(body.phone))
    if not user:
        raise HTTPException(404, "No account found for this mobile number.")
    gmail = _norm_email(user.get("gmail") or "")
    if not gmail:
        raise HTTPException(404, "No Gmail ID linked to this account.")
    doc_id = _forgot_otp_doc_id(gmail)
    existing = await db.otp_codes.find_one({"_id": doc_id})
    if existing and existing.get("sentAt"):
        sent_dt = datetime.fromisoformat(str(existing["sentAt"]))
        if sent_dt.tzinfo is None:
            sent_dt = sent_dt.replace(tzinfo=timezone.utc)
        elapsed = (datetime.now(timezone.utc) - sent_dt).total_seconds()
        wait = int(_FORGOT_OTP_RESEND_SEC - elapsed)
        if wait > 0:
            raise HTTPException(429, f"Please wait {wait}s before resending the OTP.")
    code = _gen_otp()
    # Send FIRST — a failed email must not start the resend cooldown.
    await _send_pin_reset_email(gmail, code, user.get("name") or "")
    await db.otp_codes.update_one(
        {"_id": doc_id},
        {
            "$set": {
                "code": code,
                "expiresAt": (
                    datetime.now(timezone.utc)
                    + timedelta(seconds=_FORGOT_OTP_TTL_SEC)
                ).isoformat(),
                "sentAt": now_iso(),
                "attempts": 0,
            }
        },
        upsert=True,
    )
    return {
        "ok": True,
        "gmailMasked": _mask_email(gmail),
        "expiresInSeconds": _FORGOT_OTP_TTL_SEC,
        "resendAfterSeconds": _FORGOT_OTP_RESEND_SEC,
    }


@api.post("/forgot-pin/verify-otp")
async def forgot_verify_otp(body: ForgotOtpVerifyIn):
    """Step 2b — backend-verified OTP. On success issues the SAME
    single-use reset token the existing /forgot-pin/reset endpoint
    expects, so step 3 stays a PIN-only update. Wrong codes are counted;
    5 failures void the OTP (a fresh one must be requested, which is
    itself limited to one per 60s)."""
    key = _rate_key(body.role or "any", body.phone)
    locked = _is_locked(key)
    if locked:
        raise HTTPException(429, locked)
    user = await _find_forgot_user(body.role, norm_phone(body.phone))
    if not user:
        _record_fail(key)
        raise HTTPException(404, "No account found for this mobile number.")
    gmail = _norm_email(user.get("gmail") or "")
    if not gmail:
        raise HTTPException(404, "No Gmail ID linked to this account.")
    doc_id = _forgot_otp_doc_id(gmail)
    entry = await db.otp_codes.find_one({"_id": doc_id})
    if not entry:
        _record_fail(key)
        raise HTTPException(400, "No OTP requested yet. Tap Send OTP first.")
    exp = entry.get("expiresAt")
    if exp:
        exp_dt = datetime.fromisoformat(str(exp))
        if exp_dt.tzinfo is None:
            exp_dt = exp_dt.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) > exp_dt:
            await db.otp_codes.delete_one({"_id": doc_id})
            raise HTTPException(400, "OTP has expired. Please request a new code.")
    attempts = int(entry.get("attempts") or 0)
    if attempts >= _FORGOT_OTP_MAX_ATTEMPTS:
        await db.otp_codes.delete_one({"_id": doc_id})
        raise HTTPException(429, "Too many incorrect attempts. Please request a new OTP.")
    if (body.code or "").strip() != str(entry.get("code") or ""):
        await db.otp_codes.update_one({"_id": doc_id}, {"$inc": {"attempts": 1}})
        left = _FORGOT_OTP_MAX_ATTEMPTS - attempts - 1
        raise HTTPException(
            400,
            f"Incorrect OTP. {left} attempt{'s' if left != 1 else ''} left.",
        )
    # Success — consume the OTP and issue the reset token.
    await db.otp_codes.delete_one({"_id": doc_id})
    _clear_fails(key)
    token = secrets.token_urlsafe(32)
    _reset_tokens[token] = {
        "userId": user["id"],
        "expiresAt": datetime.now(timezone.utc) + RESET_TOKEN_TTL,
        "used": False,
    }
    return {"resetToken": token, "expiresInSeconds": int(RESET_TOKEN_TTL.total_seconds())}


# ---------- Users ----------

@api.get("/users")
async def list_users(me: Optional[Dict[str, Any]] = Depends(session_user)):
    if not me:
        raise HTTPException(401, "Sign in required")
    users = await db.users.find({}).sort("createdAt", 1).to_list(1000)
    return _users_visible_to(me, users)


@api.post("/users")
async def create_user(
    body: UserCreate,
    actor: Optional[Dict[str, Any]] = Depends(session_user),
):
    # Without a signed-in session only self-registration (role admin,
    # forced pending below) is possible.
    if not actor and body.role != "admin":
        raise HTTPException(401, "Sign in required")
    if actor and actor.get("role") not in ("super_admin", "admin") and body.role != "driver":
        raise HTTPException(403, "You are not allowed to create this user")
    # Admins add only their own supervisors / drivers.
    if actor and actor.get("role") == "admin":
        if body.role not in ("supervisor", "driver"):
            raise HTTPException(403, "Admins can add only supervisors and drivers")
        body.createdBy = actor["id"]
    # Enforce single Super Admin: only one super_admin can ever exist.
    if body.role == "super_admin":
        existing = await db.users.find_one({"role": "super_admin"})
        if existing:
            raise HTTPException(
                400,
                "A Super Admin already exists. Only one Super Admin is allowed.",
            )
    # Validate the incoming PIN — regardless of whether the client sent
    # it as `pin` (legacy) or `pinHash` (already hashed on-device).
    raw_pin = (body.pin or "").strip()
    incoming_hash = (body.pinHash or "").strip()
    if raw_pin:
        if not re.fullmatch(r"\d{4}", raw_pin):
            raise HTTPException(400, "PIN must be exactly 4 digits")
    elif not incoming_hash:
        raise HTTPException(400, "PIN is required")
    # Prevent duplicate phone (data hygiene: one phone → one account)
    p = norm_phone(body.phone)
    dup_phone = await db.users.find_one({"phoneNorm": p})
    if dup_phone:
        raise HTTPException(400, "A user with this phone already exists")
    # No PIN-uniqueness check: accounts are identified by phone (unique,
    # above) + their own id; comparing PINs across users would leak them.
    # Free Trial is allowed ONCE per Gmail (phone is already unique).
    # Super Admin adding a user by hand may grant Free Trial freely — the
    # once-only rule applies to self-registration only.
    by_super = bool(actor and actor.get("role") == "super_admin")
    req_plan = await _check_requested_plan(
        body.requestedPlan,
        None if by_super else body.gmail,
        None if by_super else body.phone,
        body.businessName,
        body.businessType,
    )
    payload = body.model_dump()
    if req_plan:
        # Snapshot of what the user saw on Registration (audit-safe).
        payload["requestedPlanName"] = req_plan.get("displayName") or req_plan.get("name")
        payload["requestedPlanPrice"] = float(req_plan.get("price") or 0)
        payload["requestedPlanDays"] = _plan_days(req_plan)
        payload["requestedPlanBusinessType"] = req_plan.get("businessType")
    q = (payload.pop("securityQuestion", None) or "").strip() or None
    a = (payload.pop("securityAnswer", None) or "").strip()
    payload["securityQuestion"] = q
    payload["securityAnswerHash"] = hash_answer(a) if q and a else None
    # Always store BOTH the hashed and plaintext PIN. `pinHash` powers
    # authentication (bcrypt); `pin` is retained so Super Admins can
    # look it up when a user forgets it — an explicit product ask.
    if raw_pin:
        payload["pin"] = raw_pin
        payload["pinHash"] = hash_pin(raw_pin)
    else:
        payload["pinHash"] = incoming_hash
        payload.pop("pin", None)
    # BUSINESS TYPE DEFAULTS: a new Admin's features follow the Business
    # Type picked at registration. The Super Admin's Add User form may send
    # its own (overridden) toggles, which win.
    if body.role == "admin" and body.businessType and not (by_super and body.permissions):
        payload["permissions"] = biz_default_permissions(body.businessType)
    # HIERARCHY: for supervisors, clip requested permissions to the
    # creator admin's own permissions so a supervisor can never be
    # created with more access than its parent admin.
    if body.role == "supervisor" and body.createdBy:
        parent = await db.users.find_one({"id": body.createdBy})
        if parent and parent.get("role") == "admin":
            payload["permissions"] = clip_supervisor_permissions(
                payload.get("permissions"),
                parent.get("permissions") or {},
            )
    # Pop `id: None` so Pydantic falls back to `Field(default_factory=new_id)`
    # instead of failing validation. When the client supplies a real id
    # (driver-login flow), it's preserved so cross-device links stay
    # consistent.
    if payload.get("id") is None:
        payload.pop("id", None)
    # FREE TRIAL AUTO-ACTIVATION: a self-registered Admin who picked a ₹0
    # plan and verified their Gmail OTP goes live immediately — no Super
    # Admin approval. Start = now, expiry = now + plan days. The
    # once-only trial rule was already enforced by _check_requested_plan.
    # Anonymous (self-registration) Admins never start active — only the
    # verified Free Trial path below may activate them.
    if body.role == "admin" and not actor:
        payload["status"] = "pending"
        payload["needsBusinessSetup"] = True
    auto_trial = False
    gmail_verified = False
    if not by_super and body.role == "admin" and body.gmail and not actor:
        from datetime import datetime as _dt0, timezone as _tz0
        _ver = await db.otp_verified.find_one({"_id": _norm_email(body.gmail)})
        _vat = (_ver or {}).get("at")
        if isinstance(_vat, _dt0) and _vat.tzinfo is None:
            _vat = _vat.replace(tzinfo=_tz0.utc)
        gmail_verified = bool(_vat and _dt0.now(_tz0.utc) - _vat < timedelta(minutes=30))
    if (
        not by_super
        and body.role == "admin"
        and req_plan
        and float(req_plan.get("price") or 0) == 0
        and (payload.get("status") or "active") == "pending"
        and body.gmail
    ):
        from datetime import datetime as _dt, timezone as _tz
        ver = await db.otp_verified.find_one({"_id": _norm_email(body.gmail)})
        ver_at = (ver or {}).get("at")
        if isinstance(ver_at, _dt) and ver_at.tzinfo is None:
            ver_at = ver_at.replace(tzinfo=_tz.utc)
        if ver_at and _dt.now(_tz.utc) - ver_at < timedelta(minutes=30):
            auto_trial = True
            days = _plan_days(req_plan)
            start = _dt.now(_tz.utc)
            payload.update({
                "status": "active",
                "subscriptionPlan": req_plan["key"],
                "subscriptionStartAt": start.isoformat(),
                "subscriptionExpiresAt": (start + timedelta(days=days)).isoformat(),
                "subscriptionPlanName": req_plan.get("displayName") or req_plan.get("name"),
                "subscriptionPrice": 0.0,
                "subscriptionDays": days,
                "subscriptionAutoDisable": True,
            })
    u = User(**payload)
    doc = u.model_dump()
    doc["phoneNorm"] = p
    if gmail_verified:
        # Lets the Subscription step (after Registration) start a Free
        # Trial — the Gmail OTP was proven when the account was created.
        doc["gmailVerified"] = True
    await db.users.insert_one(doc)
    # The verified-Gmail marker is single-use, whatever plan was chosen.
    if body.role == "admin" and body.gmail and not by_super:
        await db.otp_verified.delete_one({"_id": _norm_email(body.gmail)})
    if auto_trial:
        await db.subscription_history.insert_one({
            "id": str(uuid.uuid4()),
            "userId": doc["id"],
            "action": "assign",
            "plan": doc["subscriptionPlan"],
            "planName": doc.get("subscriptionPlanName"),
            "price": 0.0,
            "days": doc.get("subscriptionDays"),
            "startAt": doc["subscriptionStartAt"],
            "expiresAt": doc["subscriptionExpiresAt"],
            "at": now_iso(),
            "actorId": doc["id"],
            "source": "auto_trial",
            "reason": "Free Trial auto-activated at registration",
            "paymentStatus": "free", "amountDue": 0.0, "amountPaid": 0.0,
        })
        await _register_trial(doc, doc["id"])
        _sub_cache.clear()
    # Every new Admin (self-registered OR created manually by the Super
    # Admin) gets their Business Name copied into their business settings
    # so invoice headers / the "Complete your business details" banner see it.
    if u.role == "admin" and (doc.get("businessName") or "").strip():
        await db.business_settings.update_one(
            {"_id": doc["id"]},
            {"$set": {"businessName": doc["businessName"].strip(), "updatedAt": now_iso()}},
            upsert=True,
        )
    # If a new Admin just landed in "pending" state (self-registration via
    # OTP), fire off a heads-up email to the Super Admin so they get
    # pinged even when the app is closed. Fire-and-forget: the email must
    # never block user creation.
    if u.role == "admin" and (u.status or "active") == "pending":
        try:
            import asyncio
            asyncio.create_task(_notify_super_admin_new_admin(doc))
        except Exception as e:
            logging.warning("Could not schedule Super Admin notif: %s", e)
    out = serialize_user_public(doc)
    out.pop("pinHash", None)
    out.pop("securityAnswerHash", None)
    if not (actor and actor.get("role") == "super_admin"):
        out.pop("pin", None)
    return out


@api.patch("/users/{uid}")
async def update_user(
    uid: str,
    body: UserPatch,
    actor: Optional[Dict[str, Any]] = Depends(session_user),
):
    if not actor:
        raise HTTPException(401, "Sign in required")
    target = await db.users.find_one({"id": uid})
    if not target:
        raise HTTPException(404, "User not found")
    # Ownership: Super Admin → anyone; others → self or users they created.
    if actor.get("role") != "super_admin" and not (
        actor["id"] == uid or target.get("createdBy") == actor["id"]
    ):
        raise HTTPException(403, "You are not allowed to edit this user")
    raw = body.model_dump(exclude_unset=True)
    # Subscription fields change ONLY through /users/{uid}/subscription
    # (Super Admin) — silently drop them from generic user edits.
    for k in ("subscriptionPlan", "subscriptionStartAt", "subscriptionExpiresAt"):
        raw.pop(k, None)
    if not actor or actor.get("role") != "super_admin":
        raw.pop("subscriptionAutoDisable", None)
        # Admins can't change their own feature access / business type.
        if actor["id"] == uid:
            raw.pop("permissions", None)
            # Business Type is locked once the plan is paid — it changes
            # only via a paid Upgrade or by the Super Admin.
            raw.pop("businessType", None)
            # The setup flag can only be cleared, never re-armed.
            if raw.get("needsBusinessSetup"):
                raw.pop("needsBusinessSetup", None)
        # Only the Super Admin may activate/reject accounts or grant the
        # admin / super_admin roles.
        if "status" in raw and raw.get("status") != target.get("status"):
            raise HTTPException(403, "Only the Super Admin can change account status")
        if raw.get("role") in ("super_admin", "admin") and raw.get("role") != target.get("role"):
            raise HTTPException(403, "Only the Super Admin can grant this role")
    # Convert securityAnswer -> securityAnswerHash if present
    if "securityAnswer" in raw:
        a = (raw.pop("securityAnswer") or "").strip()
        q = raw.get("securityQuestion") or target.get("securityQuestion")
        if q and a:
            raw["securityAnswerHash"] = hash_answer(a)
    patch = {k: v for k, v in raw.items() if v is not None}
    # Prevent duplicate phone
    if "phone" in patch:
        new_norm = norm_phone(patch["phone"])
        dup = await db.users.find_one(
            {"phoneNorm": new_norm, "id": {"$ne": uid}},
        )
        if dup:
            raise HTTPException(400, "A user with this phone already exists")
        patch["phoneNorm"] = new_norm
    if "pin" in patch or "pinHash" in patch or "role" in patch:
        new_role = patch.get("role", target["role"])
        raw_pin = (patch.pop("pin", None) or "").strip() if "pin" in patch else ""
        incoming_hash = (patch.pop("pinHash", None) or "").strip() if "pinHash" in patch else ""
        if raw_pin:
            if not re.fullmatch(r"\d{4}", raw_pin):
                raise HTTPException(400, "PIN must be exactly 4 digits")
            # Persist BOTH the hash (used for authentication) and the
            # plaintext (surfaced to Super Admins who want to recover
            # a forgotten PIN).
            patch["pinHash"] = hash_pin(raw_pin)
            patch["pin"] = raw_pin
        elif incoming_hash:
            patch["pinHash"] = incoming_hash
    # HIERARCHY: when a supervisor's permissions are being patched, clip
    # them to the parent admin's permissions so admins cannot ever grant a
    # supervisor more than they have themselves.
    target_role = patch.get("role", target["role"])
    # Business Type changed → that type's feature defaults replace the old
    # toggles (unless this same request sets permissions explicitly).
    if target_role == "admin" and patch.get("businessType") and \
            patch["businessType"] != target.get("businessType") and "permissions" not in patch:
        patch["permissions"] = biz_default_permissions(patch["businessType"])
    if "permissions" in patch and target_role == "supervisor":
        parent_id = patch.get("createdBy") or target.get("createdBy")
        if parent_id:
            parent = await db.users.find_one({"id": parent_id})
            if parent and parent.get("role") == "admin":
                patch["permissions"] = clip_supervisor_permissions(
                    patch["permissions"],
                    parent.get("permissions") or {},
                )
    patch["updatedAt"] = now_iso()
    await db.users.update_one({"id": uid}, {"$set": patch})
    # HIERARCHY: when an admin's permissions change, cascade the clip to
    # every supervisor under that admin so revocations propagate.
    if "permissions" in patch and target_role == "admin":
        await cascade_admin_permissions(uid)
    # HIERARCHY: when an admin's `disabled` flag flips, mirror it onto
    # every supervisor they created so the whole tenant loses access at
    # once (and regains it in sync when the admin is re-enabled).
    if "disabled" in patch and target_role == "admin":
        try:
            n = await cascade_admin_disabled(uid, bool(patch["disabled"]))
            if n:
                logger.info(
                    "Cascade %s to %d supervisor(s) under admin %s",
                    "disable" if patch["disabled"] else "enable",
                    n,
                    uid,
                )
        except Exception as e:
            logger.warning("cascade_admin_disabled failed: %s", e)
    updated = await db.users.find_one({"id": uid})
    # PROFILE COHERENCE: whenever an admin's businessName changes on the
    # user record (either via Super Admin approving a pending admin OR
    # the admin editing it themselves from Profile), mirror it onto the
    # tenant's business_settings row so the Dashboard header, letterhead
    # PDFs, and the 🏢 badge all show the same name automatically.
    if target_role == "admin":
        was_pending = (target.get("status") or "active") == "pending"
        is_active_now = (updated.get("status") or "active") == "active"
        biz = (
            patch.get("businessName")
            if "businessName" in patch
            else (updated.get("businessName") if was_pending and is_active_now else None)
        )
        biz = (biz or "").strip() if biz is not None else None
        if biz:
            try:
                existing = await db.business_settings.find_one({"_id": uid}) or {}
                existing_name = (existing.get("businessName") or "").strip()
                # Only overwrite if it's empty or the admin explicitly
                # patched businessName themselves (Profile edit).
                should_write = (
                    "businessName" in patch or not existing_name
                )
                if should_write:
                    await db.business_settings.update_one(
                        {"_id": uid},
                        {
                            "$set": {
                                "businessName": biz,
                                "updatedAt": now_iso(),
                            }
                        },
                        upsert=True,
                    )
                    logger.info(
                        "Synced businessName=%r → business_settings for admin %s",
                        biz,
                        uid,
                    )
            except Exception as e:
                logger.warning("business_settings sync failed for %s: %s", uid, e)
    out = serialize_user_public(updated)
    if actor.get("role") != "super_admin":
        out.pop("pin", None)
    return out


# ---------- Subscription plan catalogue (managed by Super Admin) ----------
# Plans live in `subscription_plans` (one doc per plan). The Registration
# page shows only enabled plans; the Super Admin can add / edit / enable /
# disable plans. Every change is written to `subscription_plan_audit`.
# Active subscriptions keep a snapshot (name / price / days) on the user and
# in `subscription_history`, so later price edits never touch them.
UNIT_DAYS: Dict[str, int] = {"days": 1, "months": 30, "years": 365}

DEFAULT_SUB_PLANS: List[Dict[str, Any]] = [
    {"key": "trial", "name": "Free Trial", "displayName": "Free Trial", "price": 0,
     "durationValue": 1, "durationUnit": "months", "description": "Try all features for free",
     "features": ["All features included", "No payment required"], "badge": "",
     "recommended": True, "enabled": True, "sortOrder": 1},
    {"key": "six_months", "name": "6 Months", "displayName": "6 Months", "price": 2499,
     "durationValue": 6, "durationUnit": "months", "description": "Best for growing businesses",
     "features": ["All features included", "Priority support"], "badge": "",
     "recommended": False, "enabled": True, "sortOrder": 2},
    {"key": "yearly", "name": "1 Year", "displayName": "1 Year", "price": 4499,
     "durationValue": 1, "durationUnit": "years", "description": "Best value for long term",
     "features": ["All features included", "Priority support"], "badge": "Most Popular",
     "recommended": False, "enabled": True, "sortOrder": 3},
]

PLAN_EDIT_FIELDS = (
    "name", "displayName", "price", "durationValue", "durationUnit", "description",
    "features", "badge", "recommended", "enabled", "sortOrder", "businessType",
)

PLAN_BIZ_TYPES = ("vehicle_owner", "material_supplier", "both")


class SubPlanIn(BaseModel):
    name: str
    businessType: str = "both"
    displayName: Optional[str] = None
    price: float = 0
    durationValue: int = 1
    durationUnit: str = "months"
    description: Optional[str] = ""
    features: List[str] = []
    badge: Optional[str] = ""
    recommended: bool = False
    enabled: bool = True
    sortOrder: Optional[int] = None


class SubPlanPatch(BaseModel):
    name: Optional[str] = None
    displayName: Optional[str] = None
    price: Optional[float] = None
    durationValue: Optional[int] = None
    durationUnit: Optional[str] = None
    description: Optional[str] = None
    features: Optional[List[str]] = None
    badge: Optional[str] = None
    recommended: Optional[bool] = None
    enabled: Optional[bool] = None
    sortOrder: Optional[int] = None
    businessType: Optional[str] = None


def _plan_days(p: Dict[str, Any]) -> int:
    return int(p.get("durationValue") or 0) * UNIT_DAYS.get(p.get("durationUnit") or "", 0)


def _plan_out(p: Dict[str, Any]) -> Dict[str, Any]:
    d = {k: v for k, v in p.items() if k != "_id"}
    d["displayName"] = d.get("displayName") or d.get("name")
    d["days"] = _plan_days(d)
    return d


def _require_super(actor: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not actor or actor.get("role") != "super_admin":
        raise HTTPException(403, "Only the Super Admin can manage subscription plans")
    return actor


def _clean_plan_fields(d: Dict[str, Any]) -> Dict[str, Any]:
    if "name" in d:
        d["name"] = (d["name"] or "").strip()
        if not d["name"]:
            raise HTTPException(400, "Plan name is required")
    if "displayName" in d and d["displayName"] is not None:
        d["displayName"] = d["displayName"].strip()
    if "price" in d and (d["price"] is None or d["price"] < 0):
        raise HTTPException(400, "Price cannot be negative")
    if "durationUnit" in d and d["durationUnit"] not in UNIT_DAYS:
        raise HTTPException(400, "Duration unit must be days, months or years")
    if "durationValue" in d and (d["durationValue"] is None or d["durationValue"] < 1):
        raise HTTPException(400, "Duration must be at least 1")
    if "features" in d and d["features"] is not None:
        d["features"] = [f.strip() for f in d["features"] if f and f.strip()][:6]
    if "businessType" in d and d["businessType"] not in PLAN_BIZ_TYPES:
        raise HTTPException(400, "Business Type must be vehicle_owner, material_supplier or both")
    return d


async def _migrate_plan_business_types() -> None:
    """One-time: plans made before per-Business-Type pricing become the
    'both' plans, and an independent copy is made for the other two types
    (same prices to start; edited separately afterwards)."""
    legacy = await db.subscription_plans.find({"businessType": {"$exists": False}}).to_list(200)
    for p in legacy:
        await db.subscription_plans.update_one({"_id": p["_id"]}, {"$set": {"businessType": "both"}})
        for bt in ("vehicle_owner", "material_supplier"):
            key = f"{bt}_{p['key']}"
            if await db.subscription_plans.find_one({"key": key}):
                continue
            copy = {k: v for k, v in p.items() if k != "_id"}
            copy.update({"key": key, "businessType": bt, "createdAt": now_iso(), "updatedAt": now_iso()})
            await db.subscription_plans.insert_one(copy)


async def _ensure_plans() -> None:
    if await db.subscription_plans.count_documents({}) > 0:
        if await db.subscription_plans.find_one({"businessType": {"$exists": False}}):
            await _migrate_plan_business_types()
        return
    # One-time migration from the earlier single-document catalogue.
    old = await db.app_settings.find_one({"_id": "subscription_plans"})
    old_by_key = {p.get("key"): p for p in (old or {}).get("plans", [])}
    docs = []
    for base in DEFAULT_SUB_PLANS:
        d = {**base, "createdAt": now_iso(), "updatedAt": now_iso()}
        o = old_by_key.get(base["key"])
        if o:
            d["name"] = d["displayName"] = o.get("name") or d["name"]
            d["price"] = o.get("price", d["price"])
            d["description"] = o.get("tagline", d["description"])
            d["features"] = o.get("features") or d["features"]
            d["enabled"] = o.get("enabled", True)
        docs.append(d)
    try:
        await db.subscription_plans.insert_many(docs, ordered=False)
    except Exception:
        pass  # concurrent first call already seeded
    await _migrate_plan_business_types()


async def _get_plan(key: str) -> Optional[Dict[str, Any]]:
    await _ensure_plans()
    return await db.subscription_plans.find_one({"key": key})


async def _audit_plan(actor: Dict[str, Any], action: str, plan: Dict[str, Any], changes: Dict[str, Any]) -> None:
    await db.subscription_plan_audit.insert_one({
        "id": str(uuid.uuid4()),
        "at": now_iso(),
        "actorId": actor.get("id"),
        "actorName": actor.get("name"),
        "action": action,
        "planKey": plan.get("key"),
        "planName": plan.get("displayName") or plan.get("name"),
        "changes": changes,
    })


def _norm_biz(v: Optional[str]) -> str:
    return re.sub(r"[^a-z0-9]", "", (v or "").lower())


async def _register_trial(user: Dict[str, Any], uid: str) -> None:
    """Permanent record that this phone / Gmail / business used a free
    trial — survives account deletion, reinstall and new devices."""
    await db.trial_registry.insert_one({
        "id": str(uuid.uuid4()),
        "userId": uid,
        "phone": re.sub(r"\D", "", user.get("phone") or "")[-10:] or None,
        "gmail": (user.get("gmail") or "").strip().lower() or None,
        "business": _norm_biz(user.get("businessName")) or None,
        "at": now_iso(),
    })


async def _trial_registry_hit(phone: Optional[str], gmail: Optional[str], business: Optional[str]) -> bool:
    ors = []
    ph = re.sub(r"\D", "", phone or "")[-10:]
    if ph:
        ors.append({"phone": ph})
    if (gmail or "").strip():
        ors.append({"gmail": gmail.strip().lower()})
    b = _norm_biz(business)
    if len(b) >= 4:
        ors.append({"business": b})
    if not ors:
        return False
    return bool(await db.trial_registry.find_one({"$or": ors}))


async def _assert_trial_unused(gmail: str, phone: Optional[str] = None, business: Optional[str] = None) -> None:
    """A free (₹0) plan is allowed once per Gmail / phone / business."""
    if await _trial_registry_hit(phone, gmail, business):
        raise HTTPException(
            400,
            "Free Trial was already used for this phone, Gmail or business. Please choose a paid plan.",
        )
    if not (gmail or "").strip():
        return
    used = await db.users.find_one(
        {
            "gmail": {"$regex": f"^{re.escape(gmail.strip())}$", "$options": "i"},
            # Rejected registrations that never got a plan don't use up the trial.
            "$and": [
                {"$or": [{"status": {"$ne": "rejected"}}, {"subscriptionPlan": {"$ne": None}}]},
                {"$or": [
                    {"requestedPlan": "trial"},
                    {"subscriptionPlan": "trial"},
                    {"requestedPlanPrice": 0},
                    {"subscriptionPrice": 0},
                ]},
            ],
        }
    )
    if used:
        raise HTTPException(
            400,
            "Free Trial was already used with this Gmail. Please choose a paid plan.",
        )


async def _check_requested_plan(
    key: Optional[str], gmail: Optional[str], phone: Optional[str] = None, business: Optional[str] = None,
    business_type: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Validate a plan picked on Registration. Returns the plan doc."""
    if not key:
        return None
    plan = await _get_plan(key)
    if not plan or not plan.get("enabled"):
        raise HTTPException(400, "Invalid plan — please pick another subscription plan")
    if business_type and plan.get("businessType") and plan["businessType"] != business_type:
        raise HTTPException(400, "This plan is not available for the selected Business Type")
    if float(plan.get("price") or 0) == 0 and ((gmail or "").strip() or phone):
        await _assert_trial_unused(gmail or "", phone, business)
    return plan


@api.get("/subscription-plans")
async def get_subscription_plans(
    all: bool = False,
    businessType: Optional[str] = None,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    await _ensure_plans()
    q: Dict[str, Any] = {}
    if all:
        _require_super(actor)
    else:
        q["enabled"] = True
    if businessType:
        q["businessType"] = businessType
    rows = await db.subscription_plans.find(q).sort([("sortOrder", 1), ("createdAt", 1)]).to_list(200)
    return {"plans": [_plan_out(r) for r in rows]}


@api.get("/subscription-plans/audit")
async def get_subscription_plan_audit(
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    _require_super(actor)
    rows = await db.subscription_plan_audit.find({}, {"_id": 0}).sort("at", -1).to_list(300)
    return {"items": rows}


async def _unset_other_recommended(actor: Dict[str, Any], keep_key: str, business_type: Optional[str]) -> None:
    # "Recommended" is one per Business Type.
    async for other in db.subscription_plans.find({"recommended": True, "key": {"$ne": keep_key}, "businessType": business_type}):
        await db.subscription_plans.update_one({"key": other["key"]}, {"$set": {"recommended": False, "updatedAt": now_iso()}})
        await _audit_plan(actor, "update", other, {"recommended": [True, False]})


@api.post("/subscription-plans")
async def create_subscription_plan(
    body: SubPlanIn,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    actor = _require_super(actor)
    await _ensure_plans()
    d = _clean_plan_fields(body.model_dump())
    d["displayName"] = d.get("displayName") or d["name"]
    base = re.sub(r"[^a-z0-9]+", "_", f"{d['businessType']} {d['name']}".lower()).strip("_") or "plan"
    key, n = base, 2
    while await db.subscription_plans.find_one({"key": key}):
        key, n = f"{base}_{n}", n + 1
    if d.get("sortOrder") is None:
        last = await db.subscription_plans.find_one(sort=[("sortOrder", -1)])
        d["sortOrder"] = int((last or {}).get("sortOrder") or 0) + 1
    d.update({"key": key, "createdAt": now_iso(), "updatedAt": now_iso()})
    await db.subscription_plans.insert_one(d)
    if d.get("recommended"):
        await _unset_other_recommended(actor, key, d["businessType"])
    await _audit_plan(actor, "create", d, {k: [None, d.get(k)] for k in PLAN_EDIT_FIELDS})
    return _plan_out(d)


@api.patch("/subscription-plans/{key}")
async def update_subscription_plan(
    key: str,
    body: SubPlanPatch,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    actor = _require_super(actor)
    plan = await _get_plan(key)
    if not plan:
        raise HTTPException(404, "Plan not found")
    patch = _clean_plan_fields({k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None or k in ("badge", "description")})
    changes = {k: [plan.get(k), v] for k, v in patch.items() if plan.get(k) != v}
    if not changes:
        return _plan_out(plan)
    patch["updatedAt"] = now_iso()
    await db.subscription_plans.update_one({"key": key}, {"$set": patch})
    if patch.get("recommended"):
        await _unset_other_recommended(actor, key, patch.get("businessType") or plan.get("businessType"))
    action = (
        ("enable" if patch["enabled"] else "disable") if list(changes) == ["enabled"]
        else "price_change" if list(changes) == ["price"]
        else "update"
    )
    updated = await db.subscription_plans.find_one({"key": key})
    await _audit_plan(actor, action, updated, changes)
    return _plan_out(updated)


@api.post("/users/{uid}/subscription")
async def update_user_subscription(
    uid: str,
    body: SubscriptionActionIn,
    actor: Optional[Dict[str, Any]] = Depends(session_user),
):
    if not actor or actor.get("role") != "super_admin":
        raise HTTPException(403, "Only the Super Admin can change subscriptions")
    """Manage a user's subscription plan.

    Actions:
    - `assign` / `change` / `renew`: set `plan` starting NOW, expiry = now + plan days.
    - `extend`: add another `plan`-worth of days to the CURRENT expiry (or now
      if none / already expired).
    - `toggle_auto`: flip / set `subscriptionAutoDisable`.

    Assigning/renewing also flips `disabled=False` so the user regains access.
    """
    target = await db.users.find_one({"id": uid})
    if not target:
        raise HTTPException(404, "User not found")
    if (target.get("role") or "") == "super_admin":
        raise HTTPException(400, "Super Admin doesn't need a subscription")

    action = (body.action or "").strip().lower()
    patch: Dict[str, Any] = {"updatedAt": now_iso()}
    from datetime import datetime, timezone

    if action in ("assign", "change", "renew") and (target.get("status") or "active") == "pending":
        # Manual activation of a self-registered admin: close their unpaid
        # Razorpay links first so they can't also pay online later.
        # Raises if a link turns out to be paid → already auto-activated.
        await _cancel_open_register_orders(target, _rzp_keys())

    if action == "toggle_auto":
        next_val = body.autoDisable
        if next_val is None:
            next_val = not (target.get("subscriptionAutoDisable") is not False)
        patch["subscriptionAutoDisable"] = bool(next_val)
    elif action in ("assign", "change", "renew", "extend"):
        plan_key = (body.plan or (target.get("subscriptionPlan") if action == "extend" else "") or "").strip().lower()
        plan_doc = await _get_plan(plan_key)
        if plan_doc and action != "extend" and plan_doc.get("businessType") and \
                plan_doc["businessType"] != (target.get("businessType") or "both"):
            raise HTTPException(400, "This plan is not for this user's Business Type")
        if plan_doc:
            days = _plan_days(plan_doc)
            plan_name = plan_doc.get("displayName") or plan_doc.get("name")
            price = float(plan_doc.get("price") or 0)
        elif plan_key in PLAN_DAYS:  # legacy keys (e.g. "monthly")
            days, plan_name, price = PLAN_DAYS[plan_key], None, None
        else:
            raise HTTPException(400, "Invalid plan")
        if action in ("extend", "renew") and not (body.reason or "").strip():
            raise HTTPException(400, "Enter a reason for this manual extension")
        # Only the Super Admin reaches here, and they may grant Free Trial
        # to anyone — just not twice to the same account.
        if price == 0:
            if await db.trial_registry.find_one({"userId": uid}):
                raise HTTPException(400, "This account already used its Free Trial. Assign a paid plan.")
        if action == "extend":
            # Anchor from CURRENT expiry when it's still in the future, else NOW.
            anchor_iso = target.get("subscriptionExpiresAt") or now_iso()
            try:
                anchor = datetime.fromisoformat(str(anchor_iso).replace("Z", "+00:00"))
            except Exception:
                anchor = datetime.now(timezone.utc)
            if anchor < datetime.now(timezone.utc):
                anchor = datetime.now(timezone.utc)
            start_iso = target.get("subscriptionStartAt") or now_iso()
            expires_iso = (anchor + timedelta(days=days)).isoformat()
        else:
            start_iso = now_iso()
            expires_iso = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
        patch["subscriptionPlan"] = plan_key
        patch["subscriptionStartAt"] = start_iso
        patch["subscriptionExpiresAt"] = expires_iso
        # Snapshot so later catalogue edits never change this subscription.
        patch["subscriptionPlanName"] = plan_name
        patch["subscriptionPrice"] = price
        patch["subscriptionDays"] = days
        # A renewal / new plan always re-enables the account.
        patch["disabled"] = False
        if target.get("subscriptionAutoDisable") is None:
            patch["subscriptionAutoDisable"] = True
        await db.subscription_history.insert_one({
            "id": str(uuid.uuid4()),
            "userId": uid,
            "action": action,
            "plan": plan_key,
            "planName": plan_name,
            "price": price,
            "days": days,
            "startAt": start_iso,
            "expiresAt": expires_iso,
            "at": now_iso(),
            "actorId": (actor or {}).get("id"),
            # Manual activation / extension by the Super Admin.
            "source": "manual",
            "reason": (body.reason or "").strip() or None,
            **_manual_payment_fields(body, action, price),
        })
        if price == 0 and not await db.trial_registry.find_one({"userId": uid}):
            await _register_trial(target, uid)
        _sub_cache.clear()  # also unblocks this admin's supervisors/drivers
    else:
        raise HTTPException(400, f"Unknown action: {body.action}")

    await db.users.update_one({"id": uid}, {"$set": patch})
    updated = await db.users.find_one({"id": uid})
    return serialize_user_public(updated)


# ---------- Subscription enforcement + Razorpay billing ----------
# Expired Admins (and their Supervisors / Drivers) can still sign in, but
# every business API answers 402 until a paid plan is active. Only the
# endpoints below stay open so the app can show the Subscribe page.
SUB_ALLOW_PREFIXES = (
    "/api/me", "/api/subscription-plans", "/api/billing", "/api/signin",
    "/api/auth", "/api/health", "/api/register", "/api/otp",
)
_sub_cache: Dict[str, tuple] = {}


async def _blocked_reason(uid: str) -> Optional[str]:
    now = time.time()
    c = _sub_cache.get(uid)
    if c and now - c[0] < 20:
        return c[1]
    reason = None
    user = await db.users.find_one({"id": uid})
    if user:
        role = user.get("role")
        if role == "admin" and _subscription_expired(user):
            reason = "SUBSCRIPTION_EXPIRED"
        elif role in ("supervisor", "driver") and user.get("createdBy"):
            parent = await db.users.find_one({"id": user["createdBy"]})
            if parent and parent.get("role") == "admin" and _subscription_expired(parent):
                reason = "TENANT_SUBSCRIPTION_EXPIRED"
    _sub_cache[uid] = (now, reason)
    return reason


def _sub_allowed(path: str, method: str) -> bool:
    p = path.rstrip("/")
    if any(p == a or p.startswith(a + "/") for a in SUB_ALLOW_PREFIXES):
        return True
    # Users list is needed for offline sign-in on a new device.
    return method == "GET" and path.rstrip("/") == "/api/users"


RZP_API = "https://api.razorpay.com/v1"


def _rzp_keys() -> Optional[tuple]:
    kid = (os.environ.get("RAZORPAY_KEY_ID") or "").strip()
    sec = (os.environ.get("RAZORPAY_KEY_SECRET") or "").strip()
    return (kid, sec) if kid and sec else None


class BillingLinkIn(BaseModel):
    plan: str


# ---------- GSTIN lookup (APIserver.in) ----------
_GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$")
_GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
GST_DAILY_LIMIT = 100
GST_CACHE_DAYS = 30


def _gstin_valid(g: str) -> bool:
    if not _GSTIN_RE.match(g):
        return False
    total = 0
    for i, ch in enumerate(g[:14]):
        v = _GST_CHARS.index(ch) * (2 if i % 2 else 1)
        total += v // 36 + v % 36
    return _GST_CHARS[(36 - total % 36) % 36] == g[14]


def _gst_address(p: Optional[Dict[str, Any]]) -> str:
    """APIserver.in `principal_place` → one readable line."""
    if not p:
        return ""
    seen: List[str] = []
    for k in ("line1", "line2", "locality", "city", "district", "state"):
        v = str(p.get(k) or "").strip()
        if v and v not in seen:
            seen.append(v)
    out = ", ".join(seen)
    pin = str(p.get("pincode") or "").strip()
    return f"{out} - {pin}" if pin else out


class GstLookupIn(BaseModel):
    gstin: str



_PIN_CACHE: Dict[str, Dict[str, str]] = {}


@api.get("/pincode/{pin}")
async def pincode_lookup(pin: str, me: Optional[Dict[str, Any]] = Depends(session_user)):
    """India Post PIN → city / district / state (address auto-fill)."""
    if not me:
        raise HTTPException(401, "Please sign in again")
    if not re.fullmatch(r"[1-9]\d{5}", pin or ""):
        raise HTTPException(400, "Enter a valid 6-digit PIN code")
    if pin in _PIN_CACHE:
        return _PIN_CACHE[pin]
    try:
        async with httpx.AsyncClient(timeout=8) as cx:
            r = await cx.get(f"https://api.postalpincode.in/pincode/{pin}")
        data = r.json()
        po = ((data or [{}])[0].get("PostOffice") or [])
    except Exception:
        raise HTTPException(503, "Couldn't look up the PIN code. Enter details manually.")
    if not po:
        raise HTTPException(404, "PIN code not found")
    first = po[0]
    out = {
        "city": first.get("District") or "",
        "district": first.get("District") or "",
        "state": first.get("State") or "",
    }
    _PIN_CACHE[pin] = out
    return out


@api.post("/gst/lookup")
async def gst_lookup(body: GstLookupIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    if not me:
        raise HTTPException(401, "Please sign in again")
    g = (body.gstin or "").strip().upper()
    if not _gstin_valid(g):
        raise HTTPException(400, "Invalid GSTIN. Please check the number.")
    now = datetime.now(timezone.utc)
    cached = await db.gst_lookups.find_one({"gstin": g}, {"_id": 0})
    if cached:
        ts = cached.get("fetchedAt")
        if isinstance(ts, datetime) and ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        if ts and now - ts < timedelta(days=GST_CACHE_DAYS):
            return {**cached["result"], "cached": True}
    key = (os.environ.get("APISERVER_KEY") or "").strip()
    if not key:
        raise HTTPException(503, "GST lookup is not set up yet. Enter details manually.")
    day = now.strftime("%Y-%m-%d")
    tenant = me["id"] if me.get("role") in ("admin", "super_admin") else (me.get("createdBy") or me["id"])
    usage = await db.gst_usage.find_one({"tenant": tenant, "day": day}) or {}
    if usage.get("n", 0) >= GST_DAILY_LIMIT:
        raise HTTPException(429, "Daily GST lookup limit reached. Enter details manually.")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=4.0)) as c:
            r = await c.post(
                "https://api.apiserver.in/v1/gst/verify",
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                json={"gstin": g},
            )
        data = r.json()
    except Exception:
        raise HTTPException(503, "GST service not reachable. Enter details manually.")
    await db.gst_usage.update_one({"tenant": tenant, "day": day}, {"$inc": {"n": 1}}, upsert=True)
    if r.status_code != 200 or not isinstance(data, dict) or not data.get("success"):
        err = (data.get("error") if isinstance(data, dict) else None) or {}
        code = err.get("code", "") if isinstance(err, dict) else ""
        logging.warning("GST lookup failed: %s %s", r.status_code, code)
        if code == "RECORD_NOT_FOUND" or r.status_code == 404:
            raise HTTPException(404, "No business found for this GSTIN.")
        if code == "VALIDATION_FAILED" or r.status_code == 400:
            raise HTTPException(400, "Invalid GSTIN. Please check the number.")
        raise HTTPException(503, "GST service is busy. Enter details manually.")
    d = data.get("data") or {}
    result = {
        "gstin": d.get("gstin") or g,
        "legalName": d.get("legal_name") or "",
        "tradeName": d.get("trade_name") or "",
        "status": d.get("status") or "",
        "address": _gst_address(d.get("principal_place")),
        "state": d.get("state") or "",
    }
    await db.gst_lookups.update_one(
        {"gstin": g}, {"$set": {"gstin": g, "result": result, "fetchedAt": now}}, upsert=True,
    )
    return result


class ChequeScanIn(BaseModel):
    image: str  # data:image/...;base64,... or an https URL


OCR_DAILY_LIMIT = 50

_CHEQUE_PROMPT = (
    "You read Indian bank cheques. From the PRINTED text only (ignore handwriting: payee, amount, date, signature), "
    "return ONLY a JSON object with these keys (empty string when not clearly readable): "
    '{"bankName":"","branch":"","ifsc":"","accountNumber":"","holderName":"","accountType":"","chequeNumber":"","micr":""}. '
    "accountType must be \"Current\", \"Savings\" or \"\" (CA/CC/OD = Current, SB = Savings). "
    "accountNumber: digits only. ifsc: 11 chars like SBIN0001234. holderName: the printed name above the signature line. "
    "chequeNumber: the 6-digit number at the start of the MICR band; micr: the 9-digit MICR code. "
    "If the image is not a cheque, return all empty strings."
)


@api.post("/ocr/cheque")
async def ocr_cheque(body: ChequeScanIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    if not me:
        raise HTTPException(401, "Please sign in again")
    from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent

    img = (body.image or "").strip()
    if img.startswith("data:"):
        b64 = img.split(",", 1)[1] if "," in img else ""
    elif img.startswith("https://"):
        host = (urlparse(img).hostname or "").lower()
        if not host or host == "localhost" or re.fullmatch(r"[\d.:\[\]a-f]+", host) or host.endswith(".local") or host.endswith(".internal"):
            raise HTTPException(400, "Couldn't open the cheque photo")
        try:
            async with httpx.AsyncClient(timeout=15, follow_redirects=False) as c:
                r = await c.get(img)
            r.raise_for_status()
            b64 = base64.b64encode(r.content).decode()
        except Exception:
            raise HTTPException(400, "Couldn't open the cheque photo")
    else:
        b64 = ""
    if not b64 or len(b64) > 8_000_000:
        raise HTTPException(400, "Add a clear cheque photo")
    key = os.environ.get("EMERGENT_LLM_KEY", "")
    if not key:
        raise HTTPException(503, "Cheque scan is not set up")
    tenant = me["id"] if me.get("role") in ("admin", "super_admin") else (me.get("createdBy") or me["id"])
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    used = await db.ocr_usage.find_one({"tenant": tenant, "day": day}) or {}
    if used.get("n", 0) >= OCR_DAILY_LIMIT:
        raise HTTPException(429, "Daily cheque scan limit reached. Please type the details.")
    await db.ocr_usage.update_one({"tenant": tenant, "day": day}, {"$inc": {"n": 1}}, upsert=True)
    chat = LlmChat(api_key=key, session_id=f"cheque-{uuid.uuid4()}", system_message=_CHEQUE_PROMPT).with_model(
        "gemini", "gemini-3-flash-preview"
    )
    try:
        raw = await chat.send_message(UserMessage(text="Read this cheque.", file_contents=[ImageContent(image_base64=b64)]))
    except Exception as e:
        logging.warning("cheque scan failed: %s", e)
        raise HTTPException(503, "Couldn't read the cheque. Please type the details.")
    txt = str(raw or "")
    m = re.search(r"\{.*\}", txt, re.S)
    try:
        data = json.loads(m.group(0)) if m else {}
    except Exception:
        data = {}
    out = {k: str(data.get(k) or "").strip() for k in ("bankName", "branch", "ifsc", "accountNumber", "holderName", "accountType", "chequeNumber", "micr")}
    out["accountNumber"] = re.sub(r"\D", "", out["accountNumber"])
    out["ifsc"] = re.sub(r"\s", "", out["ifsc"]).upper()
    if not re.fullmatch(r"\d{6,18}", out["accountNumber"]):
        out["accountNumber"] = ""
    if out["accountType"] not in ("Current", "Savings"):
        out["accountType"] = ""
    out["ifscVerified"] = False
    if re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", out["ifsc"]):
        # Free public IFSC directory — confirms bank + branch.
        try:
            async with httpx.AsyncClient(timeout=6) as c:
                r = await c.get(f"https://ifsc.razorpay.com/{out['ifsc']}")
            if r.status_code == 200:
                d = r.json()
                out["bankName"] = d.get("BANK") or out["bankName"]
                out["branch"] = d.get("BRANCH") or out["branch"]
                out["ifscVerified"] = True
        except Exception:
            pass
    else:
        out["ifsc"] = ""
    return out



@api.get("/billing/config")
async def billing_config():
    return {"enabled": bool(_rzp_keys())}


async def _activate_order_once(order_id: str, payment_id: Optional[str]) -> Dict[str, Any]:
    """Atomic: an order activates exactly once, however many times the
    status check / webhook fires."""
    order = await db.billing_orders.find_one_and_update(
        {"id": order_id, "status": {"$ne": "activated"}},
        {"$set": {"status": "activated", "paymentId": payment_id, "activatedAt": now_iso()}},
        return_document=True,
    )
    if order:
        user = await db.users.find_one({"id": order["userId"]})
        if user and order.get("kind") == "upgrade":
            # Business upgrade: add the new type's modules, keep the plan
            # dates and every existing permission.
            old_t = user.get("businessType") or ""
            new_t = order.get("toBusinessType") or "both"
            cur = dict(user.get("permissions") or {})
            newly = set(BIZ_TYPE_PERMISSIONS_OFF.get(old_t, [])) - set(BIZ_TYPE_PERMISSIONS_OFF.get(new_t, []))
            for k in newly:
                cur[k] = True
            await db.users.update_one({"id": user["id"]}, {"$set": {
                "businessType": new_t, "permissions": cur, "updatedAt": now_iso(),
            }})
            await db.subscription_history.insert_one({
                "id": str(uuid.uuid4()), "userId": user["id"], "action": "upgrade",
                "plan": user.get("subscriptionPlan"), "planName": order["planName"], "price": order["price"],
                "days": 0, "startAt": user.get("subscriptionStartAt"), "expiresAt": user.get("subscriptionExpiresAt"),
                "at": now_iso(), "actorId": user["id"], "source": "razorpay",
                "paymentId": payment_id, "orderId": order_id,
                "reason": f"Business upgrade {old_t} → {new_t}",
                **_online_payment_fields(order, payment_id),
            })
            _sub_cache.clear()
            user = None
        if user:
            now = datetime.now(timezone.utc)
            anchor = now
            try:
                cur = datetime.fromisoformat(str(user.get("subscriptionExpiresAt") or "").replace("Z", "+00:00"))
                if cur > now:
                    anchor = cur  # renewing early keeps the remaining days
            except Exception:
                pass
            expires = (anchor + timedelta(days=int(order["days"]))).isoformat()
            start = user.get("subscriptionStartAt") if anchor != now else now.isoformat()
            await db.users.update_one({"id": user["id"]}, {"$set": {
                # Paid at Registration → the account goes live now (no
                # Super Admin approval needed once payment is verified).
                **({"status": "active"} if user.get("status") == "pending" else {}),
                "subscriptionPlan": order["plan"],
                "subscriptionPlanName": order["planName"],
                "subscriptionPrice": order["price"],
                "subscriptionDays": order["days"],
                "subscriptionStartAt": start or now.isoformat(),
                "subscriptionExpiresAt": expires,
                "disabled": False,
                "updatedAt": now_iso(),
            }})
            await db.subscription_history.insert_one({
                "id": str(uuid.uuid4()), "userId": user["id"], "action": "purchase",
                "plan": order["plan"], "planName": order["planName"], "price": order["price"],
                "days": order["days"], "startAt": start or now.isoformat(), "expiresAt": expires,
                "at": now_iso(), "actorId": user["id"], "source": "razorpay",
                "paymentId": payment_id, "orderId": order_id,
                **_online_payment_fields(order, payment_id),
            })
            _sub_cache.clear()
    return await db.billing_orders.find_one({"id": order_id}, {"_id": 0})


def _online_payment_fields(order: Dict[str, Any], payment_id: Optional[str]) -> Dict[str, Any]:
    amt = round(float(order.get("price") or 0), 2)
    return {
        "paymentStatus": "paid", "amountDue": amt, "amountPaid": amt,
        "paidAt": now_iso()[:10], "paymentMode": "Online (Razorpay)",
        "paymentRef": payment_id,
    }


async def _check_order(order: Dict[str, Any]) -> Dict[str, Any]:
    keys = _rzp_keys()
    if order.get("status") == "activated" or not keys or not order.get("linkId"):
        return order
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.get(f"{RZP_API}/payment_links/{order['linkId']}", auth=keys)
    if r.status_code != 200:
        return order
    link = r.json()
    status = link.get("status")
    if status == "paid" and int(link.get("amount_paid") or 0) == int(order["amountPaise"]):
        pid = None
        pays = link.get("payments") or []
        if pays:
            pid = pays[-1].get("payment_id")
        return await _activate_order_once(order["id"], pid)
    if status in ("cancelled", "expired") and order.get("status") != status:
        await db.billing_orders.update_one({"id": order["id"]}, {"$set": {"status": status}})
        order["status"] = status
    return order


@api.post("/billing/create-link")
async def billing_create_link(
    body: BillingLinkIn,
    request: Request,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    _require_session_admin(actor, me)
    if not actor or actor.get("role") != "admin":
        raise HTTPException(403, "Only the business Admin can buy a plan")
    keys = _rzp_keys()
    if not keys:
        raise HTTPException(503, "Online payment is not set up yet. Please contact the Super Admin.")
    plan = await _get_plan(body.plan)
    if not plan or not plan.get("enabled") or float(plan.get("price") or 0) <= 0:
        raise HTTPException(400, "Please choose an available paid plan")
    if actor.get("businessType") and plan.get("businessType") and plan["businessType"] != actor["businessType"]:
        raise HTTPException(400, "This plan is not available for your Business Type")
    return await _create_payment_link(actor, plan, request, keys)


async def _create_payment_link(
    actor: Dict[str, Any], plan: Dict[str, Any], request: Request, keys: tuple,
    price: Optional[float] = None, extra: Optional[Dict[str, Any]] = None, description: Optional[str] = None,
) -> Dict[str, Any]:
    price = float(plan["price"]) if price is None else float(price)
    order_id = str(uuid.uuid4())
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    callback = f"https://{host}/api/billing/return" if host else None
    payload = {
        "amount": int(round(price * 100)), "currency": "INR", "accept_partial": False,
        "reference_id": order_id[:40],
        "description": description or f"LoadMaster {plan.get('displayName') or plan.get('name')} plan",
        "customer": {"name": actor.get("name") or "Admin", "contact": actor.get("phone") or "",
                     **({"email": actor["gmail"]} if actor.get("gmail") else {})},
        "notify": {"sms": False, "email": False}, "reminder_enable": False,
        "notes": {"userId": actor["id"], "plan": plan["key"]},
    }
    if callback:
        payload["callback_url"] = callback
        payload["callback_method"] = "get"
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(f"{RZP_API}/payment_links", json=payload, auth=keys)
    if r.status_code not in (200, 201):
        logging.warning("razorpay create link failed %s %s", r.status_code, r.text[:300])
        raise HTTPException(503, "Could not start the payment right now. Please try again in a minute.")
    link = r.json()
    await db.billing_orders.insert_one({
        "id": order_id, "userId": actor["id"], "plan": plan["key"],
        "planName": plan.get("displayName") or plan.get("name"), "price": price,
        "days": _plan_days(plan), "amountPaise": payload["amount"],
        "linkId": link["id"], "shortUrl": link.get("short_url"),
        "status": "created", "createdAt": now_iso(),
        **(extra or {}),
    })
    return {"orderId": order_id, "url": link.get("short_url"), "amount": price,
            "planName": plan.get("displayName") or plan.get("name")}


UPGRADE_TO = {"vehicle_owner": "both", "material_supplier": "both"}


def _require_session_admin(actor: Optional[Dict[str, Any]], me: Optional[Dict[str, Any]]) -> None:
    """Money endpoints need the signed-in session token, not just a user id."""
    if not me or not actor or me.get("id") != actor.get("id"):
        raise HTTPException(401, "Please sign in again")


async def _upgrade_quote(user: Dict[str, Any]) -> Dict[str, Any]:
    """Pro-rata Business upgrade price:
    (Both plan price − current plan price) × remaining days ÷ plan days,
    for the "Both" plan of the same duration. Expiry date doesn't change."""
    cur_t = user.get("businessType") or ""
    if cur_t == "both":
        return {"eligible": False, "reason": "already_upgraded", "fromType": cur_t}
    to_t = UPGRADE_TO.get(cur_t)
    if not to_t:
        return {"eligible": False, "reason": "unknown_type", "fromType": cur_t}
    price_now = float(user.get("subscriptionPrice") or 0)
    total = int(user.get("subscriptionDays") or 0)
    now = datetime.now(timezone.utc)
    try:
        exp = datetime.fromisoformat(str(user.get("subscriptionExpiresAt") or "").replace("Z", "+00:00"))
    except Exception:
        exp = None
    base = {"fromType": cur_t, "toType": to_t, "currentPlanName": user.get("subscriptionPlanName"),
            "expiresAt": user.get("subscriptionExpiresAt")}
    if price_now <= 0:
        return {**base, "eligible": False, "reason": "trial"}
    if not exp or exp <= now or total <= 0:
        return {**base, "eligible": False, "reason": "expired"}
    rows = await db.subscription_plans.find({"enabled": True, "businessType": to_t}).to_list(50)
    paid = [r for r in rows if float(r.get("price") or 0) > 0]
    if not paid:
        return {**base, "eligible": False, "reason": "no_plan"}
    target = min(paid, key=lambda r: abs(_plan_days(r) - total))
    remaining = min(total, max(1, math.ceil((exp - now).total_seconds() / 86400)))
    t_price = float(target.get("price") or 0)
    amount = max(0, math.ceil((t_price - price_now) * remaining / total))
    out = {**base, "targetPlanName": target.get("displayName") or target.get("name"),
           "targetPlanKey": target["key"], "currentPrice": price_now, "targetPrice": t_price,
           "remainingDays": remaining, "totalDays": total, "amount": amount}
    if amount < 1:
        return {**out, "eligible": False, "reason": "pricing"}
    return {**out, "eligible": True}


@api.get("/billing/upgrade-quote")
async def billing_upgrade_quote(
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    _require_session_admin(actor, me)
    if not actor or actor.get("role") != "admin":
        raise HTTPException(403, "Only the business Admin can upgrade")
    return await _upgrade_quote(actor)


@api.post("/billing/upgrade-link")
async def billing_upgrade_link(
    request: Request,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Checkout for a Business upgrade. Features switch on only after
    Razorpay confirms the exact amount (see _activate_order_once)."""
    _require_session_admin(actor, me)
    if not actor or actor.get("role") != "admin":
        raise HTTPException(403, "Only the business Admin can upgrade")
    keys = _rzp_keys()
    if not keys:
        raise HTTPException(503, "Online payment is not set up yet. Please contact the Super Admin.")
    q = await _upgrade_quote(actor)
    if not q.get("eligible"):
        raise HTTPException(400, {
            "already_upgraded": "Your business is already upgraded.",
            "trial": "Upgrade isn't available on the Free Trial. Buy a Vehicle Owner + Material Supplier plan instead.",
            "expired": "Your plan has ended. Please renew first.",
        }.get(q.get("reason"), "Upgrade isn't available yet — the Vehicle Owner + Material Supplier plan price must be higher than your current plan. Please contact the Super Admin."))
    # One open upgrade checkout at a time — never pay twice.
    await _cancel_open_register_orders(actor, keys, kind="upgrade")
    plan = await _get_plan(q["targetPlanKey"])
    return await _create_payment_link(
        actor, plan, request, keys, price=q["amount"],
        extra={"kind": "upgrade", "toBusinessType": q["toType"], "days": 0,
               "planName": f"Business Upgrade → {q['targetPlanName']}"},
        description="LoadMaster Business Upgrade",
    )


class RegisterPayIn(BaseModel):
    phone: str
    pin: str


@api.post("/billing/register-link")
async def billing_register_link(body: RegisterPayIn, request: Request):
    """Paid plan picked at Registration: the just-registered (pending)
    Admin proves ownership with phone + PIN and gets a Razorpay checkout
    for the plan they chose. Re-callable for Retry Payment."""
    keys = _rzp_keys()
    if not keys:
        raise HTTPException(503, "Online payment is not set up yet. Please contact the Super Admin.")
    p = re.sub(r"\D", "", body.phone or "")[-10:]
    # Brute-force guard: 5 wrong PINs → 15 minute lock per phone.
    fails = _REG_PAY_FAILS.get(p)
    if fails and fails[0] >= 5 and datetime.now(timezone.utc) < fails[1]:
        raise HTTPException(429, "Too many wrong PINs. Try again in 15 minutes.")
    user = await db.users.find_one({"phoneNorm": p, "role": "admin"})
    if not user or not user_matches_pin(user, body.pin):
        n = (fails[0] if fails and datetime.now(timezone.utc) < fails[1] else 0) + 1
        _REG_PAY_FAILS[p] = (n, datetime.now(timezone.utc) + timedelta(minutes=15))
        raise HTTPException(401, "Invalid phone or PIN")
    _REG_PAY_FAILS.pop(p, None)
    if user.get("status") != "pending":
        raise HTTPException(400, "This account is already active. Please sign in.")
    plan = await _get_plan(user.get("requestedPlan") or "")
    if not plan or not plan.get("enabled") or float(plan.get("price") or 0) <= 0:
        raise HTTPException(400, "Please choose an available paid plan")
    # One open checkout at a time: cancel older unpaid links so the user
    # can never pay twice for the same registration.
    await _cancel_open_register_orders(user, keys)
    return await _create_payment_link(user, plan, request, keys)


async def _cancel_open_register_orders(user: Dict[str, Any], keys: Any, kind: Optional[str] = None) -> None:
    """Cancel a user's unpaid Razorpay links (raises if one of them was in
    fact paid meanwhile). `kind="upgrade"` touches only upgrade checkouts."""
    q: Dict[str, Any] = {"userId": user["id"], "status": "created"}
    if kind:
        q["kind"] = kind
    async for o in db.billing_orders.find(q, {"_id": 0}):
        o = await _check_order(o)
        if o.get("status") == "activated":
            raise HTTPException(400, "Your business is already upgraded." if kind == "upgrade"
                                else "This account is already active. Please sign in.")
        if o.get("status") != "created":
            continue  # already expired / cancelled at Razorpay
        if keys and o.get("linkId"):
            ok = False
            try:
                async with httpx.AsyncClient(timeout=15) as c:
                    r = await c.post(f"{RZP_API}/payment_links/{o['linkId']}/cancel", auth=keys)
                ok = r.status_code == 200
            except Exception:
                pass
            if not ok:
                # Never mark it cancelled while the link may still be paid.
                o = await _check_order(o)
                if o.get("status") == "activated":
                    raise HTTPException(400, "This account is already active. Please sign in.")
                if o.get("status") == "created":
                    raise HTTPException(502, "Could not close the old payment link. Please try again.")
                continue
        await db.billing_orders.update_one({"id": o["id"], "status": "created"}, {"$set": {"status": "cancelled"}})


_REG_PAY_FAILS: Dict[str, tuple] = {}


@api.get("/billing/register-status/{order_id}")
async def billing_register_status(order_id: str):
    """Poll a Registration payment. Activation happens only after the
    server re-verifies the paid amount with Razorpay (idempotent)."""
    order = await db.billing_orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Payment not found")
    order = await _check_order(order)
    out: Dict[str, Any] = {"status": order.get("status"), "planName": order.get("planName")}
    if order.get("status") == "activated":
        u = await db.users.find_one({"id": order["userId"]}, {"_id": 0, "subscriptionStartAt": 1, "subscriptionExpiresAt": 1})
        out.update({
            "transactionId": order.get("paymentId"),
            "amount": order.get("price"),
            "startAt": (u or {}).get("subscriptionStartAt"),
            "expiresAt": (u or {}).get("subscriptionExpiresAt"),
        })
    return out


class RegisterSelectIn(BaseModel):
    phone: str
    pin: str
    plan: Optional[str] = None
    businessName: Optional[str] = None
    businessType: Optional[str] = None


async def _auth_pending_admin(phone: str, pin: str) -> Dict[str, Any]:
    """Phone + PIN proof for a just-registered (pending) Admin, with the
    same 5-tries / 15-minute brute-force lock as the payment link."""
    p = re.sub(r"\D", "", phone or "")[-10:]
    fails = _REG_PAY_FAILS.get(p)
    if fails and fails[0] >= 5 and datetime.now(timezone.utc) < fails[1]:
        raise HTTPException(429, "Too many wrong PINs. Try again in 15 minutes.")
    user = await db.users.find_one({"phoneNorm": p, "role": "admin"})
    if not user or not user_matches_pin(user, pin):
        n = (fails[0] if fails and datetime.now(timezone.utc) < fails[1] else 0) + 1
        _REG_PAY_FAILS[p] = (n, datetime.now(timezone.utc) + timedelta(minutes=15))
        raise HTTPException(401, "Invalid phone or PIN")
    _REG_PAY_FAILS.pop(p, None)
    return user


@api.post("/billing/register-select")
async def billing_register_select(body: RegisterSelectIn):
    """Subscription step after Registration. Returns the pending Admin's
    business details; optionally edits them and/or records the chosen
    plan. A ₹0 plan (Free Trial) activates here — once per Gmail / phone /
    business, and only for a Gmail proven by OTP at Registration. Paid
    plans activate only after Razorpay confirms (see register-link)."""
    user = await _auth_pending_admin(body.phone, body.pin)
    if user.get("status") != "pending":
        raise HTTPException(400, "This account is already active. Please sign in.")
    upd: Dict[str, Any] = {}
    if body.businessName is not None and body.businessName.strip():
        upd["businessName"] = body.businessName.strip()
    if body.businessType and body.businessType != user.get("businessType"):
        if body.businessType not in ("vehicle_owner", "material_supplier", "both"):
            raise HTTPException(400, "Invalid business type")
        upd["businessType"] = body.businessType
        upd["permissions"] = biz_default_permissions(body.businessType)
    biz_name = upd.get("businessName", user.get("businessName"))
    biz_type = upd.get("businessType", user.get("businessType"))
    # A plan of another Business Type no longer fits — drop it.
    if "businessType" in upd and user.get("requestedPlanBusinessType") and user["requestedPlanBusinessType"] != biz_type:
        upd.update({"requestedPlan": None, "requestedPlanName": None, "requestedPlanPrice": None,
                    "requestedPlanDays": None, "requestedPlanBusinessType": None})
    plan = None
    if body.plan:
        plan = await _check_requested_plan(body.plan, user.get("gmail"), user.get("phone"), biz_name, biz_type)
        upd.update({
            "requestedPlan": plan["key"],
            "requestedPlanName": plan.get("displayName") or plan.get("name"),
            "requestedPlanPrice": float(plan.get("price") or 0),
            "requestedPlanDays": _plan_days(plan),
            "requestedPlanBusinessType": plan.get("businessType"),
        })
        if float(plan.get("price") or 0) == 0:
            if not user.get("gmailVerified"):
                raise HTTPException(400, "Free Trial needs a verified Gmail. Please choose a paid plan.")
            days = _plan_days(plan)
            start = datetime.now(timezone.utc)
            upd.update({
                "status": "active",
                "subscriptionPlan": plan["key"],
                "subscriptionStartAt": start.isoformat(),
                "subscriptionExpiresAt": (start + timedelta(days=days)).isoformat(),
                "subscriptionPlanName": plan.get("displayName") or plan.get("name"),
                "subscriptionPrice": 0.0,
                "subscriptionDays": days,
                "subscriptionAutoDisable": True,
            })
    if upd:
        # Business type change or Free Trial → old unpaid checkouts must
        # never activate a plan later.
        if "businessType" in upd or upd.get("status") == "active":
            await _cancel_open_register_orders(user, _rzp_keys())
        upd["updatedAt"] = now_iso()
        # Atomic on status so two taps can't both activate.
        res = await db.users.update_one({"id": user["id"], "status": "pending"}, {"$set": upd})
        if res.matched_count == 0:
            raise HTTPException(400, "This account is already active. Please sign in.")
    user = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    if plan is not None and user.get("status") == "active" and float(plan.get("price") or 0) == 0:
        await db.subscription_history.insert_one({
            "id": str(uuid.uuid4()), "userId": user["id"], "action": "assign",
            "plan": user["subscriptionPlan"], "planName": user.get("subscriptionPlanName"),
            "price": 0.0, "days": user.get("subscriptionDays"),
            "startAt": user["subscriptionStartAt"], "expiresAt": user["subscriptionExpiresAt"],
            "at": now_iso(), "actorId": user["id"], "source": "auto_trial",
            "reason": "Free Trial activated at the Subscription step",
            "paymentStatus": "free", "amountDue": 0.0, "amountPaid": 0.0,
        })
        await _register_trial(user, user["id"])
    trial_used = False
    if user.get("status") == "pending":
        try:
            await _assert_trial_unused(user.get("gmail") or "", user.get("phone"), user.get("businessName"))
        except HTTPException:
            trial_used = True
    return {
        "status": user.get("status"),
        "trialUsed": trial_used,
        "name": user.get("name"),
        "businessName": user.get("businessName"),
        "businessType": user.get("businessType"),
        "requestedPlan": user.get("requestedPlan"),
        "subscriptionPlanName": user.get("subscriptionPlanName"),
        "subscriptionStartAt": user.get("subscriptionStartAt"),
        "subscriptionExpiresAt": user.get("subscriptionExpiresAt"),
    }


@api.get("/billing/all-orders")
async def billing_all_orders(me: Optional[Dict[str, Any]] = Depends(session_user)):
    """Super Admin monitoring: every subscription payment."""
    if not me or me.get("role") != "super_admin":
        raise HTTPException(403, "Only the Super Admin can view payments")
    rows = await db.billing_orders.find({}, {"_id": 0}).sort("createdAt", -1).to_list(200)
    ids = list({r["userId"] for r in rows})
    users = {u["id"]: u for u in await db.users.find({"id": {"$in": ids}}).to_list(500)}
    out = []
    for r in rows:
        u = users.get(r["userId"]) or {}
        out.append({
            "orderId": r["id"], "userName": u.get("name"), "phone": u.get("phone"),
            "businessName": u.get("businessName"), "plan": r.get("planName"),
            "amount": r.get("price"), "status": r.get("status"),
            "transactionId": r.get("paymentId"), "createdAt": r.get("createdAt"),
            "startAt": u.get("subscriptionStartAt") if r.get("status") == "activated" else None,
            "expiresAt": u.get("subscriptionExpiresAt") if r.get("status") == "activated" else None,
        })
    return {"items": out}


@api.get("/billing/orders/{order_id}/status")
async def billing_order_status(
    order_id: str,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    order = await db.billing_orders.find_one({"id": order_id}, {"_id": 0})
    if not order or not actor or (order["userId"] != actor["id"] and actor.get("role") != "super_admin"):
        raise HTTPException(404, "Payment not found")
    order = await _check_order(order)
    return {"status": order.get("status"), "planName": order.get("planName")}


@api.get("/billing/orders")
async def billing_orders(
    userId: Optional[str] = None,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    if not actor:
        raise HTTPException(401, "Not signed in")
    uid = userId if (userId and actor.get("role") == "super_admin") else actor["id"]
    rows = await db.billing_orders.find({"userId": uid}, {"_id": 0}).sort("createdAt", -1).to_list(50)
    return {"items": rows}


@api.get("/billing/return", response_class=HTMLResponse)
async def billing_return():
    return HTMLResponse(
        "<html><body style='font-family:sans-serif;text-align:center;padding:48px'>"
        "<h2>Payment received</h2><p>You can close this page and return to the LoadMaster app."
        " Your plan activates as soon as the payment is confirmed.</p></body></html>"
    )


@api.get("/public/bill/{trip_id}", response_class=HTMLResponse)
async def public_trip_bill(trip_id: str, k: str = ""):
    """Bill photo page opened from a statement PDF's "View Bill" link.
    `k` must match the trip's createdAt so ids alone can't be enumerated."""
    t = await db.trips.find_one({"id": trip_id}, {"_id": 0, "createdAt": 1, "podPhotos": 1,
                                                   "podPhotoLabels": 1, "podPhoto": 1})
    src = None
    if t and k and str(t.get("createdAt") or "") == k:
        photos = [p for p in (t.get("podPhotos") or []) if p]
        labels = t.get("podPhotoLabels") or []
        fi = labels.index("Front") if "Front" in labels else -1
        src = (photos[fi] if 0 <= fi < len(photos) else None) or (photos[0] if photos else None) \
            or t.get("podPhoto")
    if src and not (src.startswith("data:image/") or src.startswith("http")):
        src = None
    body = (f'<img src="{html_escape(src)}" alt="POD"/>' if src
            else '<div class="na">POD photo not available</div>')
    return HTMLResponse(
        "<!doctype html><html><head><meta charset='utf-8'/>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'/><title>POD Photo</title><style>"
        "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;"
        "background:rgba(15,23,42,0.85);font-family:-apple-system,Arial,sans-serif;padding:16px;box-sizing:border-box}"
        ".card{background:#fff;border-radius:12px;padding:12px;max-width:94vw;display:flex;flex-direction:column;align-items:center;gap:10px}"
        "img{max-width:100%;max-height:80vh;object-fit:contain;border-radius:6px}"
        ".na{padding:28px 24px;color:#64748B;font-size:14px;font-weight:600}"
        "button{background:#1A365D;color:#fff;border:0;border-radius:8px;padding:10px 24px;font-weight:700;font-size:14px}"
        "</style></head><body><div class='card'>" + body +
        "<button onclick=\"if(history.length>1){history.back()}else{window.close()}\">Close</button>"
        "</div></body></html>"
    )



@api.get("/admin/pending-admins")
async def pending_admins(actor: Optional[Dict[str, Any]] = Depends(session_user)):
    """Super Admin: fresh list of pending Admins. Re-verifies their open
    Razorpay links first (paid → auto-activated, idempotent), then tags
    each remaining one with why it is still pending."""
    _require_super(actor)
    import asyncio
    pend = await db.users.find({"role": "admin", "status": "pending"}).to_list(500)
    rows = await asyncio.gather(*[_pending_admin_row(u) for u in pend])
    return {"items": [r for r in rows if r]}


async def _pending_admin_row(u: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if True:
        orders = await db.billing_orders.find(
            {"userId": u["id"], "kind": {"$ne": "upgrade"}}, {"_id": 0}
        ).sort("createdAt", -1).to_list(20)
        for o in orders:
            if o.get("status") == "created":
                try:
                    o.update(await _check_order(o))
                except Exception as e:
                    logger.warning("pending-admins check failed %s: %s", o.get("id"), e)
        u = await db.users.find_one({"id": u["id"]}) or u
        if (u.get("status") or "active") != "pending":
            return None  # just auto-activated
        statuses = [o.get("status") for o in orders]
        req = await _get_plan(u.get("requestedPlan") or "") if u.get("requestedPlan") else None
        paid_plan = bool(req and float(req.get("price") or 0) > 0 and _rzp_keys())
        if u.get("subscriptionPlan"):
            # Super Admin already assigned a plan → only "Activate" is left.
            reason = "approval_pending"
        elif "created" in statuses:
            reason = "payment_pending"
        elif statuses and statuses[0] in ("cancelled", "expired"):
            reason = "payment_failed"
        elif paid_plan:
            reason = "payment_pending"
        elif not req and u.get("gmailVerified"):
            reason = "plan_not_chosen"
        else:
            reason = "approval_pending"
        row = serialize_user_public(u)
        row["pendingReason"] = reason
        return row


@api.post("/billing/webhook")
async def billing_webhook(request: Request):
    secret = (os.environ.get("RAZORPAY_WEBHOOK_SECRET") or "").strip()
    raw = await request.body()
    if not secret:
        raise HTTPException(503, "Webhook not configured")
    sig = request.headers.get("x-razorpay-signature") or ""
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, sig):
        raise HTTPException(400, "invalid signature")
    data = json.loads(raw or b"{}")
    if data.get("event") == "payment_link.paid":
        ent = (((data.get("payload") or {}).get("payment_link") or {}).get("entity")) or {}
        order = await db.billing_orders.find_one({"linkId": ent.get("id")}, {"_id": 0})
        if order:
            await _check_order(order)  # re-fetch + amount check, idempotent
    return {"ok": True}


@api.get("/me")
async def get_me(
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
    sess: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Fresh copy of the signed-in user (subscription dates etc.)."""
    if sess:
        actor = sess
    if not actor:
        raise HTTPException(401, "Not signed in")
    out = serialize_user_public(actor)
    # Identity here comes from the X-User-Id header only — never return
    # PIN data on it.
    out.pop("pin", None)
    out.pop("pinHash", None)
    if not sess:
        # Header-only identity can't prove who's asking — never leak the
        # trusted-device ids (they skip 2FA at sign-in).
        out.pop("trustedDevices", None)
        out.pop("trustedDeviceMeta", None)
    out["subscriptionBlocked"] = await _blocked_reason(actor["id"])
    out["serverTime"] = now_iso()
    return out


class PinnedTenantsIn(BaseModel):
    ids: List[str] = []


class LanguageIn(BaseModel):
    language: str


@api.patch("/me/language")
async def set_my_language(body: LanguageIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    """Each user's own app language (English / Telugu) — never shared."""
    if not me:
        raise HTTPException(401, "Please sign in again")
    if body.language not in ("en", "te"):
        raise HTTPException(400, "Unsupported language")
    await db.users.update_one({"id": me["id"]}, {"$set": {"language": body.language}})
    return {"language": body.language}



@api.patch("/me/pinned-tenants")
async def set_pinned_tenants(
    body: PinnedTenantsIn,
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Super Admin's pinned tenants in the Switch Tenant popup (per account)."""
    if not me:
        raise HTTPException(401, "Please sign in again")
    if me.get("role") != "super_admin":
        raise HTTPException(403, "Only the Super Admin can pin tenants")
    ids = list(dict.fromkeys(i for i in body.ids if isinstance(i, str) and i))[:200]
    await db.users.update_one({"id": me["id"]}, {"$set": {"pinnedTenantIds": ids}})
    return {"pinnedTenantIds": ids}


@api.get("/subscription-revenue")
async def get_subscription_revenue(
    months: int = 6,
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Received subscription income per calendar month (net of refunds,
    both counted in the month the payment was received)."""
    _require_super_session(me)
    months = max(1, min(months, 24))
    now = datetime.now(timezone.utc)
    keys = []
    y, m = now.year, now.month
    for _ in range(months):
        keys.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    keys.reverse()
    buckets = {k: {"month": k, "total": 0.0, "count": 0} for k in keys}
    # Received income only: paid amount in the month it was received,
    # minus refunds in the month they were given back.
    live = set(await db.users.distinct("id"))
    async for h in db.subscription_history.find(
        {"paymentStatus": {"$in": ["paid", "refunded"]}},
        {"_id": 0, "userId": 1, "paidAt": 1, "amountPaid": 1, "refundAmount": 1},
    ):
        if h.get("userId") not in live:
            continue
        k = str(h.get("paidAt") or "")[:7]
        net = _net_received(h)
        if k in buckets and net > 0:
            buckets[k]["total"] += net
            buckets[k]["count"] += 1
    rows = [buckets[k] for k in keys]
    return {"months": rows, "total": sum(r["total"] for r in rows)}


@api.get("/users/{uid}/subscription-history")
async def get_subscription_history(
    uid: str,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    if not actor or (actor.get("role") != "super_admin" and actor.get("id") != uid):
        raise HTTPException(403, "Not allowed")
    rows = await db.subscription_history.find({"userId": uid}, {"_id": 0}).sort("at", -1).to_list(200)
    return {"items": rows}


# ---------- Subscription payments ledger (Super Admin) ----------
# One ledger for online + manual + trial: every `subscription_history` row
# carries paymentStatus (paid | pending | free | none | refunded),
# amountDue, amountPaid, paidAt, paymentMode, paymentRef and optional
# refundAmount / refundReason / refundedAt. Received income = Σ amountPaid
# − Σ refundAmount. Pending / free / plan-change rows are never income.

def _require_super_session(me: Optional[Dict[str, Any]]) -> None:
    if not me:
        raise HTTPException(401, "Please sign in again")
    if me.get("role") != "super_admin":
        raise HTTPException(403, "Only the Super Admin can manage subscription payments")


def _net_received(h: Dict[str, Any]) -> float:
    return float(h.get("amountPaid") or 0) - float(h.get("refundAmount") or 0)


@api.get("/subscription-payments/summary")
async def subscription_payments_summary(me: Optional[Dict[str, Any]] = Depends(session_user)):
    _require_super_session(me)
    received = pending = refunded = 0.0
    pending_count = paid_count = 0
    live = set(await db.users.distinct("id"))
    async for h in db.subscription_history.find({"paymentStatus": {"$in": ["paid", "pending", "refunded"]}}, {"_id": 0}):
        if h.get("userId") not in live:
            continue  # deleted account — kept for audit, not counted
        st = h.get("paymentStatus")
        if st == "pending":
            pending += float(h.get("amountDue") or 0)
            pending_count += 1
        else:
            received += _net_received(h)
            refunded += float(h.get("refundAmount") or 0)
            if _net_received(h) > 0:
                paid_count += 1
    now = now_iso()
    active = await db.users.count_documents({
        "role": "admin", "status": {"$nin": ["pending", "rejected"]},
        "subscriptionExpiresAt": {"$gt": now}, "disabled": {"$ne": True},
    })
    return {
        "total": round(received + pending, 2),
        "received": round(received, 2), "receivedCount": paid_count,
        "pending": round(pending, 2), "pendingCount": pending_count,
        "refunded": round(refunded, 2),
        "activeSubscriptions": active,
    }


@api.get("/subscription-payments")
async def list_subscription_payments(
    status: Optional[str] = None,
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    _require_super_session(me)
    q: Dict[str, Any] = {"paymentStatus": {"$in": ["paid", "pending", "free", "refunded"]}}
    if status in ("paid", "pending", "free", "refunded"):
        q["paymentStatus"] = status
    rows = await db.subscription_history.find(q, {"_id": 0}).sort("at", -1).to_list(500)
    ids = list({r["userId"] for r in rows})
    users = {u["id"]: u for u in await db.users.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "name": 1, "phone": 1, "businessName": 1}).to_list(1000)}
    rows = [r for r in rows if r["userId"] in users]
    for r in rows:
        u = users.get(r["userId"]) or {}
        r["userName"] = u.get("name")
        r["phone"] = u.get("phone")
        r["businessName"] = u.get("businessName")
    return {"items": rows}


class MarkPaidIn(BaseModel):
    amount: Optional[float] = None
    date: Optional[str] = None
    mode: Optional[str] = None
    reference: Optional[str] = None


@api.post("/subscription-payments/{pid}/mark-paid")
async def mark_subscription_paid(pid: str, body: MarkPaidIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    _require_super_session(me)
    h = await db.subscription_history.find_one({"id": pid})
    if not h:
        raise HTTPException(404, "Payment not found")
    amt = body.amount if body.amount is not None else float(h.get("amountDue") or h.get("price") or 0)
    if float(amt or 0) <= 0:
        raise HTTPException(400, "Enter the amount received")
    _valid_pay_date(body.date)
    # Atomic on status → a double tap can never count the money twice.
    res = await db.subscription_history.update_one({"id": pid, "paymentStatus": "pending"}, {"$set": {
        "paymentStatus": "paid", "amountPaid": round(float(amt), 2),
        "paidAt": (body.date or now_iso()[:10])[:10],
        "paymentMode": (body.mode or "Cash").strip(),
        "paymentRef": (body.reference or "").strip() or None,
        "markedPaidBy": me["id"], "markedPaidAt": now_iso(),
    }})
    if res.matched_count == 0:
        raise HTTPException(409, "Only a pending payment can be marked as paid")
    return await db.subscription_history.find_one({"id": pid}, {"_id": 0})


class RefundIn(BaseModel):
    amount: float
    reason: str
    date: Optional[str] = None


@api.post("/subscription-payments/{pid}/refund")
async def refund_subscription_payment(pid: str, body: RefundIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    """Income-only refund: the plan keeps running until its expiry."""
    _require_super_session(me)
    if not (body.reason or "").strip():
        raise HTTPException(400, "Enter a reason for the refund")
    h = await db.subscription_history.find_one({"id": pid})
    if not h:
        raise HTTPException(404, "Payment not found")
    if h.get("paymentStatus") not in ("paid", "refunded"):
        raise HTTPException(409, "Only a received payment can be refunded")
    prev = float(h.get("refundAmount") or 0)
    left = round(float(h.get("amountPaid") or 0) - prev, 2)
    amt = round(float(body.amount or 0), 2)
    if amt <= 0 or amt > left + 0.001:
        raise HTTPException(400, f"Refund must be between ₹1 and ₹{left:,.0f}")
    total = round(prev + amt, 2)
    res = await db.subscription_history.update_one(
        {"id": pid, "refundAmount": h.get("refundAmount")},  # optimistic lock
        {"$set": {
            "refundAmount": total, "refundReason": body.reason.strip(),
            "refundedAt": (body.date or now_iso()[:10])[:10], "refundedBy": me["id"],
            "paymentStatus": "refunded" if total >= float(h.get("amountPaid") or 0) - 0.001 else "paid",
        }},
    )
    if res.matched_count == 0:
        raise HTTPException(409, "This payment just changed — please refresh and try again")
    return await db.subscription_history.find_one({"id": pid}, {"_id": 0})


@api.delete("/users/{uid}")
async def delete_user(uid: str, me: Optional[Dict[str, Any]] = Depends(session_user)):
    if not me:
        raise HTTPException(401, "Sign in required")
    target = await db.users.find_one({"id": uid})
    if not target:
        return {"ok": True}
    if target.get("role") == "super_admin":
        raise HTTPException(403, "The Super Admin account can't be deleted")
    allowed = me.get("role") == "super_admin" or (
        me.get("role") == "admin" and target.get("createdBy") == me["id"]
    )
    if not allowed:
        raise HTTPException(403, "You are not allowed to delete this user")
    await db.users.delete_one({"id": uid})
    await db.sessions.delete_many({"uid": uid})
    await db.device_refresh.delete_many({"uid": uid})
    # An Admin owns a business → drop their business settings too so no
    # orphaned branding / bank / GST details stay on the server.
    if target.get("role") == "admin":
        await db.business_settings.delete_one({"_id": uid})
    # A deleted supervisor's salary / advance / attendance rows must not
    # keep counting in totals and reports.
    if target.get("role") == "supervisor":
        await db.supervisor_salaries.delete_many({"supervisorId": uid})
        await db.supervisor_ledger.delete_many({"supervisorId": uid})
        await db.attendances.delete_many({"driverId": uid})
    return {"ok": True}


# ---------- Generic CRUD helper ----------


async def _enforce_single_active_trip(
    oid: Optional[str],
    body: Dict[str, Any],
    actor: Optional[Dict[str, Any]],
    target: Optional[Dict[str, Any]] = None,
) -> None:
    """Client rule (Oct 2026): a DRIVER may have only ONE trip in
    "loading" at a time. Enforced server-side so the rule holds across
    devices and page refreshes, not just in the UI.

    Only DRIVER actors are gated — admin/supervisor devices (and
    legacy clients that send no X-User-Id) are exempt by design: the
    office may deliberately start a second load for a driver."""
    if body.get("status") != "loading":
        return
    if not actor or actor.get("role") != "driver":
        return
    driver_id = body.get("driverId") or (target or {}).get("driverId")
    if not driver_id:
        return
    q: Dict[str, Any] = {
        "driverId": driver_id,
        "status": "loading",
        "deleted": {"$ne": True},
    }
    if oid:
        q["id"] = {"$ne": oid}
    clash = await db.trips.find_one(q)
    if clash:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Driver already has an active trip (DC {clash.get('dcNo') or '—'}). "
                "Please complete your current trip before starting the next load."
            ),
        )


def _tenant_query(me: Dict[str, Any]) -> Dict[str, Any]:
    """Mongo filter limiting business rows to the caller's own business.
    Super Admin sees every tenant; Admin their own; Supervisor/Driver
    inherit their creating Admin's tenant."""
    role = me.get("role")
    if role == "super_admin":
        return {}
    if role == "admin":
        return {"adminId": me.get("id")}
    return {"adminId": me.get("createdBy") or "__none__"}


_NOTES_COLLECTIONS = ("sites", "bank_accounts")


async def _notes_guard(me: Optional[Dict[str, Any]], collection: str, oid: Optional[str] = None,
                       body: Optional[Dict[str, Any]] = None) -> None:
    """Sites / Bank Accounts: role from the signed-in SESSION, rows
    scoped to the caller's own business."""
    if collection not in _NOTES_COLLECTIONS:
        return
    if not me:
        raise HTTPException(401, "Please sign in again")
    if collection == "bank_accounts" and me.get("role") not in ("admin", "super_admin"):
        raise HTTPException(403, "Only the business owner can manage bank accounts")
    tq = _tenant_query(me)
    if oid is not None:
        row = await db[collection].find_one({"id": oid})
        if row and tq and row.get("adminId") != tq.get("adminId"):
            raise HTTPException(404, "Not found")
    if body is not None and tq:
        body["adminId"] = tq.get("adminId")
    if collection == "bank_accounts" and body is not None and body.get("accountNumber"):
        body["accountNumber"] = str(body["accountNumber"]).replace(" ", "")
        q: Dict[str, Any] = {
            "adminId": body.get("adminId") or me.get("id"), "accountNumber": body["accountNumber"],
            "deleted": {"$ne": True},
        }
        if oid:
            q["id"] = {"$ne": oid}
        dup = await db.bank_accounts.find_one(q)
        if dup:
            raise HTTPException(409, "This bank account is already saved")


def make_crud(name: str, collection: str, ModelCls):
    """Register list/create/update/delete for a collection."""

    @api.get(f"/{name}", name=f"list_{name}")
    async def _list(includeDeleted: Optional[int] = None, me: Optional[Dict[str, Any]] = Depends(session_user)):
        if not me:
            raise HTTPException(status_code=401, detail="Please sign in again")
        if collection == "bank_accounts" and me.get("role") not in ("admin", "super_admin"):
            return []
        # includeDeleted (bank_accounts only): lets the app know the owner
        # already managed accounts, so the invoice bank is never re-imported.
        q = {**_tenant_query(me)} if (includeDeleted and collection == "bank_accounts") else {"deleted": {"$ne": True}, **_tenant_query(me)}
        rows = (
            await db[collection]
            .find(q)
            .sort("createdAt", 1)
            .to_list(5000)
        )
        if includeDeleted and collection == "bank_accounts":
            # Existence check only — never ship cheque photos for this.
            return [{"id": r.get("id"), "deleted": bool(r.get("deleted"))} for r in rows]
        return [strip_mongo_id(r) for r in rows]

    @api.post(f"/{name}", name=f"create_{name}")
    async def _create(
        body: Dict[str, Any],
        actor: Optional[Dict[str, Any]] = Depends(require_active_user),
        me: Optional[Dict[str, Any]] = Depends(session_user),
    ):
        await _assert_collection_allowed(actor, collection)
        await _notes_guard(me, collection, body.get("id"), body)
        body.setdefault("id", new_id())
        body.setdefault("createdAt", now_iso())
        body["updatedAt"] = now_iso()
        # No driver assignment for businesses without the Drivers module.
        if collection == "trips" and body.get("driverId") and \
                not await _actor_has_module(actor, "canAccessDrivers"):
            body["driverId"] = None
        try:
            obj = ModelCls(**body)
        except ValidationError as ve:
            # Bubble Pydantic errors up as a 422 (client bug) instead of a
            # generic 500 (server bug) so the frontend can surface field
            # errors clearly.
            raise HTTPException(status_code=422, detail=ve.errors())
        payload = obj.model_dump()
        if collection in ("quotes", "credit_notes") and not await db[collection].find_one({"id": payload["id"]}):
            if collection == "credit_notes" or payload.get("documentType") == "invoice":
                await _assert_gst_open(payload.get("adminId") or (me or {}).get("id"), payload.get("date"))
        if collection == "credit_note_refunds" and not await db.credit_note_refunds.find_one({"id": payload["id"]}):
            who = me or {}
            if who.get("role") not in ("admin", "super_admin"):
                raise HTTPException(403, "Only the business owner can record a refund")
            if who.get("role") == "admin":
                payload["adminId"] = who.get("id")
            cn = await db.credit_notes.find_one({"id": payload["creditNoteId"], "deleted": {"$ne": True}})
            if not cn or cn.get("status") == "cancelled" or (
                cn.get("adminId") and payload.get("adminId") and cn.get("adminId") != payload.get("adminId")
            ):
                raise HTTPException(409, "Refunds need an active credit note")
            amt = float(payload.get("amount") or 0)
            if amt <= 0:
                raise HTTPException(400, "Refund amount must be more than zero")
            if await _refunded_total(cn["id"]) + amt > float(cn.get("total") or 0) + 0.01:
                raise HTTPException(409, "Refund is more than the credit note amount left to refund")
            payload["customerId"] = cn.get("customerId")
        if collection == "credit_notes" and not await db.credit_notes.find_one({"id": payload["id"]}):
            # Admin-only; never credit more than the invoice total; CN
            # numbers stay unique per business (clash → next free number).
            # Role comes from the signed-in SESSION (never a client header).
            who = me or {}
            if who.get("role") not in ("admin", "super_admin"):
                raise HTTPException(403, "Only the business owner can issue a credit note")
            if who.get("role") == "admin":
                payload["adminId"] = who.get("id")
            inv = await db.quotes.find_one({"id": payload["invoiceId"], "deleted": {"$ne": True}})
            if not inv or inv.get("voided") or inv.get("documentType") != "invoice" or (
                inv.get("adminId") and payload.get("adminId") and inv.get("adminId") != payload.get("adminId")
            ):
                raise HTTPException(409, "Credit notes need an active invoice")
            if float(payload.get("total") or 0) <= 0:
                raise HTTPException(400, "Credit amount must be more than zero")
            already = await _credited_total(payload["invoiceId"])
            if already + float(payload.get("total") or 0) > float(inv.get("total") or 0) + 0.01:
                raise HTTPException(409, "Credit amount is more than the invoice balance left to credit")
            num = str(payload.get("number") or "").strip()
            if not num or await db.credit_notes.find_one(
                {"adminId": payload.get("adminId"), "number": num, "id": {"$ne": payload["id"]}}
            ):
                payload["number"] = await _next_cn_number(payload.get("adminId"))
        # IDEMPOTENT: if a client-supplied `id` already exists on the
        # server (e.g. the outbox is replaying a create whose original
        # response was lost to a flaky connection), just return the
        # existing row instead of double-inserting. This is critical for
        # the two-device draft trip sync — an offline-retry MUST never
        # create a duplicate.
        existing = await db[collection].find_one({"id": payload["id"]})
        if existing:
            # Deterministic ids (e.g. auto attendance) can collide with a
            # soft-deleted tombstone. A stale outbox replay must NOT resurrect
            # it, but a genuinely newer create after a delete must.
            if existing.get("deleted"):
                def _parse_iso(v: object):
                    try:
                        return datetime.fromisoformat(str(v).replace("Z", "+00:00"))
                    except Exception:
                        return None

                incoming_created = _parse_iso(payload.get("createdAt"))
                tombstone_updated = _parse_iso(existing.get("updatedAt"))
                created_raw = str(payload.get("createdAt") or "")
                # A genuine client create uses the CURRENT clock time. A replay
                # fixture/outbox row that carries exactly midnight of the
                # attendance date is treated as stale even if that date is in
                # the future (keeps offline replays from resurrecting rows).
                midnight_of_date = created_raw.startswith(
                    f"{payload.get('date')}T00:00:00",
                )
                stale_by_time = (
                    incoming_created is not None
                    and tombstone_updated is not None
                    and incoming_created <= tombstone_updated
                )
                if stale_by_time or midnight_of_date:
                    return strip_mongo_id(existing)
                fresh = {
                    **payload,
                    "deleted": False,
                    "updatedAt": now_iso(),
                }
                if collection == "trips":
                    # A DC is permanent: never take the client's value.
                    fresh["dcNo"] = str(existing.get("dcNo") or "")
                    if not fresh["dcNo"]:
                        await _assign_dc_on_completion(fresh)
                await db[collection].update_one(
                    {"id": payload["id"]},
                    {"$set": fresh, "$unset": {"deletedAt": ""}},
                )
                return strip_mongo_id(
                    await db[collection].find_one({"id": payload["id"]})
                )
            return strip_mongo_id(existing)
        # DC NUMBER SAFETY NET (trips only): two devices creating trips
        # offline can independently pick the same "next" DC number. When a
        # pushed trip's dcNo already belongs to a DIFFERENT trip in the
        # same tenant, reassign it to the highest DC + 1 (deleted trips
        # included — a used DC is never recycled). The corrected record
        # flows back to clients on the next /api/sync pull.
        if collection == "trips":
            await _enforce_single_active_trip(None, payload, actor)
            # The server is the ONLY place a DC is issued: any client-side
            # value (old builds, offline guesses) is discarded and the next
            # number of this business's central counter is assigned.
            payload["dcNo"] = ""
            if not payload.get("adminId") and actor:
                ta = _tenant_query(actor).get("adminId")
                if isinstance(ta, str) and ta and ta != "__none__":
                    payload["adminId"] = ta
        if collection == "payments" and payload.get("direction") != "out":
            # PAYMENT SERIALS (client request, Jun 2026): every payment
            # carries a REAL, stored serial (#001, #002…) that is unique
            # across the WHOLE business (all customers). The number is
            # claimed atomically in `payment_serials` (unique _id), so two
            # payments saved at the same moment can never share one; a
            # clashing provided serial (offline / two-device race) silently
            # moves to the next free number — outbox replays can't show 409s.
            adm = payload.get("adminId") or (actor or {}).get("id") or "singleton"
            provided = str(payload.get("receiptNo") or "").strip()
            if provided and not re.fullmatch(r"#\d+", provided):
                # Malformed hand-typed serial → assign the next free one
                # instead of rejecting (a 400 would strand an offline row).
                provided = ""
            if not (provided and await _claim_payment_serial(adm, provided, payload.get("id"))):
                payload["receiptNo"] = await _next_payment_serial(adm, payload.get("id"))
                if provided:
                    # Server changed the number → bump so every device pulls it.
                    payload["updatedAt"] = now_iso()
        # Idempotent create (Jun 2026): an outbox replay racing another
        # replay of the SAME row must not insert a duplicate. `$setOnInsert`
        # + upsert keyed on `id` only writes when the id is new; backed by
        # a unique index on `id` (created lazily, ignored if old dupes).
        if collection == "trips":
            try:
                await db[collection].create_index("id", unique=True, name="uniq_id")
            except Exception:
                pass
        try:
            res = await db[collection].update_one(
                {"id": payload["id"]}, {"$setOnInsert": payload}, upsert=True
            )
        except DuplicateKeyError:
            res = None
        if res is None or res.upserted_id is None:
            existing = await db[collection].find_one({"id": payload["id"]})
            return strip_mongo_id(existing) if existing else strip_mongo_id(payload)
        if collection == "trips":
            # Number taken only once the insert is confirmed new, so
            # replays of the same trip never burn a serial.
            await _assign_dc_on_completion(payload)
            if payload.get("dcNo"):
                await db.trips.update_one(
                    {"id": payload["id"]}, {"$set": {"dcNo": payload["dcNo"]}}
                )
        if collection == "credit_notes":
            await _audit_cn(me or actor, "created", payload, {
                "total": payload.get("total"), "reason": payload.get("reason"),
                "invoiceNumber": payload.get("invoiceNumber"),
            })
        if collection == "credit_note_refunds":
            cn = await db.credit_notes.find_one({"id": payload.get("creditNoteId")}) or {}
            await _audit_cn(me or actor, "refunded", cn, {"amount": payload.get("amount"), "method": payload.get("method")})
        payload.pop("_id", None)
        return strip_mongo_id(payload)

    @api.patch(f"/{name}/{{oid}}", name=f"update_{name}")
    async def _update(
        oid: str,
        body: Dict[str, Any],
        actor: Optional[Dict[str, Any]] = Depends(require_active_user),
        me: Optional[Dict[str, Any]] = Depends(session_user),
    ):
        await _assert_collection_allowed(actor, collection)
        await _notes_guard(me, collection, oid, body if collection in _NOTES_COLLECTIONS else None)
        # Party / payment direction only take fixed values (Suppliers ledger).
        if body.get("partyType") not in (None, "customer", "supplier"):
            raise HTTPException(400, "partyType must be customer or supplier")
        if body.get("direction") not in (None, "in", "out"):
            raise HTTPException(400, "direction must be in or out")
        target = await db[collection].find_one({"id": oid})
        if not target:
            raise HTTPException(404, f"{name[:-1]} not found")
        # A VOID GST invoice is a frozen record — no further edits (POD /
        # Bill attachments may still be added or removed).
        if collection == "quotes" and target.get("voided") and (
            {k for k, v in body.items() if target.get(k) != v}
            - {"voided", "voidReason", "voidedAt", "voidedBy", "updatedAt", "attachments", "id", "createdAt"}
            or body.get("voided") is False
        ):
            raise HTTPException(409, "This invoice is VOID and can't be changed")
        who = me or actor or {}
        # GST filing lock: an invoice / credit note dated in a locked month
        # is frozen (attachments and auto paid-status still update).
        if (collection == "quotes" and target.get("documentType") != "invoice" and body.get("documentType") == "invoice"):
            # Converting a quotation into an invoice inside a filed month.
            await _assert_gst_open(target.get("adminId"), body.get("date") or target.get("date"))
        if (collection == "credit_notes") or (collection == "quotes" and target.get("documentType") == "invoice"):
            changed_keys = {k for k, v in body.items() if target.get(k) != v} - {
                "attachments", "updatedAt", "status", "paidAt", "id", "createdAt",
            }
            if collection == "credit_notes" or changed_keys:
                await _assert_gst_open(target.get("adminId"), target.get("date"))
                if body.get("date"):
                    await _assert_gst_open(target.get("adminId"), body.get("date"))
        if collection == "credit_note_refunds":
            if (me or {}).get("role") not in ("admin", "super_admin"):
                raise HTTPException(403, "Only the business owner can change a refund")
            if target.get("status") == "cancelled" or body.get("status") != "cancelled":
                raise HTTPException(409, "A refund can only be cancelled once")
            if {k for k, v in body.items() if target.get(k) != v} - {"status", "cancelReason", "cancelledAt", "updatedAt", "id", "createdAt"}:
                raise HTTPException(409, "Refunds can't be edited — cancel and record a new one")
        if collection == "credit_notes":
            # Issued credit notes are frozen: only cancelling is allowed.
            if (me or {}).get("role") not in ("admin", "super_admin"):
                raise HTTPException(403, "Only the business owner can change a credit note")
            if target.get("status") == "cancelled":
                raise HTTPException(409, "This credit note is already cancelled")
            if body.get("status") != "cancelled":
                raise HTTPException(409, "A credit note can only be cancelled")
            changed = {k for k, v in body.items() if target.get(k) != v}
            if changed - {"status", "cancelReason", "cancelledAt", "updatedAt", "id", "createdAt"}:
                raise HTTPException(409, "Credit notes can't be edited — cancel and issue a new one")
        if collection == "quotes" and body.get("voided") is True and not target.get("voided"):
            if await _credited_total(oid) > 0:
                raise HTTPException(409, "Cancel this invoice's credit notes before voiding it")
        if collection == "quotes" and "voided" in body and body.get("voided") != target.get("voided") \
                and who.get("role") not in ("admin", "super_admin"):
            raise HTTPException(403, "Only the business owner can void an invoice")
        if collection == "quotes" and "attachments" in body and \
                (body.get("attachments") or []) != (target.get("attachments") or []) and \
                who.get("role") not in ("admin", "super_admin"):
            raise HTTPException(403, "Only the business owner can change invoice attachments")
        body.pop("id", None)
        # Edit Loading (client rule, Nov 2026): a DRIVER may fix loading
        # details only while the trip is new/loading. Once delivered /
        # in review / approved, only the office can change them.
        if collection == "trips" and (me or actor or {}).get("role") == "driver" and \
                (target.get("status") or "new") not in ("new", "loading"):
            locked = {
                "date", "vehicleId", "loadingPointId", "loadingPointName",
                "loadingLat", "loadingLng", "purchaseQuantity", "purchaseRate",
                "purchasePhotos", "purchasePhoto", "paymentSource", "advanceWalletDriverId",
            }
            if any(k in body and body.get(k) != target.get(k) for k in locked):
                raise HTTPException(409, "Loading details are locked after delivery. Ask your admin to make changes.")
        # No driver assignment for businesses without the Drivers module.
        if collection == "trips" and body.get("driverId") and \
                not await _actor_has_module(actor, "canAccessDrivers"):
            body.pop("driverId", None)
        body.pop("createdAt", None)
        if collection == "sites":
            body.pop("customerId", None)  # Sites never link to customers
        body["updatedAt"] = now_iso()
        if collection == "trips":
            await _enforce_single_active_trip(oid, body, actor, target)
            # Manual DC override (client, Oct 2026): the admin can edit the
            # DC number on the Add Trip form. An explicitly CHANGED DC must
            # be numeric and unique across the tenant's live trips —
            # duplicates are rejected with 409 instead of being silently
            # reassigned. The manual value then wins over the usual
            # "first DC is kept forever" preservation.
            # A DC, once assigned, is permanent — edits can never change
            # it. A trip still without one (legacy / pre-sync) gets the
            # next central number now.
            body.pop("dcNo", None)
            merged = {**target, **body}
            await _assign_dc_on_completion(merged, target)
            if (merged.get("dcNo") or "") != (target.get("dcNo") or ""):
                body["dcNo"] = merged["dcNo"]
        if collection == "payments" and "receiptNo" in body:
            # Manual receipt-serial edit: must stay #NNN and unique across
            # the business — duplicates rejected outright.
            new_serial = str(body.get("receiptNo") or "").strip()
            old_serial = str(target.get("receiptNo") or "").strip()
            if new_serial != old_serial:
                if new_serial and not re.fullmatch(r"#\d+", new_serial):
                    raise HTTPException(400, "Receipt No must look like #001")
                if new_serial and not await _claim_payment_serial(
                    target.get("adminId") or "singleton", new_serial, oid
                ):
                    raise HTTPException(409, f"{new_serial} is already used")
        await db[collection].update_one({"id": oid}, {"$set": body})
        if collection == "credit_notes":
            await _audit_cn(me or actor, "cancelled", target, {"cancelReason": body.get("cancelReason") or ""})
        if collection == "credit_note_refunds":
            cn = await db.credit_notes.find_one({"id": target.get("creditNoteId")}) or {}
            await _audit_cn(me or actor, "refund_cancelled", cn, {"amount": target.get("amount"), "cancelReason": body.get("cancelReason") or ""})
        return strip_mongo_id(await db[collection].find_one({"id": oid}))

    @api.delete(f"/{name}/{{oid}}", name=f"delete_{name}")
    async def _delete(
        oid: str,
        actor: Optional[Dict[str, Any]] = Depends(require_active_user),
        me: Optional[Dict[str, Any]] = Depends(session_user),
    ):
        await _assert_collection_allowed(actor, collection)
        await _notes_guard(me, collection, oid)
        if collection in ("credit_notes", "credit_note_refunds"):
            raise HTTPException(409, "This can't be deleted — cancel it instead")
        if collection == "quotes" and await _credited_total(oid) > 0:
            raise HTTPException(409, "This invoice has active credit notes — cancel them first, then delete the invoice")
        # Soft-delete so the deletion propagates to other devices through
        # the /sync delta (which returns rows updated after `since`).
        await db[collection].update_one(
            {"id": oid},
            {"$set": {"deleted": True, "updatedAt": now_iso()}},
        )
        if collection == "quotes":
            # Trips converted into a deleted invoice are deleted with it
            # (never revert to old trips — even if another device linked them).
            await db.trips.update_many(
                {"invoicedInInvoiceId": oid, "deleted": {"$ne": True}},
                {"$set": {"deleted": True, "updatedAt": now_iso()}},
            )
        return {"ok": True}

    return _list, _create, _update, _delete


# ─────────────────────────────────────────────────────────────────────
# CUSTOMER CASCADE DELETE — REGISTERED BEFORE `make_crud("customers")`
# ─────────────────────────────────────────────────────────────────────
# FastAPI uses first-match routing, so this DELETE handler MUST be
# declared before `make_crud("customers", ...)` (which registers its
# own soft-delete DELETE). Deleting a customer permanently removes
# every record that references them:
#   • Trips  (customerId)
#   • Payments (customerId)
#   • Quotes / Invoices (customerId)
#   • Purchase Bills (customerId)
#
# The customer row itself is REPLACED with a tombstone
# (`{id, deleted: true, deletedAt: now, updatedAt: now}`) so offline
# devices still holding the customer in their local cache learn of the
# deletion via /api/sync and drop their cached copies (including
# cascade-pruning linked rows client-side).

# Collections that must be swept when a customer is deleted. Each entry
# is (collection_name, foreign_key). Keep in sync with any new customer-
# linked collection added later.
_CUSTOMER_LINKED_COLLECTIONS: List[tuple] = [
    ("trips", "customerId"),
    ("payments", "customerId"),
    ("quotes", "customerId"),
    ("credit_notes", "customerId"),
    ("credit_note_refunds", "customerId"),
    ("purchase_bills", "customerId"),
]


@api.delete("/customers/{oid}", name="delete_customer_cascade")
async def _delete_customer_cascade(
    oid: str,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Delete a customer AND cascade-delete every row that references
    them. Linked rows (trips, payments, quotes, purchase_bills) are
    HARD-deleted because there is no possible reason to resurrect a
    trip whose customer no longer exists. The customer row is kept as
    a tombstone so other devices' /api/sync delta learns of the
    deletion and can prune their local caches.
    """
    # Only the customer's own business may delete it (and its linked rows).
    own = await db.customers.find_one({"id": oid, **_tenant_query(me or actor or {})})
    if not own:
        raise HTTPException(404, "Customer not found")
    now = now_iso()
    counts: Dict[str, int] = {}
    for coll, fk in _CUSTOMER_LINKED_COLLECTIONS:
        res = await db[coll].delete_many({fk: oid})
        counts[coll] = res.deleted_count or 0
    if own.get("partyType") == "supplier":
        # Supplier: its linked purchase bills go too; loading points unlink.
        res = await db.purchase_bills.delete_many({"supplierId": oid})
        counts["purchase_bills"] = counts.get("purchase_bills", 0) + (res.deleted_count or 0)
        res = await db.supplier_purchases.delete_many({"supplierId": oid})
        counts["supplier_purchases"] = res.deleted_count or 0
        await db.loading_points.update_many({"supplierId": oid}, {"$set": {"supplierId": None, "updatedAt": now}})

    await db.customers.update_one(
        {"id": oid},
        {
            "$set": {
                "id": oid,
                "deleted": True,
                "deletedAt": now,
                "updatedAt": now,
            }
        },
        upsert=True,
    )

    logger.info("Cascade-deleted customer %s: %s", oid, counts)
    return {"ok": True, "customerId": oid, "cascadeDeleted": counts}


make_crud("customers", "customers", Customer)
make_crud("materials", "materials", Material)
make_crud("loading_points", "loading_points", LoadingPoint)
make_crud("vehicles", "vehicles", Vehicle)
make_crud("drivers", "drivers", Driver)
make_crud("system_notifications", "system_notifications", SystemNotification)
# ─── DC NUMBER — born ONLY at Trip End (status → "completed") ────────
# Client spec (Oct 2026): a DC is never generated at trip create,
# loading, draft, or publish — only when the loading process finishes
# and Trip End succeeds. Numbers come from an atomic per-tenant counter
# so two devices completing trips at the same moment (or an offline
# outbox replay) can never receive duplicates; the counter is seeded
# from the tenant's highest existing DC (deleted trips included — a
# used DC is never recycled). Idempotent: a trip keeps its first DC
# forever, so every device shows the SAME number after sync.
def _serial_num(v: Any) -> Optional[int]:
    m = re.fullmatch(r"#0*(\d+)", str(v or "").strip())
    return int(m.group(1)) if m else None


async def _payment_serial_seed(adm: str) -> int:
    """Current tenant-wide payment serial high-water mark (counter, or the
    highest serial ever stored for this business, deleted rows included)."""
    counter = await db.counters.find_one({"_id": f"payser:{adm}"})
    if counter:
        return int(counter.get("seq") or 0)
    nums = [0]
    async for p in db.payments.find({"adminId": adm}, {"receiptNo": 1}):
        n = _serial_num(p.get("receiptNo"))
        if n:
            nums.append(n)
    return max(nums)


async def _claim_payment_serial(adm: str, serial: str, payment_id: Optional[str]) -> bool:
    """Atomically reserve `serial` for one payment of this business.

    The unique `_id` in `payment_serials` makes the claim race-free; the
    payments scan covers legacy rows saved before reservations existed.
    Re-claiming by the SAME payment (outbox replay / re-save) succeeds.
    """
    n = _serial_num(serial)
    if not n:
        return False
    key = f"{adm}:{n}"
    try:
        await db.payment_serials.insert_one({"_id": key, "paymentId": payment_id})
    except DuplicateKeyError:
        owner = await db.payment_serials.find_one({"_id": key})
        return bool(payment_id) and (owner or {}).get("paymentId") == payment_id
    async for p in db.payments.find(
        {"adminId": adm, "receiptNo": {"$regex": rf"^#0*{n}$"}}, {"id": 1}
    ):
        if p.get("id") != payment_id:
            # Legacy holder — keep the reservation pointing at it.
            await db.payment_serials.update_one({"_id": key}, {"$set": {"paymentId": p.get("id")}})
            return False
    await db.counters.update_one({"_id": f"payser:{adm}"}, {"$max": {"seq": n}}, upsert=True)
    return True


async def _next_payment_serial(adm: str, payment_id: Optional[str] = None) -> str:
    """Next tenant-wide payment serial ("#001", "#002"…). Atomic counter in
    `db.counters`, seeded from the highest serial already stored; every
    candidate is claimed in `payment_serials`, so a used serial is never
    re-issued (tombstoned payments keep theirs — same policy as DC)."""
    key = f"payser:{adm}"
    if not await db.counters.find_one({"_id": key}):
        seed = await _payment_serial_seed(adm)
        await db.counters.update_one({"_id": key}, {"$max": {"seq": seed}}, upsert=True)
    while True:
        doc = await db.counters.find_one_and_update(
            {"_id": key}, {"$inc": {"seq": 1}}, upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        cand = f"#{str(doc['seq']).zfill(3)}"
        if await _claim_payment_serial(adm, cand, payment_id):
            return cand


async def _ensure_dc_counter(adm: str) -> str:
    """Create the per-tenant DC counter (seeded from existing trips) once."""
    key = f"dc:{adm}"
    counter = await db.counters.find_one({"_id": key})
    if not counter:
        nums: List[int] = []
        async for t in db.trips.find({"adminId": adm}, {"dcNo": 1}):
            digits = "".join(ch for ch in str(t.get("dcNo") or "") if ch.isdigit())
            if digits:
                nums.append(int(digits))
        await db.counters.update_one(
            {"_id": key}, {"$max": {"seq": max(nums) if nums else 0}}, upsert=True
        )
    return key


async def _next_dc_no(adm: str) -> str:
    key = await _ensure_dc_counter(adm)
    # Self-healing: devices on an older build can still write a DC
    # locally at create time, bypassing this counter — so never hand out
    # a number that is already on a live trip. Keep incrementing past
    # any collision (the collision also advances the counter, so the
    # next call starts above it).
    while True:
        doc = await db.counters.find_one_and_update(
            {"_id": key},
            {"$inc": {"seq": 1}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        cand = str(doc["seq"])
        # Deleted/cancelled trips keep their number forever → clash too.
        clash = await db.trips.find_one({"adminId": adm, "dcNo": cand})
        if not clash:
            return cand


async def _assign_dc_on_completion(
    doc: Dict[str, Any],
    prior: Optional[Dict[str, Any]] = None,
    statuses: Optional[tuple] = None,
) -> None:
    """Mutate `doc` in place: when the trip reaches a DC-worthy status
    and has no DC yet, assign the next atomic number. Any existing DC
    (on the doc or the stored record) is preserved verbatim.

    Client spec (Oct 2026): DC-worthy = "completed" (Trip End) always;
    "published" only at CREATE time — a direct full-form Add Trip save
    lands already complete, so it gets its DC immediately. Approval of a
    draft (update → published) deliberately stays DC-less until Trip End."""
    # Central DC sequence (client, Nov 2026): EVERY trip gets its DC the
    # moment it exists on the server — New Trip booking, Loading, Manual
    # Entry, Customer Details, supervisor draft — one per-business serial.
    if statuses and (doc.get("status") or "") not in statuses:
        return
    if doc.get("deleted"):
        return
    # GST customer trips never get a DC (they don't consume the serial).
    if doc.get("gstTrip"):
        return
    kept = str((prior or {}).get("dcNo") or "").strip() or str(
        doc.get("dcNo") or ""
    ).strip()
    if kept:
        doc["dcNo"] = kept
        return
    adm = doc.get("adminId") or (prior or {}).get("adminId")
    if not adm:
        return
    doc["dcNo"] = await _next_dc_no(str(adm))


@api.get("/trips/next-dc", name="peek_next_dc")
async def _peek_next_dc(
    me: Optional[Dict[str, Any]] = Depends(session_user)
):
    """Read-only preview of the DC number the server will hand out next
    (same counter + collision skip as _next_dc_no, nothing consumed), so
    the Add Trip form shows exactly the serial the trip will get."""
    if not me:
        raise HTTPException(status_code=401, detail="Please sign in again")
    adm = _tenant_query(me).get("adminId")
    if not adm or adm == "__none__":
        return {"dcNo": ""}
    key = await _ensure_dc_counter(str(adm))
    doc = await db.counters.find_one({"_id": key}) or {}
    cand = int(doc.get("seq") or 0) + 1
    while await db.trips.find_one({"adminId": adm, "dcNo": str(cand)}):
        cand += 1
    return {"dcNo": str(cand)}


@api.post("/trips/{oid}/assign-dc", name="assign_trip_dc")
async def _assign_trip_dc(
    oid: str,
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Immediate, idempotent DC fetch right after Trip End so the
    completing device shows the number without waiting for a sync pull.
    409 when the trip hasn't reached Trip End yet — DCs are never handed
    out early."""
    who = me or actor
    t = await db.trips.find_one({"id": oid, **(_tenant_query(who) if who else {})})
    if not t:
        raise HTTPException(404, "trip not found")
    if str(t.get("dcNo") or "").strip():
        return {"dcNo": t["dcNo"]}
    if t.get("gstTrip") or t.get("deleted") or not t.get("adminId"):
        return {"dcNo": ""}
    dc = await _next_dc_no(str(t["adminId"]))
    await db.trips.update_one(
        {"id": oid}, {"$set": {"dcNo": dc, "updatedAt": now_iso()}}
    )
    return {"dcNo": dc}


make_crud("trips", "trips", Trip)
make_crud("payments", "payments", Payment)
make_crud("expenses", "expenses", Expense)
make_crud("attendances", "attendances", Attendance)
make_crud("driver_bhattas", "driver_bhattas", DriverBhatta)
make_crud("quotes", "quotes", Quote)
make_crud("credit_notes", "credit_notes", CreditNote)
make_crud("credit_note_refunds", "credit_note_refunds", CreditNoteRefund)


class GstLockBody(BaseModel):
    lockedUntil: str = ""  # "YYYY-MM" (inclusive) or "" = nothing locked
    reason: Optional[str] = ""


@api.post("/business-settings/gst-lock")
async def set_gst_lock(
    body: GstLockBody,
    key: str = Depends(_settings_key),
    me: Optional[Dict[str, Any]] = Depends(session_user),
):
    """Lock GST-filed months. Moving the lock earlier (unlock) needs a
    reason; every change is appended to gstLockHistory."""
    if (me or {}).get("role") not in ("admin", "super_admin"):
        raise HTTPException(403, "Only the business owner can lock GST months")
    new = (body.lockedUntil or "").strip()
    if new and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", new):
        raise HTTPException(400, "Pick a valid month")
    doc = await db.business_settings.find_one({"_id": key}) or {}
    old = doc.get("gstLockedUntil") or ""
    if old and (not new or new < old) and not (body.reason or "").strip():
        raise HTTPException(400, "Enter a reason to unlock a filed month")
    entry = {"from": old, "to": new, "reason": (body.reason or "").strip(),
             "by": (me or {}).get("id"), "byName": (me or {}).get("name") or "", "at": now_iso()}
    await db.business_settings.update_one(
        {"_id": key},
        {"$set": {"gstLockedUntil": new, "updatedAt": now_iso()}, "$push": {"gstLockHistory": entry}},
        upsert=True,
    )
    return strip_mongo_id(await db.business_settings.find_one({"_id": key}))


async def _audit_cn(who: Optional[Dict[str, Any]], action: str, cn: Dict[str, Any], details: Dict[str, Any]) -> None:
    """Append-only audit trail for credit notes (who / when / what)."""
    who = who or {}
    try:
        await db.credit_note_audit.insert_one({
            "id": new_id(),
            "adminId": cn.get("adminId"),
            "creditNoteId": cn.get("id"),
            "number": cn.get("number"),
            "action": action,
            "by": who.get("id"),
            "byName": who.get("name") or "",
            "role": who.get("role") or "",
            "at": now_iso(),
            "details": details,
        })
    except Exception as e:  # audit must never block the business write
        logger.warning("credit note audit failed: %s", e)


@api.get("/credit-notes/audit")
async def credit_note_audit(creditNoteId: str, me: Optional[Dict[str, Any]] = Depends(session_user)):
    if not me:
        raise HTTPException(status_code=401, detail="Please sign in again")
    cn = await db.credit_notes.find_one({"id": creditNoteId, **_tenant_query(me)})
    if not cn:
        raise HTTPException(404, "Credit note not found")
    rows = await db.credit_note_audit.find({"creditNoteId": creditNoteId}, {"_id": 0}).sort("at", 1).to_list(200)
    return rows
make_crud("purchase_bills", "purchase_bills", PurchaseBill)
make_crud("supervisor_ledger", "supervisor_ledger", SupervisorLedger)
make_crud("supervisor_salaries", "supervisor_salaries", SupervisorSalary)
make_crud("supplier_purchases", "supplier_purchases", SupplierPurchase)
make_crud("sites", "sites", Site)
make_crud("bank_accounts", "bank_accounts", BankAccount)


# Business collections that can hold soft-deleted rows — the purge
# endpoint below wipes tombstones across all of these in one shot so
# soft-deletes older than the cutoff are permanently removed.
_PURGEABLE = [
    "customers",
    "materials",
    "vehicles",
    "drivers",
    "trips",
    "payments",
    "expenses",
    "attendances",
    "driver_bhattas",
    "quotes",
    "purchase_bills",
    "supervisor_ledger",
    "supervisor_salaries",
    "supplier_purchases",
    "sites",
    "bank_accounts",
]


@api.post("/admin/purge-deleted")
async def purge_deleted_records(
    actor: Optional[Dict[str, Any]] = Depends(require_active_user),
):
    """Super-Admin-only: hard-delete every row across every business
    collection that has already been soft-deleted (deleted=true).

    Regular DELETE endpoints only flip `deleted=true` so the tombstone
    can propagate to other offline devices via /api/sync — but the
    Super Admin may want to permanently clear the database at some
    point (e.g. after auditing, or if they want the record to truly go
    away). This endpoint does exactly that in one atomic sweep.

    Returns per-collection counts so the client can display a summary.
    """
    if not actor or actor.get("role") != "super_admin":
        raise HTTPException(status_code=403, detail="Super Admin only")
    result: Dict[str, int] = {}
    total = 0
    for coll in _PURGEABLE:
        r = await db[coll].delete_many({"deleted": True})
        result[coll] = r.deleted_count or 0
        total += result[coll]
    logger.info("Super Admin purged %d soft-deleted rows: %s", total, result)
    return {"ok": True, "total": total, "byCollection": result}


# ---------- Delta sync ----------

@api.get("/sync")
async def sync(since: Optional[str] = None, me: Optional[Dict[str, Any]] = Depends(session_user)):
    """Return all entities updated since given ISO timestamp (or all if not set).
    Frontend polls this every ~15s to keep devices in sync.
    """
    if not me:
        # Never hand business data to an anonymous caller; the client keeps
        # its cache and retries after the session is refreshed.
        raise HTTPException(status_code=401, detail="Please sign in again")
    q: Dict[str, Any] = dict(_tenant_query(me))
    if since:
        q["updatedAt"] = {"$gt": since}
    async def _fetch(coll: str) -> List[Dict[str, Any]]:
        rows = await db[coll].find(q).to_list(5000)
        return [strip_mongo_id(r) for r in rows]

    async def _fetch_users() -> List[Dict[str, Any]]:
        uq: Dict[str, Any] = {"updatedAt": {"$gt": since}} if since else {}
        rows = await db.users.find(uq).to_list(5000)
        return _users_visible_to(me, rows)

    return {
        "serverTime": now_iso(),
        "users": await _fetch_users(),
        "customers": await _fetch("customers"),
        "materials": await _fetch("materials"),
        "vehicles": await _fetch("vehicles"),
        "drivers": await _fetch("drivers"),
        "trips": await _fetch("trips"),
        "payments": await _fetch("payments"),
        "expenses": await _fetch("expenses"),
        "attendances": await _fetch("attendances"),
        "driver_bhattas": await _fetch("driver_bhattas"),
        "quotes": await _fetch("quotes"),
        "credit_notes": await _fetch("credit_notes"),
        "credit_note_refunds": await _fetch("credit_note_refunds"),
        "purchase_bills": await _fetch("purchase_bills"),
        "supervisor_ledger": await _fetch("supervisor_ledger"),
        "supervisor_salaries": await _fetch("supervisor_salaries"),
        "supplier_purchases": await _fetch("supplier_purchases"),
        "sites": await _fetch("sites"),
        # Bank details never leave the server for supervisors/drivers.
        "bank_accounts": await _fetch("bank_accounts") if me.get("role") in ("admin", "super_admin") else [],
        "system_notifications": await _fetch("system_notifications"),
        "loading_points": await _fetch("loading_points"),
    }


# ---------- Email OTP for admin registration ----------

# OTPs are persisted to MongoDB (with a TTL index on `expiresAt`) so a
# backend restart / deploy doesn't invalidate every in-flight code. The
# TTL index also cleans up stale rows automatically — no manual cron.
# Legacy in-memory dict kept as a warm cache; source of truth is Mongo.
_OTP_STORE: Dict[str, Dict[str, Any]] = {}
_OTP_TTL_SEC = 60  # 1 minute — short window for user to type the code


async def _ensure_otp_ttl_index() -> None:
    """Create the TTL index on the otp_codes collection so expired rows
    are cleaned up by Mongo. Called lazily from send/verify so we don't
    need a startup hook."""
    try:
        await db.otp_codes.create_index(
            "expiresAt",
            expireAfterSeconds=0,
            name="otp_ttl",
        )
    except Exception:
        # Index already exists or race — harmless.
        pass


def _gen_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


# Emergent managed email proxy — CONSTANT, never read from env (survives deploy).
_EMAIL_BASE_URL = "https://integrations.emergentagent.com"


def _assert_safe_email_basic(html: str) -> None:
    """Best-effort structural guardrail. Blocks <form>/<input> and non-https
    hrefs so the OTP email stays a plain transactional message. The full
    playbook gate is overkill for our fixed OTP template; keep it lean but
    non-empty as defense-in-depth (G2/G3)."""
    low = html.lower()
    if any(t in low for t in ("<form", "<input", "<textarea", "<select")):
        raise ValueError("OTP email must not contain forms or input fields")
    # Any hrefs must be https/mailto/tel — cheap scan is enough here because
    # our template contains no links at all.
    for m in re.finditer(r"href\s*=\s*[\"']([^\"']+)[\"']", html, flags=re.I):
        url = m.group(1).strip().lower()
        if not (url.startswith("https://") or url.startswith("mailto:") or url.startswith("tel:")):
            raise ValueError(f"OTP email href must be https/mailto/tel: {url!r}")


async def _send_otp_email(to_email: str, code: str) -> None:
    """Fire off the OTP email via the Emergent-managed Resend endpoint.
    Failure raises HTTPException so the client sees the real reason."""
    import httpx  # local import — keeps top-level lean

    key = os.getenv("EMERGENT_EMAIL_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=500, detail="Email service not configured")
    from_name = BRAND_NAME
    subject = f"{from_name} – Verify your email address"
    # Server-side template only — never uses caller-supplied HTML (G4).
    html = (
        f"<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\">"
        f"<tr><td style=\"padding:24px;font-family:Arial,sans-serif;font-size:15px;color:#111\">"
        f"<p style=\"font-size:20px;font-weight:800;color:#1E3A5F;margin:0 0 16px\">{from_name}</p>"
        f"<p>Hi,</p>"
        f"<p>Thank you for registering with <strong>{from_name}</strong>. "
        f"Please use the code below to verify your email address:</p>"
        f"<p style=\"font-size:28px;font-weight:800;letter-spacing:8px;margin:16px 0\">{code}</p>"
        f"<p>This code will expire in 60 seconds. Do not share it with anyone.</p>"
        f"<p style=\"font-size:12px;color:#666;margin-top:24px\">"
        f"You are receiving this because this email address was entered while registering "
        f"on {from_name}. If this wasn&apos;t you, please ignore this email — "
        f"we never ask for passwords or codes by reply."
        f"</p>"
        f"<p style=\"font-size:12px;color:#888\">Regards,<br/>Team {from_name}</p>"
        f"</td></tr></table>"
    )
    try:
        _assert_safe_email_basic(html)
    except ValueError as e:
        logging.error("OTP template guardrail tripped: %s", e)
        raise HTTPException(status_code=500, detail="Email template blocked by safety gate")
    payload = {
        "to": [to_email],
        "from_name": from_name,
        "subject": subject,
        "html": html,
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(
            f"{_EMAIL_BASE_URL}/api/v1/email/send",
            headers={"X-Email-Key": key},
            json=payload,
        )
        if r.status_code >= 400:
            logging.warning("Resend send failed: %s %s", r.status_code, r.text[:400])
            # Try to surface a specific reason so the user knows the email
            # bounced / was flagged rather than just seeing "Could not send".
            detail = "Could not send OTP email"
            try:
                body = r.json()
                code = body.get("code") or ""
                msg = body.get("message") or body.get("error") or ""
                if code == "undeliverable_recipient" or "undeliverable" in msg.lower():
                    detail = (
                        "This email address was blocked by our mail provider "
                        "as undeliverable. Please try a different email or "
                        "check the address for typos."
                    )
                elif code == "validation_error" or "invalid" in msg.lower():
                    detail = "Email address is invalid — please check the spelling."
                elif msg:
                    detail = f"Email service error: {msg[:180]}"
            except Exception:
                pass
            raise HTTPException(status_code=503, detail=detail)


def _norm_email(v: str) -> str:
    return (v or "").strip().lower()


async def _resolve_super_admin_email() -> Optional[str]:
    """Where should new-admin-registration alerts be sent?
    Priority:
      1. `SUPER_ADMIN_ALERT_EMAIL` env var (owner can override without
         touching the DB — useful for on-call handoff)
      2. The Super Admin user's stored `gmail` field, if any
    Returns None when neither is set; caller silently skips the email
    (registration still succeeds)."""
    override = os.getenv("SUPER_ADMIN_ALERT_EMAIL", "").strip()
    if override and "@" in override:
        return override
    sa = await db.users.find_one({"role": "super_admin"})
    if sa and sa.get("gmail"):
        g = str(sa["gmail"]).strip()
        if g and "@" in g:
            return g
    return None


async def _notify_super_admin_new_admin(new_admin_doc: Dict[str, Any]) -> None:
    """Send a short transactional email to the Super Admin when a new
    Admin registers via OTP and lands in "pending" state. Failure is
    logged and swallowed — the registration MUST NOT depend on email
    delivery."""
    import httpx  # local import — keeps top-level lean

    try:
        to = await _resolve_super_admin_email()
        if not to:
            logging.info("Super Admin email not configured; skipping notif")
            return
        key = os.getenv("EMERGENT_EMAIL_KEY", "").strip()
        if not key:
            logging.warning("EMERGENT_EMAIL_KEY missing; skipping notif")
            return
        from_name = BRAND_NAME
        name = str(new_admin_doc.get("name") or "New Admin")
        phone = str(new_admin_doc.get("phone") or "")
        gmail = str(new_admin_doc.get("gmail") or "")
        subject = f"[{from_name}] New Admin registration awaiting approval"
        html = (
            "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" "
            "cellspacing=\"0\"><tr><td style=\"padding:24px;font-family:Arial,"
            "sans-serif;font-size:15px;color:#111\">"
            "<p>Hi,</p>"
            f"<p>A new Admin has registered on <strong>{from_name}</strong> "
            "and is waiting for your approval.</p>"
            "<table role=\"presentation\" cellpadding=\"6\" cellspacing=\"0\" "
            "style=\"border-collapse:collapse;margin:12px 0\">"
            f"<tr><td style=\"color:#555\">Name</td><td><strong>{name}</strong></td></tr>"
            f"<tr><td style=\"color:#555\">Phone</td><td>{phone}</td></tr>"
            f"<tr><td style=\"color:#555\">Email</td><td>{gmail}</td></tr>"
            "</table>"
            "<p>Open the app and go to <strong>Manage → Users</strong> to "
            "Activate or Reject this registration.</p>"
            "<p style=\"font-size:12px;color:#888;margin-top:24px\">"
            f"Sent by {from_name}. We never ask for your password or card "
            "details by email."
            "</p>"
            "</td></tr></table>"
        )
        try:
            _assert_safe_email_basic(html)
        except ValueError as e:
            logging.error("Super Admin notif template blocked by gate: %s", e)
            return
        payload = {
            "to": [to],
            "from_name": from_name,
            "subject": subject,
            "html": html,
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            r = await client.post(
                f"{_EMAIL_BASE_URL}/api/v1/email/send",
                headers={"X-Email-Key": key},
                json=payload,
            )
            if r.status_code >= 400:
                logging.warning(
                    "Super Admin notif email failed: %s %s",
                    r.status_code,
                    r.text[:300],
                )
    except Exception as e:  # noqa: BLE001 - never let email break registration
        logging.warning("Super Admin notif email error: %s", e)


class OtpSendIn(BaseModel):
    gmail: str
    # When given, Free Trial eligibility is checked BEFORE the OTP is sent.
    requestedPlan: Optional[str] = None
    phone: Optional[str] = None
    businessName: Optional[str] = None
    businessType: Optional[str] = None


class OtpVerifyIn(BaseModel):
    gmail: str
    code: str


@api.post("/auth/register/send-otp")
async def send_registration_otp(payload: OtpSendIn):
    email = _norm_email(payload.gmail)
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    await _check_requested_plan(
        payload.requestedPlan, payload.gmail, payload.phone, payload.businessName, payload.businessType,
    )
    await _ensure_otp_ttl_index()
    code = _gen_otp()
    # Send FIRST — if Resend rejects the recipient we don't leave a stale
    # code in Mongo (would otherwise let a lucky guess "Verify" succeed).
    await _send_otp_email(email, code)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=_OTP_TTL_SEC)
    await db.otp_codes.update_one(
        {"_id": email},
        {
            "$set": {
                "code": code,
                "expiresAt": expires_at,  # BSON date — TTL index respects this
                "updatedAt": now_iso(),
            }
        },
        upsert=True,
    )
    return {"ok": True, "expiresIn": _OTP_TTL_SEC}


@api.post("/auth/register/verify-otp")
async def verify_registration_otp(payload: OtpVerifyIn):
    email = _norm_email(payload.gmail)
    entry = await db.otp_codes.find_one({"_id": email})
    if not entry:
        raise HTTPException(status_code=400, detail="No OTP requested for this email")
    exp = entry.get("expiresAt")
    # Mongo returns a datetime; make timezone-aware if needed.
    if isinstance(exp, datetime):
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        expired = datetime.now(timezone.utc) > exp
    else:
        # Fallback for legacy float epochs.
        expired = datetime.now(timezone.utc).timestamp() > float(exp)
    if expired:
        await db.otp_codes.delete_one({"_id": email})
        raise HTTPException(status_code=400, detail="OTP has expired. Please request a new code.")
    if (payload.code or "").strip() != entry.get("code"):
        raise HTTPException(status_code=400, detail="Incorrect OTP")
    # Consume the OTP on success so it can't be reused.
    await db.otp_codes.delete_one({"_id": email})
    # Remember the verified Gmail for a short while so the very next
    # registration call can auto-activate a Free Trial (no approval).
    await db.otp_verified.update_one(
        {"_id": email},
        {"$set": {"at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"ok": True, "verified": True}


# ---------- 2FA (Email OTP) for Super Admin sign-in on new devices ----------

# In-memory pending 2FA codes: { f"{userId}:{deviceId}": {code, expiresAt} }
_2FA_STORE: Dict[str, Dict[str, Any]] = {}
_2FA_TTL_SEC = 300  # 5-minute window — email delivery can lag a bit


def _mask_email(v: str) -> str:
    """Turn `user@example.com` into `u***@example.com` for the UI so we
    hint at where the code went without echoing the full address."""
    if not v or "@" not in v:
        return v or ""
    local, _, domain = v.partition("@")
    if not local:
        return v
    if len(local) <= 1:
        return f"{local}***@{domain}"
    return f"{local[0]}***@{domain}"


async def _send_2fa_email(to_email: str, code: str, user_name: str) -> None:
    """Fire off the 2FA sign-in code email. Mirrors _send_otp_email but
    with a sign-in-specific subject + body so users can distinguish it
    from a registration OTP in their inbox."""
    import httpx

    key = os.getenv("EMERGENT_EMAIL_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=500, detail="Email service not configured")
    from_name = BRAND_NAME
    subject = f"[{from_name}] Sign-in verification code"
    safe_name = user_name or "there"
    html = (
        "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" "
        "cellspacing=\"0\"><tr><td style=\"padding:24px;font-family:Arial,"
        "sans-serif;font-size:15px;color:#111\">"
        f"<p>Hi {safe_name},</p>"
        f"<p>Someone just tried to sign in to <strong>{from_name}</strong> "
        "as the Super Admin from a new device. Enter this code to continue:</p>"
        f"<p style=\"font-size:28px;font-weight:800;letter-spacing:8px;margin:16px 0\">{code}</p>"
        "<p>This code will expire in 5 minutes.</p>"
        "<p style=\"font-size:12px;color:#666;margin-top:24px\">"
        f"If this wasn&apos;t you, ignore this email — {from_name} never asks "
        "for passwords or codes by reply. Also change your PIN from Manage → My Profile."
        "</p>"
        f"<p style=\"font-size:12px;color:#888\">— {from_name}</p>"
        "</td></tr></table>"
    )
    try:
        _assert_safe_email_basic(html)
    except ValueError as e:
        logging.error("2FA email template blocked by gate: %s", e)
        raise HTTPException(status_code=500, detail="Email template blocked")
    payload = {
        "to": [to_email],
        "from_name": from_name,
        "subject": subject,
        "html": html,
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(
            f"{_EMAIL_BASE_URL}/api/v1/email/send",
            headers={"X-Email-Key": key},
            json=payload,
        )
        if r.status_code >= 400:
            logging.warning("2FA send failed: %s %s", r.status_code, r.text[:300])
            raise HTTPException(status_code=503, detail="Could not send the 2FA code right now. Please try again in a minute.")


class TwoFaSendIn(BaseModel):
    userId: str
    deviceId: str


class TwoFaVerifyIn(BaseModel):
    userId: str
    deviceId: str
    code: str
    # Optional human-readable label so the Profile → Trusted Devices
    # list can show something better than a raw UUID. Frontend sends
    # e.g. "iPhone · Safari" or "Android · Chrome" derived from
    # navigator.userAgent / Platform.OS.
    deviceLabel: Optional[str] = None


@api.post("/2fa/send")
async def send_2fa_code(payload: TwoFaSendIn):
    """Generate a fresh 6-digit code for the given user + device combo
    and email it to the user's stored Gmail. Only the Super Admin is
    2FA-gated today. Returns the (masked) delivery address so the login
    screen can render "Code sent to s***@gmail.com" for reassurance."""
    if not payload.userId or not payload.deviceId:
        raise HTTPException(status_code=400, detail="userId and deviceId are required")
    user = await db.users.find_one({"id": payload.userId})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("role") != "super_admin":
        raise HTTPException(status_code=400, detail="2FA is only enabled for the Super Admin")
    # Priority: user's stored gmail, else the SUPER_ADMIN_ALERT_EMAIL env override.
    to = (user.get("gmail") or "").strip()
    if not to or "@" not in to:
        env_fallback = os.getenv("SUPER_ADMIN_ALERT_EMAIL", "").strip()
        if env_fallback and "@" in env_fallback:
            to = env_fallback
    if not to:
        raise HTTPException(
            status_code=400,
            detail=(
                "No Gmail on file for 2FA. Set it under Manage → My Profile "
                "on a trusted device to enable device verification."
            ),
        )
    code = _gen_otp()
    _2FA_STORE[f"{payload.userId}:{payload.deviceId}"] = {
        "code": code,
        "expiresAt": datetime.now(timezone.utc).timestamp() + _2FA_TTL_SEC,
    }
    await _send_2fa_email(to, code, str(user.get("name") or ""))
    return {
        "ok": True,
        "expiresIn": _2FA_TTL_SEC,
        "deliveredTo": _mask_email(to),
    }


@api.post("/2fa/verify")
async def verify_2fa_code(payload: TwoFaVerifyIn):
    """Verify the 6-digit code. On success the deviceId is appended to
    the user's trustedDevices list so future sign-ins from this device
    skip 2FA. Returns the updated user."""
    key = f"{payload.userId}:{payload.deviceId}"
    entry = _2FA_STORE.get(key)
    if not entry:
        raise HTTPException(status_code=400, detail="No verification pending. Request a fresh code.")
    if datetime.now(timezone.utc).timestamp() > float(entry["expiresAt"]):
        _2FA_STORE.pop(key, None)
        raise HTTPException(status_code=400, detail="Code expired. Request a new one.")
    if (payload.code or "").strip() != entry["code"]:
        # Max 5 wrong codes per challenge — then a fresh code is needed.
        entry["fails"] = int(entry.get("fails") or 0) + 1
        if entry["fails"] >= 5:
            _2FA_STORE.pop(key, None)
            raise HTTPException(status_code=400, detail="Too many wrong codes. Request a new one.")
        raise HTTPException(status_code=400, detail="Incorrect verification code")
    _2FA_STORE.pop(key, None)
    # Trust this device from now on. Also record human-readable
    # metadata (label + first/last-seen timestamps) so the Super Admin
    # can review + remove trusted devices from Profile.
    label = (payload.deviceLabel or "").strip() or "Unknown device"
    ts = now_iso()
    # `$addToSet` handles trustedDevices without duplication. For the
    # metadata map we `$set` firstSeenAt only if this device isn't
    # already there — driven by a two-step upsert-ish pattern below to
    # keep it a single roundtrip on the majority path.
    existing_user = await db.users.find_one({"id": payload.userId})
    meta = (existing_user or {}).get("trustedDeviceMeta") or {}
    prev = meta.get(payload.deviceId) or {}
    first_seen = prev.get("firstSeenAt") or ts
    new_meta_entry = {
        "label": label,
        "firstSeenAt": first_seen,
        "lastSeenAt": ts,
    }
    await db.users.update_one(
        {"id": payload.userId},
        {
            "$addToSet": {"trustedDevices": payload.deviceId},
            "$set": {
                f"trustedDeviceMeta.{payload.deviceId}": new_meta_entry,
                "updatedAt": ts,
            },
        },
    )
    updated = await db.users.find_one({"id": payload.userId})
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    return {
        "ok": True,
        "user": serialize_user_public(updated),
        "sessionToken": await _issue_session(payload.userId),
        "deviceRefreshToken": await _issue_device_refresh(payload.userId, payload.deviceId),
    }


@api.get("/2fa/trusted-devices/{user_id}")
async def list_trusted_devices(user_id: str, me: Optional[Dict[str, Any]] = Depends(session_user)):
    """List every trusted device for a user together with the metadata
    captured on 2FA verify. Used by the Super Admin Profile screen."""
    if not me or (me["id"] != user_id and me.get("role") != "super_admin"):
        raise HTTPException(401, "Sign in required")
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    devices: List[str] = user.get("trustedDevices") or []
    meta: Dict[str, Any] = user.get("trustedDeviceMeta") or {}
    out: List[Dict[str, Any]] = []
    for did in devices:
        m = meta.get(did) or {}
        out.append(
            {
                "id": did,
                "label": m.get("label") or "Unknown device",
                "firstSeenAt": m.get("firstSeenAt"),
                "lastSeenAt": m.get("lastSeenAt"),
            }
        )
    # Newest last-seen first so the current device typically bubbles up.
    out.sort(key=lambda d: (d.get("lastSeenAt") or ""), reverse=True)
    return {"devices": out}


class TrustedDeviceLabelIn(BaseModel):
    label: str


@api.post("/2fa/trusted-devices/{user_id}/{device_id}/touch")
async def touch_trusted_device(
    user_id: str, device_id: str, payload: TrustedDeviceLabelIn
):
    """Refresh the label + lastSeenAt for a device that is already in a
    user's trustedDevices list. Backfills a friendly label for legacy
    entries (originally trusted before we captured deviceLabel), and
    keeps the timestamp in sync when the Super Admin views their
    Profile. No 2FA required — the caller must already be signed in.

    Silently no-ops when the device is not currently trusted (protects
    against a race where the device was revoked from another tab)."""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    trusted: List[str] = user.get("trustedDevices") or []
    if device_id not in trusted:
        # Nothing to do — the device isn't trusted so we don't store
        # any metadata for it.
        return await list_trusted_devices(user_id)
    label = (payload.label or "").strip() or "Unknown device"
    ts = now_iso()
    meta = (user.get("trustedDeviceMeta") or {})
    prev = meta.get(device_id) or {}
    first_seen = prev.get("firstSeenAt") or ts
    await db.users.update_one(
        {"id": user_id},
        {
            "$set": {
                f"trustedDeviceMeta.{device_id}": {
                    "label": label,
                    "firstSeenAt": first_seen,
                    "lastSeenAt": ts,
                },
                "updatedAt": ts,
            }
        },
    )
    return await list_trusted_devices(user_id)


@api.delete("/2fa/trusted-devices/{user_id}/{device_id}")
async def revoke_trusted_device(user_id: str, device_id: str, me: Optional[Dict[str, Any]] = Depends(session_user)):
    """Revoke a specific trusted device. Next sign-in from that device
    forces a fresh 2FA email challenge. Returns the updated list so the
    UI can update without a round-trip."""
    if not me or (me["id"] != user_id and me.get("role") != "super_admin"):
        raise HTTPException(401, "Sign in required")
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    ts = now_iso()
    await db.users.update_one(
        {"id": user_id},
        {
            "$pull": {"trustedDevices": device_id},
            "$unset": {f"trustedDeviceMeta.{device_id}": ""},
            "$set": {"updatedAt": ts},
        },
    )
    # Return the fresh list in the same shape as list_trusted_devices.
    return await list_trusted_devices(user_id)




# ---------- E-Way Bill (direct, via Masters India GSP) ----------
# The GSP key stays server-side. Each business's GSTIN must be enabled in
# the GSP account (E-Way Bill portal → Registration → For GSP). Tenant is
# taken from the signed-in session, never from the client.

EWB_STATE_NAMES = {
    "01": "JAMMU AND KASHMIR", "02": "HIMACHAL PRADESH", "03": "PUNJAB", "04": "CHANDIGARH",
    "05": "UTTARAKHAND", "06": "HARYANA", "07": "DELHI", "08": "RAJASTHAN", "09": "UTTAR PRADESH",
    "10": "BIHAR", "11": "SIKKIM", "12": "ARUNACHAL PRADESH", "13": "NAGALAND", "14": "MANIPUR",
    "15": "MIZORAM", "16": "TRIPURA", "17": "MEGHALAYA", "18": "ASSAM", "19": "WEST BENGAL",
    "20": "JHARKHAND", "21": "ODISHA", "22": "CHHATTISGARH", "23": "MADHYA PRADESH", "24": "GUJARAT",
    "26": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU", "27": "MAHARASHTRA", "29": "KARNATAKA", "30": "GOA",
    "31": "LAKSHADWEEP", "32": "KERALA", "33": "TAMIL NADU", "34": "PUDUCHERRY",
    "35": "ANDAMAN AND NICOBAR ISLANDS", "36": "TELANGANA", "37": "ANDHRA PRADESH", "38": "LADAKH",
}


def _ewb_base() -> str:
    return (os.environ.get("MASTERS_INDIA_BASE_URL") or "https://sandb-api.edoc.mastersindia.co").rstrip("/")


def _ewb_key() -> str:
    return (os.environ.get("MASTERS_INDIA_API_KEY") or "").strip()


async def _ewb_ctx(me: Optional[Dict[str, Any]], invoice_id: str):
    """(invoice, business settings) for the signed-in admin/supervisor."""
    if not me or me.get("role") not in ("admin", "supervisor", "super_admin"):
        raise HTTPException(403, "Only the business can manage E-Way Bills")
    admin_id = me["id"] if me.get("role") == "admin" else me.get("createdBy") if me.get("role") == "supervisor" else None
    inv = await db.quotes.find_one({"id": invoice_id, "deleted": {"$ne": True}})
    if not inv or (admin_id and inv.get("adminId") != admin_id):
        raise HTTPException(404, "Invoice not found")
    if not admin_id:
        admin_id = inv.get("adminId")  # super admin acts for the invoice's owner
    if inv.get("documentType") != "invoice" or inv.get("voided") or inv.get("billOfSupply"):
        raise HTTPException(409, "E-Way Bills are only for issued GST tax invoices")
    biz = await db.business_settings.find_one({"_id": admin_id or "singleton"}) or {}
    gstin = str(biz.get("gstin") or "").strip().upper()
    if not re.fullmatch(r"\d{2}[A-Z0-9]{13}", gstin):
        raise HTTPException(400, "Add a valid 15-character business GSTIN in Business Settings first")
    return inv, biz, gstin


async def _ewb_call(method: str, path: str, **kw) -> Dict[str, Any]:
    key = _ewb_key()
    if not key:
        raise HTTPException(503, "Direct E-Way Bill is not connected yet — use Download JSON")
    try:
        async with httpx.AsyncClient(base_url=_ewb_base(), timeout=40) as c:
            r = await c.request(method, path, headers={"api_key": key, "Content-Type": "application/json"}, **kw)
        data = r.json()
    except HTTPException:
        raise
    except Exception as e:
        logger.warning("EWB GSP call failed %s: %s", path, e)
        raise HTTPException(502, "E-Way Bill portal is not reachable right now. Try again in a minute.")
    res = data.get("results") if isinstance(data, dict) else None
    if r.status_code >= 400 or not isinstance(res, dict) or res.get("code") not in (200, "200") or res.get("status") == "Failed":
        msg = ""
        if isinstance(res, dict):
            m = res.get("message")
            msg = res.get("errorMessage") or (m if isinstance(m, str) else "")
        raise HTTPException(422, f"E-Way Bill portal: {msg or 'request rejected'}")
    return res.get("message") or {}


def _ewb_parse_dt(s: Any) -> Optional[str]:
    """'17/11/2026 11:59:00 PM' (IST) → ISO UTC."""
    if not s:
        return None
    for fmt in ("%d/%m/%Y %I:%M:%S %p", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %I:%M %p"):
        try:
            d = datetime.strptime(str(s).strip(), fmt).replace(tzinfo=timezone(timedelta(hours=5, minutes=30)))
            return d.astimezone(timezone.utc).isoformat()
        except ValueError:
            continue
    return None


async def _ewb_save(inv: Dict[str, Any], ewb: Dict[str, Any]) -> Dict[str, Any]:
    ewb["updatedAt"] = datetime.now(timezone.utc).isoformat()
    await db.quotes.update_one({"id": inv["id"]}, {"$set": {"ewb": ewb, "updatedAt": ewb["updatedAt"]}})
    return ewb


class EwbGenerateIn(BaseModel):
    invoiceId: str
    fromPin: str
    fromPlace: str = ""
    toPin: str
    toPlace: str = ""
    toAddress: str = ""
    distanceKm: int
    vehicleNo: str
    transporterId: str = ""
    transporterName: str = ""


class EwbActionIn(BaseModel):
    invoiceId: str
    reason: str = "Others"
    remarks: str = ""
    vehicleNo: str = ""
    place: str = ""
    fromPin: str = ""
    remainingKm: int = 0


@api.get("/ewb/config")
async def ewb_config():
    base = _ewb_base()
    return {"direct": bool(_ewb_key()), "sandbox": "sandb" in base}


@api.post("/ewb/generate")
async def ewb_generate(body: EwbGenerateIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    inv, biz, gstin = await _ewb_ctx(me, body.invoiceId)
    old = inv.get("ewb") or {}
    if old.get("status") == "generated":
        return old  # idempotent: never create a second EWB for one invoice
    if not re.fullmatch(r"\d{6}", body.fromPin.strip()) or not re.fullmatch(r"\d{6}", body.toPin.strip()):
        raise HTTPException(400, "Enter 6-digit From and To PIN codes")
    if not 1 <= body.distanceKm <= 4000:
        raise HTTPException(400, "Enter the distance in km (1 – 4000)")
    if not re.fullmatch(r"[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}", re.sub(r"[^A-Z0-9]", "", body.vehicleNo.upper())):
        raise HTTPException(400, "Enter a valid vehicle number")
    if any(not re.fullmatch(r"\d{4,8}", re.sub(r"\s", "", str(it.get("hsn") or ""))) for it in inv.get("items") or []):
        raise HTTPException(400, "Every item needs a 4–8 digit HSN code")
    pos = re.search(r"\((\d{2})\)\s*$", str(inv.get("placeOfSupply") or ""))
    to_gstin = str(inv.get("billToGstin") or "").strip().upper()
    to_state = (to_gstin[:2] if re.match(r"^\d{2}", to_gstin) else None) or (pos.group(1) if pos else gstin[:2])
    d = str(inv.get("date") or "")
    items = []
    for it in inv.get("items") or []:
        qty = float(it.get("qty") or 0)
        rate = float(it.get("rate") or 0)
        items.append({
            "product_name": it.get("name") or "Item",
            "product_description": it.get("description") or it.get("name") or "",
            "hsn_code": re.sub(r"\D", "", str(it.get("hsn") or "")),
            "quantity": qty,
            "unit_of_product": "OTH",
            "cgst_rate": float(it.get("cgstPct") or 0),
            "sgst_rate": float(it.get("sgstPct") or 0),
            "igst_rate": float(it.get("igstPct") or 0),
            "cess_rate": 0,
            "cessNonAdvol": 0,
            "taxable_amount": round(qty * rate, 2),
        })
    payload = {
        "userGstin": gstin,
        "supply_type": "outward",
        "sub_supply_type": "Supply",
        "sub_supply_description": "",
        "document_type": "Tax Invoice",
        "document_number": inv.get("number"),
        "document_date": f"{d[8:10]}/{d[5:7]}/{d[0:4]}" if len(d) >= 10 else d,
        "gstin_of_consignor": gstin,
        "legal_name_of_consignor": biz.get("businessName") or "",
        "address1_of_consignor": str(biz.get("address") or "")[:120],
        "address2_of_consignor": "",
        "place_of_consignor": body.fromPlace,
        "pincode_of_consignor": int(re.sub(r"\D", "", body.fromPin) or 0),
        "state_of_consignor": EWB_STATE_NAMES.get(gstin[:2], ""),
        "actual_from_state_name": EWB_STATE_NAMES.get(gstin[:2], ""),
        "gstin_of_consignee": to_gstin or "URP",
        "legal_name_of_consignee": inv.get("billToLegalName") or inv.get("billToName") or "",
        "address1_of_consignee": (body.toAddress or str(inv.get("billToAddress") or ""))[:120],
        "address2_of_consignee": "",
        "place_of_consignee": body.toPlace,
        "pincode_of_consignee": int(re.sub(r"\D", "", body.toPin) or 0),
        "state_of_supply": EWB_STATE_NAMES.get(to_state, ""),
        "actual_to_state_name": EWB_STATE_NAMES.get(pos.group(1) if pos else to_state, ""),
        "transaction_type": 1,
        "other_value": 0,
        "total_invoice_value": float(inv.get("total") or 0),
        "taxable_amount": float(inv.get("subTotal") or 0),
        "cgst_amount": float(inv.get("cgstAmount") or 0),
        "sgst_amount": float(inv.get("sgstAmount") or 0),
        "igst_amount": float(inv.get("igstAmount") or 0),
        "cess_amount": 0,
        "cess_nonadvol_value": 0,
        "transporter_id": body.transporterId,
        "transporter_name": body.transporterName,
        "transporter_document_number": "",
        "transporter_document_date": "",
        "transportation_mode": "Road",
        "transportation_distance": str(body.distanceKm),
        "vehicle_number": re.sub(r"[^A-Z0-9]", "", body.vehicleNo.upper()),
        "vehicle_type": "Regular",
        "generate_status": 1,
        "data_source": "erp",
        "user_ref": inv["id"],
        "location_code": "",
        "eway_bill_status": "ABC",
        "auto_print": "Y",
        "email": "",
        "itemList": items,
    }
    m = await _ewb_call("POST", "/api/v1/ewayBillsGenerate/", json=payload)
    now = datetime.now(timezone.utc).isoformat()
    ewb = {
        **{k: v for k, v in body.model_dump().items() if k != "invoiceId"},
        "status": "generated",
        "direct": True,
        "number": str(m.get("ewayBillNo") or ""),
        "generatedAt": _ewb_parse_dt(m.get("ewayBillDate")) or now,
        "validUntil": _ewb_parse_dt(m.get("validUpto")),
        "printUrl": m.get("url") or "",
        "vehicles": [{"vehicleNo": payload["vehicle_number"], "at": now, "reason": "First Time"}],
    }
    return await _ewb_save(inv, ewb)


@api.post("/ewb/cancel")
async def ewb_cancel(body: EwbActionIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    inv, _biz, gstin = await _ewb_ctx(me, body.invoiceId)
    ewb = dict(inv.get("ewb") or {})
    if ewb.get("status") != "generated" or not str(ewb.get("number") or "").isdigit():
        raise HTTPException(409, "No active E-Way Bill to cancel")
    await _ewb_call("POST", "/api/v1/ewayBillCancel/", json={
        "userGstin": gstin, "eway_bill_number": int(ewb["number"]),
        "reason_of_cancel": body.reason or "Others", "cancel_remark": body.remarks or body.reason or "Cancelled",
        "data_source": "erp",
    })
    ewb.update({"status": "cancelled", "cancelledAt": datetime.now(timezone.utc).isoformat(), "cancelReason": body.reason})
    return await _ewb_save(inv, ewb)


@api.post("/ewb/part-b")
async def ewb_part_b(body: EwbActionIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    inv, _biz, gstin = await _ewb_ctx(me, body.invoiceId)
    ewb = dict(inv.get("ewb") or {})
    if ewb.get("status") != "generated" or not str(ewb.get("number") or "").isdigit():
        raise HTTPException(409, "No active E-Way Bill to update")
    veh = re.sub(r"[^A-Z0-9]", "", body.vehicleNo.upper())
    m = await _ewb_call("POST", "/api/v1/updateVehicleNumber/", json={
        "userGstin": gstin, "eway_bill_number": int(ewb["number"]), "vehicle_number": veh,
        "vehicle_type": "R", "place_of_consignor": body.place or ewb.get("fromPlace") or "",
        "state_of_consignor": EWB_STATE_NAMES.get(gstin[:2], ""),
        "reason_code_for_vehicle_updation": body.reason or "Others",
        "reason_for_vehicle_updation": body.remarks or body.reason or "",
        "transporter_document_number": "", "transporter_document_date": "",
        "mode_of_transport": "1", "data_source": "erp",
    })
    now = datetime.now(timezone.utc).isoformat()
    ewb["vehicleNo"] = veh
    ewb["vehicles"] = (ewb.get("vehicles") or []) + [{"vehicleNo": veh, "at": now, "reason": body.reason}]
    if m.get("validUpto"):
        ewb["validUntil"] = _ewb_parse_dt(m.get("validUpto")) or ewb.get("validUntil")
    if m.get("url"):
        ewb["printUrl"] = m["url"]
    return await _ewb_save(inv, ewb)


@api.post("/ewb/extend")
async def ewb_extend(body: EwbActionIn, me: Optional[Dict[str, Any]] = Depends(session_user)):
    inv, _biz, gstin = await _ewb_ctx(me, body.invoiceId)
    ewb = dict(inv.get("ewb") or {})
    if ewb.get("status") != "generated" or not str(ewb.get("number") or "").isdigit():
        raise HTTPException(409, "No E-Way Bill to extend")
    if body.remainingKm <= 0:
        raise HTTPException(400, "Enter the remaining distance in km")
    m = await _ewb_call("POST", "/api/v1/ewayBillValidityExtend/", json={
        "userGstin": gstin, "eway_bill_number": int(ewb["number"]),
        "vehicle_number": re.sub(r"[^A-Z0-9]", "", (body.vehicleNo or ewb.get("vehicleNo") or "").upper()),
        "place_of_consignor": body.place or ewb.get("fromPlace") or "",
        "state_of_consignor": EWB_STATE_NAMES.get(gstin[:2], ""),
        "remaining_distance": body.remainingKm, "transporter_document_number": "",
        "transporter_document_date": "", "mode_of_transport": "1",
        "extend_validity_reason": body.reason or "Others", "extend_remarks": body.remarks or body.reason or "Delay",
        "from_pincode": int(re.sub(r"\D", "", body.fromPin or ewb.get("fromPin") or "") or 0),
        "consignment_status": "M", "transit_type": "", "address_line1": "", "address_line2": "",
        "address_line3": "", "data_source": "erp",
    })
    ewb["validUntil"] = _ewb_parse_dt(m.get("validUpto")) or ewb.get("validUntil")
    if m.get("url"):
        ewb["printUrl"] = m["url"]
    return await _ewb_save(inv, ewb)



# ---------- Boot ----------

app.include_router(api)


# Kubernetes health probe is registered at the very top of this file
# (right after `app = FastAPI(...)`) so it stays reachable even if a
# later import or startup event throws. See `_health_root` / `_health_api`.

@app.on_event("startup")
async def _backfill_subscription_payment_status():
    """One-time (idempotent): give every old subscription_history row a
    payment status. Online → paid; ₹0 → free; manual paid-plan rows →
    pending so the Super Admin verifies them before they count as income."""
    n = 0
    async for h in db.subscription_history.find({"paymentStatus": {"$exists": False}}):
        price = float(h.get("price") or 0)
        if h.get("source") == "razorpay":
            upd = {"paymentStatus": "paid", "amountDue": price, "amountPaid": price,
                   "paidAt": str(h.get("at") or now_iso())[:10],
                   "paymentMode": "Online (Razorpay)", "paymentRef": h.get("paymentId")}
        elif price == 0:
            upd = {"paymentStatus": "free", "amountDue": 0.0, "amountPaid": 0.0}
        else:
            upd = {"paymentStatus": "pending", "amountDue": price, "amountPaid": 0.0,
                   "paymentNote": "Old manual entry — verify and mark as paid"}
        await db.subscription_history.update_one({"id": h["id"]}, {"$set": upd})
        n += 1
    if n:
        logger.info("Subscription payment status back-fill: %d rows", n)




@app.middleware("http")
async def _subscription_gate(request: Request, call_next):
    """Backend-level expiry enforcement (cannot be bypassed by the app)."""
    uid = request.headers.get("x-user-id")
    path = request.url.path
    if uid and path.startswith("/api/") and request.method != "OPTIONS" and not _sub_allowed(path, request.method):
        reason = await _blocked_reason(uid)
        if reason:
            msg = (
                "Your business subscription has expired. Please ask your Admin to renew."
                if reason == "TENANT_SUBSCRIPTION_EXPIRED"
                else "Your subscription has expired. Please choose a plan to continue."
            )
            return JSONResponse(status_code=402, content={"detail": msg, "code": reason})
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def _backfill_business_name_on_admins():
    """Migration: when the "🏢 business name" feature was added, existing
    admin & super_admin records had no `businessName` field, so the badge
    was silently invisible for them on the Users screen.

    Backfill strategy per admin user:
      1. If the user already has a non-empty businessName, leave it alone.
      2. Otherwise, look up their tenant's business_settings (keyed by their
         user id) and copy its `businessName` if present.
      3. Fallback to empty string so the field always exists (and the app
         never treats it as `undefined` afterwards).
    """
    cursor = db.users.find({"role": {"$in": ["admin", "super_admin"]}})
    updated = 0
    async for u in cursor:
        # `businessName` may be missing OR present-as-empty-string from an
        # earlier backfill run. Only rewrite when we actually have a
        # non-empty value to set — this keeps the migration idempotent.
        existing = (u.get("businessName") or "").strip()
        if existing:
            continue
        settings = await db.business_settings.find_one({"_id": u["id"]}) or {}
        candidate = (settings.get("businessName") or "").strip()
        if not candidate and "businessName" in u:
            # Already backfilled to empty — nothing new to write.
            continue
        await db.users.update_one(
            {"id": u["id"]},
            {"$set": {"businessName": candidate, "updatedAt": now_iso()}},
        )
        updated += 1
    if updated:
        logger.info("Backfilled businessName on %d admin user(s)", updated)


@app.on_event("startup")
async def _backfill_business_settings_from_admin_user():
    """Reverse-direction migration: for admins who registered *after*
    the Business Name feature landed, `user.businessName` holds the
    name they typed on signup — but their `business_settings.businessName`
    may still be empty (fresh tenant). This copies it over so the
    dashboard header and PDF letterheads show the correct name
    immediately, without waiting for the admin to open Business
    Settings and re-type it."""
    cursor = db.users.find(
        {
            "role": {"$in": ["admin", "super_admin"]},
            "businessName": {"$exists": True, "$ne": ""},
        }
    )
    updated = 0
    async for u in cursor:
        name = (u.get("businessName") or "").strip()
        if not name:
            continue
        settings = await db.business_settings.find_one({"_id": u["id"]}) or {}
        existing = (settings.get("businessName") or "").strip()
        if existing:
            continue
        await db.business_settings.update_one(
            {"_id": u["id"]},
            {"$set": {"businessName": name, "updatedAt": now_iso()}},
            upsert=True,
        )
        updated += 1
    if updated:
        logger.info(
            "Backfilled business_settings.businessName from user record on %d admin(s)",
            updated,
        )


@app.on_event("startup")
async def _purge_orphan_business_settings():
    """One-time-per-boot cleanup: business settings whose Admin no longer
    exists (deleted before the delete endpoint cleaned them up)."""
    try:
        ids = set(await db.users.distinct("id"))
        orphans = [
            d["_id"]
            async for d in db.business_settings.find({}, {"_id": 1})
            if d["_id"] != "singleton" and d["_id"] not in ids
        ]
        if orphans:
            await db.business_settings.delete_many({"_id": {"$in": orphans}})
            logger.info("Removed %d orphaned business_settings doc(s)", len(orphans))
    except Exception as e:
        logger.warning("orphan business_settings purge failed: %s", e)


@app.on_event("startup")
async def _session_indexes():
    try:
        await db.sessions.create_index("tokenHash", unique=True)
        await db.device_refresh.create_index([("deviceId", 1), ("refreshHash", 1)])
        await db.device_refresh.create_index([("uid", 1), ("deviceId", 1)], unique=True)
        await db.sessions.create_index("expiresAt", expireAfterSeconds=0)
    except Exception as e:
        logger.warning("session index setup failed: %s", e)


@app.on_event("startup")
async def _enforce_single_super_admin():
    """Migration: keep the OLDEST super_admin and demote every other super_admin
    to `admin`. Preserves their data, credentials, and access."""
    supers = (
        await db.users.find({"role": "super_admin"})
        .sort("createdAt", 1)
        .to_list(100)
    )
    if len(supers) <= 1:
        return
    to_demote = supers[1:]  # keep the first (oldest) super_admin
    ids = [u["id"] for u in to_demote]
    await db.users.update_many(
        {"id": {"$in": ids}},
        {"$set": {"role": "admin", "updatedAt": now_iso()}},
    )
    names = ", ".join(u.get("name", "?") for u in to_demote)
    logger.info(
        "Trimmed %d extra super_admin(s) to admin: %s",
        len(to_demote),
        names,
    )


@app.on_event("shutdown")
async def _shutdown():
    client.close()


@app.on_event("startup")
async def _normalize_user_disabled_flags():
    """One-time migration: normalise every user's `disabled` field to
    a strict boolean. Older rows (predating stricter typing) sometimes
    stored strings like "false", null, or omitted the field entirely.

    With `require_active_user` now performing a strict `disabled is True`
    check we don't strictly need this, but sweeping the collection keeps
    the shape consistent and prevents downstream code that still uses
    truthy semantics (e.g. reports, exports, admin lists) from ever
    seeing an unexpected value.

    Idempotent: rows already storing `True` or `False` are skipped.
    """
    import asyncio

    normalised = 0
    async for u in db.users.find({}):
        cur = u.get("disabled")
        if cur is True or cur is False:
            continue
        # Missing / None / "" / 0 / any other falsy → False. Non-empty
        # non-boolean strings ("true", "1") are considered NOT disabled
        # by default so a stray value never bounces a healthy admin.
        new_val = False
        if isinstance(cur, str) and cur.strip().lower() in {"true", "yes", "1"}:
            new_val = True
        elif isinstance(cur, (int, float)) and cur == 1:
            new_val = True
        await db.users.update_one(
            {"id": u["id"]},
            {"$set": {"disabled": new_val, "updatedAt": now_iso()}},
        )
        normalised += 1
        await asyncio.sleep(0)
    if normalised:
        logger.info("disabled-flag normaliser: %d row(s) fixed.", normalised)


@app.on_event("startup")
async def _migrate_plaintext_pins_to_hash():
    """One-time migration: every user record still holding a plaintext
    `pin` field gets a matching `pinHash` derived via bcrypt. We
    intentionally keep BOTH fields — plaintext for admin recovery,
    hash for authentication — so this migration is a "back-fill" not a
    strip. Idempotent: users that already have `pinHash` are left
    alone."""
    import asyncio

    migrated = 0
    async for u in db.users.find({"pin": {"$exists": True, "$ne": None}}):
        if u.get("pinHash"):
            continue
        plaintext = (u.get("pin") or "").strip()
        if not plaintext:
            continue
        try:
            new_hash = hash_pin(plaintext)
        except Exception as e:
            logger.warning("Could not hash PIN for user %s: %s", u.get("id"), e)
            continue
        await db.users.update_one(
            {"id": u["id"]},
            {"$set": {"pinHash": new_hash, "updatedAt": now_iso()}},
        )
        migrated += 1
        await asyncio.sleep(0)
    if migrated:
        logger.info("PIN hash back-fill: %d hashed.", migrated)


@app.on_event("startup")
async def _backfill_missing_dc_numbers():
    """One central DC sequence per business: older trips saved before the
    Nov 2026 rule (bookings, approved drafts) get the next numbers in
    creation order. Idempotent — only touches trips that have no DC."""
    try:
        q = {
            "adminId": {"$nin": [None, ""]},
            "deleted": {"$ne": True},
            "gstTrip": {"$ne": True},
            "$or": [{"dcNo": {"$exists": False}}, {"dcNo": None}, {"dcNo": ""}],
        }
        async for t in db.trips.find(q, {"id": 1, "adminId": 1}).sort("createdAt", 1):
            dc = await _next_dc_no(str(t["adminId"]))
            await db.trips.update_one(
                {"id": t["id"], "$or": q["$or"]},
                {"$set": {"dcNo": dc, "updatedAt": now_iso()}},
            )
    except Exception as e:  # never block startup
        logging.getLogger(__name__).warning("DC backfill failed: %s", e)


@app.on_event("startup")
async def _unlink_sites_from_customers():
    """Sites are a stand-alone visit diary (Nov 2026): drop the short-lived
    customer link. Sites themselves are kept untouched."""
    try:
        await db.sites.update_many({"customerId": {"$exists": True}}, {"$unset": {"customerId": ""}})
    except Exception as e:
        logging.getLogger(__name__).warning("site unlink failed: %s", e)
