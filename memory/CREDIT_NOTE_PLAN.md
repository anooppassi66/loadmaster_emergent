# LoadMaster — Credit Note Feature: Long-Term Plan (planning only, no code yet)

## 1. Why
- GST law (Sec 34 CGST): an issued invoice must not be edited/voided for returns, rate/qty corrections or post-sale discounts — a Credit Note (CN) is the legal way.
- Today the only option is Edit/VOID invoice → breaks invoice numbering & GSTR-1 history. CN keeps original invoice intact.
- Benefits: correct customer outstanding, clean audit trail, GSTR-1 "CDNR/CDNUR" ready, fewer disputes, professional image.

## 2. Architecture (additive — no existing feature touched)
- New collection `credit_notes` (separate from `quotes`). Existing invoice/ledger/payment code unchanged; only new read-only "adjustment" lines are added where totals are shown.
- Record: id, adminId, number (CN-000001, own counter in business-settings), date, invoiceId, invoiceNumber, invoiceDate, customerId, customerType (gst/non_gst), billToName, billToLegalName, billToGstin, reason (material_return | rate_difference | discount | qty_short | other), reasonNote, items[{materialId, name, hsn, qty, rate, amount, sourceLineIndex}], subTotal, cgst, sgst, igst, total, status (active | cancelled), cancelReason, attachments[], createdBy, createdAt, updatedAt, version, idempotencyKey.
- Same offline-first pattern as quotes: local store → sync queue → `/api/sync` upsert; Pydantic model `CreditNote`.
- Server-side validation: sum(CN totals for invoice) ≤ invoice total; per-line qty ≤ invoiced qty − already credited qty.

## 3. Integration
- Invoice: card shows "CN ₹x" chip + "Net ₹y"; invoice detail lists linked CNs; new menu item "Create Credit Note". Invoice itself never modified.
- Customer Ledger: CN appears as a credit row (like a payment) → outstanding = invoices − payments − CNs. Statement PDF gets a "Credit Notes" section.
- Payments: CN reduces due; if invoice already paid, balance becomes advance (customer credit) usable on next invoice — no cash refund logic in v1 (v2: refund entry).
- Sales / P&L: Net Sales = Gross Sales − CNs (reported in CN month).
- GST reports: separate CN section (CDNR for GSTIN customers, CDNUR for others) with original invoice ref; tax reversed by CGST/SGST.

## 4. GST vs Non-GST
- GST customer: tax invoice → "Credit Note" with GSTIN, HSN, tax split, original invoice no/date (mandatory fields).
- Non-GST / Bill of Supply: same flow, no tax columns, titled "Credit Note" (non-tax). One shared screen; tax block hidden automatically.

## 5. Multiple CNs per invoice
- Allowed until remaining creditable amount = 0. Each CN shows "Already credited ₹a, remaining ₹b".
- Line-level tracking prevents returning the same quantity twice.

## 6. Scenarios
- Material Return: pick lines, enter returned qty → amount = qty × original rate (+GST).
- Rate Difference: pick lines, enter rate reduction per unit × qty.
- Discount: flat amount or % on invoice taxable value; tax proportionally reversed.
- Other: free-text reason + manual amount (admin only).

## 7. PDF / Preview / Share
- Reuse existing pdf.ts invoice template with "CREDIT NOTE" title, CN no/date, "Against Invoice INV-xxx dd-mm-yyyy", reason, items, tax, total in words, signature.
- Preview via DocPreviewFrame (pinch-zoom), Download, Share (WhatsApp/email) — same buttons as invoices.

## 8. Security, Audit, Duplicates
- Role: only Admin (and permitted Supervisor) can create/cancel; drivers no access. Server checks adminId tenant.
- No hard delete: Cancel with reason (status=cancelled), number never reused.
- Audit log entries (create/cancel/edit) with user, time, before/after — reuse existing audit approach.
- Duplicate prevention: unique (adminId, number) index, idempotencyKey per offline save, server over-credit check, warning when a same-amount CN exists for same invoice within 24h.
- Locking: CN edit allowed only same day / before GST filing period lock (v2).

## 9. UI concept
- Entry: Invoice card ⋮ → "Create Credit Note"; also Customer page → Credit Notes tab; Invoices screen filter chip "Credit Notes".
- Step screen (single page, collapsible sections like quote.tsx): 1) Invoice summary card (read-only) 2) Reason chips 3) Lines with qty/rate steppers 4) Live total card (Credited / Remaining) 5) Save → Preview.
- CN card: red "CN" badge, number, against invoice, reason, amount; status badge CANCELLED.

## 10. Phases & estimate (agent build time)
- Phase 1 (core: model, sync, create screen, list, ledger effect, PDF/share): ~2–3 sessions.
- Phase 2 (GST report section, statement PDF, multiple-CN line tracking, audit log): ~1–2 sessions.
- Phase 3 (refund entry, advance adjustment, period lock, CN on dashboard/P&L): ~1–2 sessions.
- Testing agent run after each phase.
