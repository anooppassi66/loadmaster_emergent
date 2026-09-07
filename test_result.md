#====================================================================================================
# Testing Protocol
#====================================================================================================

user_problem_statement: |
  User asked:
    1) Supervisors need a Delete option for draft trips.
    2) When a Supervisor deletes a draft, the deletion should propagate to Admin and Super Admin
       devices too (so the draft disappears everywhere, not just on the supervisor's device).

  What changed (implementation):
    - Trips.tsx: Supervisor can now delete ANY draft trip (previously restricted to their own draft).
      Non-drafts still remain admin/super_admin-only.
    - Backend `make_crud`: DELETE now soft-deletes (sets deleted:true + updatedAt bumped) instead
      of hard-deleting. LIST endpoint filters out `deleted:true`. SYNC endpoint still returns
      soft-deleted rows so other devices can prune their local caches.
    - Frontend sync.ts mergeIntoCache: incoming rows with `deleted:true` are used to drop the
      matching id from the local cache, so a supervisor's delete visibly disappears on other
      logged-in devices within the next 15-second poll.

frontend:
  - task: "Supervisor can delete any draft trip"
    implemented: true
    working: "NA"
    file: "frontend/app/(tabs)/trips.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Sign in as a supervisor whose permissions include `canAddDriver`. Long-press a draft trip
          card (or tap the row) — the action sheet should show "Delete Draft" for ANY draft (not just
          own). Non-draft (published) trips should still NOT show delete for supervisors.

  - task: "Supervisor cannot delete published trips"
    implemented: true
    working: "NA"
    file: "frontend/app/(tabs)/trips.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          On a published trip, the sheet must not include a Delete option for supervisors. Admins
          and super_admins still see it.

  - task: "Deletion propagates across devices"
    implemented: true
    working: "NA"
    file: "frontend/src/sync.ts, backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Verified via curl: DELETE /api/trips/{id} soft-deletes, GET /api/trips filters deleted:true out,
          GET /api/sync?since=... returns the row with deleted:true so other devices can drop it.
          Please verify the delta-sync path by:
            1) Creating a trip as super admin
            2) Deleting it via DELETE /api/trips/{id}
            3) Confirming it does NOT come back in GET /api/trips
            4) Confirming it IS present in GET /api/sync?since=<before-delete-timestamp> with deleted:true

backend:
  - task: "Soft-delete + sync propagation"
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
          Also verify: create + delete + create-same-name-again (with new id) does not conflict with
          any prior soft-deleted row (they're independent by id). Regression: users cleanup-duplicates,
          forgot-pin endpoints, attendance CRUD, trip backfill-denorm, business-settings GET/PATCH
          should all continue to work.

metadata:
  created_by: "main_agent"
  version: "3.0"
  test_sequence: 3
  run_ui: true

test_plan:
  current_focus:
    - "Supervisor can delete any draft trip"
    - "Deletion propagates across devices"
    - "Soft-delete + sync propagation"
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: |
      Focus tests:
        1) Backend: DELETE /api/trips/{id} soft-deletes; GET /api/trips excludes deleted rows;
           GET /api/sync?since=... includes deleted rows with deleted:true.
        2) Frontend UI: Supervisor with canAddDriver=true, sign in, tap a draft trip → action
           sheet shows "Delete Draft". Confirm dialog → trip removed from list.
        3) Regression: previous QA passes still green (Site Location required, Forgot PIN wizard,
           Business Settings, Attendance CRUD, Trip denormalization, Multiple super_admins,
           duplicate phone rejection).
      Existing test credentials: Sandeep super_admin phone 9666888937 PIN 1111.
      To create a supervisor: sign in as Sandeep → Manage Users → Add User with role Supervisor,
      unique phone, PIN 1234, all permission toggles ON. Then log out & log in as the supervisor
      to test the delete flow.
