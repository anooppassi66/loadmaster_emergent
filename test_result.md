#====================================================================================================
# Testing Protocol
#====================================================================================================
# Read /app/memory/test_credentials.md for logins.
# Only test the tasks below unless the user asks otherwise.
#====================================================================================================

user_problem_statement: |
  Finalize the duplicate-prevention guards that were added in the previous
  session:
    (a) Payment Serial Number (receiptNo) on Add Payment — must be
        unique PER CUSTOMER; hand-typed duplicates should be blocked
        with an inline red error under the "Serial No" field AND a
        toast, without saving the payment.
    (b) GST Invoice Number (convertInvNo) on the customer ledger's
        "Convert to GST Invoice" sheet — must be unique across all
        invoices in this admin's scope; hand-typed duplicates should
        be blocked with an inline red error under the INV No row AND
        a toast, without creating the invoice.

  Also verify the Route History feature in Add Trip still renders
  correctly: after selecting a driver who has at least one prior trip
  with both a loading side and a delivery side, a horizontal "Recent
  routes for {driver}" strip should appear above the Route & Distance
  section, tapping a chip should apply both the Loading Point and the
  delivery pin/address.

frontend:
  - task: "Payment Serial Number duplicate guard (per customer)"
    implemented: true
    working: "NA"
    file: "frontend/app/add-payment.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Sign in as Admin. Add Payment for a customer that already has
          at least one payment. The "Serial No" field auto-fills the
          next number (e.g. #002). Overtype it to the same number used
          by a previous payment for the same customer (e.g. #001) and
          hit "Save Payment". Expected: inline red error under Serial
          No that says "#001 is already used for this customer" and
          the modal stays open — no new payment row appears in the
          ledger.

  - task: "GST Invoice Number duplicate guard (Convert sheet)"
    implemented: true
    working: "NA"
    file: "frontend/app/customer/[id].tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Sign in as Admin. Open a GST customer that already has at
          least one converted invoice. From the customer ledger, tap
          "Convert to GST Invoice", pick at least one uninvoiced trip,
          overtype the INV No to match an existing invoice number
          (e.g. INV-000001) and hit the confirm button. Expected: a
          red border appears around the INV No input, inline error
          text "INV-000001 already exists — use the next number
          instead" appears just below the row, a toast surfaces the
          same message, and no new invoice is created (the customer
          ledger's Invoices list count stays the same).

  - task: "Route History chips in Add Trip"
    implemented: true
    working: "NA"
    file: "frontend/app/add-trip.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Sign in as Admin. Go to Add Trip. Select a driver who has
          run at least one prior trip that has both a loading side
          (LP id / name / coords) and a delivery side (coords /
          address). A horizontal chip strip labelled "Recent routes
          for {driver}" should appear just above the Route & Distance
          card (max 5 chips, most recent first, no duplicates). Tap
          any chip — the Loading Point + delivery pin/address should
          both populate in one tap and a success toast should confirm.

metadata:
  created_by: "main_agent"
  version: "1.0"
  test_sequence: 0
  run_ui: false

test_plan:
  current_focus:
    - "Payment Serial Number duplicate guard (per customer)"
    - "GST Invoice Number duplicate guard (Convert sheet)"
    - "Route History chips in Add Trip"
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: |
      Duplicate guards (add-payment.tsx receiptNo, customer/[id].tsx
      convertInvNo) and Route History (add-trip.tsx driverRouteHistory)
      are already implemented. Please validate the three tasks above in
      the UI. Use the credentials from /app/memory/test_credentials.md.
      Frontend only — no backend changes were made in this session.
