#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.

user_problem_statement: |
  Full-app QA pass covering the latest set of features & bug fixes on the GSM Suppliers app:
    1. Site Location field (renamed from Site / Landmark, now required)
    2. Trip Material / Customer / Vehicle / Driver denormalization
    3. Bill photo compression (expo-image-manipulator) — data flow only in preview
    4. Supervisor route allow-list (add-driver, attendance) driven by permissions
    5. One-Super-Admin rule + duplicate-phone/pin rejection + cleanup endpoint
    6. Forgot-PIN via security question (3-step wizard)
    7. Driver monthly salary card + attendance card
    8. Users cleanup endpoint and permission-aware supervisor guard

backend:
  - task: "Bootstrap + create user + duplicate guards"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Rewrote POST /api/users and PATCH /api/users to reject a second super_admin and any duplicate phone (across all roles). Frontend addUser now waits for the server response and does not persist on rejection. Please verify: creating a second super_admin returns 400 'A Super Admin already exists...'; creating a user with an existing phone returns 400; creating a user with an existing PIN within the same role returns 400."

  - task: "Cleanup duplicate users endpoint"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "POST /api/users/cleanup-duplicates removes duplicate users by phoneNorm (keeps oldest) and enforces one super_admin (keeps oldest). Verify: seed a mix of duplicates via mongosh, call the endpoint, confirm only oldest per phone remains and only one super_admin remains."

  - task: "Forgot PIN flow (start / verify / reset)"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "New endpoints: POST /api/forgot-pin/start {role, phone} returns {question}; POST /api/forgot-pin/verify {role, phone, answer} returns {resetToken}; POST /api/forgot-pin/reset {resetToken, newPin} updates PIN. Answer normalisation: NFKC + trim + collapse whitespace + casefold. Rate limit: 5 wrong attempts -> 15-min lockout per (role+phone). Token TTL: 10 min, single use."

  - task: "Attendance CRUD + delta sync"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "New /api/attendances CRUD (make_crud) + included in /api/sync response. Verify: POST creates a row, PATCH updates status, DELETE removes it, and /api/sync returns attendances collection."

  - task: "Trip denormalization + backfill endpoint"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Trip model now includes materialName, customerName, vehicleNumber, driverName. New endpoint POST /api/trips/backfill-denorm walks all trips and fills in whichever names still resolve. Verify: create a trip with materialName populated and confirm it round-trips through GET; call backfill on trips missing names and confirm they get populated when the referenced record exists."

  - task: "Driver monthlySalary field"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "low"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Driver model adds optional monthlySalary. Verify: POST /api/drivers with monthlySalary persists; PATCH updates it; GET returns it."

frontend:
  - task: "Site Location field (renamed + required)"
    implemented: true
    working: "NA"
    file: "frontend/app/add-trip.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Label is now 'SITE LOCATION' (no optional), placeholder 'Where is the delivery going?', validated as required. Confirm the label matches, the validation error 'Please enter the site location' appears when blank, and typing a value clears the error."

  - task: "Forgot PIN wizard"
    implemented: true
    working: "NA"
    file: "frontend/app/forgot-pin.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "3-step wizard reachable from Login screen via 'Forgot password?'. Step 1: pick role + enter phone. Step 2: show the account's recovery question, user answers. Step 3: set new 4-digit PIN + confirm. Verify: wrong answer shows inline error and stays on step 2; correct answer (with different capitalisation and surrounding whitespace) succeeds; new PIN can then be used to sign in from the Login screen."

  - task: "Onboarding + Users editor recovery question capture"
    implemented: true
    working: "NA"
    file: "frontend/app/onboarding.tsx, frontend/app/users.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Onboarding shows a 'Recovery question' panel with question picker + Answer field, required for a new Super Admin. Users editor shows the same panel — Answer required on Add User, optional on Edit (blank = keep existing)."

  - task: "Supervisor permission-aware route allow-list"
    implemented: true
    working: "NA"
    file: "frontend/app/_layout.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Supervisors are limited to the Trips tab. However, /add-trip is always accessible, and /add-customer /add-vehicle /add-driver /add-expense /attendance are accessible only when the corresponding permission is enabled. Verify with a supervisor whose canAddDriver=true and canMarkAttendance=true: they can open /add-driver (from the Add Trip driver picker's Add new button) and /attendance (from the Trips header calendar icon). If permission is off, tapping should bounce back to /(tabs)/trips."

  - task: "Users screen — Refresh + duplicate cleanup"
    implemented: true
    working: "NA"
    file: "frontend/app/users.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Manage Users has a 'Refresh' chip that calls POST /api/users/cleanup-duplicates then triggers a full resync. Confirm: 'Cleaned N duplicates' toast when duplicates were removed; users list refreshes to reflect the server."

  - task: "One-Super-Admin + duplicate-user rejection (frontend)"
    implemented: true
    working: "NA"
    file: "frontend/src/store.ts"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "addUser() now waits for the server response; if the server rejects (duplicate phone or 'Super Admin already exists' or duplicate PIN within role), the local record is NOT persisted and the error propagates. Also, addUser checks locally first: creating a second super_admin from a device that already has one in cache throws before hitting the server."

  - task: "Driver Monthly Salary Card + Attendance Card"
    implemented: true
    working: "NA"
    file: "frontend/app/driver/[id].tsx, frontend/src/AttendanceCard.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Driver detail page shows a Monthly Salary card (paid/balance/progress + Pay Salary quick action) and an Attendance card (calendar, month chips, Mark Today, tap-to-cycle P/H/A). Same AttendanceCard is embedded on the standalone /attendance/[id] route."

  - task: "Trip card denormalized name fallback"
    implemented: true
    working: "NA"
    file: "frontend/app/(tabs)/trips.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Trip cards prefer denormalized names (materialName, customerName, vehicleNumber, driverName) as fallback when live lookup fails. If both material and materialName are missing, chip shows '⚠ Fix material'."

  - task: "Bill Photo compression + broken-image fallback"
    implemented: true
    working: "NA"
    file: "frontend/src/BillPhotoField.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Picked images are resized to 1024px wide, JPEG 60% via expo-image-manipulator before being stored as a data URI. A 'Compressing…' busy state appears. If a stored image fails to render, thumbnail shows a 🧾 icon and 'Bill photo unreadable — Replace it to fix'."

metadata:
  created_by: "main_agent"
  version: "1.0"
  test_sequence: 1
  run_ui: true

test_plan:
  current_focus:
    - "Site Location field (renamed + required)"
    - "Forgot PIN wizard"
    - "Onboarding + Users editor recovery question capture"
    - "Supervisor permission-aware route allow-list"
    - "One-Super-Admin + duplicate-user rejection (frontend)"
    - "Bootstrap + create user + duplicate guards"
    - "Cleanup duplicate users endpoint"
    - "Forgot PIN flow (start / verify / reset)"
    - "Trip card denormalized name fallback"
  stuck_tasks: []
  test_all: true
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: "Please run a full-app QA on the GSM Suppliers app. All fresh features (Site Location, Forgot PIN, Driver salary/attendance, supervisor allow-list) and hardening changes (one-super-admin, duplicate-phone rejection) are new. Test credentials to use: Super Admin phone 9666888937 / PIN 1111 (name Sandeep). If the DB is fresh (empty), first onboard a Super Admin with any name + phone + PIN + a recovery question/answer, then proceed. For supervisor tests, sign in as Super Admin, create a Supervisor via Manage Users with all permissions ON, then log out and log in as the supervisor to test /add-driver and /attendance flows."
