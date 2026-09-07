#====================================================================================================
# Testing Protocol
#====================================================================================================

user_problem_statement: |
  Follow-up to the previous QA pass. The user asked us to:
    1. REMOVE the "One-Super-Admin rule". Multiple Super Admins are now allowed.
    2. Allow multiple users registration (i.e. onboarding on a second device / creating
       a second super_admin via Manage Users should succeed).
  Phone uniqueness across users remains in place. Per-role PIN uniqueness remains in place.

backend:
  - task: "Multiple Super Admins allowed (rule removed)"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          POST /api/users and PATCH /api/users no longer reject a second super_admin.
          Verify: creating two super_admins with DIFFERENT phones + different PINs succeeds;
          creating a super_admin with a phone that already exists still returns 400 "A user
          with this phone already exists"; creating a super_admin with a PIN already used
          by another super_admin still returns 400 "Another super admin already uses this password."

  - task: "Cleanup endpoint no longer trims super_admins"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          POST /api/users/cleanup-duplicates now only de-duplicates by phoneNorm and does
          NOT enforce a single super_admin. Verify: seeding 3 super_admins with distinct
          phones and calling cleanup should return {removed:[], kept:3} (nothing removed).

frontend:
  - task: "Onboarding allows registration on a second device"
    implemented: true
    working: "NA"
    file: "frontend/app/onboarding.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Copy updated to "Create Super Admin" / "Register your account here. Once done, you
          can add Admins and Supervisors from Manage Users on the Home screen." (no more
          "one-time" wording). Onboarding submits successfully when server already has a
          super_admin. If the phone is already used, the onboarding shows a toast and gently
          redirects to /login after ~1.6s. Verify by seeding a super_admin with phone A on
          the backend, then onboarding a new super_admin with phone B — should succeed and
          land on Home.

  - task: "Manage Users can now create a Super Admin"
    implemented: true
    working: "NA"
    file: "frontend/app/users.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Added "Super Admin" back to ROLE_OPTIONS (before Admin and Supervisor). The role
          picker in Add User now shows three roles. Verify by signing in as an existing super
          admin, opening Manage Users → Add User form → picking Super Admin → submitting
          — the new super_admin should be created and appear in the list.

  - task: "AuthGate always sends fresh installs to onboarding"
    implemented: true
    working: "NA"
    file: "frontend/app/_layout.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          On an empty local cache, users are always sent to /onboarding (previous version
          would pull from server and forward to /login if the server had any users). The
          onboarding screen retains its "Already have an account? Sign in" link that switches
          to /login on tap. Verify by clearing the local cache (fresh browser session or
          incognito) and confirming the app opens on /onboarding.

  - task: "Sync no longer reconciles super_admins across devices"
    implemented: true
    working: "NA"
    file: "frontend/src/sync.ts"
    stuck_count: 0
    priority: "low"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          mergeIntoCache no longer trims duplicate super_admins during pull-sync. Phone
          collision reconciliation remains (server wins).

metadata:
  created_by: "main_agent"
  version: "2.0"
  test_sequence: 2
  run_ui: true

test_plan:
  current_focus:
    - "Multiple Super Admins allowed (rule removed)"
    - "Onboarding allows registration on a second device"
    - "Manage Users can now create a Super Admin"
    - "Cleanup endpoint no longer trims super_admins"
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: |
      Please verify the "Users De-duplication + One-Super-Admin Rule" has been REMOVED.
      Focus tests:
        1) POST /api/users allows creating a second super_admin with a distinct phone/PIN.
        2) POST /api/users still rejects duplicate phone across ALL roles.
        3) POST /api/users still rejects duplicate PIN within the same role.
        4) POST /api/users/cleanup-duplicates keeps all super_admins now — only dedupes phone.
        5) UI: fresh install (empty local cache) opens on /onboarding.
        6) UI: Manage Users role picker now shows Super Admin, Admin, Supervisor. Creating a Super Admin succeeds.
        7) Regression: Forgot PIN, attendance, driver monthly salary, and trip denormalization still work.
      Use existing test credentials from /app/memory/test_credentials.md (Sandeep, super_admin,
      phone 9666888937, PIN 1111). If MongoDB is empty, hit POST /api/bootstrap first.
