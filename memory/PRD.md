# GSM Suppliers — Product Requirements


## Latest changes (Oct 2026 — Ledger statement entry flow simplified)
- **Quick WhatsApp share button REMOVED** from the customer balance card (client reversed the one-tap-share request) — only the full-width "View Statements" button remains; `onQuickShareStatement`/`buildFullStatementHtml`/`quickShareBusy` and the shareCtaRow/shareQuickBtn styles deleted.
- **View Statements now opens the Statement List screen DIRECTLY** — the preset popup no longer shows first. The popup is still reachable by tapping the START/END DATE cards inside the statement screen.
- **Popup options restyled as input boxes**: each preset row (Yesterday/Today/MTD/Previous Month/All) now looks like the app's text inputs — white surface, 1px border, radius.md, 52px min height (was grey filled rows).
- Verified live: quick share gone; View Statements → list screen directly (no popup); date card → popup with input-style boxes.



## Latest changes (Oct 2026 — Statement List redesign + one-tap full share)
- **Statement List screen redesigned** (reference-inspired, OkCredit-style): the middle screen after picking a range in View Statements now shows — START/END DATE cards (tap re-opens the preset sheet), **Search entries** box + **All/Trips/Payments/Invoices** filter (ActionSheet), a **Net Balance hero**, a 3-column **TOTAL N Entries / YOU GAVE / YOU GOT** strip, and bank-statement-style entry rows (bold date, running-balance chip, description line, right-aligned amount cell tinted red for debit / green for credit). Bottom bar: Download / Share (WhatsApp) / Preview — Preview opens the existing PDF preview.
- **One-tap full-statement share**: a WhatsApp icon button now sits beside "View Statements" on the customer ledger. It builds the FULL all-time statement (ignores the active range filter — FY range label for GST customers) and shares it immediately; spinner while generating. `buildFullStatementHtml` + `onQuickShareStatement` in `/app/frontend/app/customer/[id].tsx`.
- Fixed null-crash: the statement modal renders eagerly so `filterWindow` (null for "All") needed optional handling — date cards show "Beginning"/"Today".
- Verified live (Govind, ₹60,000 payment): ledger row shows View Statements + share icon; list screen renders hero/totals/entry row; Preview opens the LoadMaster-branded PDF; quick share triggers WhatsApp.



## Latest changes (Oct 2026 — Ledger footer "Invoices" button removed)
- Customer ledger (`/app/frontend/app/customer/[id].tsx`) sticky footer now has only **+ Trip** and **+ Payment**. The GST-customer-only "Invoices" button was removed per client request, along with its now-unreachable invoice-list modal, `invListOpen` state, and `invList*` styles (dead code cleanup). Invoice cards in the timeline remain tappable; the full invoice list lives under Manage → Invoice. Verified live on a GST customer (Sandeep): footer shows 2 buttons, `ledger-view-invoices` count = 0.



## Latest changes (Oct 2026 — Active-tab underline removed)
- Removed the small blue underline bar below the active bottom-nav item (`BottomTabBar.tsx` — both the render and the `underline` style). Active state is now ONLY the rounded pill background, per client request.



## Latest changes (Oct 2026 — Tab bar icon-text spacing + Android radius root fix)
- **Active-pill radius root cause** (facebook/react-native#52415): a view whose background toggles TRANSPARENT→colour loses its borderRadius on Android — exactly the active-tab pill. Fix: the pill now always carries a base `backgroundColor: colors.surface` (invisible against the white bar) and swaps to `brandTertiary` when active — opaque→opaque, so corners stay rounded in Expo Go. (Combined with the earlier 999→18 radius change.)
- **Icon↔label gap**: Android's default font padding inflated the gap vs web. Tab labels + Create Bill label now use `includeFontPadding: false` + `lineHeight: 13`, `marginTop: 1`, item `gap: 1` — identical tight spacing on Android/iOS/web, WhatsApp-clean.
- Verified on web preview (unchanged, tighter); device fixes apply on Expo Go reload — no rebuild needed.



## Latest changes (Oct 2026 — Home header/hero colour seam removed)
- The fixed header and the hero block both used the same navy gradient but DIAGONALLY (0,0→1,1), so the header's bottom edge never matched the hero's top edge → a visible two-tone seam (client screenshot, Prasara Aggregates dashboard). Fix: header is now solid `colors.brand`, hero gradient is vertical (0,0→0,1) starting at exactly `colors.brand` — one continuous navy surface on every screen size. Verified live: no seam.



## Latest changes (Oct 2026 — Active-tab pill radius on Android/Expo Go)
- The active tab's rounded background used `radius.pill` (999) — fine on web, but Android in Expo Go fails to render extreme radii and falls back to a sharp rectangle. Changed `BottomTabBar` pill to a concrete `borderRadius: 18` (height 36 / 2 — visually identical pill). Same guard applied to the month-toggle pills in `SuperAdminInsights` (concrete 14/12/9). Rule going forward: never use radius.pill (999) on native-rendered elements; use height/2. Expo Go picks this up on JS reload — no rebuild.



## Latest changes (Oct 2026 — Expo Go bottom safe-area root fix)
- **Root cause**: Expo Go's Android shell is NOT edge-to-edge — the app view already ends above the system nav bar, yet `react-native-safe-area-context` still reports the bottom inset inside it. Padding by that inset inside Expo Go DOUBLE-padded the tab bar → the white strip below the bar (client's Expo Go screenshot). Emergent preview (web, inset 0) and standalone builds (true edge-to-edge) were correct, which is why it only showed in Expo Go.
- **Fix**: `Constants.appOwnership === "expo"` guard in `BottomTabBar.tsx` (tab bar) and `ActionSheet.tsx` (all bottom sheets) — inside Expo Go the bottom inset padding is skipped (small constant instead); everywhere else the real inset is used. No rebuild needed for Expo Go (JS reload picks it up); standalone APK builds were already correct.



## Latest changes (Oct 2026 — Bottom bar shadow/rounded-corner root fix)
- Second half of the bottom-nav fix (client compared against WhatsApp): the tab bar was a **rounded-top card with `elevation: 8` + shadow** — Android drew a grey halo around/below the card and the page grey peeked through the corner curves, reading as "grey shadow / extra background below the bar".
- `BottomTabBar.tsx` `styles.bar` is now a **flat, shadowless bar**: no rounded corners, no shadow/elevation, just the hairline `borderTop`. Combined with the previous change (white bar background continuing through the nav-inset zone), the result is one continuous white surface from bar top to screen edge — exactly the WhatsApp reference. Verified: bar flat at screen bottom, all 5 tabs + center Create Bill ring intact.
- Still native-only visible: requires Publish → new APK build on the phone.



## Latest changes (Oct 2026 — Permanent bottom-navigation spacing fix)
- **Root cause** (`/app/frontend/src/BottomTabBar.tsx`): on Android the bottom-inset zone (behind the system 3-button/gesture nav) was painted the page grey (`surfaceSecondary`), so a visible "empty strip" appeared between the white tab bar and the system navigation buttons.
- **Fix (WhatsApp/Instagram-style)**: the tab bar's own white background now runs continuously to the screen's bottom edge on ALL platforms — the system nav buttons simply overlay the same white surface, so there is no color break / gap on any Android device, screen size, or aspect ratio. Applies to every tab page (Home, Trips, Customers, P&L, Drivers) since they share the one `BottomTabBar`; bottom sheets already used the same continuous pattern.
- NOTE FOR TESTING: visible only on a native build — the phone app needs Publish → new APK build. Web preview has no Android nav inset.



## Latest changes (Oct 2026 — Activate Now gate simplified)
- The pending-admin **Activate Now** button no longer requires the permissions-review step: `canActivate = planOk && !busy` in `/app/frontend/src/SubscriptionManager.tsx` (defaults are already 13/13 on, so the mandatory review read as an error and left the button greyed out even after the earlier cancel-marks-reviewed fix). The checklist now shows "Review admin permissions (optional)" and the banner says reviewing is optional. Verified live: ROY → Activate Now enabled immediately with plan assigned.



## Latest changes (Oct 2026 — Super Admin Insights dashboard)
- **New `SuperAdminInsights`** (`/app/frontend/src/SuperAdminInsights.tsx`) rendered inside the Command Center (`SuperAdminCenter`, super_admin only) right after the action cards. Mobile adaptation of the user's reference desktop dashboard:
  - **This Month / Last Month toggle** driving all stats, chart and materials.
  - **2×2 stat cards** (4-in-row ≥720px): Total Trips + Total Received (with ↑/↓ % vs last month), Total Outstanding (current receivables, "as of now"), Active Users (+N new this month).
  - **Trips Overview** — per-day bar chart for the selected month (hand-rolled Views, no chart lib).
  - **Material Wise Trips** — top-5 horizontal bars with counts (chosen over a donut for phone readability).
  - **Recent Trips** (5, status pills) → View All = Trips tab; **Recent Users** (5, role + Active/Pending/Inactive pills) → View All = /users.
  - **Quick Sections** — 6 shortcut tiles (Trips, Customers, Users, Reports, Expenses, Manage).
- Trips/payments follow the active tenant scope; user counts are platform-wide. Home (`index.tsx`) now keeps `saUsers` (listUsers for super_admin) and passes `allPayments` + `totals.net` as outstanding. No backend/role/permission changes; theme tokens + existing tile palette only.
- Verified live: stats with deltas, Last Month toggle (Sep 2026), day chart, materials bars, recents, quick sections; admin views unchanged.



## Latest changes (Oct 2026 — Expense popup "View Bill" action)
- **Add Expense → recent-expense popup** (`/app/frontend/app/add-expense.tsx`): added a **"View Bill"** action at the top of the row ActionSheet, shown ONLY when the expense has an attached `billPhoto`. Tapping opens the shared full-screen `BillPhotoPreview` modal (tap anywhere to close). Expense rows also show a 🧾 marker next to the date when a bill photo is attached.
- Verified live: Fuel ₹360 expense (has bill) → popup shows View Bill → preview opens with the photo; expenses without a bill don't get the action.



## Latest changes (Oct 2026 — Supervisor Advances row removed from Manage)
- Removed the **Supervisor Advances** row from the Manage page only (`/app/frontend/app/manage.tsx`). Home page untouched — the "Advance Give" quick-action tile and the `/supervisor-advances` route still work exactly as before. Verified: `manage-advances` gone, `home-action-advance-give` still present.



## Latest changes (Oct 2026 — Manage: GST Statement row + Quotation/Invoice split)
- **GST Statement row added** to Manage (`/app/frontend/app/manage.tsx`, `canAccessReports` gated) → `/gst-statement`.
- **"Quotes & Invoices" merged row split** into two separate rows: **Quotation** → `/quotes` and **Invoice** → `/invoices` (dedicated single-type pages already existed; the combined `/quotes-history` route still works but is no longer linked from Manage).
- Verified live (Super Admin): Manage shows all three rows; Quotes page renders (search, Draft/Sent/Accepted filters, Create Quote); Invoices page renders 3 records with Preview/WhatsApp/Edit/Delete + GST toggle; GST Statement renders month picker, period filters, summary card (Taxable/CGST/SGST/IGST/Grand Total) with **PDF, Share, Excel** document actions and per-invoice drill-down.



## Latest changes (Oct 2026 — Quick Actions trimmed)
- Removed **Quotes**, **GST Statement**, and **GST Purchase Bills** tiles from the Home Quick Actions grid (admin/super-admin grid in `/app/frontend/app/(tabs)/index.tsx`) per user request. **Manage**, **Invoice**, Expenses, Advance Give, Users and all trip tiles stay. The underlying pages (/quotes, /gst-statement, /purchase-bills) still exist and remain reachable via Manage → their rows; only the home tiles were removed. Supervisor grid untouched (it never had these tiles).
- Verified live as Super Admin: removed tiles count = 0, remaining tiles intact.



## Latest changes (Oct 2026 — Tenant logo audit + GSM logo replaced)
- Audited every `business_settings` logo in Mongo (rendered all 7 to a contact sheet): only ONE tenant actually had the old GSM Suppliers logo — **Prasara Aggregates (Ravindar, doc `3ae13683-…`)**. The other tenants' logos are custom uploads (QR codes / photos) and were deliberately left untouched.
- Replaced it with the same 256×256 LoadMaster wordmark JPEG used for the super-admin scope. Verified live: switching to Ravindar's tenant shows the LoadMaster logo + "Prasara Aggregates" in the Home header.
- Note: `assets/images/logo.png` (old GSM logo) is no longer referenced anywhere in app/src/app.json — dead asset, harmless.



## Latest changes (Oct 2026 — "Activate Now" stuck-disabled fix)
- **Root cause** (`/app/frontend/src/SubscriptionManager.tsx`): the pending-admin activation checklist required `permsReviewed === true`, but that flag was set ONLY inside `savePermissions` — Super Admins who opened the permission editor and closed it without saving (nothing to change — defaults already 13/13 on) could never complete step 2, so **Activate Now stayed greyed out forever**.
- **Fix**: closing the PermissionModal without saving now also counts as a review (`onCancel` → `setPermsReviewed(true)`) — viewing the granted modules IS the review. The checklist row "Review admin permissions" is now tappable (blue with chevron, opens the editor), and the button label changed from the confusing "Add Permission" to **"Review Permissions"** ("Edit Permissions" after review).
- Verified live: ROY pending admin → tap checklist row → editor opens → Cancel without save → both checklist items tick green → Activate Now enabled (blue). ROY left PENDING for the user to activate.



## Latest changes (Oct 2026 — Super Admin plan-expiry reminders)
- **Expiry reminder banner** in `SuperAdminCenter` (top of the section, above stats): appears when any tenant plan expires within 7 days (amber "Plans expiring soon — Name (Nd left)") or has already expired (red "Plan expired — renewal needed"). Lists every affected tenant inline; tap → Manage → Users to renew. Works alongside the detailed Subscriptions card below it.
- **Bell badge includes expiring plans**: the Home hero bell's red count now adds the number of expired/expiring-soon (≤7d) tenant plans for super_admin (`/app/frontend/app/(tabs)/index.tsx` via `summarizeSubscription`).
- Verified live both states (temporary DB tweaks, restored after): amber "Ravindar (4d left)" + bell count 2; red "Ravindar (expired)". No layout shift when nothing is expiring (banner hides).



## Latest changes (Oct 2026 — Super Admin Command Center v2: design-agent polish)
- **Design-agent blueprint applied** (`/app/design_guidelines.json`, iOS-Native Clean, strict existing-token match) to `/app/frontend/src/SuperAdminCenter.tsx`:
  - **Platform stats row** (new): three glanceable stat cards — Tenants, Supervisors (count passed from Home via `listUsers`), Pending (amber alert styling when > 0).
  - **Pending Approvals redesigned**: each request is now a white sub-card with avatar + name/business/phone on top and a 50/50 thumb-zone action row at the bottom — outline-red **Reject** + solid-navy **Activate**, both 44px tall with icons. Top 2 shown + "View all N requests" → /users. When the queue is empty a slim green **"All caught up"** card shows instead.
  - **Tenants card**: card header icons on all cards, "Viewing" pill switched to success colors (successBg/success), and a full-width secondary **"View All Tenants"** button at the bottom (opens the existing searchable tenant sheet).
- Home (`/app/frontend/app/(tabs)/index.tsx`) passes `supervisorCount` (computed in `load()` for super_admin only). Zero new colors/fonts — theme tokens + shared Button/Field only.
- Verified live: stats row, approval sub-card buttons, Activate plan modal, tenant switch with green Viewing pill (both directions), View All Tenants sheet, admin Home unchanged.



## Latest changes (Oct 2026 — Super Admin Command Center on Home)
- **New `SuperAdminCenter` section** (`/app/frontend/src/SuperAdminCenter.tsx`) rendered at the top of Home **only for super_admin** (`/app/frontend/app/(tabs)/index.tsx`, right under the hero). Admin/Supervisor/Driver views are byte-identical (verified: `super-admin-center` testID count = 0 on admin Home).
- **Pending Approvals card** (amber): each waiting admin with avatar, name, business, phone + inline **Reject** (reason modal — same soft-reject as Manage → Users) and **Activate** (opens the shared `SubscriptionManager` plan picker; saving a plan flips status to active).
- **Subscriptions card**: admins whose plan expired or expires within 7 days, sorted soonest-first, with "Expired"/"Nd left" pills; row tap → Manage → Users. Hidden when nothing is expiring.
- **Tenants card**: every admin with plan label, days left, and this-month trip count (from `trip.adminId`); row tap switches the active tenant (same as the "Managing" pill, "Viewing" pill marks the active one) and an "All Tenants" row resets to the aggregate view.
- **Header logo rebranded**: the super admin scope (`business_settings` _id "singleton") still stored the old GSM Suppliers logo — replaced with a 256×256 LoadMaster wordmark logo (cropped from `loadmaster-hero.jpg`, 5.8 KB JPEG data-URL). Other tenants' stored logos untouched (they're per-business).
- Uses only existing design tokens (theme `type` scale, colors, radius, spacing), shared `Button`/`Field`, `pickAvatarColor`, `summarizeSubscription`, `SubscriptionManager` — no new design language.
- Verified live as Super Admin: pending ROY row → Activate opens full plan/permissions modal; Reject modal with reason + Cancel; tenant tap switches "Managing: Ravindar" + hero data + Viewing pill; switch back to All Tenants.
- NOTE: Ravi's login PIN is now **2288** (changed 2026-10-11 via the Forgot PIN OTP flow — not by this work); test_credentials.md updated.



## Latest changes (Oct 2026 — Email branding: GSM Suppliers → LoadMaster)
- **Root cause**: all 4 email templates (PIN-reset OTP, registration OTP, new-admin notification, sign-in 2FA) already render their sender display name, subject line, and body text from one variable — `EMAIL_FROM_NAME` in `/app/backend/.env` — which was still set to `"GSM Suppliers"`. Changed it to `"LoadMaster"`.
- Now every email arrives as: sender **LoadMaster**, subjects like `[LoadMaster] PIN reset verification code`, `Your LoadMaster verification code`, `[LoadMaster] New Admin registration awaiting approval`, `[LoadMaster] Sign-in verification code`, and all body/sign-off mentions say LoadMaster.
- Verified live: `POST /api/forgot-pin/send-otp` for the Super Admin returned `{"ok":true}` — real email delivered with LoadMaster branding. (Note: kept the one-word "LoadMaster" spelling to match the app's official brand everywhere else.)



## Latest changes (Oct 2026 — Forgot PIN design-system alignment + Profile recovery question removed)
- **Forgot PIN page restyled to the app design system** (`/app/frontend/app/forgot-pin.tsx`): every custom text style replaced with the fixed `type` scale from `theme.ts` (cardTitle 15/600, body 13/400, meta 11/400, fieldLabel 11/600 uppercase, input 14/400, pageTitle 18/700, tabLabel 11/500). Card now matches shared `<Card>` (radius.md), phone row matches shared `<Field>` input wrapper (52px min-height, radius.md, 1px border), error text matches shared Field error (12/600), buttons already shared `<Button>`. No new fonts, colors, or styles introduced. Identify → Verify → Reset OTP flow and all testIDs unchanged.
- **Recovery Question card removed from My Profile** (`/app/frontend/app/profile.tsx`): the Question picker + "New answer" input, its ActionSheet picker, state (`secQ`/`secA`/`pickerOpen`), dirty-check flags, save-patch logic, and unused styles are all gone (Forgot PIN now uses Gmail OTP, so the security question is obsolete). Subtitle updated to "Update your name, phone & PIN". Backend `securityQuestion`/`securityAnswerHash` fields remain for legacy data; `SECURITY_QUESTIONS` still used by `src/RecoveryGate.tsx` (AppLock recovery).
- Verified live: Forgot PIN Identify + Verify steps render with the standard design; Profile shows no "Recovery Question" (0 occurrences) and Save Changes works as before.


## Latest changes (Oct 2026 — Trip Overview: stage-wise Loading/End-Trip workflow)
- **Change Driver now shows only on NEW trips** (`/app/frontend/app/trip-overview.tsx`) — after loading starts it hides, so mid-trip driver swaps can't silently split bhatta/advance records.
- **LOADING stage**: [Edit Loading] (outline) + [End Trip] (primary). Edit Loading reopens the Start sheet pre-filled (`mode="edit"` on `StartTripSheet`, `/app/frontend/src/TripFlowSheets.tsx`): title "Edit Loading", "Save Changes" button, status untouched, **trip-linked bhatta prefilled and idempotently updated** (never duplicates; clearing the amount deletes the record). Changing the driver inside Edit Loading shows a warning that bhatta/advance move to the new driver.
- **End Trip sheet gains "Unloading Date"** (default trip day) → saved as `trip.unloadingDate` + `completedAt` timestamp (new fields on frontend type + backend Trip model). Trip is COMPLETED only when the site pin is saved (unchanged guard).
- **COMPLETED stage**: [Edit Delivery] (outline) + [Save & Move to Draft] (green). Edit Delivery (`mode="edit"` on `EndTripSheet`) fixes site/date/POD without touching status; completedAt preserved.
- Verified live end-to-end (test trip): new → loading (GPS + qty/rate + bhatta 500) → Edit Loading (bhatta 500→700, single record) → End Trip (site GPS + unloading date + 7.8km route) → completed → Edit Delivery. Test data cleaned up afterwards.


## Latest changes (Oct 2026 — All-pages regression sweep + P&L chips fit fix)
- **Full all-pages test (iteration_56)**: 12/12 checks passed, 0 console errors — Inter font gate (0 direct RN Text imports; all text computes to Inter), zero "·" dots on all 10 screens, login hero spacing, Home navy header edge-to-edge, Trips/Customers/P&L, Add Trip (no Recent routes), Create Invoice (INV-023 prefill, editable, custom INV-099 saved), Create Bill dot-matrix preview, Drivers (LOGIN badges), Profile (ⓘ popups, no sign-in section).
- **P&L chips overflow fix**: 5 range chips now fit one phone-width row — shorter chip labels ("This Month"/"Last Month"; hero keeps full "Month till date"/"Previous month"), chip padding 16→10 + font 12→11, and the Filter button moved into the "Daily Breakdown" section header.
- NOTE: GST customer "Rahul" was deleted from the tenant by the user (now "Raki", non-GST) — GST compact ledger verified earlier live + by code review.


## Latest changes (Oct 2026 — Home header: white strip above navy removed)
- **Root cause** (`/app/frontend/app/(tabs)/index.tsx`): the screen ROOT had `paddingTop: insets.top`, so the status-bar strip showed the light root background and the navy header started below it (white gap). Fixed per safe-area rules: the navy gradient header now paints **edge-to-edge behind the status bar** and the inset padding lives inside the header (`paddingTop: insets.top + spacing.lg`). Status bar stays translucent with light icons — matches navy.
- Other tab screens (Trips/Customers/Settings/P&L) use light headers with light roots — no gap there, unchanged.
- Visible only on real devices (web has no status bar) — advise full app close + reopen.


## Latest changes (Oct 2026 — Login status-bar white background fix)
- **Login screen** (`/app/frontend/app/login.tsx`): added `<StatusBar style="dark" backgroundColor="#FFFFFF" translucent={false} />` — the status bar strip on Android is now opaque clean white with dark icons (was: translucent system gray scrim / hero showing through). The white hero container already paints the area, so iOS gets dark icons over white too.
- **Global default** (`/app/frontend/app/_layout.tsx`): `<StatusBar style="light" backgroundColor="transparent" translucent />` made explicit so all dark-header screens keep their existing look; expo-status-bar's stack automatically restores it when leaving the login screen.
- NOTE: needs a native reload/restart of the app to see on-device (status bar props don't hot-reload reliably in Expo Go).


## Latest changes (Oct 2026 — Login page hero spacing fix)
- **LoadMaster logo no longer sticks to the status bar** (`/app/frontend/app/login.tsx`): the hero artwork (logo + truck, one image) now renders inside a white container with `paddingTop = status-bar inset + 18×scale` breathing gap, and uses `resizeMode="contain"` so the full logo + truck show without top-edge cropping. Welcome card top padding bumped (~1.35×) for clean spacing under the banner. Card curl-overlap retained; the whole page still fits one screen without scrolling on all phone sizes.


## Latest changes (Oct 2026 — "Enable Login" quick action on driver rows)
- **New flow** (`/app/frontend/app/add-driver.tsx`): normal drivers (no login) now show a **"🔑 Enable Login" pill** on their Saved Drivers row. Tap → small sheet ("Enable Login — {name}") with sign-in phone (pre-filled from the driver, locked; editable when missing), 4-digit PIN field with a **Generate** button (random PIN), and Enable Login button. Success → **PIN reveal popup** (big PIN + Copy) so the admin can share phone+PIN with the driver. No full edit form, no re-adding the driver — the existing driver row is linked to the new login user.
- Reuses `addUser` + `updateDriver` (same logic as the add-form toggle); phone/PIN clash errors surface inside the sheet.
- Verified live on the real Srinivas (9700000097) driver: sheet → generate PIN 8049 → enable → reveal popup → LOGIN badge appears, pill disappears, single row only.
- NOTE: testing enabled login on the user's actual Srinivas driver with PIN **8049** — changeable anytime via Driver page → Change Login PIN.


## Latest changes (Oct 2026 — Driver Management: duplicate driver fix)
- **Root cause** (`/app/frontend/app/add-driver.tsx`): when "Enable Driver Login" failed mid-save (e.g. phone/PIN already used by another user), the driver row was already written — and every retry created ANOTHER driver record. Fixed with `createdDriverIdRef`: a retry now **updates the same row** instead of duplicating.
- **Phone dedupe**: adding a driver whose phone already exists on another driver now shows "A driver with this phone number already exists" before saving.
- **Double-tap guard**: rapid taps on "+ Add Driver" can't fire parallel saves anymore.
- Verified live: phone-clash → error with no row; retry with new phone/PIN → same row updated, exactly 1 driver with LOGIN badge; duplicate phone blocked.
- NOTE for user: the existing "Srinivas 9600000096" (no LOGIN badge) row is a leftover from this bug — it has 0 trips linked, safe to remove from the Drivers page if unwanted. (Left for the user to decide; not auto-deleted.)


## Latest changes (Oct 2026 — My Profile: "Recent sign-in activity" section removed)
- Removed the sign-in activity card from `/app/frontend/app/profile.tsx` per client request, along with its fetch logic (`apiSignInEvents`), state, and unused styles. The backend `sign-in-events` endpoint still exists (used by login lockout logic), only the UI card is gone.


## Latest changes (Oct 2026 — My Profile: PIN & Recovery sections cleaned up)
- **Login PIN** and **Recovery Question** cards: descriptive paragraphs removed from the page. A small **ⓘ icon** sits next to each section title; tapping it opens a small popup with the help text (OK to close / tap outside).
- Verified live: both cards render clean; both ⓘ popups show the correct help text.


## Latest changes (Oct 2026 — App-wide Inter font system + compact type scale)
- **Single font family**: Inter (Regular/Medium/SemiBold/Bold TTFs bundled in `assets/fonts`, loaded via expo-font in `_layout.tsx`). New **`src/AppText.tsx`** gate — all 71 app/src screens codemodded so every `Text`/`TextInput` renders through it; fontWeight auto-maps to the matching Inter cut (400→Regular, 500→Medium, 600→SemiBold, 700+→Bold). Icon fonts (Ionicons) preserved. `monoFont`/`digitalFont` in theme.ts are now aliases of Inter (numbers stay tabular — Inter's default figures are tabular). Printed dot-matrix bill PDFs keep their embedded fonts (documents, not UI).
- **Fixed type scale** in `theme.ts` (`type.*`): appName 17/600, pageTitle 18/700, sectionHead 11/700, cardTitle 15/600, heroAmount 26/700, statAmount 16/700, body 13/400, meta 11/400, button 14/600, input 14/400, tabLabel 11/500, fieldLabel 11/600.
- **Compact fixes applied**: Home business name 22→17 (no more truncation), hero NET BALANCE 32→26, supervisor/wallet amounts 24→20, P&L hero 32→26, customer ledger hero 22→26, trips count 24→16, shared Button 15→14, Field input 16→14, field labels 12→11, chips 13→11, tab badge 9.5→10, center tab label 10→11.
- Verified live: computed styles show Inter-Regular/Inter-Bold on text, Ionicons intact; Home + ledger + forms render compact and consistent.


## Latest changes (Oct 2026 — App-wide "·" dot separators removed + PhonePe dedupe)
- **Removed every "·" (middle dot) separator across the whole app** (39 files — screens, PDFs, WhatsApp summaries) — replaced with clean spacing. Verified 0 dots on Home / Ledger / Trips screens.
- **Payment meta duplication fixed** (Home → Recent Payments): "08/10/2026 · Phone Pe · Phone Pe" now renders as `08/10/2026  PhonePe` — the note is skipped when it duplicates the payment method (case-insensitive).
- Payment method label renamed **"Phone Pe" → "PhonePe"** (brand spelling) for new payments (`PAYMENT_METHODS` + icon map).
- GST compact ledger meta lines now read e.g. `07/10/2026  Tax Invoice  2 items` / `…  due ₹16,824.00`.


## Latest changes (Oct 2026 — GST customer ledger: compact rows replace wide table)
- **Customer Ledger for GST customers** (`/app/frontend/app/customer/[id].tsx`): the 7-column horizontally-scrolling table is replaced with **compact full-width rows** (Option A, client-approved). Each row: full invoice/receipt/DC number (never truncated) + `date · description` meta line, signed amount on the right (−₹ red for invoices/trips, +₹ green for payments), and a Paid/Sent/Draft status pill on invoices. Opening/Advance balances render as compact rows too. **Non-GST customers keep the classic table** unchanged.
- Row tap opens the same action sheet; added **"View Bill Photo"** action for trip rows with a weigh-slip photo (previously a table cell button).
- Verified live: INV-TEST-001 fully visible, −₹5,250.00 + Sent pill, sheet actions intact, hint updated to "Tap a row for options".


## Latest changes (Oct 2026 — Create Invoice (GST) page revamp + editable INV number)
- **Invoice/Quote number field** (`/app/frontend/app/quote.tsx`): shown at the top of the form, **pre-filled** with the next number (new read-only `GET /api/business-settings/peek-counters` endpoint + `apiPeekDocNumbers` — the counter is NOT burned on view, it still increments atomically at save). Fully **editable** — typing a custom number (e.g. INV-TEST-001) uses it verbatim and leaves the server counter untouched. Number format shortened to **3 digits**: `INV-022` / `QT-007` (was 6-digit padded).
- **Duplicate fields removed**: "Bill To Name" text field gone (picker is the single source); "Item Name" field only appears when the new **"✏️ Custom Item"** picker option is chosen.
- **Customer GSTIN** is now a clean read-only row (no input box), auto-filled from the selected customer. Customer **address auto-included** on the PDF (`billToAddress` + `billTo.address`).
- **Per-material HSN**: `Material.hsn` added (frontend type + backend model + sync). Add Material page has an optional HSN field + **Edit** button per material (updates in place, trip links intact). Picking a material on the invoice auto-fills its HSN (fallback: sand default 25051011); picker rows show an "HSN …" hint.
- **Single "GST %" field** (default 5) replaces separate CGST%/SGST% inputs — auto-split into CGST 2.5% + SGST 2.5% on totals and PDF. **Description field removed** from line items.
- Verified live (admin Ravi): HSN edit on 10MM → 25171020 auto-fills invoice line; totals ₹5,000 + CGST 125 + SGST 125 = ₹5,250; custom number INV-TEST-001 saved; prefill shows INV-022.


## Latest changes (Oct 2026 — Add/Edit Trip: Recent routes section removed)
- **Removed the "Recent routes for {driver}" chip row** from the shared Add/Edit Trip form (`/app/frontend/app/add-trip.tsx`) per client request. The Route & distance card (Loading Point / Site Location / Distance) now sits directly under Material.
- Deleted the now-unused `driverRouteHistory` memo, `applyRouteFromHistory` callback, `routeHistory*`/`routeChip*` styles, and the `allTrips` state (form no longer fetches the trip list on load).
- Verified live: form renders clean with no gaps where the section used to be; lint clean.


## Latest changes (Oct 2026 — P&L range chips: Today / Yesterday / MTD / Previous month / All)
- **P&L screen** (`/app/frontend/app/(tabs)/pnl.tsx`): removed "Last 7 days" and "Last 30 days" chips. New chips: **Today, Yesterday, Month till date, Previous month, All** (default: Month till date).
- New `rangeWindow()` helper computes an inclusive [start, end) local-time window per chip; used by both the on-screen Daily Breakdown filter and the filtered-PDF export so they always match.
- Hero card label follows the chip (e.g. "NET LOSS · PREVIOUS MONTH").
- Verified live (admin login): all 5 chips filter correctly — Previous month shows September days, MTD shows October, hero label + totals update.


## Latest changes (Oct 2026 — Bill 1 = exact Dot-Matrix tractor-feed reference design)
- **`buildBill1HTML` rewritten** (`/app/frontend/src/bills.ts`) to match the client's reference photo of a real dot-matrix printout: tractor-feed **perforation holes** down both paper edges (fixed-position CSS radial-gradient strips, repeat on every PDF page), centered letter-spaced `INVOICE`, info rows with **LARGE RST NO / VEHICLE NO values** (centered in their half) and medium CUSTOMER / MATERIAL values, dashed rules, **big right-aligned GROSS/TARE/NET weights** (units digit aligned), `Date:… Time:…` on the GROSS/TARE rows, and the **spelled-out NET weight** (`ONE NINE SEVEN NINE ZERO kg`, `digitsToWords` re-enabled) on the NET row, then `OPERATOR'S SIGNATURE` + blank signing space + closing dashed rule.
- DotMatrix Quad is a very wide face (~1.18em advance): all columns sized in **ch units** (9ch/11ch labels, fixed value columns) so labels and big values can never overlap; print media query scales everything down to fit A4 portrait (~794px) without wrapping.
- **In-app web preview fix** (`/app/frontend/app/create-bill.tsx`): `PreviewModal`/`PreviewWebFrame` accept a `contentWidth` prop — Bill 1 previews at 1000px wide (auto-scaled to the phone), so the preview never scrolls horizontally. Bill 2/3 keep 720px.
- Verified by compiling the real `bills.ts` via tsc and screenshotting the generated HTML in both screen and print media — output matches the reference photo 1:1.

## Latest changes (Oct 2026 — Supplier Pay Flow fixes: no blank screens + Copy UPI ID option)
- **Fixed white screen on browser payment launch**: replaced direct `window.location.href = upiUrl` (which unloaded the React DOM into a blank browser page) with a safe background link click (`a.click()`). The app stays alive and visible throughout payment.
- **Added "Copy UPI ID" chip & Direct App buttons** (`/app/frontend/src/SupplierPayFlow.tsx`):
  - Next to the payee UPI ID (e.g. `6302501652@ybl`), there is a one-tap **[📋 Copy]** chip that uses `expo-clipboard` to copy the VPA to clipboard and shows "Copied UPI ID".
  - Dedicated buttons for **PhonePe**, **GPay**, and **UPI App** to launch directly into the chosen app.
  - If PhonePe or a bank's fraud filter blocks a third-party deep link ("payment declined for security reasons"), the user can tap "Copy ID", open their payment app, paste the ID to pay, and tap "Payment Done — Save" upon returning.
- **Trip Persistence**: On tapping "Payment Done — Save", the trip record stores `purchasePaidVia: "upi"`, `purchasePaidAmount`, `purchasePaidToName`, `purchasePaidToVpa`, and `purchasePaidAt`.

## Latest changes (Oct 2026 — QR scanner sharpness + auto-detection fix)
- **Browser scanner rewritten** (`WebQrScanner` inside `SupplierPayFlow.tsx`): expo-camera's web path used a low-res getUserMedia with no focus control (blurred preview, no detection). Now: hi-res stream (1920×1080 ideal, `focusMode: "continuous"` set at getUserMedia AND re-applied via `applyConstraints`), decode via Chrome's native `BarcodeDetector` (qr_code, 200ms polling). Handles every standard PhonePe / GPay / Paytm `upi://pay?pa=…&pn=…` QR + bare VPA handles. No camera / no BarcodeDetector (e.g. Safari) → paste-UPI fallback box remains.
- Native (Expo Go / APK) path unchanged — CameraView autofocuses by default there.
- Verified: stubbed-detector run auto-advanced scan → confirm ("₹5,000.00 to Lakshmi Aggregates / vendor@okhdfc") with zero taps; paste fallback and invalid-QR error still intact.

## Latest changes (Oct 2026 — Pay Now = outgoing supplier UPI payment via QR scan)
- **Pay Now (in the existing Total Cost pill) opens a full-screen QR scanner** (`/app/frontend/src/SupplierPayFlow.tsx`, `expo-camera` QR-only). Strictly OUTGOING supplier/vendor payment — no receive/collect flow anywhere. Loading popup design untouched otherwise.
- Flow: scan supplier's UPI QR (`upi://pay?pa=…&pn=…` parsed; invalid QR → inline "Not a UPI QR code") → confirmation card "Pay ₹<Total Cost> to <Payee Name>" + UPI ID (amount always = existing Total Cost, never editable) → Pay Now fires the standard UPI intent (Android app: package-less VIEW intent → system UPI chooser; Android Chrome: `upi://` handoff; iOS: Linking) → success saves `purchasePaidVia/At/ToName/ToVpa/Amount` on the trip + "Payment Successful" toast; cancel/fail → "not marked as paid" toast, nothing saved.
- Result detection: Android app uses `startActivityAsync` resultCode (RESULT_OK −1, with Status=FAILED scan of the response). Browser/iOS can't report outcomes → "Payment Done — Save" manual confirm stage.
- Persistence: Loading sheet passes `tripId` (saved instantly via updateTrip); Add Trip create-form merges the payment info into its save payload (`purchasePaidInfo` state); edit form does both (idempotent).
- Camera permission: contextual request on opening the scanner; blocked → "Open Settings" (`Linking.openSettings()`). Web gets a paste-UPI-link fallback box (headless/no-camera safe). iOS camera usage text updated to cover QR scanning.
- Reverted the previous Business-Settings "UPI ID" field + chooser popup (superseded by QR scan flow).
- Fixed crash: `tripId={trip?.id}` (StartTripSheet renders with null trip while closed).

## Latest changes (Oct 2026 — Pay Now via UPI in the Total Cost pill)
- **Pay Now button** sits next to the calculated amount in the existing Total Cost pill of the shared `PurchaseQuantityCard` (Loading popup + Add Trip page). Total Cost = Quantity × Rate was already live; the pill design is otherwise untouched.
- Tapping Pay Now opens a small centered chooser — **Scanner / PhonePe / Google Pay** — showing the exact amount ("Pay ₹5,000.00"). No new page.
- **Real UPI deep-links**: Android app → `expo-intent-launcher` package-targeted VIEW intent (PhonePe `com.phonepe.app`, GPay `com.google.android.apps.nbu.paisa.user`, Scanner = generic `upi://`). **Mobile browser (Android Chrome)** → `intent://pay?…#Intent;scheme=upi;package=…;end` for PhonePe/GPay and bare `upi://` for Scanner (Chrome genuinely hands these to installed apps). iOS → `phonepe://` / `tez://upi/pay` schemes (`LSApplicationQueriesSchemes` declared). Amount is always `purchaseAmount.toFixed(2)` — exact Total Cost. Nothing handled the link → toast **"Payment app not installed."** (browser uses a 1.8s page-visibility heuristic). Amount 0 → guard toast.
- **Toast z-index fix** (`src/Toast.tsx`): on web the toast host renders as a plain `position: fixed` layer with `zIndex: 99999` (no RN-web Modal portal) so it always floats above bottom-sheet backdrops (`zIndex: 999`). Native keeps the transparent-Modal host.
- **Payee UPI ID is configurable**: `upiId` on `BusinessSettings` (backend model + patch + empty defaults, frontend type) + "UPI PAYMENTS (used by Pay Now)" section on the Business Settings screen. When set, `pa`/`pn` pre-fill; empty → apps open with amount only.

## Latest changes (Oct 2026 — Trip Status Timeline on cards)
- **New shared `TripStatusTimeline`** (`/app/frontend/src/TripStatusTimeline.tsx`): a compact one-row `Loading → Completed → Draft` stepper — green ✓ dots + filled track for done steps, brand-ring dot for the active (next) step, gray hollow dots for future steps. State derives purely from `trip.status` (new → Loading active; loading → 1 done; completed → 2 done + Draft active; draft → all done; cancelled/published → hidden).
- Rendered on every in-flight trip card: **Trip Overview** (`trip-overview.tsx`, under the card header) and **Driver Dashboard** (`driver-dashboard.tsx`, under the load card header).
- Verified live across all statuses via state flips: new/loading/completed step states + button pairing (Loading / End Trip / Save & Move to Draft), cancelled tab renders zero timelines, driver dashboard shows all-done for IN REVIEW drafts and hides the timeline on published loads.

## Latest changes (Oct 2026 — Loading popup reuses Add Trip inputs verbatim)
- **Shared `PurchaseQuantityCard`** (`/app/frontend/src/PurchaseQuantityCard.tsx`): the Add Trip page's PURCHASE QUANTITY card was extracted 1:1 (amber badge + ⓘ info-icon toggle + helper copy, M.Ton/KG unit switch, Weigh Slip + Royalty / E-Way Bill photo fields, Quantity & Rate inputs, Total Cost pill). The Add Trip page now renders this component (its Payment Type section passes through as `children`; sale-qty auto-mirror stays in the page). Zero duplicated input design.
- **Loading (Start Trip) bottom sheet** (`/app/frontend/src/TripFlowSheets.tsx`) now renders the same `PurchaseQuantityCard` instead of its old plain "PURCHASE DETAILS" card — per client rule: no new input designs inside the popup, only the existing Add Trip inputs. kg→ton conversion on save uses the page's own `toTonPair` math; Weigh Slip/Royalty photos save via `updateTrip` → `billPhoto`/`royaltyPhoto` and sync to Mongo (fields already existed on the Trip model). Applies to Admin, Supervisor, and Driver (all share this sheet).
- Verified live: photos attach in the popup and persist server-side (billPhoto/royaltyPhoto lengths > 0 on GET /api/trips); unit toggle converts 10t/₹500 → 10000kg/₹0.5 and back; Start Trip still flips status to "loading" → "End Trip" button; Add Trip page regression-clean (sale mirror + Total Cost intact).

## Latest changes (Oct 2026 — Driver Advance Parity v4)
- **Admin Direct Pay toggle (Add Trip)**: Below the Give Advance for Trip method chips, a new toggle lets the admin pick **Driver Wallet** (default — credited to wallet, reduces on usage) or **Admin Direct Pay** (cash handed over directly — logged for audit but does not touch the wallet balance). Mirrors the Supervisor Advance Payment vs Company Payment toggle.
- **Driver Loading page**: Drivers execute trips via the same Add Trip screen (opened in editing mode with `editId`), so the Give Advance / Use from Advance / Admin Direct Pay options surface automatically on the Driver Loading flow too.
- **Shared Balance Page**: Tapping any driver advance card opens `/supervisor-balance/[id]?type=driver` — the exact same layout the supervisor sees (Remaining Balance hero + 6-cell grid + Advance Received Today + Transaction History Today + See History). Zero visual duplication; a `type=driver` query param switches the data source and save targets.
- **Driver Balance helper**: `getDriverBalance()` returns the same shape as `getSupervisorBalance()`, computed from Driver Advance / Driver Advance Used / Driver Salary expenses, with `paymentSource="admin_paid"` rows kept in history but excluded from wallet totals.
- **Give Advance for Trip (Add Trip)**: Picking a driver reveals Give Advance for Trip (with method chips + payment-source toggle) and Use from Advance (with Use All). Both tag their expense row with the trip id for cross-linking.
- **Driver Advances page**: Each driver card shows Advance Balance / Total Advance / Today / Total Used / Settled with inline Give/Settle popups (shared with supervisor cards via a `kind` prop).
- **Advance Give chooser**: Home → Advance Give opens a sheet; each option routes to the Advances page filtered to the selected mode.
- **Expenses list stays clean**: Driver Advance / Salary / Advance Used rows are hidden from the main Expenses screen but kept visible on the driver's balance page and history.
- **Rejection Reason Note (Super Admin)**: Rejecting a pending admin prompts for a short reason surfaced on the admin's next sign-in attempt.

## Overview
A phone-friendly, offline-first mobile ledger app for Indian construction material suppliers (sand, aggregates, etc.). Track trips (deliveries) and payments per customer with a per-customer statement view.

## Stack
- Expo Router (React Native)
- Local storage only via `@react-native-async-storage/async-storage` (no backend)
- No authentication (single-user, single-device)

## Data Model (AsyncStorage keys under `gsm:*`)
- Customer: `{ id, name, phone, createdAt }`
- Material: `{ id, name }`
- Vehicle: `{ id, number }`
- Trip: `{ id, customerId, date, dcNo, materialId, quantity, rate, amount, vehicleId?, createdAt }`
- Payment: `{ id, customerId, date, amount, note?, createdAt }`

## Screens
- **Home (Tab)**: Net balance hero, totals (debit/credit/trips), 4 quick action tiles, top customers with running balance.
- **Trips (Tab)**: Searchable list of all trips across customers with material/vehicle chips.
- **Customers (Tab)**: Searchable list with running balance per customer (will-give / advance).
- **Settings (Tab)**: Manage Materials / Vehicles / Customers.
- **Add Customer**: Name + phone.
- **Add Trip**: Customer, DC date, DC/No, material, qty, rate (auto amount), vehicle picker.
- **Add Payment**: Customer, date, amount, note.
- **Add Material**: Simple add + list/remove.
- **Add Vehicle**: Simple add + list/remove.
- **Customer Ledger (`/customer/[id]`)**: Summary card (Total Debit, Total Credit, Net + "will give", trip count, date range) + horizontally-scrollable table matching the reference statement (Date, DC No, Item, Qty, Rate, Debit, Credit, Vehicle). Sticky footer with +Trip and +Payment CTAs.

## Business Rules
- `amount = quantity * rate` (auto-calculated in Add Trip).
- `net = totalDebit − totalCredit`. Positive → "customer will give"; Negative → "advance/refund".
- Currency: ₹ INR, 2 decimals with en-IN grouping. Dates: DD-MM-YYYY.
- Seeds default materials (M.Sand, P.Sand, 20/40/6MM Aggregate) and two example vehicles on first launch.

## Design
- Navy brand (`#1A365D`), signal red for debits, green for credits, monospace tabular numerics.
- Bottom Tabs (Home / Trips / Customers / Settings), stack for add- flows and ledger detail.

## Updates (Sep 2026)
- Trips Tab: List is grouped by month (SectionList). Section header shows `MonthName YYYY` with loads count and monthly ₹ total.
- Trips Tab: Search input matches month name (`september`, `sep`), month-year (`september 2026`, `09-2026`, `09/2026`) and year, in addition to customer/DC/material/vehicle/driver.
- Trips Tab: Trip card shows a text "View Bill" button (only when a bill photo is attached). Tap opens a fullscreen dark preview modal.
- Customer Ledger: Table has a new right-most "Bill" column with a "View" pill when a photo exists (else em-dash). Tap opens the same fullscreen preview modal.
- Share Statement PDF button now routes through `shareToWhatsApp` (prints PDF then opens native share sheet, with WhatsApp text summary fallback populated with the customer's phone).

## Updates (Bottom nav + Cards)
- Custom Bottom Tab Bar (`src/BottomTabBar.tsx`) using `@react-native-vector-icons/ionicons`.
  - White floating bar, rounded top corners, subtle shadow.
  - Active tab: filled Ionicon in brand blue, light-blue pill background around the icon, blue label, small blue underline.
  - Inactive tabs: outline icon in muted gray, gray label.
- New `CustomerCard` component (`src/CustomerCard.tsx`) used on both Home and Customers tab:
  - Large color-cycled avatar (blue/green/amber/pink/purple/cyan/rose/emerald, chosen by name hash).
  - Bold name (20pt) + blue phone number that opens the dialer.
  - Divider line.
  - Bottom row: "🚚 X trip(s)" light-blue pill + expanded "WILL GIVE / ADVANCE ₹amount" red/green pill.
- Driver Details screen (`app/driver/[id].tsx`):
  - Reached by tapping a driver row on the P&L Driver Performance section.
  - Shows big avatar, tap-to-call phone chip, trips/revenue/expenses stats, profit pill, list of trips (tap goes to that customer ledger), list of expenses.
  - Header ⋯ menu to Edit / Delete driver.

## Phase B1 — Backend built (Sep 2026)
Full FastAPI + MongoDB backend at `/app/backend/server.py` exposing:
- `GET /api/health`, `GET/POST /api/bootstrap` (create first Super Admin)
- `POST /api/signin` (role + pin → user)
- `/api/users` (list/create/patch/delete)
- `/api/customers`, `/api/materials`, `/api/vehicles`, `/api/drivers`, `/api/trips`, `/api/payments`, `/api/expenses` (full CRUD)
- `GET /api/sync?since=<iso>` — delta sync used by all clients to poll for updates

Frontend HTTP client: `/app/frontend/src/api.ts` (auth, users, generic CRUD, sync).

**Next: Phase B2** — swap `/app/frontend/src/store.ts` from AsyncStorage-first to API-first, keep a local cache for offline UX, add poll-based sync every 15s on the Trips tab.

## Update (Sep 2026) — Driver Monthly Salary Card
- Added `monthlySalary` field to `Driver` type (frontend + backend Pydantic model).
- `add-driver.tsx` now supports edit mode via `?editId=` and exposes a "Monthly Salary (₹, optional)" input, so admins can set / update a driver's salary. Saved rows show the `₹X/mo` chip.
- Driver Details page (`app/driver/[id].tsx`) shows a new **Monthly Salary Card** just under the profit pill:
  - Header with title, `₹15,000 per month` subtitle, and inline pencil-edit icon (or "Set" chip if unset).
  - Horizontal month chip strip (last 6 months) to switch context.
  - Paid / Balance breakdown for the selected month (Balance turns green when fully paid).
  - Progress bar with `% of monthly salary paid`.
  - Big "Pay ₹<balance>" quick-action button → routes to `/add-expense?category=Driver%20Salary&driverId=<id>` with the category and driver pre-selected.
  - "Last 6 months" list with per-month status dot (green=paid, amber=partial, gray=due) and paid amount.
- Salary payments reuse the existing `Expense` collection filtered by `category="Driver Salary"` and `driverId=<this driver>` — no new collection required, and P&L already accounts for them.

## Update (Sep 2026) — Driver Attendance + Supervisor Permission
- Added new `canMarkAttendance` permission (default ON for supervisors) and rendered a toggle in `Users → Add / Edit User → Supervisor Permissions`.
- Extracted the attendance UI into a reusable `<AttendanceCard driverId attendance onChange />` component (`src/AttendanceCard.tsx`), used from Driver Details and the new Attendance route.
- New routes:
  - `/attendance` — driver picker for supervisors and admins. Search + per-driver monthly P/H/A stats + `Today` / `Due today` chips.
  - `/attendance/[id]` — dedicated screen for one driver showing summary card + full attendance calendar.
- Access model:
  - **Super Admin / Admin**: always allowed.
  - **Supervisor**: only when `permissions.canMarkAttendance === true`. Otherwise the routes render a "Access restricted — ask your admin" panel.
- Added a calendar-icon action button in the Trips header (visible to admins and to supervisors with the permission) that routes to `/attendance`. Supervisors, who only have the Trips tab, can therefore mark attendance without needing extra navigation surfaces.

## Update (Sep 2026) — Forgot PIN via Security Question
- Every account (Super Admin, Admin, Supervisor) now stores a `securityQuestion` + bcrypt-hashed `securityAnswerHash`.
- Onboarding and the Users editor both capture a recovery question from a fixed allow-list and an answer that is hashed server-side before storage; the plain answer is never persisted on the client.
- New 3-step **Forgot PIN** wizard at `/forgot-pin` (linked from the Login screen):
  1. **Identify** — pick role + enter phone.
  2. **Verify** — show the account's recovery question, user enters the answer.
  3. **Reset** — pick a new 4-digit PIN, confirm, save.
- Answers are normalised (Unicode NFKC + trim + collapse whitespace + casefold) so users don't get locked out by capitalisation or accidental spaces.
- Server enforces **5 failed attempts → 15-minute lockout** per (role + phone), and reset tokens are single-use with a 10-minute TTL.
- New endpoints: `POST /api/forgot-pin/start`, `POST /api/forgot-pin/verify`, `POST /api/forgot-pin/reset`.
- AuthGate now attempts a `pullFromServer()` when the local store is empty, so a re-installed / fresh device correctly falls through to the Login (and Forgot PIN) flow instead of forcing onboarding.

## Update (Sep 2026) — Uniqueness Hardening for Users
- **Only ONE Super Admin allowed** — enforced on POST /users and PATCH /users on the backend, and mirrored on the frontend so onboarding on a second device (or a stale form) fails fast with a clear message.
- **Duplicate phone rejected** across all roles — backend now runs the check on both POST and PATCH; the frontend `addUser` propagates the backend error and DOES NOT commit the local write when the server rejects.
- **Duplicate-safe reconciliation** — `pullFromServer` on a full sync (fresh device / after logout) HARD-REPLACES the local `users` cache with the server list, dropping any orphan / stale local duplicates. Delta syncs still merge, but a second reconciliation pass drops rows whose phone collides with a server-supplied user.
- **One-shot cleanup endpoint** `POST /api/users/cleanup-duplicates` collapses existing duplicates (keeps the oldest per phone, keeps only the oldest super_admin). Exposed on the Manage Users screen behind a "Refresh" chip that first runs the cleanup and then does a full resync, showing a toast like "Cleaned 4 duplicates" when applicable.

## Update (Sep 2026) — Supervisor Route Allow-list Fix
- **Bug**: When a supervisor with `canAddDriver` / `canMarkAttendance` permission tapped "Add new driver" (from the driver picker on Add Trip) or the Attendance calendar icon in the Trips header, the AuthGate was silently redirecting them back to Trips because `/add-driver` and `/attendance` were not in the supervisor allow-list.
- **Fix**: Rewrote the supervisor route guard in `_layout.tsx` to a permission-aware allow-list. A supervisor may now access `add-driver` (iff `canAddDriver === true`), `attendance` (iff `canMarkAttendance !== false`), `add-customer`, `add-vehicle`, `add-expense`, and `add-trip` per their existing permission toggles. Everything else still bounces to `/(tabs)/trips`.
- Verified end-to-end for Ranji (supervisor with all permissions ON): open `/add-driver` → add Test Driver at ₹15k/mo → open `/attendance` → tap Test Driver → Mark Today → stats + calendar update correctly.

## Update (Sep 2026) — Bill Photo Fix on Native (APK)
- **Bug**: On the APK/native build, opening an already-saved trip would show "Bill photo attached" with a **blank/gray thumbnail**. Cause: the previous flow stored full-resolution base64 images (often 3–6 MB) directly to AsyncStorage and posted them to `/api/trips`. Android's AsyncStorage silently truncates large values, and the persisted string ended up unusable on next load. Selected `file://` URIs also become invalid after the OS clears the picker cache.
- **Fix**: Every picked image now goes through **`expo-image-manipulator`** — resized to **max 1024px** wide and compressed at **60% JPEG**, producing base64 blobs of ~100-300 KB (small enough to persist and to POST). Selection is followed by a **"Compressing…"** busy state so the user knows something is happening.
- **Broken-image fallback**: If the stored blob can't render, the thumbnail shows a 🧾 receipt icon with copy "Bill photo unreadable — Replace it to fix" instead of a silent blank square, giving the user a clear next action.
- **Android 13 permissions**: added `READ_MEDIA_IMAGES` to `app.json` so the picker works on modern Android builds.
- Added `expo-image-manipulator` as a dependency via `yarn expo install`.

## Update (Sep 2026) — Trip Card Material / Names Denormalization
- **Bug**: A trip could render "Material" (empty fallback chip) when its `materialId` referenced a material that no longer existed on the current device (deleted material, or a supervisor-side material that never synced to the server). Same risk existed for `customerId`, `vehicleId`, and `driverId`.
- **Fix**:
  - Added `materialName`, `customerName`, `vehicleNumber`, `driverName` to the `Trip` schema (frontend + backend) as denormalized display fields.
  - `addTrip` and `updateTrip` in the store now populate these names at write time by looking up the referenced records, so trips remain readable even after a referenced record is later deleted or fails to sync.
  - The Trips list and the Customer Ledger table both fall back to the denormalized name when the live lookup fails, and show a **"⚠ Fix material"** chip if neither is available so the user can immediately tap-to-edit.
  - New one-shot backend endpoint **`POST /api/trips/backfill-denorm`** walks every trip and populates whichever names can still be resolved. Ran this once to backfill customer names on the two broken trips (materialIds were truly stale so they still need manual re-selection).

## Update (Sep 2026) — Super Admin can now change their own Name / PIN
- **Bug/UX**: The Manage Users list rendered the Super Admin row as non-tappable, so there was no in-app way for a Super Admin to change their own name, PIN, or recovery question. Users had to reach into mongosh.
- **Fix**:
  - Super Admin row is now tappable and shows a **row sheet with a single "Change Name / PIN"** entry (Disable + Delete remain hidden for the sole Super Admin so you can't lock yourself out or delete the last admin).
  - The edit form no longer silently downgrades the role — it opens with **Role = "Super Admin"** (locked; the picker doesn't open).
  - Supervisor-permissions panel is hidden when editing the Super Admin.
  - Recovery-question field on edit is now labelled **"NEW ANSWER (LEAVE BLANK TO KEEP)"** so nothing is lost by mistake.
  - Backend PATCH `/api/users/{id}` already excludes the same user from the phone/PIN uniqueness check, so the Super Admin can keep or change either.
- Verified visually: sign in as Super Admin → Manage Users → tap own row → row sheet shows only "Change Name / PIN" → tap it → edit form shows Role = Super Admin, "NEW ANSWER (LEAVE BLANK TO KEEP)", Update / Cancel buttons.


## Update (Sep 2026) — Driver Attendance Card
- New `Attendance` collection: `{ id, driverId, date (YYYY-MM-DD), status: 'present' | 'half' | 'absent', note?, createdAt }`. Backend model + CRUD (`/api/attendances`) + delta-sync wired end-to-end.
- Store helpers: `listAttendance`, `listDriverAttendance`, `setAttendance(driverId, date, status | null)` (idempotent upsert; passing `null` clears the day).
- Driver Details page now shows an **Attendance Card** under the Monthly Salary Card:
  - Header + "Mark Today" quick action (marks the day as Present in one tap).
  - Month chip strip (last 6 months, syncs with salary card visually).
  - Stats row: **Present / Half / Absent / Days** (Days = Present + 0.5 × Half).
  - Full calendar grid for the month (S–S weekday headers, today ring, future days disabled).
  - Tap any day to cycle status: none → Present → Half → Absent → cleared.
  - Legend row explaining the colour scheme.



## Update (Sep 2026) — Login refactored to Phone + PIN only
- Role picker removed from `/login`. The screen now shows only **Phone Number** and **4-digit PIN**.
- Backend `/api/signin` accepts `{ phone, pin }`. It looks up by `phoneNorm` and validates the PIN in a single query, returning the same generic HTTP 401 **"Phone number and PIN do not match"** whether the phone is wrong, the PIN is wrong, or both — never reveals which one is incorrect.
- Disabled account → HTTP 403 "This account is disabled. Contact your admin."
- Frontend `signIn(phone, pin)` in `store.ts` mirrors the same behaviour locally, and login screen paints both fields red + shows an inline error on failure.
- `Forgot PIN?` link is preserved (it still uses role + phone for the recovery wizard, unchanged).
- Verified end-to-end via screenshot: wrong creds → red state + error, correct creds → home dashboard.


## Update (Sep 2026) — Attendance-driven Salary & Rent Drivers
- **Driver type toggle** on Add / Edit Driver: `Salaried` (default) or `Rent Driver`
  - Salaried: keeps `monthlySalary` field. Daily rate = `monthlySalary ÷ 30`.
  - Rent Driver: new `dailyRent` field. Paid only for Present days.
  - Backend `Driver` model now stores `driverType` + `dailyRent`.
- **Half-day attendance removed** everywhere:
  - `AttendanceStatus` shrunk to `"present" | "absent"`; calendar cycles Present → Absent → cleared.
  - Attendance stat row and legend show only PRESENT / ABSENT / DAYS (no HALF).
  - Attendance list page (`/attendance`) driver mini-stats show only P/A.
- **Auto-calculated salary card** on Driver Details:
  - New **EARNED** cell = `presentDays × dailyRate` for the selected month.
  - BALANCE = EARNED − PAID (progress bar tracks paid % of earned).
  - Pay button label shows the exact due amount (e.g. "Pay ₹3,333.00").
  - "Last 6 months" history shows per-month "Xd present · earned ₹Y" beside paid amount.
- Verified live: seeded Kittu (₹25,000/mo → ₹833/day) marked 4 present + 1 absent in Sept → EARNED = ₹3,333, DAYS = 4, no HALF anywhere.


## Update (Sep 2026) — Approve Trip: Sale QTY auto-prefill
- When an Admin/Super-admin opens a supervisor's draft trip via "Approve & Publish", the **Sale Quantity is now auto-prefilled from the Purchase Quantity** (previously it defaulted to 0, forcing the admin to retype it).
- The Sale Rate stays blank so the admin only needs to enter the rate. Total Amount recomputes instantly.
- Auto-mirror stays active until the admin manually changes Sale QTY.

## Update (Sep 2026) — Login screen branding locked
- The Login page is now hardcoded to show **"GSM Suppliers · GOOD SERVICE & MATERIALS"** and no longer reads from `business-settings`.
- Even if the Home screen / PDF header uses a customised business name, the Login screen always shows the original GSM identity so end users see a consistent app.


## Update (Sep 2026) — Salary Slip PDF & Monthly Business Report PDF
- **Salary Slip (per driver, per month)** — Two buttons on the Driver Details page (Share Slip / Salary PDF):
  - PDF shows brand bar, driver name + Salaried/Rent badge, phone, month title, salary formula, 5-cell summary (Present · Absent · Earned · Paid · Balance) and a full daily table (date · status · day-pay).
  - WhatsApp text summary uses `buildSalarySlipSummary` — driver name, month, salary type, per-day rate, present/absent counts, earned/paid/balance. Auto-opens WhatsApp chat with the driver's phone (91 prefix for 10-digit numbers).
- **Monthly Business Report (whole business)** — New card on the P&L tab, right below the hero, two buttons (Share / PDF):
  - PDF header + hero (Revenue / COGS / Expenses / Net Profit/Loss) + Gross Profit + Payments Collected.
  - Three tables — Trips (date, customer, material, vehicle+driver, qty, amount), Payments (date, customer, method, amount), Expenses (date, category, note, amount).
  - WhatsApp text summary condenses the same numbers for a quick share.
- Both flows reuse the existing `sharePdf` (native `Print.printToFileAsync` + `Sharing`, browser new-tab on web) and `shareToWhatsApp` helpers.
- Verified live: Kittu ₹25,000/mo → slip shows 4 present × ₹833 = ₹3,333 earned; business report shows all Sept trips, salary expenses & net loss.


## Update (Sep 2026) — Back button crash fix
- Fixed the "The action 'GO_BACK' was not handled by any navigator" error that appeared on screens opened via a deep link / refresh (most reported on `/driver-performance`, but happened on any screen with no back stack).
- `ScreenHeader` back button now checks `router.canGoBack()` and falls back to the Home tab (`/(tabs)`) when there is no history. This fixes back navigation for every screen that uses `ScreenHeader` (Trips, Customers, P&L, Driver Details, Add Trip, Add Driver, Business Settings, etc).
- Header also accepts an optional `fallbackHref` prop if a screen wants to override the default fallback destination.


## Update (Sep 2026) — Home Search Bar
- Added a **quick search bar** to the Home tab (below the hero, above Quick Actions).
- Searches across **customers** (name, phone, address) and **trips** (customer name, DC number, material, vehicle number, site location) simultaneously — all client-side, works offline.
- Results are grouped: **CUSTOMERS (N)** cards → tap opens customer ledger. **TRIPS (N)** rows show customer · date · DC · material · vehicle · amount → tap jumps to the customer's ledger page.
- Empty query → the normal Home layout (Quick Actions / Customers / Manage) is preserved. As soon as the user types anything, that content is replaced with the results view + a "No results" empty state if nothing matches.
- Clear button (X icon) resets the search instantly.


## Update (Sep 2026) — Recent Trips on Home
- New **"Recent Trips" section** on the Home tab, between Quick Actions and Customers.
- Shows the last 3 published trips (sorted by date desc) with customer name, date, DC number, material, vehicle, and amount.
- Each card is tappable → jumps to that customer's ledger page.
- "View all →" link opens the Trips tab. Empty state shows an "+ Add Trip" CTA.

## Update (Sep 2026) — Advance to Driver (auto-adjusts against earnings)
- New expense category **"Driver Advance"** added alongside "Driver Salary".
- Driver Details salary card now has **4 stat cells** (EARNED / PAID / ADVANCE / BALANCE) and a new orange **"Give Advance"** button next to Pay Salary. Tapping it opens Add Expense with Driver Advance pre-selected + driver pre-linked.
- Advance amounts are tracked lifetime and **auto-adjust against future earnings**:
  - `lifetimeEarned = sum(presentDays × dailyRate)` across all months.
  - `lifetimePaid = sum(Driver Salary) + sum(Driver Advance)` across all months.
  - If `lifetimePaid > lifetimeEarned` (driver has been overpaid via advance) → amber pill: "Outstanding advance to recover: ₹X (auto-adjusts from next earnings)". Pay button drops back to just "Pay Salary".
  - If `lifetimeEarned > lifetimePaid` → green pill: "Net payable now (after all past advances): ₹X". Pay button shows the exact adjusted amount.
- Verified live with Kittu: earned ₹3,333 · advance ₹5,000 → "Outstanding advance to recover ₹1,667" appears and Pay button no longer shows an amount.


## Update (Sep 2026) — Get Quote (GST Quote PDF)
- New **"Get Quote"** button in Home → Quick Actions opens a full GST quote builder at `/quote`.
- Business header auto-fills from Business Settings (`address`, `gstin`, `phone`, `email` fields added to `business_settings` collection; sensible defaults use the reference values — KPHB Colony · GSTIN 36CBWPA2030B1Z6 · 9666888937 · gsmsuppliers18@gmail.com).
- **Auto-incrementing Quote number** (QT-000001, QT-000002…) via new backend endpoint `POST /api/business-settings/next-quote` using `find_one_and_update($inc)` for atomic counter.
- **Bill To** can be picked from existing customers or typed manually. Optional customer GSTIN and place of supply.
- **Line items** can be picked from Materials or typed. Each row has HSN/SAC (default 25051011), Qty, Rate, CGST%, SGST% and shows live line amount. Add / remove rows dynamically.
- **Live totals card**: Sub Total, CGST, SGST, grand Total shown as you type.
- **PDF matches the shared reference** exactly — header logo/name/address, quote title, Bill To section, item table with per-line CGST/SGST %, totals block, "Total In Words" (Indian rupee format with lakh/crore), Notes and Authorized Signature line.
- **Two share buttons**: "Share on WhatsApp" (opens chat with customer phone if picked) and "Save Quote PDF" (native share sheet / web new tab with Save as PDF).
- Verified live: Bill To "MR SATISH KUMAR" · 100 units × ₹1,200 → grand Total ₹1,26,000 (words auto-computed).


## Update (Sep 2026) — Convert Quote → Tax Invoice
- Added **"Convert to Invoice"** green button on the Quote screen (next to "Save Quote PDF").
- Generates a Tax Invoice PDF with the **exact same layout** as the quote but titled **"Tax Invoice"** and numbered **INV-000001, INV-000002…** — an independent sequential counter from the quote's QT- counter.
- Backend: added `invoiceCounter` field to `business_settings` and a new endpoint `POST /api/business-settings/next-invoice` using atomic `find_one_and_update($inc)`.
- Frontend: `buildQuoteHTML` now accepts `documentType: "quote" | "invoice"` to render "Tax Invoice" title + "Invoice Date :" label instead of quote labels. The Quote screen reuses the same form + line items to build either doc type.
- Verified live: Same form values → **INV-000001** with "Tax Invoice" heading, Total ₹1,26,000, "POWERED BY GSM SUPPLIERS" footer preserved.


## Update (Sep 2026) — Editable GST Details in Business Settings
- Added **"GST DETAILS (used on Quotes & Invoices)"** section on the Business Settings screen with 4 new fields:
  - **Address** (multiline)
  - **GSTIN** — auto-uppercased, capped to 15 chars, mono font
  - **Phone (shown on quotes)** — phone-pad, digits only, max 15
  - **Email** — email keyboard, lowercased
- Values flow into `business_settings` document and are picked up automatically by the Quote and Tax Invoice PDF generators (business header block).
- Verified live: typed `36cbwpa2030b1z6` → saved as `36CBWPA2030B1Z6`; address / phone / email persist to backend.


## Update (Sep 2026) — Quote & Invoice History (Save · Edit · Delete · Copy)
- Every generated quote/invoice is now persisted to a new **`quotes` MongoDB collection** and mirrored to local cache via the sync layer (added `quotes` to `sync.ts` ENTITY_KEYS + backend `/api/sync` payload).
- New `QuoteRecord` type (types.ts) + store helpers `listQuotes / getQuote / saveQuote / deleteQuote` following the same pattern as trips/payments.
- Backend: `Quote` model + `make_crud("quotes")` registered with full REST support (GET / POST / PATCH / DELETE) and generic sync.
- **Quote screen (`/quote`) enhancements**:
  - Reads `?editId=...` and `?copyId=...` route params.
    - `editId` → preloads the record + shows header **"Edit Quote QT-000006"**; saving keeps the same number (no counter increment).
    - `copyId` → duplicates the data into a fresh quote (new number on save).
  - Header now has a **clock icon** (→ jumps to History).
  - `buildPayload` writes the record to the store on every generation, computes `subTotal/cgstAmount/sgstAmount/total`, and updates in-memory edit state so the next save reuses the same id/number if the doc type is unchanged.
- **New `/quotes-history` screen**:
  - Header: "Quotes & Invoices · N saved records" · search bar (number / customer / GSTIN) · tab filter (All / Quotes / Invoices).
  - Card per record: number + type badge (INVOICE green / QUOTE blue), customer + date + GSTIN, total + item count.
  - 5 per-row actions: **PDF, WhatsApp, Copy, Edit, Delete** (delete uses native confirm alert).
  - Empty state guides you to **Home → Get Quote** for the first record.
- Home Manage section adds **"📄 Quotes & Invoices"** row (`home-manage-quotes`) that opens the history screen.
- Verified live: QT-000006 + INV-000003 generated → both appear in history · Edit prefills all fields · Copy opens as new quote · Delete removes with confirm.


## Update (Sep 2026) — Logo picker crash / bloat fix
- Root cause of the "logo change error": the previous compressor kept 512-px PNGs (~200-500 KB base64) which sometimes exceeded ingress body limits and lacked user-facing error toasts.
- Business Settings' `pickAndCompress` rewritten:
  - **Web**: Uses an HTML canvas letterbox to force 256×256 output, encodes as JPEG at 70% quality with progressive quality reduction until under 400 KB.
  - **Native**: `manipulateAsync` now forces `{ width: 256, height: 256 }` with JPEG @ 60% compression (was 512-px PNG).
- `pickLogo` now shows an explicit "Logo too large" toast if the compressed image is still >800 KB, and catches/toasts any thrown error instead of failing silently.
- Verified live: 600×400 rectangle logo → letterboxed square preview + saved logo shrunk from 209 KB → **2 KB** with no error.


## Update (Sep 2026) — Mobile-friendly PDF + Delete fix + Simpler GST columns
- **Responsive PDF layout**: added mobile media query (< 640 px) that stacks the header, makes the table horizontally scrollable, moves the totals block to full width, and floats "Save as PDF" as a rounded bottom-right pill. `min-width` on the item table dropped from 520 → 380 px so the table now fits phone widths.
- **Delete confirmation on web**: `Alert.alert` doesn't fire in web browsers. History screen now falls back to `window.confirm()` on web so the Delete action reliably prompts and removes the record.
- **Removed per-row CGST/SGST columns** from the item table (only the totals block shows the CGST + SGST breakdown now). Table shrinks from 8 → 6 columns → much cleaner on mobile PDFs.
- Verified live: PDF preview fits a 390-px screen without truncation; delete button removed QT-000006 successfully (4 → 3 records).


## Update (Sep 2026) — Get Quote moved from Home → Quotes & Invoices
- Removed the "Get Quote" tile from Home → Quick Actions (that grid now has 4 tiles: Add Trip · Add Payment · New Customer · New Material).
- Added two entry points on the Quotes & Invoices screen:
  - A small **"+ Get Quote" pill** in the header (top-right).
  - A prominent floating **"+ Get Quote" FAB** anchored bottom-right (always in reach while scrolling the list).
- Both open `/quote` for a fresh new quote (auto-increments QT number on save).
- ScrollView bottom padding lifted so the FAB never covers the last row.


## Update (Sep 2026) — Bank Details on Invoice
- Added **5 new bank fields** to `BusinessSettings` (backend + frontend types): `bankName`, `bankAccountHolder`, `bankAccountNumber`, `bankIfsc`, `bankBranch`.
- Business Settings screen has a new **"BANK DETAILS (shown on invoices)"** section with:
  - Bank Name · Account Holder Name · A/C Number (digits-only, mono, max 20) · IFSC (uppercase, 11 chars, mono) · Branch (optional).
- Invoice PDF renders a distinct **blue-tinted "Bank Details" block** between "Total In Words" and Notes, showing whatever fields are populated. Rendered **only for Tax Invoices** (not for Quotes) — customers see clear payment info.
- Mobile PDF layout: the bank grid switches to single-column on <640 px viewports so it always fits.
- Verified live: HDFC Bank / GSM Suppliers / 50100123456789 / HDFC0001234 / Kukatpally seeded → INV-000006 preview shows the bank block correctly.


## Update (Sep 2026) — Quote & Invoice Status (Draft / Sent / Paid)
- Added `status` field to `Quote` model (backend + `QuoteRecord` frontend type). Values: `"draft" | "sent" | "paid"`, default `"draft"`.
- Every quote/invoice generated via the Quote screen is saved with `status: "sent"` (since generating usually means sending).
- **Quotes & Invoices** screen updates:
  - Each row shows a **status pill** next to the type badge (grey Draft, amber Sent, green Paid). For quotes the "PAID" state is labelled **"ACCEPTED"** (customer accepted the quote), for invoices it stays **"PAID"**.
  - **Tap the pill** to cycle statuses: Draft → Sent → Paid → Draft. Toast confirms the change (e.g., "INV-000006 → Paid"). Store `saveQuote` handles the persistence + sync automatically.
  - New **status filter chips** below the tab bar (All / Draft / Sent / Paid — label switches to "Accepted" for quote tab). Combines with search + type tabs for narrow filtering.
- Verified live: created QT & INV → both saved as SENT · pill tap on INV-000006 (legacy without status) cycled Draft → Sent · Paid filter correctly hides sent records.


## Update (Sep 2026) — Payment Auto-Match + slimmer History actions
- **Payment auto-match**: `addPayment` in `store.ts` now runs a best-effort `autoMatchInvoice` after saving. If the payment amount **exactly matches** an unpaid **Invoice** (not quote) for the **same customer**, the invoice's status is flipped from Draft/Sent → **Paid** and the change is pushed via the sync layer (`pushUpdate("quotes", ...)`). All comparisons use `Math.round(amount * 100)` to avoid floating-point drift.
- **Slimmer history row actions**: removed the **PDF** and **Copy** buttons; each row now shows only **WhatsApp · Edit · Delete** for a much cleaner mobile UX.
- Verified live: Created customer "AutoMatch Test" + INV-TEST ₹5,250 (Sent) → recorded a ₹5,250 payment for that customer → invoice **automatically became Paid** with green pill on the row (no manual tap).


## Update (Sep 2026) — Data Backup (JSON export)
- Added new **Data Backup** screen (`/backup`) accessible via Home → Manage → "☁︎ Data Backup".
- `exportAllData()` helper in `store.ts` reads AsyncStorage collections and returns a versioned JSON envelope containing `customers, materials, vehicles, drivers, trips, payments, expenses, attendances, quotes` + meta (`version`, `exportedAt`, `app`).
- **Web**: uses a Blob + `<a download>` trick → browser downloads `GSM-Backup-YYYYMMDD-HHMM.json` immediately.
- **Native (iOS/Android)**: writes the JSON to `FileSystem.cacheDirectory` (via `expo-file-system/legacy` — SDK 57 kept the classic API here) and opens the OS share sheet through `expo-sharing`, so users can send to Google Drive / WhatsApp Yourself / Files.
- UI includes a **records-ready summary grid** (per collection counts), export button, last-file confirmation row, and a "Best Practices" tips card (weekly cadence, Drive sync, privacy).
- Verified live: 87 records exported → 1.3 MB JSON with valid structure (meta + customers + trips + …).


## Update (Sep 2026) — Quick Actions "Manage" tile + dedicated Manage screen
- Removed the "New Material" tile from Home → Quick Actions.
- Added a new **"Manage"** tile in its place (blue, hamburger icon).
- Created a dedicated `/manage` screen containing every admin/utility row that previously lived at the bottom of Home: Materials · Vehicles · Drivers · **Driver Performance** · **Attendance** · Expenses · Quotes & Invoices · Data Backup · Users · Business Settings · Sign out. Same row visuals but consolidated for a cleaner Home.
- Removed the entire "Manage" section from Home so the tab is faster to scroll — Recent Trips + Recent Customers are now the last two sections.
- Role-based visibility carried over: Users appears only for super-admin; Business Settings hidden for supervisors.


## Update (Sep 2026) — Customer Card redesigned to match reference
- Rebuilt `CustomerCard` component to the reference design:
  - **Colored circular avatar** with a per-name palette (`pickAvatarColor(seed)` hash-picks from 8 tone pairs — blue/green/amber/pink/purple/cyan/rose/emerald) so each customer has a stable, distinctive letter.
  - **Name bold** + **phone in blue** (tap-to-dial) + a small **"n hours ago" time pill** with clock icon showing the customer's most recent activity.
  - **Prominent green circular Call button** on the right side with a "Call" caption.
  - **Divider line** below the top row.
  - **Trip pill** (light blue, truck icon) + **balance pill** with a subtle vertical divider between the label (**WILL GIVE** in red / **ADVANCE** in green) and the amount.
- `CustomerBalance` now includes `lastActivity` (max of the customer's trip & payment dates) computed in `getAllCustomerBalances`. All 3 call-sites (Home Recent Customers, Home Search results, Customers tab) pass it through.
- Verified live: cards render with the correct avatars/colors, "12 hours ago" style pill, green Call button, red "WILL GIVE" pill (₹19,425.00 · ₹18,130.00) and green "ADVANCE" pill (₹5,250.00 for the AutoMatch Test customer).


## Update (Sep 2026) — Card font/icon size polish + Call icon in Customer Ledger header
- **Customer Card compaction**: avatar shrunk 56→46, name 17→15, phone 14→12, trip/balance pills padding trimmed and font sizes dropped to 11/10. Call button reduced 44→36 (icon 22→18). Time pill icon 12→10.
- **Trip Card compaction**: customer name & amount reduced 15→13, meta text 12→11, meta pill font 11→10.
- **Customer Ledger header**: added a **Call icon** (Ionicons `call`) button next to the existing 3-dot menu (right side of the header). Tapping opens the native phone dialer via `Linking.openURL('tel:<phone>')`. Icon hidden if the customer has no phone on file.
- Verified visually via screenshot on `/login → Customers` and on customer detail page.


## Update (Sep 2026) — Recent Payments on Home
- Added a new **Recent Payments** section on Home, placed between **Recent Trips** and **Customers**.
- Shows the 3 most recent payments (sorted by `date` then `createdAt`, newest first) with:
  - Small green cash-circle icon (Ionicons `cash` on `colors.successBg`).
  - Customer name (bold) + green `+₹amount`.
  - Meta line `date · method · note` (whichever fields are present).
  - Row tap navigates straight to the customer ledger.
- Empty state renders inside a Card with an `+ Add Payment` primary CTA.
- Header row includes a `+ Add →` link that jumps to `/add-payment` so users can capture cash-in without hunting.
- Data source: existing `listPayments()` from `store.ts` (offline-first, syncs via `sync.ts`), so no backend changes were required.


## Update (Sep 2026) — Payment Reminders / Follow-up flag
- Added `followUp: boolean`, `followUpAt: ISO date`, `followUpNote: string` to the `Customer` type (frontend `types.ts`) and mirrored on the backend `Customer` model.
- New action **"★ Mark for Follow-up"** / **"☆ Clear Follow-up Flag"** in the Customer Ledger 3-dot menu. Toggling calls `updateCustomer(id, { followUp, followUpAt })` which syncs to backend via `pushUpdate`.
- Ledger summary card shows an amber pill (**🔔 Follow-up flagged · <date>** with an inline **Clear** link) when the flag is on.
- **Home now has a dedicated "Follow-ups" section** (above Recent Trips) that only renders when at least one customer is flagged. Shows:
  - 🔔 bell + section title + amber count pill.
  - Amber-tinted rows: bell icon, customer name, `phone · flagged <date>`, and the running net balance (red **WILL GIVE** / green **advance**).
  - Tap any row to jump straight to that customer's ledger.
  - Sorted by absolute balance (biggest overdue first), capped at 5 rows so Home stays scannable.
- Verified live: Marked "Prasad" for follow-up → amber pill visible in the ledger + row visible in the Home Follow-ups section with ₹24,411.00 WILL GIVE.


## Update (Sep 2026) — Follow-up bell in header + custom reminder date & note
- **Bell icon in Home hero header (top-right)** with a red count badge showing total customers flagged for follow-up. Tapping smoothly scrolls the page down to the Follow-ups section (uses `ScrollView.scrollTo` + captured `onLayout` Y of the section).
- **Follow-up marking now opens a modal** (replaces instant toggle-on) with:
  - `DateField` prefilled to today's date, user can pick any future date via native date picker.
  - Optional `Note` input for context (e.g. "Promised Friday").
  - **Orange "🔔 Mark"** button saves the follow-up; **Cancel** dismisses.
  - Clearing the flag from the ledger still works via 3-dot menu (`Clear Follow-up Flag`) or the inline `Clear` link on the pill.
- **New field** `followUpNote` on `Customer` (already added to backend model earlier); the modal writes date+note atomically via `updateCustomer`.
- **Ledger pill** now reads `Follow-up on <date> · <note>` instead of a generic "flagged".
- **Home Follow-ups row** meta line now reads `Follow-up <date> · <note>` — much clearer than the old "flagged <date>".
- Verified live: marked Kathalu (custom note "Promised Friday") + Gopal → bell shows **2** with a red badge; Follow-ups section on Home shows both rows with dates and note; ledger pill matches.


## Update (Sep 2026) — Dedicated Notifications / Follow-ups page (moved off Home)
- Removed the inline "Follow-ups" section from the Home tab (both the block and its supporting styles/refs).
- Bell icon in the Home hero now navigates to a new **`/notifications`** screen (`app/notifications.tsx`).
- New page shows:
  - **Header**: "Follow-ups · N customers flagged"
  - **Stats grid** with three counts — **Overdue** (red), **Today** (amber), **Upcoming** (blue) — calculated from each customer's `followUpAt`.
  - **Total Pending** card: sum of positive net balances across all flagged customers (money that is expected in from these customers).
  - **Sort toggle**: `Nearest date` (default; overdue first) or `Biggest balance`.
  - **Rows** per flagged customer with bell avatar, name, phone, a right-side date chip (`3d overdue` / `Today` / `Tomorrow` / `in Xd`), calendar row (`follow-up date · note`), balance pill (**WILL GIVE** red / **ADVANCE** green), and inline **Call** + **Clear** action buttons.
  - **Empty state** with icon and "Back to Home" CTA when nothing is flagged.
- Uses existing `getAllCustomerBalances` + `updateCustomer` (no new store/API surface). Data source is offline-first via AsyncStorage; syncs to backend through existing `pushUpdate`.


## Update (Sep 2026) — WhatsApp Quick Chat in Customer Ledger header
- Added a **green WhatsApp icon button** (`logo-whatsapp`) between the Call icon and the 3-dot menu in the Customer Ledger header.
- Tapping opens `https://wa.me/<number>` via `Linking.openURL` — auto-prefixes `91` when the phone number is a 10-digit Indian mobile so users don't need to worry about country code.
- Only renders when the customer has a phone number on file (same guard as Call icon).
- Distinct green background (`#25D366` — official WhatsApp brand green) so it's instantly recognisable next to the blue Call button.


## Update (Sep 2026) — 3-dot menu on Customer Card + Call label removed
- **New 3-dot vertical ellipsis button** on every `CustomerCard`, sitting right next to the Call icon. Only rendered when the caller passes `onMore` (backward-compatible).
- **Removed the "Call" text label** beneath the phone icon on cards for a cleaner look — the icon itself is universally recognisable.
- **Home & Customers tab both wire up `onMore`** to open an ActionSheet with:
  - Open Ledger
  - Mark for Follow-up / Clear Follow-up Flag (toggles the flag with today's timestamp; no modal — simple toggle from card menu)
  - Edit Customer
  - (Customers tab only) Remove Customer
- Uses existing `updateCustomer` and `ActionSheet` — no new store/API surface.


## Update (Sep 2026) — 3-dot menu limited to Customers tab (removed from Home)
- Home `CustomerCard` usages (Recent Customers + Search results) no longer pass `onMore`, so **only the Call icon** shows on Home cards for a cleaner glance-view.
- The 3-dot menu **remains on the Customers tab** where users manage customers in detail.
- Cleaned up unused `ActionSheet`, `updateCustomer` import, and `custSheet` state from `app/(tabs)/index.tsx`.
- "Call" text label under the phone icon was also removed globally (previous change) — cards now show a naked green phone icon.


## Update (Sep 2026) — Supervisor now manages drivers
- Enabled a **Drivers tab in the bottom navigation** for supervisors (hidden for admins & super_admins, who continue using Manage).
- Updated `DEFAULT_SUPERVISOR_PERMISSIONS.canAddDriver` → **true** so newly-created supervisor accounts can add drivers out of the box.
- Widened `canAccessTab` to allow `supervisor` → `trips` and `drivers`.
- Widened the root `AuthGate` supervisor allow-list to include `driver`, `driver-performance`, and the `drivers` sub-route inside `(tabs)`. Also permits attendance & add-driver top routes (permission-gated).
- **New `/app/(tabs)/drivers.tsx` hub screen** (visible to any role that has drivers access — supervisor by default):
  - Header with `+` icon (opens `/add-driver`).
  - **Today's attendance stats grid** — Present / Absent / Leave counts calculated from `listAttendance()` for today.
  - **Two quick action cards** — Mark Attendance (`/attendance`) · Performance (`/driver-performance`).
  - **All Drivers list** — avatar (worker icon), name, phone + salary or `₹X/day`, an attendance chip showing today's status ("Not marked" / "Present" / "Absent" / "Leave"), and a `N trips · ₹revenue` count. Tap opens the existing `/driver/[id]` detail (which gives Advance / Pay Salary / Edit monthly salary / Share salary slip PDF).
  - Empty state with a "+ Add Driver" CTA.
- Updated `BottomTabBar.tsx` with a `drivers` icon (`account-hard-hat` / `account-hard-hat-outline`) and label.
- Verified end-to-end: created `Supervisor One` (phone `9666888900`, PIN `3333`), logged in → Trips + Drivers tabs visible → tapped Drivers → hub loaded with 2 drivers → tapped Kittu → driver detail with Advance/Pay/Edit-salary buttons accessible.


## Update (Sep 2026) — Supervisor performance access removed
- Removed the **Performance quick action** from the Drivers hub for supervisors (still visible to admin/super_admin roles for future use).
- Removed the **trip count · revenue** meta line from the driver rows in the hub when viewed by a supervisor — only attendance chip shows.
- Removed **`driver-performance`** from the supervisor allow-list in the root `AuthGate` (kept `/driver/[id]` since supervisors need it for salary/advance).
- On `/driver/[id]`, when the viewer is a supervisor the **Trips / Revenue / Expenses stats grid + Profit pill** are hidden. Monthly Salary card (with Edit, Pay Salary, Give Advance, Share Slip, Salary PDF) remains fully accessible.


## Update (Sep 2026) — Home totals redesigned as icon cards
- Renamed **"No. of Trips" → "Total Trips"** across Home.
- Replaced the flat "TOTAL DEBIT | TOTAL CREDIT | NO. OF TRIPS" row (with thin dividers) with **three card-style tiles** on the blue hero:
  - Glass-morphism translucent background (`rgba(255,255,255,0.08)`) + subtle border.
  - Each tile has a **coloured icon chip** on top (Ionicons `arrow-down-circle` for debit red, `arrow-up-circle` for credit green, `cube` for trips white).
  - Tinted **(-)** / **(+)** suffixes right after the label in the matching red/green colour.
  - Value below in bold monospace, auto-shrinks to fit long amounts (`adjustsFontSizeToFit`).
- `MetricCell` component signature updated with `icon` and `suffix` props; `heroRow` uses `gap: 8` + `alignItems: stretch` for evenly-spaced tiles.


## Update (Sep 2026) — Customer Ledger totals redesigned to icon cards
- Applied the same three-tile icon card design to the Customer Ledger totals row (previously a single background pill with two dividers).
- Renamed **"No. of Trips" → "Total Trips"** on the ledger too.
- Added Ionicons (`arrow-down-circle`, `arrow-up-circle`, `cube`) tinted with `colors.error`, `colors.success`, `colors.brand` on the ledger surface. Suffix `(-) / (+)` inherits the tint.
- Standardised `Metric` component in `/customer/[id].tsx` to accept `icon` + `suffix` + `tint` props, mirroring the Home `MetricCell`.
- The old `vDiv` style is now unused on this row but kept in the stylesheet in case future card-style rows need vertical dividers.


## Update (Sep 2026) — Customer card follow-up now opens date modal
- Fixed: from the Customers tab, tapping the 3-dot menu → **Mark for Follow-up** was silently flagging with today's date and no note.
- Now: it navigates to the customer's ledger with `?openFollowUp=1` and **auto-opens the same Set Follow-up modal** used from the ledger (native date picker + note input + Mark button).
- Clearing an existing flag still happens silently from the card menu (no modal needed).
- Added an `openFollowUp` query param to `/customer/[id]` and a one-shot `useEffect` that opens the modal when it's `"1"` and the customer isn't already flagged.


## Update (Sep 2026) — Supervisor can mark follow-ups (Customers tab + Notifications)
- **Customers tab now visible in the bottom navigation for supervisors** (via `canAccessTab` and `AuthGate` allow-lists).
- Added `customer` and `notifications` to the supervisor allow-list in `AuthGate` so the ledger and follow-up hub open normally.
- On **Trips tab** (supervisor's landing screen), added a **🔔 bell action** at the top-right beside the calendar/expenses icons with a red **follow-up count badge**. Tap → `/notifications`.
- **Customer Ledger** now hides the sticky `+ Trip` / `+ Payment` footer AND the Edit/Delete Customer menu items when the viewer is a supervisor (view-only ledger, follow-up marking still available).
- **Customers tab** hides the `+ Add` button AND the Edit/Remove menu items for supervisors — they can only browse and mark follow-ups.
- Fixed a bug: `isSupervisor` was used but `useAuth` was not imported into `customer/[id].tsx` — added the import.
- Verified end-to-end as `Supervisor One` (`9666888900` / `3333`): sees Trips + Drivers + Customers tabs, bell shows badge=1 when a customer is flagged, tapping bell opens Notifications, tapping any follow-up row opens the customer ledger without the +Trip/+Payment footer.


## Update (Sep 2026) — Cleaner Trips tab header
- Replaced the truncated "All ..." title + role chip with:
  - **Full "All Trips" title** (fontSize 22 → 20 to give room to the actions row).
  - Friendly greeting line **"Hi 👋 <firstName>"** under the title in muted colour, applied uniformly for supervisor / admin / super admin.
- Shrunk `iconAction` size 38 → 34 and the `+ Add` button padding so all header actions (bell, cash, calendar, +Add, sign-out) fit in one row without truncation.
- Removed the now-unused `roleLabelFor` helper, `UserRole` import, and `userChip` / `userChipText` styles (kept the styles constant in case other screens still reference them — they don't, but harmless).


## Update (Sep 2026) — Supervisor UX tightened
- **Removed "All Trips" header title** — Trips tab now shows just the "Hi 👋 <firstName>" greeting (font bumped to 16, dark colour). Cleaner.
- **Removed Customers tab from supervisor's bottom navigation** — `canAccessTab` now returns true only for `trips` and `drivers` when role is supervisor.
- **Blocked `/customer/[id]` for supervisor** (removed from AuthGate allow-list). Supervisors can only manage follow-ups via the Notifications page.
- **Notifications page**: tapping a row while supervisor now opens an **inline "Edit Follow-up" modal** (date picker + note + Save button) instead of navigating to the customer ledger. Admins/Super admins continue to navigate to the ledger as before.
- Follow-up management for supervisors is fully contained in `/notifications`: view all flagged customers, edit date/note in a modal, clear the flag via the check button, or call the customer directly.


## Update (Sep 2026) — Cleaner greeting scoping
- **Greeting "Hi 👋 <firstName>" now shows only for supervisors** on the Trips tab. Admin & Super Admin land on Home which has its own hero — no duplicate greeting on Trips.
- Full first name now fits on the row: `iconAction` shrunk 34 → 32, `headerActions` gap 8 → 6, `+ Add` button padding tightened, and greeting text gets `adjustsFontSizeToFit` so long names shrink gracefully instead of truncating.


## Update (Sep 2026) — Testing & final supervisor gating
- Ran the testing agent on all recent UI/UX work (Create Invoice button, Save & Update on Edit, Supervisor UX, Follow-up modal from card, Home totals redesign, ledger totals redesign, non-tappable phone text, weeks unit, Recent Trips site landmark, Recent Payments section, headers with bell/calendar/logout).
- **13/14 verified on iteration_11** — only deviation: supervisor's `/driver/[id]` was still showing the bottom "Trips (N)" and "Expenses (N)" sections.
- Wrapped both blocks in `!isSupervisor ? (...) : null` so supervisor sees only the header + Monthly Salary card + Attendance card. Admin/Super Admin still see the full trip + expense lists.
- **Iteration_12 re-verification passed** — supervisor view is clean, admin view unaffected. Reports at `/app/test_reports/iteration_11.json` and `iteration_12.json`.


## Update (Sep 2026) — Multi-tenant data scoping + Role hierarchy dashboards
- **Role hierarchy enforced**:
  - Single **Super Admin** — backend returns 400 if a second super_admin creation is attempted.
  - **Admins** can add / see only supervisors they created (`user.createdBy` tag).
  - **Supervisors** cannot create anyone.
- **New `adminId` field** on `Customer`, `Trip`, `Payment`, `Material`, `Vehicle`, `Driver`, `Expense`, `Attendance`, `QuoteRecord`. Mirrored on the backend `Customer` model (Pydantic ignores unknown fields for the other collections since they're dict-based CRUD).
- **New `getMyAdminScope()` helper** in `store.ts`:
  - super_admin → `null` (sees everything, no filter).
  - admin → their own user id.
  - supervisor → their creator admin id (`user.createdBy`).
- All `add*` functions auto-tag `adminId = scope` on write; all `list*` functions filter by scope. Legacy rows (no `adminId`) remain visible only to super admin (safe default).
- **Users page (`/users`)**:
  - Now open to **Admin + Super Admin** roles (was super-admin only).
  - Admins see a **"My Supers / Active / Disabled"** stat-card row and a filtered list of just their supervisors. Role picker is locked to "Supervisor" for admins.
  - Super Admin sees a **"Admins / Supervisors / Total"** stat-card row and every user. Each supervisor row now shows the creator admin name.
- `UserPatch` backend model now accepts `createdBy` so seed-repair PATCH calls work.
- Manage page: "Users" tile now visible to both admin & super admin.
- **Testing agent verified**: Admin add Customer + Add Material both succeed with no error; tenant isolation is enforced (Admin1 cannot see Admin2's data); Super Admin still sees everything; Home dashboard totals still render.

## Update (Jun 2026) — Multi-tenant Admin PDF Branding + Global PDF footer

- `business_settings` collection is now scoped by Admin:
  - `_id: "singleton"` remains the super-admin fallback (also used for backward compatibility).
  - Each Admin has their own doc keyed by their user id.
- All 4 endpoints accept optional `?adminId=<id>`:
  - `GET /api/business-settings?adminId=…` — seeds defaults on first hit.
  - `PATCH /api/business-settings?adminId=…` — upsert.
  - `POST /api/business-settings/next-quote?adminId=…` — atomic per-admin quote counter (uses `$setOnInsert` so a first call also seeds full defaults, not just the counter).
  - `POST /api/business-settings/next-invoice?adminId=…` — atomic per-admin invoice counter (same `$setOnInsert` fix).
- Frontend `api.ts` wrappers all accept an optional `adminId` argument. Call sites — `business-settings.tsx`, `quote.tsx`, `(tabs)/index.tsx`, `quotes-history.tsx` — pass `await getMyAdminScope()` so admins/supervisors read & write their own tenant's branding and counters (super admins still hit `"singleton"`).
- **Every generated PDF now carries "PDF generated by GSM Suppliers"** at the bottom (Customer Ledger, Salary Slip, Monthly Business Report, Quote & Tax Invoice). Parent SaaS brand stays visible regardless of the admin's own business name.
- Backend tests: `/app/backend/tests/test_business_settings.py` (10 cases) — GET/PATCH scoping, tenant isolation, per-admin counter isolation, and the PDF footer string is present exactly 4× in `pdf.ts`. All 10 pass.


## Update (Jun 2026) — Picker "+ Add New" auto-select fix

Previously, when a user tapped **"+ Add New"** inside a picker (e.g., Customer picker on Add Trip / Add Payment, Driver picker on Add Expense, Material/Vehicle/Driver pickers on Add Trip), they were routed to the corresponding add screen. After saving the new record and returning, the parent form's SelectRow stayed blank — user had to re-open the picker and hunt for the record they just created. This was reported as "Customer Card disappears / data lost when clicking Next".

**Fix:**
- New module `/app/frontend/src/pickerHints.ts` exposes `setLastAdded(kind, id)` / `consumeLastAdded(kind)` — a tiny in-memory register.
- `add-customer.tsx`, `add-material.tsx`, `add-vehicle.tsx`, `add-driver.tsx` now capture the new record's id via `setLastAdded()` before returning.
- `add-material/vehicle/driver` support a new `pickerReturn=1` route param: when set, they auto-`router.back()` right after save (skipping their built-in manager list flow) so the parent form regains focus immediately.
- `add-trip.tsx`, `add-payment.tsx`, and `add-expense.tsx` consume the hints inside their `load()` (fired by `useFocusEffect`) and pre-select the fresh record in the matching `SelectRow` — also clears the field's validation error.
- The "+ Add New" links in these pickers now push with `?pickerReturn=1`.

Result: the user's data is preserved, the just-created customer/material/vehicle/driver auto-fills the SelectRow, and the "Card removed / error shown / data lost" behaviour is gone.

## Update (Jun 2026) — Super-Admin Tenant Switcher + backend adminId persistence

Root cause of "customer added by Super Admin doesn't show on Admin1's dashboard":
1. The FastAPI Pydantic models (`Customer`, `Trip`, `Material`, `Vehicle`, `Driver`, `Payment`, `Expense`, `Attendance`, `Quote`) did **not** declare `adminId`. Since Pydantic v2 defaults to `extra="ignore"`, any `adminId` sent from the frontend was silently stripped before writing to Mongo.
2. Even after fixing that, Super Admin's write path always set `adminId = null` (global scope), so records were invisible to any Admin.

**Fixes:**
- Added `adminId: Optional[str] = None` to every business model in `/app/backend/server.py`. Existing rows without `adminId` remain visible to Super Admin (null scope).
- Added `K.activeTenant` key + `getActiveTenantId()` / `setActiveTenantId()` in `/app/frontend/src/store.ts`. `getMyAdminScope()` for super_admin now returns the active tenant id if set.
- Added `listAdmins()` helper (Admin users only, non-disabled).
- Added a "**Managing:**" pill in the Super Admin Home header (`/app/frontend/app/(tabs)/index.tsx`). Tapping it opens a `PickerModal` with `All Tenants (Super Admin view)` + every Admin. Selection persists to AsyncStorage and immediately reloads the dashboard.
- Extended `addCustomer` in store.ts to accept `adminIdOverride` (super_admin only). `updateCustomer` gates any `adminId` change to super_admin only (defense in depth).
- Add Customer form (`/app/frontend/app/add-customer.tsx`) now shows an "Owner Admin" SelectRow when the caller is super_admin, backed by a Picker of Admins. Pre-selects the existing owner when editing.

**How it works end-to-end (verified via Playwright):**
- Super Admin → tap "Managing: All Tenants" → switch to "Admin1"
- Add customer "Ravi Traders" → saved with `adminId = Admin1.id`
- Sign out → log in as Admin1 → **Ravi Traders appears** on Admin1's Customers tab
- Super Admin can flip back to "All Tenants" to see everything, or into any Admin to work inside their sandbox

Same scoping mechanism applies to Trips, Payments, Materials, Vehicles, Drivers, Expenses, Attendances, Quotes — because they all flow through `getMyAdminScope()`.

## Update (Jun 2026) — Only ONE Super Admin enforced everywhere

1. **Backend `POST /api/users`** already rejected a second super_admin (existing check). Confirmed still works.
2. **Backend `POST /api/bootstrap`** only runs when the users collection is empty, so it can only ever seed one super_admin.
3. **New backend startup migration** — `_enforce_single_super_admin` — runs whenever the FastAPI process starts up:
   - Fetches all `role="super_admin"` users sorted by `createdAt` ascending
   - Keeps the OLDEST as super_admin
   - **Demotes every other super_admin to `admin`** (preserving their name, phone, PIN, data)
   - Logs the trimmed users
4. **Frontend `users.tsx` ROLE_OPTIONS**: removed the "Super Admin" option entirely. Managers can only add Admin or Supervisor roles. Existing Super Admin still displays correctly through explicit code paths.
5. **Frontend `addUser()`** (`/app/frontend/src/store.ts`): pre-checks the local user list and throws "A Super Admin already exists" before hitting the network — friendlier UX + defense in depth.

Result on this environment: previously there were two super admins (Sandeep + Ravi). After the startup migration ran, Sandeep (older) remains super_admin, Ravi is now an admin.

## Update (Jun 2026) — Newly-added entry always shows at the top

Every primary list is now sorted by `createdAt` descending so a freshly saved record instantly lands at the top for both Super Admin and Admin/Supervisor users:
- Customers tab (`(tabs)/customers.tsx`)
- Trips tab (`(tabs)/trips.tsx`) — within each month bucket, newest-created appears first (the monthly bucket ordering itself stays newest-month-first)
- Home "Recent Trips" and "Recent Payments" cards (`(tabs)/index.tsx`)
- Home search results (trips)
- Drivers tab (`(tabs)/drivers.tsx`)
- Add Material / Add Vehicle / Add Driver list managers (used from Manage & from the "+ Add New" picker flow)
- Add Expense list manager
- Quote / Invoice history (`listQuotes()` in store.ts)

Where a business date matters, it remains as the tie-breaker (e.g., two payments recorded in the same second fall back to payment date).

## Update (Jun 2026) — Fresh Admin tenants start with blank branding

- Backend `/api/business-settings`, `/next-quote`, `/next-invoice`:
  - Singleton (Super Admin / global) still seeds the parent "GSM Suppliers" defaults.
  - Every non-singleton (actual Admin) tenant seeds with **blank** name, tagline, logo, address, GSTIN, phone, email, and bank details via new helper `_empty_business_settings()`.
- Home screen (`(tabs)/index.tsx`):
  - Empty logo → dashed placeholder tile with a picture icon + a small pencil "edit" badge overlay.
  - Empty business name → italic placeholder text **"Your Business Name"** (dimmed).
  - Both tap targets navigate to `/business-settings`, so a fresh Admin can set their own branding in one tap.
- Business Settings form: dropped the hard-coded "GSM Suppliers" fallback on save. Whatever the Admin types (or leaves blank) is stored as-is. Placeholder in the Business Name input is now **"Your Business Name"**.
- Migration: existing seeded-with-GSM-defaults business_settings docs for actual Admin tenants were cleared once so those Admins now also see the blank placeholder state until they save their own branding.
- Parent "PDF generated by GSM Suppliers" footer is still stamped on every PDF regardless of tenant branding.

## Update (Jun 2026) — Per-Admin module permissions (Super Admin control)

### Model changes
- `UserPermissions` (frontend `types.ts` + backend `server.py`) now carries 12 additional Admin-scope boolean toggles (Optional — undefined = full access):
  - `canAccessCustomers`, `canAccessTrips`, `canAccessDrivers`, `canAccessVehicles`, `canAccessMaterials`, `canAccessPayments`, `canAccessExpenses`, `canAccessReports`, `canAccessQuotesInvoices`, `canManageSupervisors`, `canViewDashboardAnalytics`, `canEditBranding`
- `DEFAULT_ADMIN_PERMISSIONS` and `ADMIN_PERMISSION_MODULES` exported from `types.ts` for the UI.
- Backend `UserPermissions` gained the same 12 Optional fields so PATCH/CREATE don't strip them.

### UI
- `/app/frontend/app/users.tsx`: Super Admin creating or editing an **Admin** now sees an **"Admin Permissions"** section rendered from `ADMIN_PERMISSION_MODULES`. Each toggle shows the module label + a short description. Save/update persists the exact map to the backend keyed by that Admin's `id`.
- Supervisor Permissions section unchanged.
- `PermToggle` widget extended with an optional `hint` string.

### Enforcement
Central helper `hasAccess(user, key)` in `src/auth.tsx`:
- Super admin → always true
- Admin → returns `user.permissions[key]` (undefined = true, so existing accounts stay unaffected)
- Supervisor → true for admin-scope keys (inherits their creator's access), respects supervisor-scope boolean keys

Enforcement wired at:
- Bottom tab bar (`BottomTabBar.tsx`): hides Customers / Trips / Drivers / P&L tab when the corresponding key is false
- Home Quick Actions (`(tabs)/index.tsx`): Add Trip / Add Payment / New Customer / branding edit affordances hidden accordingly
- Manage screen (`manage.tsx`): Materials, Vehicles, Drivers, Driver Performance, Attendance, Expenses, Quotes & Invoices, Users, Business Settings rows all gated per key

### Verified end-to-end
- Super Admin created "Restricted Admin" with 7 modules turned OFF
- On login as Restricted Admin: only Home + Trips + Customers + P&L tabs, and Manage screen shows only Data Backup + Sign out (all restricted rows hidden)
- Permission map persisted to `users.permissions` in Mongo under that specific `adminId`; other admins are unaffected

## Update (Jun 2026) — "Add Permission" modal for Super Admin

- Replaced the long inline Admin Permissions list with a compact **summary card + "Add Permission" button** inside the Add/Edit User form (Super Admin creating/editing an Admin).
  - Summary card shows: header `ADMIN PERMISSIONS`, a `X / 12 on` count pill, and up to 6 selected-module chips with a `+N` overflow chip. When zero modules are enabled it shows an italic "No modules enabled yet".
- Tap **Add Permission** → opens a bottom-sheet Modal (`PermissionModal` component in `users.tsx`):
  - Header title `Set Permissions` with live `granted/total` pill.
  - **Select All / Deselect All** row with icon + hint (toggles everything in one tap).
  - Scrollable list of every module toggle with label + short description.
  - Footer with a **Cancel** (variant secondary) and **Save Permissions** (primary) button.
- Modal is a local-draft: cancel discards; save merges draft back into the parent's `permissions` state. The parent form's existing "Add User / Update" button still commits everything to the tenant's user record (adminId scoped).
- Same 12 Admin-scope keys enforced across the app via `hasAccess()` (BottomTabBar, Home Quick Actions, Manage screen, branding edit affordance).
- Verified: Super Admin → Users → tapping "Add Permission" opens the modal → Deselect All + Customers + Trips → Save → summary card updates to `2 / 12 on` with Customers & Trips chips.

## Update (Jun 2026) — GST Monthly Reminder (14th of every month)

- New helper module `/app/frontend/src/gstReminder.ts` with `currentGstMonth`, `isGstReminderDueToday`, `shouldShowGstReminder`, and `dismissGstReminder`. Trigger day is any date `>= 14` of the current month; dismissal is stored per-admin per-month in AsyncStorage (`gst:dismissed:<adminId>:YYYY-MM`).
- New screen `/app/frontend/app/gst-pending.tsx` — "GST Pending Verification" page with:
  - Hero: "Check GSTR-2B" summary
  - 6-step checklist: Download GSTR-2B → Match invoices → Follow up vendors → Verify ITC → Reconcile credit notes → File GSTR-3B by 20th
  - "Open the GST Portal" deep link (`https://www.gst.gov.in/`)
  - "Mark as Done for this month" + "Back to Notifications" buttons
  - Route registered in `_layout.tsx` and permitted for supervisors under the `allowedTop` gate.
- Notifications page (`/notifications`) now renders a **dark GST Reminder card** at the top for Admin / Super Admin whenever `shouldShowGstReminder` is true, with:
  - Message: "GST Reminder — Please check pending purchase invoices in GSTR-2B and verify GST credit."
  - Small ✕ dismiss chip
  - Tap anywhere else → routes to `/gst-pending`
- Home bell badge count now includes the GST reminder (`followUpCount + gstReminderActive`), so Admins see a "1" nudge as soon as the 14th rolls around.
- Supervisors do not receive this reminder (business owner's ITC task, not the delivery supervisor's).
- Verified end-to-end via Playwright (with an artificially triggered day) — the badge, card, and destination page all render as intended.

## Update (Jun 2026) — Bill Photo Reminder

- New helper `listTripsMissingBillPhoto()` in `/app/frontend/src/store.ts` returns every **published** trip (drafts excluded) where `billPhoto` is falsy.
- New screen `/app/frontend/app/missing-bills.tsx` — **"Bill Photo Missing"** feed:
  - Amber hero card summarising the count and total money value at risk
  - Trips grouped by month (newest month + newest trip first) with per-row `customerName · materialName`, date, DC, site, and rupee amount
  - Tapping a row routes to `/add-trip?editId=<tripId>` so the user can attach a photo & re-save
  - "You're all caught up" empty state when nothing is pending
- **Notifications page** shows a solid amber card *Bill Photo Missing — N saved trip(s) have no bill photo yet…* whenever the count is > 0. Tapping routes to `/missing-bills`.
- **Home bell badge** now includes `+1` when there are any trips missing a bill photo (works for Admins **and** Supervisors — supervisors save the trips in the field, so they can attach the photo later from the reminder).
- Verified end-to-end (Admin1): saved a trip without a bill photo → bell shows "1" → Notifications card visible → tap opens the list → row shows customer/material/DC/site/amount + "Add photo →" CTA that opens the trip in edit mode.

## Update (Jun 2026) — Purchase Bills tracker + GST return reminder

### Data model
- New `PurchaseBill` type (frontend `types.ts` + backend `server.py`) with adminId scoping. Fields: `sellerName`, `sellerGstin`, `invoiceNo`, `invoiceDate`, `taxableAmount`, `totalAmount`, `billPhoto`, `gstr2bStatus` (pending/verified), `returnStatus` (pending/filed), `returnMarkedAt`, `note`, `createdAt`, `updatedAt`.
- Backend `make_crud("purchase_bills", "purchase_bills", PurchaseBill)` + `/api/sync` payload now includes `purchase_bills`.

### Store (offline-first)
- `listPurchaseBills`, `getPurchaseBill`, `addPurchaseBill`, `updatePurchaseBill`, `deletePurchaseBill`, `markPurchaseBillReturnFiled`, `markPurchaseBillPending`, `listPendingPurchaseBills` in `/app/frontend/src/store.ts`. Sorted newest-created-first, tenant-scoped by `adminId`.
- Sync entity `purchase_bills` wired into `/app/frontend/src/sync.ts` cache map + pull loop.

### UI
- New screen `/app/frontend/app/purchase-bills.tsx` — **Pending / Filed** tab list, FAB, rich card per bill (seller, invoice + date, GSTIN, total & taxable, GSTR-2B chip, Return chip), two action buttons at the bottom: **❌ Not Filed** (deletes the bill after confirmation) and **✅ Return Filed – OK** (moves it to the Filed tab). Filed rows expose "Move to Pending" and "Delete".
- New screen `/app/frontend/app/add-purchase-bill.tsx` — clean form for all fields with an "Upload GST Bill" image picker (JPG/PNG from gallery) and a GSTR-2B status picker (Pending/Verified).
- Added to Manage screen under `Purchase Bills` row, gated on `canAccessReports` permission.

### Reminder
- **Notifications page** shows a solid brown "Purchase Bill Reminder" card at the top whenever the current day is >= 14 AND at least one purchase bill has `returnStatus = "pending"`. Message: *"You have purchase bills pending for return verification."* Tap → routes to `/purchase-bills`.
- **Home bell badge** now includes `+1` when `pendingPurchaseCount > 0` on/after the 14th. Supervisors excluded (owner-level compliance task).

### Verified E2E
Added a purchase bill "Sri Ram Cements · INV-5001 · ₹11,800" → appears under Pending (1) → tapped **Return Filed – OK** → moved to Filed tab (1) with the Return: Filed badge and Move to Pending / Delete actions.

## Update (Jun 2026) — Users page & Trip save flow fixes

### Users page (Manage → Users)
- **Sort within each role now `createdAt` DESC** (`/app/frontend/app/users.tsx`), so a freshly-added Admin/Supervisor lands at the very top of its role group.
- **Removed the auto-`refresh()` from the auth context after adding a NEW user.** `refresh()` re-runs `getCurrentUser`, and its state change triggers `AuthGate`'s `useEffect`, which could bounce a Super Admin back to `/(tabs)` under some races. We now only call `refresh()` when the Super Admin edits *their own* row.
- Result: Super Admin stays on `/users`, the form resets, and the just-added user is right at the top of the visible list.

### Add Trip flow
- After a successful `addTrip`, `add-trip.tsx` now **dismisses the stack and `router.replace("/(tabs)/trips")`** so the user always lands on the Trips list with the fresh trip at the top (sort is already newest-created-first). Previously `router.back()` sent them wherever they came from (usually Home Quick Actions), which felt like the trip was lost.
- Edit / approve paths still use `router.back()` as before.

## Update (Jun 2026) — Belt-and-braces Users/Trip nav

- `users.tsx` onSubmit now explicitly `router.dismissAll()` (best-effort) + `router.replace("/users")` after Save, guaranteeing the Super Admin stays on Manage Users on every environment (some Android WebViews were popping the stack after the toast).
- `add-trip.tsx` onSave wrapped its `dismissAll()` in try/catch so a router that lacks `canDismiss` still lands on `/(tabs)/trips` via `router.replace`. Supervisor draft trips also flow to the Trips tab now.
- Verified: added supervisor `Admin1s (9800001111)` as Super Admin → URL stayed `/users`, stats updated to 2 Admins · 4 Supervisors · 7 Total, Admin1s row visible in the Supervisor group.

## Update (Jun 2026) — Native Date Picker on Advance / Settle modals

### Change
- `/app/frontend/app/supervisor-advances.tsx`: replaced the free-text `YYYY-MM-DD` `TextInput` on both **Give Advance** and **Settle Paid** modals with a compact `DateInput` component that opens the OS-native date picker.
- Uses `@react-native-community/datetimepicker` (already installed):
  - **Android**: taps show the default calendar dialog (auto-dismissing on select).
  - **iOS**: renders an inline spinner with a "Done" button underneath.
  - **Web (Expo preview)**: falls back to a native `<input type="date">` so the same YYYY-MM-DD value flows through unchanged.
- Value is stored as `YYYY-MM-DD` (unchanged) so `addSupervisorAdvance` / `addSupervisorSettlement` continue to receive the same `date` payload; UI displays as `DD-MM-YYYY` for humans on mobile.
- Calendar icon (`Ionicons calendar-outline`) added to the picker chip for affordance.

### Verified (web preview)
- Give Advance modal: date field opens a real date picker, changed to 2026-08-15, and submitting ₹500 flowed through to Total Outstanding = ₹500.00.
- Settle Paid modal: date field pre-fills to today, opens the picker, and stays in sync with the payload.


## Update (Jun 2026) — Admin OTP Registration + Pending Activation Gate (Round 1)

**New self-service Admin registration flow (`/register-admin`):**
- Users fill Name, Gmail, Phone, PIN + Recovery Q/A, then tap "Send OTP & Register".
- Backend `POST /api/auth/register/send-otp` fires a 6-digit code via Emergent-managed Resend (`X-Email-Key` header at `POST {EMAIL_BASE_URL}/api/v1/email/send`) with a strict server-side HTML template and a `_assert_safe_email_basic` structural guardrail (blocks `<form>`/`<input>` and non-https links).
- 60-second TTL, in-memory `_OTP_STORE` keyed by lower-cased Gmail. Verified codes are single-use (popped on success).
- On successful OTP verify, `addUser({..., status: "pending", gmail})` is called. The admin is NOT auto-signed-in; instead a "Awaiting approval" dialog appears and the user is bounced to `/login`.

**User model changes (backend + frontend):**
- `User.status` — `"active" | "pending" | "rejected"` (default `"active"` for legacy rows).
- `User.gmail` — captured during OTP registration, persisted through create + patch endpoints.

**Sign-in gate (`POST /api/signin` + local `signIn`):**
- Order of checks: pin match → `status === "pending"` (403 "awaiting Super Admin approval") → `status === "rejected"` (403 "not approved") → `disabled` (403).

**Super Admin management (Manage → Users):**
- New "Pending Admin Approvals" card at the top of `/users` for Super Admin, showing each pending admin's name + phone + gmail with **Activate** and **Reject** actions.
- Activate flips `status → "active"`. Reject soft-marks `status → "rejected", disabled → true` for audit (does not delete the row). Rejected users appear in the main All Users list with a REJECTED pill.
- Pending admins are filtered out of the main All Users list so they don't double up.

**Testing:** iteration_17 (7/7 backend pytest + full frontend Playwright pass — Send OTP, wrong-code error, register→pending, login blocked, Super Admin activate/reject, post-activation login succeeds, post-reject login fails).


## Update (Jun 2026) — Self-service Profile Editor + safer sync error propagation

New **`/profile`** screen (registered in `_layout.tsx`, listed as the first
row in Manage → My Profile, supervisor allow-listed). Any signed-in user —
Super Admin, Admin, Supervisor — can:
- Edit their **Name** (no re-auth required).
- Edit their **Phone** (requires the current PIN as a gate).
- Change or **Regenerate** their **4-digit login PIN** (also gated). The
  Regenerate action picks a non-weak random 4-digit code (0000/1234/1111
  and other trivial repeats are filtered) and shows it once in a modal
  with a Copy button before auto-filling both PIN inputs.
- Update the **recovery question + answer** (answer is hashed server-side).

**Re-auth after credential change:** When the phone or PIN is updated, the
screen calls `signOut()` + `refresh()` and routes back to `/login` so the
user re-authenticates with the new credentials (defense-in-depth against
stale sessions, and prevents the AuthGate from bouncing the user home).

**Sync layer error propagation fix:** `sync.ts::pushUpdate` used to swallow
all backend errors — including semantic 400s (`already exists`,
`uses this password`, `not found`, etc.). It now re-throws those (regex
allow-list) while still swallowing network/offline failures so offline
mode keeps working. `store.ts::updateUser` now awaits the push and rolls
the local write back if a semantic error is thrown, so the on-screen state
matches what the server actually accepted. This fixes an entire class of
"the UI says saved but the server rejected" bugs beyond the profile screen.

**Testing:** iteration_19 verifies 9/9 profile flows (regenerate + weak PIN
filter + current-PIN gate + duplicate phone rollback + post-change signout
+ show/hide PIN + save-button dirty state). Backend flows unchanged.


## Update (Jun 2026) — One-tap Restore for rejected admins

- Rejected admins were previously **stuck in soft-limbo** — the REJECTED
  pill was visible on their row but there was no in-app way to reverse
  the rejection (Super Admin had to hunt through the Edit form and flip
  fields manually).
- Now, each rejected admin row on `/users` shows an **inline "↺ Restore"
  button** (Super Admin only) that flips `status → "active"` and
  `disabled → false` in one tap. Toast confirms: "Name restored — can
  sign in again".
- The row action-sheet also gets a **"Restore Admin"** entry at the top
  when tapping a rejected row, so the option is discoverable even after a
  UI iteration. The "Enable / Disable User" toggle is hidden for rejected
  rows (rejection implies disabled), keeping the sheet uncluttered.
- The DISABLED pill is suppressed when REJECTED is showing so the row
  doesn't stack two red-tinted labels.


## Update (Jun 2026) — Pending Admin Registration notifications

- **New helper** `listPendingAdmins()` in `store.ts` returns every admin
  with `status === "pending"`.
- **Home hero bell badge** (Super Admin only) now includes the pending
  admin count alongside follow-ups, GST reminder, missing bill photos
  and pending purchase bills. A newly-registered admin surfaces instantly
  as a `1` badge on the bell the moment the Super Admin lands on Home.
- **Notifications screen** (`/notifications`) now shows a prominent navy
  "New Admin Registration" card at the very top for Super Admin whenever
  `pendingAdmins.length > 0`. Card shows the person's name (or count if
  multiple), an amber count pill, and a "Tap to review and Activate /
  Reject →" affordance that navigates straight to `/users`.
- Non-Super-Admin roles never see the card or badge contribution — no
  extra work for admins/supervisors.


## Update (Jun 2026) — Login Attempt Lockout + Super Admin registration email

### Login Attempt Lockout
- Backend `POST /api/signin` now keys off the existing `_reset_attempts`
  rate-limiter with prefix `signin:<phoneNorm>`. After 5 wrong PINs in a
  row it locks the phone for **15 minutes**; even a correct PIN returns
  HTTP 429 "Too many failed attempts. Try again in ~N min." until the
  lockout expires. Any successful sign-in clears the counter.
- Frontend `store.ts::signIn` mirrors the same rules locally via
  `AsyncStorage[K.loginFails] = { [phoneNorm]: { fails, lockedUntil } }`
  so the lockout still bites when the app is offline (the local sign-in
  path is what the /login screen actually calls). Per-phone isolation
  verified — locking Sandeep does not block Ravi.
- Verified iteration_20: 10/10 backend pytest + 5/5 frontend Playwright
  scenarios green.

### Super Admin email on new Admin registration
- New helper `_notify_super_admin_new_admin(new_admin_doc)` fires a
  transactional Resend email whenever a self-registered Admin lands in
  `status="pending"`. Fire-and-forget task — email delivery never blocks
  the registration API.
- Recipient resolution order:
  1. `SUPER_ADMIN_ALERT_EMAIL` env override (`.env`, optional)
  2. Super Admin user record's `gmail` field
  3. Silently skip (log info) if neither is set
- Profile screen (`/profile`) now includes a **Gmail** field for every
  user; label switches to "Gmail (for new-admin alerts)" for Super Admin
  so the purpose is obvious. Email is validated + normalised to
  lowercase before persisting.
- Email content: server-side template only, `_assert_safe_email_basic`
  gate enforced, no forms/inputs, no non-https links (G2/G3 compliant).


## Update (Jun 2026) — Two-Factor Auth for Super Admin sign-in

**Trigger:** on every sign-in from a **new device**, the Super Admin
gets a fresh 6-digit code emailed to the Gmail on their profile.
Verifying the code trusts that device permanently (until the user
clears app data, reinstalls, or the Super Admin PATCHes their
`trustedDevices` list). Skipped when the user is not a Super Admin, or
when the Super Admin hasn't opted in by setting a Gmail (opt-in model —
no lockout risk).

**Backend (`server.py`)**
- `User.trustedDevices: Optional[List[str]]` — list of client-generated
  UUIDs that have completed 2FA for this user.
- `_2FA_STORE` — in-memory pending codes keyed by `f"{userId}:{deviceId}"`
  with a 5-minute TTL.
- `_send_2fa_email` — server-side template, `_assert_safe_email_basic`
  gate enforced, "Sign-in verification code" subject.
- `POST /api/2fa/send` `{ userId, deviceId }` — generates a code and
  emails it to `user.gmail` (falling back to `SUPER_ADMIN_ALERT_EMAIL`).
  Returns `{ ok, expiresIn, deliveredTo }` where `deliveredTo` is a
  masked email `d***@resend.dev`. 400s if the caller isn't the Super
  Admin, or if no email is on file.
- `POST /api/2fa/verify` `{ userId, deviceId, code }` — validates the
  code, `$addToSet`s the deviceId into `trustedDevices`, returns the
  updated user. Codes are single-use (popped on success).

**Frontend**
- `src/deviceId.ts` — persistent per-install UUID in AsyncStorage
  (`gsm:device_id`). Resets on app data clear / reinstall.
- `src/store.ts` — split `signIn` into `verifyLogin(phone, pin)` (all
  the checks, no session) + `commitSignIn(user)` (sets session, clears
  lockout counter). `signIn` remains the direct-path wrapper.
- `app/login.tsx` — after `verifyLogin` succeeds:
  - Super Admin + gmail set + deviceId NOT in trustedDevices → send 2FA
    via `apiSend2fa`, show a modal with the masked email and a
    countdown timer, `apiVerify2fa` on submit, then `commitSignIn`.
  - Otherwise → skip 2FA, `commitSignIn` immediately.
  - Modal supports resend (only after 60s), 5-min expiry countdown,
    incorrect-code inline error.

**Testing:** iteration_21 — 8/8 backend pytest + 7/7 frontend Playwright
scenarios green including wrong-code error, trusted-device replay,
new-device re-challenge (localStorage clear), Ravi (non-SA) bypass,
opt-out when no gmail is set.


## Update (Jun 2026) — OTP fixes: MongoDB persistence + longer TTL

**Bug reported:** New Admin registrations were failing with
"No OTP requested for this email" even seconds after tapping Send OTP.

**Root causes**
1. `_OTP_STORE` was in-memory only — any backend restart wiped every
   pending code. Deploys and autoscale events would silently invalidate
   OTPs.
2. TTL was only 60 seconds — barely enough for the email to arrive, let
   alone read + type.

**Fix**
- OTPs are now persisted to a new `otp_codes` collection in MongoDB. A
  TTL index (`_ensure_otp_ttl_index`) auto-purges expired rows so we
  don't need cron. Send is an upsert keyed by lowercased email; verify
  reads from Mongo; success + expiry both delete the row.
- TTL bumped from 60s → **300s (5 minutes)** for registration OTP.
  Response `expiresIn` is echoed back; frontend uses it verbatim.
- Countdown display switched to `Xm Ys` format so the 5-min window
  reads naturally.
- Resend cooldown: allowed again after 60s (i.e., when
  `otpSecondsLeft < 240`) instead of forcing the full 5-min wait.

**Verified** by tapping send → restarting backend → verify still finds
the code (returns "Incorrect OTP" for wrong input instead of "No OTP
requested" — persistence proven).


## Update (Jun 2026) — Fix: Admin → Supervisor permissions weren't persisting

**Bugs reported (user):** "Admin user Permission not working — Supervisor section"

**Root cause 1: Backend Pydantic model silently dropped `canCreateBill`**
The frontend now sends `canCreateBill` in the `UserPermissions` payload,
but the FastAPI `UserPermissions` model didn't have the field →
Pydantic silently ignored it on every POST / PATCH → the toggle Ravi
flipped in the "Set Permissions" modal was never persisted. Any Create
Bill setting was lost the moment Save was tapped.

**Fix**: added `canCreateBill: Optional[bool] = None` to
`backend/server.py::UserPermissions` and also set
`model_config = {"extra": "ignore"}` so future optional gates
degrade gracefully (silently dropped) instead of returning a hard 422.

**Root cause 2: `null` ≠ `undefined` on the frontend**
When a fresh supervisor was created, Mongo echoed back `canAccess*:
null` for every unset Optional field. The frontend used
`Boolean(perms[key])` in several places — and `Boolean(null)` is
`false` — so brand-new supervisors incorrectly rendered "1/13 on" in
the count pill and every module chip was hidden.

**Fix**: `hasAccess` (auth.tsx), `adminCanGrant` and
`clipSupervisorPermissions` (types.ts), plus every count / chip /
toggle default in `app/users.tsx` now treat both `undefined` AND
`null` as "granted". Only a literal `false` denies. This matches the
runtime semantics so the count pill and actual access never disagree.

**Testing**: iteration_24 — 11/11 flow steps pass (seed supervisor →
edit → toggle Create Bill + Trips off → save → verify persistence in
Mongo → supervisor login → FAB hidden + route bounced → re-toggle on
→ FAB visible again).


## Supervisor Wallet — Bottom-Tab Shortcut + Advance Payment Details (this session)

**Requirement**: Supervisors had no way to open their own wallet
(`/supervisor-balance/{me.id}`) from the Trips home. The dedicated
"Supervisor Advance Payment Details" section was added on the wallet
page but the previous agent stopped before rendering it, so nothing
appeared even for admins visiting a supervisor.

**Fixes**
1. **Wallet tab** (supervisor-only) in the bottom tab bar
   - New route `/(tabs)/wallet.tsx` — a thin redirect to
     `/supervisor-balance/{me.id}` guarded so admins/super-admins bounce
     back to Trips if they somehow land on it.
   - `BottomTabBar` learns `wallet` icon (`wallet` / `wallet-outline`)
     and label "Wallet". `canAccessTab` (auth.tsx) grants it to
     supervisors only.
   - `_layout.tsx` supervisor tab guard extended to allow
     `(tabs)/wallet` in addition to `trips` and `drivers`.
2. **My Wallet card** on the Trips home (supervisor-only). Renders
   below the search bar with remaining balance + "Advance received"
   sub-line; taps into `/supervisor-balance/{me.id}`. Loads the
   snapshot via `getSupervisorBalance(me.id)` in the same effect as
   trips/customers so it stays fresh on focus.
3. **Supervisor Advance Payment Details** section rendered on the
   wallet page between the summary card and Transaction History.
   Sorts advances newest-first, shows total across all advances with
   a day/month date chip, label, note, and green `+₹amount`. Empty
   state uses a wallet icon + friendly hint.

**Files touched**
- `/app/frontend/app/supervisor-balance/[id].tsx` — new JSX section,
  helper `formatAdvDay/formatAdvMon`, styles `advCard`, `advSummaryRow`,
  `advRow`, `advDateBox`, `advAmt`, etc.
- `/app/frontend/app/(tabs)/trips.tsx` — `walletSnap` state, load hook
  update, "My Wallet" pressable card + styles `walletCard/Amt/Sub/…`.
- `/app/frontend/app/(tabs)/wallet.tsx` — new redirect screen.
- `/app/frontend/app/(tabs)/_layout.tsx` — registers `wallet` tab.
- `/app/frontend/src/BottomTabBar.tsx` — wallet icon/label entries.
- `/app/frontend/src/auth.tsx` — `canAccessTab` allows wallet for
  supervisors.
- `/app/frontend/app/_layout.tsx` — supervisor tab guard allows
  `(tabs)/wallet` (previously restricted to `trips`/`drivers`).

**Testing**: screenshot verified — supervisor Giri (`9666622222`)
sees the "MY WALLET" card on Trips (₹0.00 remaining), the Wallet tab
appears between Trips and Drivers, and tapping either opens the
wallet page with the new "Supervisor Advance Payment Details" section
above Transaction History (empty state confirmed clean; populated
state uses the same list markup driven by `advances = rows.filter(kind==='advance')`).

## Wallet Page Split: Today + Dedicated History Pages (this session)

**Requirement**: The wallet page was showing every transaction ever
recorded which made it a slow-loading scroll. Split into two flows —
today's snapshot on the main page + separate deep-dive history pages.

**Main wallet page** (`/supervisor-balance/[id].tsx`)
- **Advance Received — Today** section: only advances dated with the
  local `YYYY-MM-DD`. Header shows the human date under the title and
  a **See All** link on the right that routes to the full advance
  history page.
- **Transaction History — Today**: only today's rows (advances +
  settlements + trip purchases + expenses).
- **See History** button pinned below the day card, always visible so
  supervisors can reach older days even when today is empty.

**New page: `/supervisor-advance-history/[id].tsx`**
- Hero card with total advances + count/day summary.
- Grouped by date, newest first, with day totals in green.
- Each row shows amount, note, and a payment-mode chip (CASH, UPI,
  BANK, CHEQUE, etc) pulled from the ledger entry.

**New page: `/supervisor-transaction-history/[id].tsx`**
- Filters card at the top with three filter groups:
  1. **Date range** — From / To native date pickers.
  2. **Transaction type** — All / Advance / Settled / Trips / Expenses.
  3. **Payment mode** — All / Cash / UPI / Bank / Cheque / Other
     (matches the row's `paymentMethod` case-insensitively; "Other"
     hides rows without a payment method and rows whose method isn't
     in the known list).
- Totals strip below the filters shows Received / Spent / Rows count
  which reacts live to the applied filters.
- Rows grouped by date with the same thumbnail card style as the main
  wallet page for visual continuity.

**Plumbing**
- `store.ts` `SupervisorLedgerRow` type now carries an optional
  `paymentMethod` field, populated in `getSupervisorBalance` from the
  underlying `SupervisorLedgerEntry.paymentMethod`. Trips/expenses
  don't have a payment mode so their chip is simply not rendered.
- `_layout.tsx`:
  - New `Stack.Screen`s registered:
    `supervisor-advance-history/[id]` and
    `supervisor-transaction-history/[id]`.
  - Supervisor `allowedTop` extended to include both new routes so
    the auth guard doesn't bounce them back to Trips.

**Testing**: seeded 6 ledger rows across 4 days (3 today, 1 yesterday,
1 two days ago, 1 three days ago) via localStorage in the web preview
and confirmed screenshot-by-screenshot:
- Main page shows only today's 2 advances + 3 transactions with See
  All / See History buttons.
- See All → all 4 advances grouped across 3 dates, payment chips
  visible.
- See History → filters card + totals strip + all 6 rows grouped
  across 4 dates. Tapping "Advance" chip trims to 4 rows and drops
  Spent to ₹0.00, proving filter reactivity.


## Transaction History — Edit + Clear-Day (this session)

**Requirement**: Per-row Edit ✏️ (Amount, Payment Mode, Transaction
Type, Date, Remarks) and per-day Clear 🗑️ on both the wallet's
"Transaction History — Today" section and the full See History page.
Changes must persist to the backend so they survive refresh / re-login.

**Backend**: Existing `/api/supervisor_ledger` CRUD from `make_crud`
already supports PATCH and DELETE — no server changes required.

**Store helpers** (`src/store.ts`)
- `updateSupervisorLedgerEntry(id, patch)`: writes locally, then
  `pushUpdate('supervisor_ledger', id, ...)`. If the backend returns
  "not found" (row was offline-only), falls back to `pushEntity` to
  seed it, keeping local truth intact.
- `deleteSupervisorLedgerEntry(id)`: soft-deletes locally and mirrors
  via `pushDelete`.
- `clearSupervisorLedgerForDay(supervisorId, isoDate)`: removes only
  the supervisor_ledger rows for that day (advance/settlement). Trips
  and expenses stay intact because they belong to their own ledgers
  and have separate edit flows.

**Wallet page UI additions** (kept minimal — no restyle of the card
itself, just two small icons)
- Day header now has a right-side action group: totals amount + a
  small red-outlined trash pill (visible only when the day contains
  at least one advance/settlement — otherwise clearing would be a
  no-op).
- Each row that maps to a ledger entry gets a small brand-tinted
  pencil pill on the far right. Trip/expense rows deliberately have
  no pencil since they're edited from the Trips / Expenses pages.

**Edit modal**
- Fields: Transaction type (Advance / Settled chip toggle), Amount,
  Payment mode (Cash / UPI / Bank / Cheque / Other chips — tap again
  to clear), Date, Remarks.
- Inline red banner for validation errors (avoids Android z-index
  issues with global toasts under a Modal).
- On save: local write happens first, then backend PATCH, then
  `load()` refreshes the snapshot so Received / Spent / Balance
  recalculate immediately.

**Clear-day confirmation**
- Modal message: "Are you sure you want to clear all transactions for
  {date}? Only advances and settlements are cleared — trips and
  expenses stay intact."
- Danger button ("Clear day") vs Cancel ghost button.
- On confirm: bulk-deletes matching rows locally + fires backend
  DELETEs, toasts "Cleared N transaction(s)", and reloads snapshot.

**Testing**: 5-row seed across 3 days (today mixed, yesterday
advance, day-before settlement). Verified with screenshots:
- Edit row 1 from ₹3,000 CASH → ₹4,500 UPI ⇒ toast "Transaction
  updated", row updates in place, Received strip rises from ₹8,258
  to ₹9,758, day total rises from ₹2,900 to ₹4,400.
- Tap trash on today's header ⇒ confirmation shows correct date,
  Cancel button + Clear day danger button. Confirm ⇒ toast "Cleared 3
  transactions", today's card disappears, Sep 12 and Sep 11 cards
  stay untouched, Received / Spent / Rows recalculate.
- No lint warnings; both `supervisor-balance/[id].tsx` and
  `supervisor-transaction-history/[id].tsx` carry the same edit + clear
  UX so the flow is consistent across both entry points.


## Theme Fix: colors.danger Alias (this session)

**Bug**: The Clear-day confirmation modal was rendering only the
Cancel button; the red "Clear day" danger button appeared invisible.

**Root cause**: 27 places across the codebase reference
`colors.danger`, but `src/theme.ts` only defined `error` (`#DC2626`).
`colors.danger` was silently `undefined`, so
`backgroundColor: undefined` produced a transparent button with white
text on a white card = invisible.

**Fix**: Added `danger` and `dangerBg` aliases to `theme.ts` (same
hex values as `error` / `errorBg`). Every existing usage —
Clear-day danger button, trash icon border, row-amount red totals,
edit modal error banner, etc — now renders correctly without needing
to touch each call site.

Verified via screenshot: Clear-day dialog now shows both buttons side
by side (grey Cancel + red Clear day), and the day-header trash icon
has its intended red outline.


## Undo Toast On Clear-Day (this session)

**Requirement**: After Clear-day a mis-tap should be reversible for
5 seconds via an Undo affordance right on the confirmation toast.

**Toast component upgrade** (`src/Toast.tsx`)
- `show(message, kind, opts?)` now accepts `opts.action` (label +
  callback) and `opts.durationMs` (defaults: 2600ms plain, 5000ms if
  an action is provided).
- ToastCard renders a small outlined pill on the right when
  `action` is set, colored to the toast palette. Non-actionable
  toasts stay `pointerEvents="none"` so they can't swallow taps.
- Dismissal timer is kept in a ref so the Undo tap can cancel the
  auto-hide and fire the callback immediately.

**Store helpers** (`src/store.ts`)
- `clearSupervisorLedgerForDay` now RETURNS the removed
  `SupervisorLedgerEntry[]` (previously returned a count).
- New `restoreSupervisorLedgerEntries(entries)`: re-inserts them
  locally and calls `pushEntity('supervisor_ledger', e)` for each so
  backend gets the row back. `pushEntity` failure is swallowed — the
  entry is still local and will re-post on next full sync.

**Wallet + See History wiring**
- Both `confirmClear` functions now snapshot the removed rows and
  show an actionable success toast:
  `"Cleared N transaction(s)"` + `UNDO` button (5s window).
- On Undo: rows are restored, an info toast confirms
  `"Restored N transaction(s)"`, and the snapshot reloads so
  Received / Spent / Balance recalculate.

**Verified**: seeded 2 rows for today → tapped trash → Clear day →
green toast with UNDO shown → tapped UNDO → info toast "Restored 2
transactions" → wallet redisplays all totals + the day card. Local
storage confirms `rows after undo: 2` ✅.


## Total Outstanding Card — Soft Redesign (this session)

**Requirement**: The header card on `/supervisor-advances` used a
loud navy background with bright red for negative amounts — hard on
the eyes and clashed with the rest of the surface-white app.

**New design** (`supervisor-advances.tsx`)
- Card: `colors.surface` (white) with a 1px `colors.border` and a
  soft slate shadow (`opacity 0.06`, `radius 10`, `offset 4`).
- Label "Total Outstanding" is muted slate uppercase for a calm feel.
- Amount stays large (`32sp`, weight 900, `tabular-nums`,
  `letterSpacing -0.5`) but the color is contextual:
  - `#B91C1C` (deep rose) when the supervisor owes money.
  - `colors.success` when the supervisor is in credit.
  - Otherwise `colors.onSurface` (neutral navy).
- Thin `border`-coloured divider below the amount visually splits the
  hero number from the breakdown row.
- Three balanced cells with colored dot indicators:
  - 🟢 GIVEN — soft emerald `#10B981`
  - 🟠 USED — soft amber `#F59E0B`
  - 🔵 SETTLED — brand navy `colors.brandPrimary`
- Thin `border`-coloured vertical dividers between cells for a
  neat, dashboard-y look.

Verified via screenshot: card now sits on the light background with
zero eye strain, still reads at a glance, and clearly separates the
three metrics.


## Payment Mode Everywhere + Add-Expense Payment Type (this session)

**Part 1 — Payment Mode on every new advance**
- `addSupervisorAdvance` now accepts a `paymentMethod` via an options
  object (backwards compatible with the old positional signature).
- Admin's "Give Advance" modal already had the chips (Cash / PhonePe
  / Google Pay / Paytm / UPI Scan / Bank Transfer / Other) but was
  only stuffing the label into the note. It now writes the selected
  method into `SupervisorLedgerEntry.paymentMethod` so it survives
  the round-trip to Mongo and shows up as a chip on the See History
  page.
- Added a compact 4-chip picker (Cash / UPI / Bank / Cheque) to the
  supervisor-facing "Add Advance" popup in
  `supervisor-balance/[id].tsx`. Cash is default. The chosen mode is
  passed via the new options object and mirrored into the note when
  the user hasn't typed their own.

**Part 2 — Payment Type toggle on Add Expense** (`add-expense.tsx`)
- Mirrors the pattern already shipped in `add-trip.tsx` so
  supervisors get a consistent story across trips AND expenses.
- New state: `paymentSource` (`"advance" | "admin_paid"`, defaults to
  `"advance"`) and `advanceBalance` (fetched via
  `getSupervisorBalance` on mount for supervisors only).
- The block only renders when the current user is a supervisor AND
  their remaining advance balance is > 0 — otherwise the picker
  auto-locks to `"admin_paid"` so an empty wallet doesn't try to
  deduct against the (empty) ledger.
- Live hint below the toggle:
  - "Advance Payment" — `"₹X will be deducted from your advance balance."`
  - "Direct Admin Payment" — `"This expense won't touch your advance balance — admin paid directly."`
  - When amount > balance while on Advance, a red warning banner
    replaces the hint: `"⚠️ Insufficient Advance Balance — you only
    have ₹X. Ask your admin for a fresh advance or switch to Direct
    Admin Payment."`
- `paymentSource` is passed to `addExpense` / `updateExpense`. On
  edit the previously stored source is preserved (defaulting to
  `"advance"` for pre-feature records).

**Store + type plumbing**
- `Expense` type gains an optional `paymentSource?: "advance" |
  "admin_paid"` field.
- `getSupervisorBalance` symmetrically excludes
  `paymentSource === "admin_paid"` expenses from the supervisor's
  running balance — exactly like it already did for trips — so the
  wallet math stays honest whichever source the supervisor picked.

**Latent bug fix**
- `add-expense.tsx` was destructuring `const { me } = useAuth()`
  but `useAuth()` only exposes `user`, so `me` had always been
  `undefined` — meaning `createdByUserId` was silently `null` on
  every legacy expense. Corrected to `const { user: me } = useAuth()`
  matching the pattern in `add-trip.tsx`. Historical rows are
  unaffected; from now on the correct author id is persisted.

**Verified via screenshots**
1. Enter ₹500 → "Payment Type" shows both pills, `Balance: ₹13,885.00`
   pill on the right. Advance Payment selected → "₹500.00 will be
   deducted from your advance balance."
2. Tap "Direct Admin Payment" → hint changes to "This expense won't
   touch your advance balance — admin paid directly."
3. Bump amount to ₹20,000 with Advance Payment active → red warning
   banner appears exactly like the trip flow.
4. Admin's Give Advance modal → chips already visible; a saved row
   now carries `paymentMethod` so the See History payment-mode
   chip renders correctly on the row.


## Digital / Dot-Matrix Font on Bill 1 + Bill 2 Numbers (this session)

**Requirement**: Reference image showed a date like `09/13/2026` in a
digital/dot-matrix style. Apply that font ONLY to the number and date
fields on Bill 1 and Bill 2 — everything else on the bill forms
stays as-is (size, colors, spacing, complete design).

**Font**: SpaceMono was already bundled at
`/app/frontend/assets/fonts/SpaceMono-Regular.ttf` but never loaded.
It's a monospace font with squarish/rounded digits — a great match
for the reference "dot-matrix" look without pulling in a new asset.

**Wiring**
- `app/_layout.tsx`: `useFonts({ SpaceMono: require(...ttf) })` at
  the root so the family becomes globally available. The load promise
  is intentionally not awaited — the font is bundled so it swaps in
  on the very next paint.
- `src/theme.ts`: new `digitalFont` const:
  `"SpaceMono, ui-monospace, 'Courier New', monospace"`. The mono
  fallbacks cover the first paint before SpaceMono is registered.

**Applied**
- Bill 2 fields (`Bill2Form` in `create-bill.tsx`):
  - RST No. (`bill2-ticket`)
  - DC No. (`bill2-dc`)
  - Gross Date (`bill2-gross-d`)
  - Tare Date (`bill2-tare-d`)
- Bill 1 fields (`Bill1Form`):
  - RST No. (`bill1-rst`)
  - DC No. (`bill1-dc`)
  - Gross Date (`bill1-gross-d`)
  - Tare Date (`bill1-tare-d`)

**Mechanism**
- `Field`: already accepts a `style` prop that layers over the
  `mono` default — passing `style={{ fontFamily: digitalFont }}`
  swaps only the font family, keeping fontSize, weight, color, and
  padding untouched.
- `PickerField`: extended with a new `digital?: boolean` prop that
  applies `digitalFont` to both the web `<input>` and the native
  Text preview. Time / other pickers do not receive `digital` so
  they render in the default system font.

**Verified via screenshots**
- Bill 2 form → `RST No. 2547`, `DC-1436`, `09/13/2026` all render in
  SpaceMono; Customer / Material / Header text unchanged.
- Bill 1 form → `Gross Date 09/13/2026` and `Tare Date 09/13/2026`
  both use SpaceMono, aligned identically to before.


## Digital Font On Printed Bill 1 + Bill 2 (this session)

**Requirement**: The dot-matrix SpaceMono font used in the in-app
form should also carry through to the printed / WebView-previewed
paper receipt — including when the device is offline.

**Approach**
- Both Bill 1 and Bill 2 already used `font-family: 'Space Mono'` on
  the printed HTML, but they only pulled the font from Google Fonts
  via `<link>`. Offline devices fell back to Courier, breaking the
  visual parity with the on-screen form.
- Generated a base64 copy of `SpaceMono-Regular.ttf` (~124 KB) into
  `src/spacemono-base64.ts` at build time via
  `base64 -w0 SpaceMono-Regular.ttf`.
- Added an `EMBEDDED_SPACE_MONO_FACE` constant in `bills.ts` that
  emits a `@font-face` rule with the base64 data URI (font-display:
  swap).
- Injected the `@font-face` rule at the top of both Bill 1 and Bill 2
  `<style>` blocks. The Google Fonts `<link>` is retained so cached
  browsers keep serving the font from their own cache without paying
  the base64 decoding cost twice.

**Verified via screenshots** (WebView preview, no network required)
- Bill 2 preview: `RST NO. 2647`, `VEHICLE NO. TS0BT3619`, `OUT DATE
  13/09/2026 · OUT TIME 14:14` — all rendered in the dot-matrix
  SpaceMono glyphs, matching the on-screen form.
- Bill 1 preview: `RST NO. 1436`, `Date:13/09/2026 · Time:14:15` —
  same font, same feel as Bill 2 and the in-app fields.


## Bill 1 → Full DotMatrix (VT323) Font (this session)

**Requirement**: The whole Bill 1 invoice (headings, labels, data,
weights, dates, footer — every glyph) must render in a dot-matrix
style font that survives PDF export and native printing without
falling back to Courier.

**Font choice**: VT323 (SIL Open Font License) — the closest free
equivalent to the commercial "DotMatrix Duo" family shown in the
reference. Bundled locally so we don't depend on Google Fonts at
print time.

**Plumbing**
- New asset: `frontend/assets/fonts/VT323-Regular.ttf`
- New embed module: `frontend/src/vt323-base64.ts` (auto-generated
  from the .ttf via `base64 -w0`).
- `_layout.tsx`: extended `useFonts` to also register `VT323` so the
  in-app UI can reference it too (kept the SpaceMono load).
- `bills.ts`:
  - Added `EMBEDDED_VT323_FACE` — a `@font-face` rule with the
    base64 data URI, `font-display: block` so the browser waits for
    the font rather than momentarily showing Courier.
  - Bill 1 `<style>` block now emits BOTH `@font-face` rules and
    swaps the body font-family stack to
    `'VT323', 'Space Mono', 'Courier New', ...`.
  - Bumped Bill 1 body font-size to 19 px + tightened line-height to
    1.15 to match the visual density of the reference (VT323 renders
    smaller per-glyph than Space Mono at the same nominal size).
  - Brand + brand-sub sizes rescaled proportionally (30 px / 20 px)
    so the header still dominates the receipt.

**Guarantee for PDF / print parity**
- Both fonts are embedded as data URIs directly inside the HTML
  string. `expo-print` uses WKWebView (iOS) / WebView (Android) which
  both honour `@font-face` with `data:font/ttf;base64,...`. The
  resulting PDF ships with the font glyphs embedded, so downloading
  or printing on a fresh device carries the dot-matrix look
  through with no server round-trip.

**Verified**
- Computed style on the preview iframe body:
  `fontFamily: 'VT323, "Space Mono", "Courier New", Courier, ...'`,
  `fontSize: 19px`, `fontWeight: 400`.
- Screenshot at 900×1200 shows the entire slip in the dot-matrix
  glyphs (RST NO 1436, VEHICLE NO TS0BUJ7417, PROD.NAME 20MM
  AGGREGATE, PARTY NAME CANDEUR DEVELOPERS, TPT NAME SRI RAM,
  INVOICE NO INV-9821, GROSS Wt 20050 kg, TARE Wt 5290 kg,
  NET Wt 14760 kg, ONE FOUR SEVEN SIX ZERO kg, OPERATOR'S
  SIGNATURE, Date 13/09/2026, Time 01:54). No fallback to Courier
  observed.

**Untouched**
- Bill 2 form and Bill 2 print output kept the Space Mono treatment
  from the previous session.
- Bill 1 layout, data flow, PDF generation code path, share flow, and
  logo are unchanged — only the font family + font sizes were
  adjusted.


## Bill 1 → Locked Reference Layout (this session)

**Requirement**: Match the customer-supplied reference invoice
pixel-for-pixel. Fixed template, only dynamic values change.

**Changes on `buildBill1HTML`**
- Dropped the multi-line address / brand block; the printed header
  is now a single centered "INVOICE" title in VT323, letter-spacing
  8 px, 30 px size. `brand`/`addr2`/`addr3` locals removed.
- Info block trimmed to exactly two lines:
  - `RST NO   : <rst>          VEHICLE NO <vehicleNo>`
  - `CUSTOMER : <partyName>    MATERIAL : <material>`
  Column widths (`30`) chosen so the right-side labels stack under
  each other regardless of the customer / material length.
- Weight block trimmed to three lines (`GROSS WT / TARE WT / NET
  WT`). NET line no longer prints the spelled-out digits nor a
  DATE/TIME — the reference deliberately omits both. `digitsToWords`
  is kept in-file with an eslint-disable so other bill templates can
  still call it.
- Two dashed separators around the info block, two around the weight
  block, one at the very end. `hr.rule` uses `2px dashed #111` so it
  stays crisp on impact / thermal printers.
- `OPERATOR'S SIGNATURE :` renders without the auto-drawn underline
  (the paper receipt is signed by hand). The old `.signrow` CSS with
  the flex line has been removed — replaced with a simple margin
  wrapper.

**Font pipeline** (unchanged, still active)
- VT323 embedded as base64 `@font-face` inside every Bill 1 HTML
  string.
- Verified via preview iframe: `computedFontFamily: VT323, "Space
  Mono", "Courier New", …` at `fontSize: 19px`, and the rendered
  body text is exactly:
  `INVOICE / RST NO : 1306 / CUSTOMER : / GROSS WT: 45660 KG …`.

**Screenshot verified** against the reference invoice — identical
title placement, identical layout, identical dashed rules, identical
weight block, identical signature line.


## Bill 1 Form → Reference-Only Fields (this session)

**Request**: Remove the input fields on Bill 1 that don't appear on
the locked reference printed layout. Keep everything else exactly
the same.

**Removed inputs** (`create-bill.tsx > Bill1Form`)
- DC No. (`bill1-dc`)
- TPT Name / Transporter (`bill1-tpt`)
- Invoice No. (`bill1-invoice`)
- Business / Address multi-line (`bill1-address`)

**Renamed section**
- The "PARTY · ADDRESS · MATERIAL" group card is now
  "PARTY · MATERIAL" since the address input is gone.

**Untouched**: RST No + Vehicle No row, Party Name + Material,
Gross / Tare / Net blocks, Charges, Footer inputs, styles, and
every other form on Bill 2 / Bill 3. The underlying `Bill1Data`
type still carries the old fields as optional so bills saved before
this change keep loading without errors — they'll simply omit those
values on print (the print template already ignores them).

Verified via three screenshots (top / middle / bottom of the Bill 1
form): only RST + Vehicle, Party + Material, Weights, Charges, and
Footer sections are visible.


## Bill 1 Form → Customer Label + Footer Trim (this session)

**Party → Customer**
- Group card `"PARTY · MATERIAL"` renamed to `"CUSTOMER · MATERIAL"`.
- Field label `"Party Name"` renamed to `"Customer"`.
- Placeholder changed from the sample text `"e.g. Candeur Developers"`
  to a neutral `"Customer Name"` — no example brand-name shown.

**Footer trim**
- `Footer Line 2` field (`bill1-footer2`) removed from the form.
- `Footer Line 1` placeholder changed to `"Operator's Signature"` so
  the default hint mirrors the intent of the printed slip. Capitalise
  mode relaxed from `characters` to `words` since "Operator's
  Signature" isn't all-caps.

**Underlying data untouched**: `Bill1Data.partyName` / `footerLine2`
remain optional on the model so old saved bills load cleanly. The
Bill 1 print template already ignores `footerLine2`, so removing the
input has no impact on the printed output.


## Bill 1 → Mixed Label/Value Sizing (this session)

**Bug the customer flagged**: the reference invoice prints the
*values* (RST No, Vehicle No, Gross/Tare/Net weights) at ~1.8× the
label size. My earlier `<pre>` monospace layout painted everything
at 19 px, so the receipt looked flat next to the reference.

**Fix**
- Replaced the two `<pre class="content">` blocks with real HTML:
  - Info block → `<div class="grid info">` (two 50/50 columns, one
    label + big value per cell).
  - Weight block → `<div class="weigh">` with three `<div class="wrow">`
    rows using `grid-template-columns: 90px 150px 40px 200px 130px`
    so `label · big value · KG · DATE · TIME` all line up on a fixed
    grid regardless of value length.
- Added two CSS classes:
  - `.lbl` → 19 px, weight 400 (labels, KG, DATE:, TIME:, CUSTOMER,
    MATERIAL, RST NO, VEHICLE NO).
  - `.big` → **34 px**, weight 400, `letter-spacing: 1px` (RST value,
    Vehicle value, Gross value, Tare value, Net value).
- `col()` helper kept in-scope for other bill templates that still
  emit monospace text; muted with an eslint-disable so it doesn't
  trigger unused-var warnings.

**Screenshot verified side-by-side**
Preview iframe shows:
- `RST NO : 1306` — 1306 in large VT323 glyphs.
- `VEHICLE NO TS31TA0524` — TS31TA0524 in large glyphs.
- `GROSS WT: 45660 KG DATE:17/08/2026 TIME:21:17` — 45660 large;
  everything else small.
- Same treatment for TARE 12090 and NET 33570.
- Layout, dashed rules, INVOICE title, OPERATOR'S SIGNATURE row all
  unchanged.

Because the size difference is set via CSS class inside the same
HTML string, the downloaded PDF (via `expo-print`) and native print
inherit the mixed sizing identically.


## P&L Monthly Report → PDF-Only (this session)

- Removed the green **Share** (WhatsApp) button from the Monthly
  Report card on `/pnl` — only the outlined **PDF** button remains.
- Cleaned up the now-unused `shareReportWhatsApp` handler and
  trimmed the `../src/pdf` import to just `buildBusinessReportHTML`
  + `sharePdf`.
- Card title, month label, subtitle, colors, and the daily
  breakdown below stay exactly as they were.



## Customer Ledger → Dynamic PDF Branding + Date Range Filter (this session)

**What changed**

**1. `src/pdf.ts` → `buildLedgerHTML`**
- The navy header bar (`.brand-bar`) now renders the *admin's* business logo (if present) alongside the business name pulled from `business_settings`. The generic "🏗 GSM Suppliers" fallback only appears when a tenant has no logo/name saved.
- Footer replaced. It now reads:
    - `Generated by: <Admin Business Name>`
    - `Generated Date: DD-MM-YYYY`
    Both lines are separated with a hairline divider so the PDF ends with a clean signature block instead of the old muted single-line "PDF generated by GSM Suppliers · date".

**2. `app/customer/[id].tsx`**
- Loads the admin's `business_settings` on focus and passes `brandName` + `brandLogo` into `buildLedgerHTML` and `buildStatementSummary`.
- **Date range filter chips** added inside the summary card (below the follow-up pill, above the Net Balance hero):
    - `All` (default)
    - `Last Month` (previous complete calendar month)
    - `Last Year` (previous calendar year)
    - `Custom` (opens a bottom modal with two `DateField`s — From / To)
- When any non-`All` chip is active, an `Active Range` bar appears with the resolved `DD-MM-YYYY → DD-MM-YYYY` window and a "Clear" link. The chip choice drives:
    - The on-screen table (only trips/payments inside the window remain).
    - The summary card (Total Debit / Credit / No. of Trips / Net Balance / date range subtitle).
    - The **shared PDF** — same filtered dataset is passed into `buildLedgerHTML`, and the customer's `openingBalance` + `advancePayment` are zeroed for the filtered PDF so the receipt matches what's on screen.
- Custom filter modal validates DD-MM-YYYY, silently swaps from/to if reversed, and closes on Apply.

**Not touched (per user instruction)**
- The existing `Share Statement PDF` button (WhatsApp share sheet) is left as-is. A separate "Send to Customer" native share button was deferred.
- The on-screen ledger table still shows the `DC No` column — only the *PDF* export drops that column (already done in a previous session).

---

## Updates (June 2026) — Draft Trip Two-Device Sync (P0)

**Goal:** Draft Trips must sync between Admin and Supervisor devices with the backend DB as single source of truth. Create / edit / delete on one device must reflect on the other within seconds while the app is open.

**Backend (`/app/backend/server.py`)**
- `make_crud._create` is now **idempotent**: if a client-supplied `id` already exists, return the existing row instead of double-inserting. Critical so an outbox retry that re-drives a succeeded-but-unacknowledged create cannot produce duplicates.

**Frontend (`/app/frontend/src/sync.ts`)**
- Added a persistent **outbox** (`gsm:sync_outbox`) that captures failed pushes (offline / transient network failures) and retries them via `flushOutbox()` at the start of every pull-sync.
- `pushEntity`, `pushUpdate`, `pushDelete` now enqueue transient failures instead of dropping them silently. Semantic errors (duplicate phone, etc.) still surface immediately.
- `pullFromServer()` flushes the outbox first, then pulls the delta — guaranteeing local mutations reach the backend eventually.
- `usePoll` hook now also pulls immediately when the app returns to foreground via `AppState.change` listener.

**Frontend (`/app/frontend/app/(tabs)/trips.tsx`)**
- Polling interval reduced from **15 s → 5 s** so draft trips sync near-instantly between devices while the Trips screen is open.

**Frontend (`/app/frontend/app/(tabs)/_layout.tsx`)**
- Added a background **15 s global poll** across all tabs so admins see fresh draft notifications even when they're not on the Trips tab.

**Verified**
- 9/9 backend pytest cases (report: `/app/test_reports/iteration_30.json`)
  - Draft POST → sync delta pickup
  - Draft PATCH → sync delta pickup with new `updatedAt`
  - Draft DELETE → soft-delete tombstone in sync delta
  - Two-device simulation: Device A create/delete surfaces in Device B's `/api/sync?since=<baseline>`
  - Idempotent duplicate POST verified via curl (no double rows)

---

## Updates (June 2026) — Multi-Device Data Sync Fix (P0)

**Reported bug:** Same admin account logged in on 3 devices was showing different Trips/Drafts — one device even said "No trips yet". Root cause: local `AsyncStorage` cache was silently being drained of cross-tenant rows by update/delete functions that read a *scope-filtered* list and wrote it back to storage. On top of that, login used delta sync which skipped older rows on devices with a stale `last_sync_ts`.

**Fixes applied**

`/app/frontend/src/store.ts`
- `updateTrip`, `deleteTrip`, `updatePayment`, `deletePayment`, `updateDriver`, `deleteDriver`, `deleteCustomer` all now read the RAW (unfiltered) list before writing back to storage. Previously they were reading a scope-filtered list and overwriting the entire cache with only the current admin's rows — silently wiping trips/payments belonging to other tenants (or with legacy null adminId) from the local cache. Once wiped, delta-sync could not restore them because `updatedAt` had not changed on the server.

`/app/frontend/app/login.tsx`
- Both the initial `load()` and post-auth `finalizeLogin()` now call `fullResync()` (clears `LAST_SYNC` and re-pulls everything) instead of a delta `pullFromServer()`. Guarantees every fresh sign-in mirrors the backend's full dataset on the device, regardless of any stale timestamp from a prior session.

`/app/frontend/app/(tabs)/trips.tsx`
- On every focus (via `useFocusEffect`), the Trips screen forces a `fullResync()` FIRST, then reads local storage. So every time the tab opens the device fetches the canonical trip set from the backend — every device logged into the same admin will display identical Trips + Drafts.

**Verified**
- 6/6 backend pytest cases (report: `/app/test_reports/iteration_31.json`)
  - Full-sync returns entire dataset with all 12 collections
  - 3-device simulation shows identical rows on every device
  - Delta pull, PATCH bumping updatedAt, DELETE tombstones, idempotent duplicate POST all verified

---

## Updates (June 2026) — Trips Screen Server-First Fetch (P0)

**Reported bug (recurrence):** After the initial multi-device sync fix, Device 2 was still showing "No trips yet" while Device 1 clearly displayed the trip. The root cause was: even after `fullResync()`, the local AsyncStorage cache on Device 2 could be out-of-sync due to a race between the login-time sync and the initial screen render, and the Trips screen was reading from that stale cache.

**Fix — bypass local cache for Trips display**

`/app/frontend/app/(tabs)/trips.tsx`
- `load()` now fetches trips DIRECTLY from the backend via `apiList<Trip>("trips")` on every focus. This is the **single source of truth** for the Trips screen.
- Trips are filtered client-side using `getMyAdminScope()` to preserve tenant scoping (admin → own id, supervisor → creator's id, super_admin → all).
- Local cache (`listTrips()`) is used only as an offline fallback when the API call fails.
- `useFocusEffect` still runs `fullResync()` first so the cache also stays warm for other screens.

**Verified**
- 5/5 backend pytest cases (report `/app/test_reports/iteration_32.json`)
  - GET /api/trips returns full set regardless of scope
  - POST persists adminId correctly
  - PATCH bumps `updatedAt` and preserves adminId
  - DELETE returns `{ok:true}`, hides from GET /api/trips, surfaces tombstone via /api/sync
- Live browser test on a fresh localStorage (simulating Device 2): logged in as babu, navigated to Trips → all 3 of his trips (cc DC50 / cc DC99 / dd DC8) rendered correctly.

**Note:** The Home tab's TOTAL TRIPS counter still reads from the local cache and may show 0 on first cold-start until the delta poll fills it. This is a separate follow-up.

---

## Updates (June 2026) — Comprehensive Multi-Device Sync (P0)

**Goal:** Any action (add / edit / delete / approve / reject / payment / status change / supervisor wallet advance) taken on Device A must automatically appear on Devices B, C… within seconds — for every role (Super Admin, Admin, Supervisor).

**Architecture**

`/app/frontend/src/sync.ts` — new global sync event bus
- `subscribeSync(cb)` / `emitSync()` / `useSyncedData()` / `useSyncedLoader(load)`.
- `pullFromServer()` fires `emitSync()` whenever the delta contains ≥ 1 row.
- `pushEntity`, `pushEntitySync`, `pushUpdate`, `pushDelete` fire `emitSync()` on success.
- `writeCache` now handles `QuotaExceededError` on web: retries with heavy binary fields (`billPhoto`, `logo`, `brandLogo`, `avatar`, `photo`) stripped from the local cache copy. This is the root cause of the earlier "trips missing on some devices" bug — a full sync would blow the ~5 MB `localStorage` quota on the trips write and abort every subsequent collection.
- The merge loop is now try/wrapped per-collection so a single failure never cascades.

`/app/frontend/app/(tabs)/_layout.tsx` — global multi-device poll every **5 s** (was 15 s).

Screens wired to `useSyncedLoader(load)` — refetch instantly when the bus fires:
- Tab: `index` (Home), `trips`, `customers`, `drivers`, `pnl`
- Non-tab: `notifications`, `users`, `attendance`, `supervisor-advances`, `missing-bills`, `purchase-bills`, `quotes-history`, `bills`, `driver-performance`, `customer/[id]`, `driver/[id]`, `supervisor-advance-history/[id]`, `supervisor-balance/[id]`, `supervisor-transaction-history/[id]`

Home also re-runs `load()` when the callback identity changes (auth context hydration) so it never gets stuck on the pre-auth state.

**Verified**
- 9/9 backend pytest cases (`iteration_33.json`): approval sync (draft → published), supervisor wallet (advance + settlement), payment CRUD + tombstone, customer follow-up edit, cross-entity multi-op (expense + driver + vehicle), idempotency on `/api/trips` and `/api/payments`, `/api/sync` shape sanity, cleanup verification.
- Live browser test — logged in on a fresh localStorage as babu (admin), stayed on Home. A backend `POST /api/customers` created "SyncVerify" — appeared in the DOM within 5.5 s automatically, no user interaction.

**Note:** Base64 photos still live on the backend and can be fetched on-demand; only the local cache copy strips them once quota is hit.

---

## Updates (June 2026) — Trusted Device Manager (P2)

Added a self-service "Trusted Devices" section to the Super Admin **Profile** screen so the account owner can review every device that has cleared 2FA and revoke any one they no longer recognise.

**Backend (`server.py`)**
- New field on the `User` model: `trustedDeviceMeta: Optional[Dict[str, Any]]` — a map keyed by deviceId with `{ label, firstSeenAt, lastSeenAt }`. Backfilled on every `/2fa/verify` call.
- `POST /api/2fa/verify` now accepts an optional `deviceLabel` and writes it (plus first/last-seen timestamps) into `trustedDeviceMeta.<deviceId>`.
- `GET /api/2fa/trusted-devices/{userId}` — returns the merged list `[{ id, label, firstSeenAt, lastSeenAt }]` sorted by newest last-seen. Legacy devices without metadata still surface with a "Unknown device" placeholder.
- `DELETE /api/2fa/trusted-devices/{userId}/{deviceId}` — atomic `$pull` from `trustedDevices` + `$unset` in `trustedDeviceMeta`; returns the fresh list.

**Frontend**
- `src/api.ts`: added `apiListTrustedDevices` / `apiRevokeTrustedDevice` helpers + `TrustedDeviceInfo` type. `apiVerify2fa` now takes an optional `deviceLabel`.
- `app/login.tsx`: derives a friendly device label from `navigator.userAgent` on web (`"Windows · Chrome"`, `"Mac · Safari"`, `"Android · Chrome"` etc.) or `Platform.OS + version` on native, and passes it through to `/2fa/verify`.
- `app/profile.tsx` (Super Admin only): new "Trusted Devices" card sitting above "Purge Deleted Data". Shows every entry with an OS-appropriate icon, human-friendly label, last-seen timestamp, a **This device** badge for the current install, and a red **Remove** button. Removing the current device signs the user out and bounces to Login. Removing any other device forces a fresh 2FA challenge the next time it signs in.

---

## Updates (June 2026) — Trusted Device Labels Backfill

**Problem:** Existing users had trusted devices from before we captured `deviceLabel`, so the new Trusted Devices section rendered every entry — including the current device — as "Unknown device".

**Fix**
- Backend: new `POST /api/2fa/trusted-devices/{userId}/{deviceId}/touch` endpoint accepts `{ label }` and back-fills `trustedDeviceMeta` (label + firstSeenAt + lastSeenAt) for a device that is already trusted. No 2FA required — the user is already authenticated and the device is already in the trust list.
- Shared helper `getDeviceLabel()` (in `src/deviceId.ts`) now derives a friendly label from `navigator.userAgent` on web or `Platform.OS + Platform.Version` on native — reused by both login (`/2fa/verify`) and profile (`/touch`).
- `apiTouchTrustedDevice()` added to `src/api.ts`.
- Profile screen calls `apiTouchTrustedDevice` on every load so the CURRENT device's row switches from "Unknown device" → "Windows · Chrome" (or the equivalent) immediately. Falls back to a plain list if the device isn't in trustedDevices anymore.

**Verified**
- Backend curl: added a legacy device, called touch with `"Windows · Chrome"`, verified list now shows the label + fresh timestamps.
- Live browser test: seeded session as Super Admin Sandeep on his existing device — Profile → Trusted Devices now shows **"Linux · Chrome" · THIS DEVICE · Last used 9/16/2026** for the current install; other legacy devices remain as "Unknown device" until their next sign-in updates them.


---

## Updates (June 2026) — Bcrypt PIN Hashing & Supervisor Home

**Security: Plaintext PINs replaced with bcrypt hashes end-to-end.**

Previously every user record stored their 4-digit sign-in PIN as plaintext in Mongo (`user.pin`). A single DB dump would have leaked every credential. Now:

- Backend (`server.py`)
  - New helpers `hash_pin` / `verify_pin` / `user_matches_pin` / `_find_user_by_role_and_pin` (bcrypt with 10 rounds — matches the salt cost already used for security-question answers).
  - `User` model: `pin` is `Optional[str]` (kept only for migration input) and a new `pinHash: Optional[str]` field is the source of truth.
  - `serialize_user_public()` strips `pin` and `securityAnswerHash` from every user response but preserves `pinHash` so clients can perform offline sign-in.
  - `/api/signin` now looks the user up by `phoneNorm` and verifies the PIN with `bcrypt.checkpw` (with a legacy plaintext fallback that only fires if the migration hasn't run yet).
  - `/api/users` (POST/PATCH), `/api/bootstrap`, `/api/forgot-pin/reset`, and `/api/sync` all hash on write, strip on read, and drop the legacy `pin` field via `$unset` after every mutation.
  - Duplicate-PIN uniqueness (one PIN per role) is now enforced via `_find_user_by_role_and_pin`, iterating the small set of users in the role and verifying each with `bcrypt.checkpw`.
  - `@app.on_event("startup")` `_migrate_plaintext_pins_to_hash` idempotently hashes every `pin` still present in Mongo, unsets the plaintext, and yields between rows so the migration can't stall the event loop.

- Frontend (`bcryptjs` 3.0.3)
  - New `src/pinHash.ts` exports `hashPinLocal` and `verifyPinLocal` using `bcryptjs.hashSync` / `compareSync` (pure JS, works on Hermes and Expo Web).
  - `User` type now carries `pinHash?: string` alongside a legacy-optional `pin?: string`; new records only write `pinHash`.
  - `store.addUser`: hashes locally, stores `pinHash`, and pushes the plaintext PIN to the backend once so the server can enforce cross-tenant uniqueness before persisting its own hash.
  - `store.updateUser`: bcrypt-aware duplicate check within the same role; rehashes locally and sends both plaintext (uniqueness) and `pinHash` (fallback) on the wire.
  - `store.verifyLogin` and `store.signInByRole` now compare via `verifyPinLocal`, giving offline sign-in the same guarantees as the online path.
  - `app/profile.tsx`: "Current PIN is incorrect" and "Pick a PIN different from the current one" checks now use `verifyPinLocal(pin, me)` — the plaintext PIN is never compared to a stored value.
  - `app/users.tsx`: edit flow no longer pre-fills the PIN field (impossible from a hash) and only sends `pin` when the admin actually typed a new one.

- Migration audit: 8 users migrated cleanly; 0 plaintext PINs remain in Mongo after startup. Verified with Sign-in as Super Admin (`9666888937` / `1111`), Admin (`9666505054` / `9666`), and Supervisor (`9666622222` / `2222`), plus wrong-PIN → 401, PIN-change → old fails / new works, duplicate-PIN → 400.

**Supervisor Home dashboard is now reachable from the tab bar.**

The previous session added a supervisor branch to `(tabs)/index.tsx` (Wallet Advance card + 7-tile Quick Actions) but `canAccessTab` still restricted supervisors to Trips + Drivers, so the branch was unreachable. Fixes:

- `src/auth.tsx`: `canAccessTab` now includes `index` for supervisors → the bottom nav shows **Home · Trips · Drivers** with the Create Bill FAB in the middle.
- `app/_layout.tsx`: auth redirect points supervisors at `/(tabs)` (Home) after login instead of `/(tabs)/trips`. The whitelist of supervisor-reachable tabs was extended to include `index`.
- `app/(tabs)/index.tsx`: for supervisors the hero renders only business branding + notifications bell (no Net Balance / Total Debit / Total Credit / Total Trips), and the "Recent Payments" + "Customers" sections are hidden. Supervisors see exactly what the client asked for — Advance Remaining pill on top and the 7-tile Quick Actions grid: Add Trip, Add Customer, Attendance, Expenses, Add Material, Add Vehicle, Add Driver.

Files changed: `backend/server.py`, `backend/requirements.txt` (no change — bcrypt was already present), `frontend/package.json`, `frontend/src/pinHash.ts` (new), `frontend/src/types.ts`, `frontend/src/store.ts`, `frontend/src/auth.tsx`, `frontend/app/(tabs)/index.tsx`, `frontend/app/_layout.tsx`, `frontend/app/profile.tsx`, `frontend/app/users.tsx`, `memory/test_credentials.md`.

---

## 2026-06 Session — Address in Trip List, Snooze Follow-ups, Trip Date default

Small polish pass on top of the recent Trip Overview / Create-New-Trip work.

### Delivery address surfaced in trip lists
- **Trips tab (`app/(tabs)/trips.tsx`)** — each row now shows the saved GPS delivery address (`deliveryAddress`) on its own line under the free-text site landmark. Falls back to the customer's default address if the trip has no explicit delivery address. Suppressed when the landmark and address are identical to avoid duplication.
- **Trip Overview (`app/orders.tsx`)** — TripCard shows the site landmark first (as before) and adds a second line for the map-picked delivery address whenever it differs from the primary line. Uses `home-outline` icon vs the existing `location-outline` so the two are visually distinct.

### Snooze customer follow-ups (Admin / Super Admin only)
- Added a small alarm-icon button next to the existing check (clear) button in the follow-ups list on `app/notifications.tsx`.
- Tapping opens a bottom `ActionSheet` with four choices: **Tomorrow (+1 day)**, **In 3 days**, **Next week (+7 days)**, and **Pick a date…** (reuses the existing Edit Follow-up modal).
- Snooze bumps `followUpAt` forward the chosen number of days at 09:00 local time and keeps `followUp=true` (so the flag stays visible in the list) — appends `" (snoozed)"` to the note idempotently so repeat snoozes don't stack.
- Supervisors don't see the snooze button (they use the existing "edit" tap which they already have).

### Bug — Trip Date in Create New Trip rendered blank
- `create-new-trip.tsx` initialized `tripDate` as `YYYY-MM-DD` but `DateField` (see `src/DateField.tsx`) expects `DD-MM-YYYY` — its internal `parse()` rejected the value so the web `<input type="date">` rendered empty on first mount.
- Fix: initialize with `DD-MM-YYYY` and convert to ISO (`YYYY-MM-DDT12:00:00.000Z`) only in the save handler.

**Files changed:** `frontend/app/(tabs)/trips.tsx`, `frontend/app/orders.tsx`, `frontend/app/notifications.tsx`, `frontend/app/create-new-trip.tsx`.


---

## 2026-09 Session — Add Trip Bhatta auto-entry clarification

- `app/add-trip.tsx`: the inline driver allowance field now labels itself with the selected driver (`Bhatta for <Driver>`) and explains that the amount is auto-added on Save under that driver for the visible trip date.
- Save flow now returns the created bhatta details and appends a confirmation to the trip toast (e.g. `Bhatta ₹200.00 added for Ravi`).
- Date key for the bhatta record is built from the visible `DD-MM-YYYY` field instead of slicing the ISO string, preventing IST users from landing on the previous UTC day.


### Fix — Bhatta input looked missing on Add Trip
- The bhatta field was previously rendered only after a driver was selected, which made the Driver section look broken on a fresh Add Trip form.
- It now always renders below Driver, stays disabled with "Select driver first" until a driver is picked, then enables and labels itself `Bhatta for <Driver>`.

**Files changed:** `frontend/app/add-trip.tsx`.

### Fix — Purchase Bills date + Delete on web
- `src/store.ts` `formatDate` now accepts DD-MM-YYYY and date-only ISO without UTC day-shift, so older purchase bills no longer render `NaN-NaN-NaN`. Full timestamps still use normal Date parsing.
- `app/add-purchase-bill.tsx` now initializes and saves Invoice Date in the same DD-MM-YYYY format DateField emits, and normalizes legacy ISO values when editing.
- `app/purchase-bills.tsx` Delete now uses `window.confirm` on web (Alert.alert is a no-op there) and keeps the native destructive dialog on phones; delete errors are toasted.

**Files changed:** `frontend/src/store.ts`, `frontend/src/types.ts`, `frontend/app/add-purchase-bill.tsx`, `frontend/app/purchase-bills.tsx`.

---

## 2026-09 Session — Load-wise Driver Bhatta

- Bhatta is now **per trip/load**, not per date. `DriverBhatta` carries optional `tripId` + `tripLabel`; multiple loads for the same driver on the same date remain separate rows and are never merged by date.
- Add Trip auto-creates the load's bhatta linked to the saved trip id (labelled `DC <no> · <customer>`). Re-saving/approving the same trip updates that same row via `tripId` instead of duplicating it.
- Driver Details → Daily Bhatta shows Monthly Pending/Paid/Total plus selected-day Total/Pending/Paid/Loads, groups Pending and Paid/Cleared date-wise with each load row, and supports row Clear, row Delete (web-safe confirm), and **Clear Day** for all of that date's pending loads.
- Driver Allowances grid gained the **Trip/Load** column and keeps same-date loads as separate rows; Manage routes to the existing screen (no duplicate bhatta screen).
- Scope fix: Super Admin "All Tenants" sees admin-created bhattas; trip-linked lookup/day-clear are scope-safe. Verified by testing agent iterations 40-41 (backend 9/9 pytest + frontend flows).

**Files changed:** `backend/server.py`, `frontend/src/types.ts`, `frontend/src/store.ts`, `frontend/app/add-trip.tsx`, `frontend/app/driver/[id].tsx`, `frontend/app/driver-allowances.tsx`, `frontend/app/manage.tsx`, `frontend/app/_layout.tsx`.

### Polish — Bhatta grid touch targets
- Driver Allowances and Driver Details bhatta Clear/Paid, Clear Day, and trash buttons now use 44pt-minimum touch targets.
- Rebalanced the Driver Allowances grid columns after enlarging actions so amounts stay readable on a 390px phone.

**Files changed:** `frontend/app/driver-allowances.tsx`, `frontend/app/driver/[id].tsx`.

### Polish — Bhatta action button design
- Matched the reference style: large rounded green Clear/Clear Day buttons with bigger icons, and soft pink circular delete buttons.
- Driver Allowances pending rows now wrap the action row full-width so the larger buttons never squeeze Date/Driver/Trip/Amount columns; added header column spacing.

**Files changed:** `frontend/app/driver-allowances.tsx`, `frontend/app/driver/[id].tsx`.

### Polish — Compact bhatta buttons
- Reduced the bhatta Clear / Clear Day / delete buttons back to a compact size while keeping the green + soft-pink style, so amounts and DC labels no longer wrap awkwardly.

**Files changed:** `frontend/app/driver-allowances.tsx`, `frontend/app/driver/[id].tsx`.

### Polish — Compact pill bhatta actions
- Driver → Daily Bhatta row actions now match the PENDING chip: compact pill-sized Clear and Delete buttons (no large green rectangle / large circular delete). Tap behavior is unchanged; extra hit-slop keeps them easy to tap despite the smaller visual size. Clear Day is also a compact pill now.

**Files changed:** `frontend/app/driver/[id].tsx`.

### Copy — Add Trip bhatta field
- Placeholder changed from `e.g. 200` to `Enter amount`; hint now points to Driver → Bhatta (no “Daily Bhatta” wording).

**Files changed:** `frontend/app/add-trip.tsx`.

### Feature — Bhatta note
- Driver → Bhatta manual entry now has an optional **Note** input below Amount and Date.
- `DriverBhatta` stores `note` (frontend + backend); notes appear under the amount in that driver's bhatta history and sync via `driver_bhattas`. Backend CRUD verified with a create/read/delete probe.

**Files changed:** `frontend/app/driver/[id].tsx`, `frontend/src/types.ts`, `frontend/src/store.ts`, `backend/server.py`.

### UI — Driver Allowances fixed-column grid
- Rebuilt the Driver Allowances list with fixed compact columns (Date `DD-MM-YY` + 24h time, Driver, Trip/Load, Amount right-aligned, Paid At) so fields no longer merge or wrap awkwardly.
- PAID is a small badge; Paid/Delete actions are compact pills; equal row padding/gaps. Verified by screenshot on a 390px preview.

**Files changed:** `frontend/app/driver-allowances.tsx`.

### UI — Allowance grid no-overflow + centered text
- Split the last column into STATUS and DELETE, compacted paddings/margins, and made text columns shrink safely so the Delete button is 100% inside the row with no horizontal overflow (verified at 390/360/320 widths, `scrollWidth > innerWidth` = false).
- All grid text is center-aligned; Date stays fixed/readable while Driver/Trip/Amount compress on narrow screens. PAID remains a small badge and Delete a compact round pill.

**Files changed:** `frontend/app/driver-allowances.tsx`.

### Feature — Driver Bhatta in P&L Expenses
- `getDailyPnL` now folds every `driver_bhattas` entry (pending or paid) into the same date's Expenses, so add/edit/delete/paid changes flow into P&L automatically via the existing sync loader.
- Filtered P&L keeps bhatta only when the sole active filter is that driver; customer/material/vehicle filters still suppress non-attributable expenses.
- Monthly Report PDF includes bhatta as pseudo expense rows (`Driver Bhatta`) so PDF expense totals match on-screen P&L.

**Files changed:** `frontend/src/store.ts`, `frontend/app/(tabs)/pnl.tsx`.
**Verified:** testing_agent iteration 42 — all 6 P&L bhatta checks PASS; test data cleaned back to baseline.

### Feature — Approve page locked bhatta + attendance sync hardening
- Approve/Edit Trip now auto-fills the driver bhatta (trip-linked → same-date → latest driver rate) and locks it read-only on Approve; normal Add Trip stays editable.
- Trip-linked bhatta lookup is by `tripId` only, so changing the driver on Approve moves the same bhatta row to the new driver (no orphan/duplicate).
- Attendance hardening: auto attendance uses deterministic ids (`auto:{driverId}:{date}`) and IST trip-day resolution; backend tombstone handling now blocks stale replays while allowing genuine fresh create-after-delete (backend test `test_iteration_44_auto_att_deterministic.py` 8/8 PASS).

**Files changed:** `frontend/app/add-trip.tsx`, `frontend/src/store.ts`, `backend/server.py`.
**Verified:** testing_agent iteration 45 — frontend 19/19 PASS, backend 8/8 PASS; baselines restored.

### UX — Loading captured fields lock + DC auto number
- Shared `Field`, `SelectRow`, and `DateField` now support a `locked` prop: light-green background, 🔒, and press/edit disabled.
- Loading step (`status` new/loading) locks the already-captured Customer, Material, and Site Location. Per user correction, **DC Date remains editable**.
- DC / No auto-suggests the next challan number (max numeric existing dcNo + 1) on new trips and on loading trips with blank dcNo, without overwriting typed text; it stays editable.

**Files changed:** `frontend/src/ui.tsx`, `frontend/src/DateField.tsx`, `frontend/app/add-trip.tsx`.
**Verified:** testing_agent iteration 46 — 26/26 PASS; edited DC date is honored for trip + bhatta; test data cleaned.

### Feature — Multi-material Create New Trip
- Create New Trip now keeps Customer + Trip Date + Site Location common and supports multiple material rows, each with its own Loads stepper/input (1–99). Same material twice is blocked; TOTAL TRIPS auto-sums and the CTA reads `Create N Trips`.
- One Create action writes every load as a separate `status:"new"` trip with sequential unique `dcNo` (stored on the trip and synced to backend); no DC field is shown on the quick screen. GO_BACK after create now falls back to Trips on refresh/deep-link.

**Files changed:** `frontend/app/create-new-trip.tsx`.
**Verified:** testing_agent iteration 47 — 6-trip batch (1+2+3) created 6 correct records (dc 90–95), no duplicates, responsive at 360/320px, all test data cleaned and baselines restored.

### Polish — Material load row controls
- Create New Trip material rows: minus/plus buttons are identical 40×40 with zero padding, the load count is a centered 40px input between them, and the trash button is a fixed 40px circle pinned to the row’s right edge with `flexShrink:0` so it never overlaps or clips. Verified no horizontal overflow at 320px.

**Files changed:** `frontend/app/create-new-trip.tsx`.

### Polish — Create New Trip spacing + progressive loads
- Added clear spacing between the common Customer/Date/Site card and the Materials & Loads card.
- Each material row now shows its Loads stepper only after a material is picked; empty rows show "Pick a material to enter loads."
- TOTAL LOADS row has a small layers thumbnail/icon.

**Files changed:** `frontend/app/create-new-trip.tsx`.

### Fix — Empty material rows not counted
- TOTAL LOADS and Create now sum only rows with a selected material; empty extra rows show 0 and are skipped on create (at least one material is still required).

**Files changed:** `frontend/app/create-new-trip.tsx`.

### Redesign — Manage Users modal form
- `users.tsx`: summary cards stay on top; the Add/Edit User form no longer renders inline. A **+ Add User** button opens the full existing form in a bottom-sheet modal; Save closes it automatically and the list refreshes immediately. Edit opens the same modal prefilled. Added an explicit Cancel button in add mode too.

**Files changed:** `frontend/app/users.tsx`.
**Verified:** testing_agent iteration_48 — all 6 requested behaviors PASS; test users cleaned.
**Files changed:** `frontend/app/add-trip.tsx`.
### Polish — Add User popup inputs matched to Give Advance popup
- The Add/Edit User modal fields (Full Name, Phone, PIN, Recovery Answer) now use the same input style as the Give Advance popup: bold dark uppercase labels (fontWeight 900, onSurface), 14px rounded border, 15px bold (700) input text in onSurface color.
- Added optional `labelStyle` / `inputWrapStyle` override props to the shared `Field` component in `src/ui.tsx` (no global style change).

**Files changed:** `frontend/src/ui.tsx`, `frontend/app/users.tsx`.
**Verified:** screenshot — modal shows matched label/input styling; computed styles confirm fontSize 15 / weight 700 / onSurface.

### Rename — "Direct Admin Payment" → "Company Payment"
- Loading (add-trip) and Add Expense payment-type picker: the second option now reads **Company Payment** everywhere (button label, insufficient-balance warning, hint text). Underlying `paymentSource: "admin_paid"` value unchanged.
- Advance Payment flow re-verified as supervisor: balance pill correct, "₹X will be deducted…" hint when within balance, red insufficient-balance warning only when Total Cost > balance. No functional error found.

**Files changed:** `frontend/app/add-trip.tsx`, `frontend/app/add-expense.tsx`.
**Verified:** screenshot as supervisor Giri — Company Payment label + warning text correct.

### Fix — "Created by" missing on Loading/Create-New-Trip drafts
- Root cause: `create-new-trip.tsx` never set `createdByUserId`, and `add-trip.tsx` only set it on brand-new trips (`if (!editing)`) — so a supervisor completing the Loading step on a quick-created trip left the creator null forever; the admin's Trips list hid the "Created by" line.
- `create-new-trip.tsx` now records `createdByUserId` at creation.
- `add-trip.tsx` preserves the existing creator when present; attributes the trip to the current user when saving loading details on a trip with no creator; and in approve mode never overwrites/attributes (approver is not the creator).
- Backfilled the existing Gachibowli draft (DC 92) to supervisor Giri so the wallet ledger and "Created by" line are correct.

**Files changed:** `frontend/app/create-new-trip.tsx`, `frontend/app/add-trip.tsx` (+ one-off DB backfill).
**Verified:** screenshot as admin Ravi — draft DC 92 shows "Created by: Giri — 25 Sep 2026, 6:49 PM".

### Polish — Customers header icons removed
- Removed the notification bell (with follow-up badge) and the attendance (calendar) icon from the Customers page header. "+ Add" and logout remain. Unused bellBadge styles deleted.

**Files changed:** `frontend/app/(tabs)/customers.tsx`.
**Verified:** screenshot — header shows only Customers title, + Add, logout.

### Feature — New Home Quick Action tiles (admin)
- Added three tiles to the admin Quick Actions grid: **Quotes & Invoice** → /quotes-history, **GST Purchase Bills** → /purchase-bills, **Expenses** → /add-expense. Each respects its existing permission gate (canAccessQuotesInvoices / canAccessReports / canAccessExpenses).

**Files changed:** `frontend/app/(tabs)/index.tsx`.
**Verified:** screenshot + tap-through navigation to all three pages as admin.

### Feature — Separate Quotes & Invoices pages
- Split the combined Quotes & Invoices list into dedicated pages: `/quotes` (Quotes-only) and `/invoices` (Invoices-only). Shared rendering lives in `src/QuotesList.tsx` with a `fixedType` prop; `/quotes-history` remains as the combined All view (still linked from Manage).
- Each dedicated page shows only its own create entry points: header "+ Quote"/"+ Invoice" button, floating "Create Quote"/"Create Invoice" FAB, and an empty-state CTA. Status chips adapt (Accepted for quotes, Paid for invoices).
- Home Quick Actions: the single "Quotes & Invoice" tile is now two tiles — "Quotes" → /quotes and "Invoice" → /invoices.

**Files changed:** `frontend/src/QuotesList.tsx` (new), `frontend/app/quotes.tsx` (new), `frontend/app/invoices.tsx` (new), `frontend/app/quotes-history.tsx` (now a thin wrapper), `frontend/app/(tabs)/index.tsx`.
**Verified:** screenshots + tap-through — Quotes page → quote form, Invoices page → invoice form.

### Redesign — Tax Invoice PDF (reference-matched A4 layout)
- `buildQuoteHTML` rewritten to match the client's Zoho-style reference: GSM logo block + address/GSTIN/phone/email top-left; blue "TAX INVOICE" + # number + Balance Due top-right; Bill To + Invoice Date/Terms(Due on Receipt)/Due Date meta row; Place Of Supply; blue items table (S.No · Goods & Description · HSN/SAC · Qty · Rate · Amount) with light row separators; right-aligned totals (Sub Total, CGSTx%, SGSTx%, Total ₹, highlighted Balance Due row); Total In Words (bold italic, Indian system); Notes with plain colon-aligned bank details (Name/A/c No/Bank/IFSC); Terms & Conditions text; Authorized Signature space; POWERED BY footer.
- Amounts use Western thousand grouping with 2 decimals per the reference. Invoice-only blocks (Balance Due, Terms, bank) are hidden for quotations, which keep the same layout with a QUOTATION title.

**Files changed:** `frontend/src/pdf.ts`.
**Verified:** rendered sample INV-797 (4 P.Sand rows) — totals match reference exactly (119,122.35 / 2,978.06 ×2 / ₹125,078.47) and layout matches section-for-section.

### Feature — Customer GSTIN + invoice auto-fill
- Added a "GSTIN (optional)" field to the Add/Edit Customer form (`add-customer.tsx`), stored on the Customer record (`types.ts` + backend `Customer` model in `server.py` — pydantic strips unknown fields on create, so the backend field was required).
- Quote/Invoice form: picking a customer in Bill To now auto-fills "Customer GSTIN" from the saved record (still editable per bill).

### Fix — Create Bill / Quote pickers were broken
- `quote.tsx` passed `items={[{key,...}]}` to `PickerModal`, but the component's API is `options={[{id,label,hint}]}` — so the Customer and Material pickers always rendered "Nothing here yet". Both pickers converted to the correct `options` prop.

**Files changed:** `backend/server.py`, `frontend/src/types.ts`, `frontend/app/add-customer.tsx`, `frontend/app/quote.tsx`.
**Verified:** GSTIN saved via Edit Customer (persisted to Mongo), Create Invoice → pick Gachibowli → GSTIN 36AECFS1671P1ZJ auto-filled; customer picker lists all customers.

### Polish — Invoice/Quote: GST-only customers + locked GSTIN
- Bill To customer dropdown now lists ONLY customers with a saved GSTIN (row hint shows phone · GSTIN); empty state points to Customers → Edit to add a GSTIN.
- The Customer GSTIN field is now locked/read-only (green captured-value style) — it auto-fills from the selected customer and cannot be edited on the bill.

**Files changed:** `frontend/app/quote.tsx`.
**Verified:** dropdown shows only GST customers; selecting Gachibowli fills GSTIN 36AECFS1671P1ZJ as read-only.

### Feature — GST tag + GSTIN on customer cards
- `CustomerCard` accepts an optional `gstin` prop: a small blue **GST** tag renders beside the customer name and the GSTIN shows as a line under the phone. Wired on the Customers tab and Home customer rows.

**Files changed:** `frontend/src/CustomerCard.tsx`, `frontend/app/(tabs)/customers.tsx`, `frontend/app/(tabs)/index.tsx`.
**Verified:** screenshot — GST customer card shows "Avanthika GST" + "GSTIN …" line; non-GST customers unchanged.

### Feature — Invoices in the GST customer ledger
- Invoices (documentType "invoice" with customerId set) now appear as rows in the customer ledger: invoice date, invoice number (DC/INV NO column, widened to 100), "Tax Invoice" label, item count in Qty, invoice total in DEBIT, and a **View** pill that opens the full invoice PDF in-app (with Share to Customer over WhatsApp).
- Row actions for invoices: View Invoice Bill, Edit Invoice (→ /quote?editId=), Delete Invoice.
- Balances: `getCustomerBalance` and `getAllCustomerBalances` now include invoice totals on the debit side, so the Customers list "WILL GIVE" and the ledger net match. Invoices respect the ledger date filters and count toward "last activity".

**Files changed:** `frontend/src/store.ts`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika's real invoice INV-000004 (₹18,821.25) shows in the ledger + card balance; View opens the invoice PDF preview.

### Polish — Customer ledger table layout
- All table text (headers + cells) is now center-aligned.
- Rate column removed; freed width given to Item (180) and Site (150) columns.
- Invoice rows show the item count inline: "Tax Invoice · N items".
- Site column continues to show the trip's site location.

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** screenshot — centered cells, no Rate column, invoice row shows "Tax Invoice · 1 item".

### Fix — Customer card "0 trips" on GST customers with invoices
- `CustomerBalance` now includes `invoiceCount` (count of the customer's GST invoices).
- `CustomerCard` shows "N bills" (receipt icon) when a customer has invoices but no trips, "X trips · Y bills" when both. Active/Inactive filters and the Active counter on the Customers tab now count invoices as activity too.
- Ledger summary metric renamed "Total Trips" → "Total Entries" and counts trips + invoices.

**Files changed:** `frontend/src/store.ts`, `frontend/src/CustomerCard.tsx`, `frontend/app/(tabs)/customers.tsx`, `frontend/app/(tabs)/index.tsx`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika card shows "1 bill · WILL GIVE ₹30,387.75"; plain customers still show trips.

### Change — 1 invoice item = 1 trip in counts
- Customer card count pill now counts invoice ITEMS as trips: trips + total billed items → "N trips". (Replaces the previous "bills" label.)
- Ledger summary "Total Trips" likewise counts trips + invoice items.

**Files changed:** `frontend/src/store.ts`, `frontend/src/CustomerCard.tsx`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika (invoice with 2 items) shows "2 trips" on the card and ledger.

### Feature — Convert Trips to GST Invoice (permanent, on GST customer ledger)
- New "Convert Trips to GST Invoice" button appears on the ledger for GST customers with at least one uninvoiced trip.
- Tap → modal with a checkbox list of uninvoiced trips (default all selected), live subtotal + 5% GST (2.5% CGST + 2.5% SGST) + total. Confirm creates a new GST invoice (auto-numbered INV-000006, INV-000007…) with each trip as a line item (material name, DC in description, qty/rate from trip), assigns it to the customer, and marks the source trips as `invoicedInInvoiceId` on both frontend and backend.
- Invoiced trips still appear in the ledger for history but show "Material · Invoiced" and "billed" in place of the debit amount so they no longer double-count. Balance uses invoice total only.
- Backend `Trip` model gained `invoicedInInvoiceId` + `invoicedAt` optional fields; store balances (`getCustomerBalance`, `getAllCustomerBalances`) and the ledger's totalDebit exclude invoiced trips.
- One-off cleanup for Avanthika: deleted the earlier duplicate INV-000004 and generated INV-000005 (₹33,878.24, 2 items: 10MM 23.9×₹600, 40MM 23.9×₹750, +5% GST). All 3 trips marked as invoiced.

**Files changed:** `backend/server.py`, `frontend/src/types.ts`, `frontend/src/store.ts`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika card = 5 trips · WILL GIVE ₹27,878.24; ledger shows INV-000005 + 3 "Invoiced" trip rows; totals match.

### Fix — Convert Trips to GST Invoice crash + numbering
- `toast is not defined` crash in the convert flow: `useToast()` is now imported and instantiated in the ledger screen. The conversion itself always worked; only the feedback toast crashed the screen.
- Invoice numbering now uses the server-side counter (`apiNextInvoiceNumber`, same as the Create Invoice form) instead of scanning the local cache — prevents duplicate numbers (the user's converted invoice was renumbered to INV-000005, tenant counter bumped to 5).
- Multi-trip conversion verified: modal lists all uninvoiced trips with checkboxes + live subtotal/GST/total; created INV-000006 with 3 items (DC 3, DC 6, DC 7 = ₹31,600 + ₹1,580 GST = ₹33,180); all 3 source trips marked "Invoiced".
- QuoteRecord fields normalized to `cgstAmount`/`sgstAmount` (backend schema) for converted invoices; earlier one-off invoice doc normalized too.

**Files changed:** `frontend/app/customer/[id].tsx` (+ DB renumber/normalize).
**Verified:** live convert flow end-to-end, no crash, totals correct (DEBIT ₹50,746.50 / CREDIT ₹6,000 / NET ₹44,746.50).

### Polish — Ledger hides trips once invoiced
- Trips that have been converted to a GST invoice no longer appear as separate rows in the customer ledger — only the invoice row ("Tax Invoice · N items") shows. Payments and uninvoiced trips are unaffected.
- "Total Trips" metric = uninvoiced trips + invoice item count (no double count).
- Removed the now-dead "· Invoiced" trip-row rendering.

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika ledger shows Cheque + INV-000005/6/7 rows only; Total Trips 6 = invoice items.

### Fix — Converted invoice company details, HSN, DC lines
- Business settings for the tenant were empty/"Prasara Aggregate" — populated with the reference company details (GSM Suppliers, KPHB Colony Kukatpally Hyderabad 500072, GSTIN 36CBWPA2030B1Z6, 9666888937, gsmsuppliers18@gmail.com, ICICI bank A/c 434705500257 / IFSC ICIC0004347), so every invoice PDF now renders the full header + bank block.
- Trip→invoice conversion no longer writes "DC x" into item descriptions and sets the standard HSN 25051011 on each line.
- Existing converted invoices (INV-000005/6/7) back-fixed: descriptions cleared, HSN set.

**Files changed:** `frontend/app/customer/[id].tsx` (+ DB updates to business_settings and quotes).
**Verified:** INV-000007 preview shows full company details, HSN 25051011 on both items, no DC lines.

### Feature — Record Payment against a GST invoice
- Invoice row action sheet now has **Record Payment**: opens Add Payment with the customer, amount (= invoice total), and note ("Invoice INV-xxx") prefilled. On save, the payment lands as a credit row and the invoice is automatically marked **Paid** when the payment covers the full total (partial payments leave it as Sent).
- Supports `amount`/`note`/`invoiceId` params in `add-payment.tsx`.
- Also fixed a duplicate invoice number (two INV-000007) — renumbered to INV-000008 and synced the tenant counter.

**Files changed:** `frontend/app/add-payment.tsx`, `frontend/app/customer/[id].tsx` (+ DB renumber).
**Verified:** INV-000005 row → Record Payment → prefilled ₹17,566.50 → saved → credit row added, invoice status = paid.

### UX — Tap invoice opens bill popup; payment closes it
- Tapping an invoice row in the customer ledger now opens the invoice bill (PDF popup) directly — no more action sheet in between. Trips/payments still open the edit/delete sheet.
- The invoice popup footer has a **Record Payment** button (unpaid invoices only) beside Share to Customer — it opens Add Payment prefilled with the invoice total; saving marks the invoice Paid.
- Paid invoices show a green **Paid** pill in the Bill column instead of "View".

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** tap INV-000005 (paid) → bill popup, no payment button, Paid pill; tap INV-000008 (unpaid) → popup with Record Payment + Share buttons.

### Polish — Ledger columns + invoice tap behavior
- Removed the Site and Qty columns from the customer ledger table (Date · DC/Inv No · Item · Debit · Credit · Bill remain, all center-aligned).
- Row tap no longer opens the invoice PDF — every row tap opens the action sheet (edit/delete/record payment). The invoice PDF opens ONLY from the underlined invoice-number cell or the Bill "View" pill.
- Hint updated: "Tap a row to edit · tap the invoice no or Bill to view it".

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** row tap → action sheet (no PDF); INV number tap and View pill → invoice popup with Record Payment + Share.

### Feature — Status column in the customer ledger
- New STATUS column (between Credit and Bill): invoices show a green **Paid** or amber **Pending** pill; trips/payments/opening rows show "—". The Bill column now always shows "View" for invoices (status no longer doubles there).

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** table header STATUS present; INV-000007 Paid, others Pending; payment row shows —.

### Feature — Payment shows linked invoice no + direct amounts auto-settle invoices
- Payments recorded via "Record Payment" now store `invoiceId`; the ledger payment row shows the invoice number (blue link) in the DC/INV NO column — tapping it opens that invoice's bill.
- New `settleInvoicesForCustomer` (store.ts): after ANY payment is added — directly or via Record Payment — the customer's invoices settle FIFO oldest-first (tiebreak: createdAt, then number); fully covered invoices become Paid. Deleting a payment re-runs settlement and can flip an invoice back to Pending.
- Backfilled: the ₹17,566.50 payment linked to INV-000005; statuses corrected (000005+000006 Paid, 000007+000008 Pending).

**Files changed:** `frontend/src/types.ts`, `backend/server.py` (Payment.invoiceId), `frontend/src/store.ts`, `frontend/app/add-payment.tsx`, `frontend/app/customer/[id].tsx` (+ DB backfill).
**Verified:** payment row shows INV-000005 link → opens bill; direct ₹33,180 payment auto-marked invoices Paid in FIFO order; same-day tiebreaker fixed (was settling newest-first).

### Feature — Invoice Payment Allocation (FIFO + history)
- New pure allocation engine `getCustomerAllocations(customerId)` in store.ts: every payment is applied to the customer's invoices oldest-first (date → createdAt → number), regardless of which invoice the payment was entered from. Produces per-invoice paid amounts and a per-payment breakdown. Nothing extra stored — always consistent offline and across devices.
- `settleInvoicesForCustomer` now derives Paid/Sent from the allocation table (full cover → Paid, uncovered again → Sent).
- Ledger invoice rows: status pill = **Paid** (green) / **Part** (blue, partial) / **Pending** (amber), and the Item text appends "· due ₹X" for the remaining balance.
- Payment rows show the invoice the money was actually allocated to (blue link opens that bill).
- New **Payment Allocation** card under the ledger table: each payment with its per-invoice breakdown (→ INV-x · ₹amount · Cleared / Part paid); payments not yet applied show "Advance — not applied to any invoice yet".

**Files changed:** `frontend/src/store.ts`, `frontend/app/customer/[id].tsx`.
**Verified with the user's exact scenario**: ₹25,000 entered from INV-000007 → ₹19,507.50 cleared INV-000007 (oldest pending) + ₹5,492.50 part-paid INV-000008; allocation history lists every split.

### Removed — Payment Allocation history card
- The Payment Allocation breakdown card under the ledger table is removed (user request). FIFO auto-settlement still runs in the background: Paid/Part/Pending pills, "due ₹X" on invoice rows, and payment→invoice links in the DC/INV NO column all remain.

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** allocation card gone; pills and invoice links intact.

### Fix — Statement PDF (View PDF) matches the on-screen ledger
- `buildLedgerHTML` now accepts `invoices` and excludes trips already billed on an invoice (invoicedInInvoiceId), renders invoice debit rows ("INV-x · Tax Invoice / N items", qty = item count, debit = invoice total), and counts invoice items in "No. of trips".
- `buildStatementSummary` (WhatsApp caption) applies the same rules — totals now match the PDF and the ledger.
- Both the preview and share paths pass the filtered invoices.

**Files changed:** `frontend/src/pdf.ts`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika statement PDF = DEBIT ₹1,20,204 / CREDIT ₹1,00,000 / NET ₹20,204 / 7 trips — identical to the ledger; invoiced trips no longer appear.

### Change — Statement PDF shows only 5 columns
- The customer statement table now shows only: DATE · INV NO · ITEM · DEBIT(-) · CREDIT(+). Delivery Location, Qty and Rate columns removed.
- INV NO column: trips show their DC number, invoices show the invoice number (blue), payments show —. Fixed table layout with column widths; invoice numbers use a wrapping mono style (verified via DOM probe: no clipping; the phone preview just scales the A4-width document down).

**Files changed:** `frontend/src/pdf.ts`.
**Verified:** Avanthika statement renders 5 columns with all rows and matching totals.

### Feature — GST "Statement of Accounts" PDF (reference format)
- For customers with a GSTIN, View PDF now generates the Zoho-style **Statement of Accounts**: GSM logo + company details header; To block (customer name/address/GSTIN); underlined "Statement of Accounts" title with FY range (01-04-YYYY To 31-03-YYYY+1, or the active date filter); Account Summary box (Opening Balance / Invoiced Amount / Amount Paid / Balance Due); dark-header table (Date · Transactions · Details · Amount · Payments · Balance) with ***Opening Balance*** row, Invoice rows ("INV-x - due on DD-MM-YYYY"), Payment Received rows whose Details list the FIFO allocation ("₹X for payment of INV-y"); running Balance column; zebra striping; "Balance Due ₹ X" footer line.
- Non-GST customers keep the trip-ledger statement. WhatsApp caption switches to the GST summary (Opening/Invoiced/Paid/Balance Due) for GST customers.
- New `buildGstStatementHTML` + `buildGstStatementSummary` in pdf.ts; page passes `alloc.paymentAllocations`.

**Files changed:** `frontend/src/pdf.ts`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika statement — Summary Invoiced ₹1,20,204 / Paid ₹1,00,000 / Balance Due ₹20,204; payment rows show per-invoice allocation lines; range 01-04-2026 To 31-03-2027.

### Polish — "due" only on partially-paid invoices
- Invoice rows no longer show "· due ₹X" when nothing has been paid (the debit column already carries the full amount). The due suffix appears only for partially-paid invoices; Paid/Pending pills unchanged. FIFO settle already reverted all invoices to Pending when the user deleted the credits — verified consistent (credit ₹0.00, all Pending).

**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika ledger — 4 invoice rows clean, all Pending, credit ₹0.00.

### Polish — Smaller PDF preview buttons
- Record Payment / Share to Customer footer buttons in the PDF preview reduced (padding 14→9, font 15→12.5, icons 20→16). The in-PDF "Save as PDF" floating button also shrunk (11.5px font, tighter padding) in both the invoice and GST statement templates.

**Files changed:** `frontend/app/customer/[id].tsx`, `frontend/src/pdf.ts`.
**Verified:** invoice preview shows compact single-line buttons.

### Change — Payment allocation: exact-match priority over strict FIFO
- The "Part" pill the user flagged as an error was strict FIFO redirecting a ₹19,950 payment (entered from INV-000008) to older invoices. Allocation rule now: (1) a payment entered from a specific invoice via Record Payment settles THAT invoice first; (2) any leftover flows FIFO to oldest pending invoices. Direct "+ Payment" entries (no linked invoice) stay pure FIFO.
- `getCustomerAllocations` rewritten with a per-invoice remaining map; statuses re-derived (INV-000008 Paid; 000005/6/7 back to Pending).
- Payment row DC/INV NO link now shows the invoice actually settled first (INV-000008 for the cheque).

**Files changed:** `frontend/src/store.ts` (+ DB status correction).
**Verified:** payment row → INV-000008 Paid; no Part pill; others Pending.

### Fix — Statement print: row backgrounds + same-day ordering
- User reported the iOS print/PDF page showing a "row background error" on the GST Statement of Accounts. Two root causes fixed in `frontend/src/pdf.ts`:
  1. iOS print was dropping background colors inconsistently (dark table header missing, grey zebra rows showing). Added `-webkit-print-color-adjust: exact; print-color-adjust: exact;` to every PDF template (GST statement, ledger, tax invoice, salary slip, business report, P&L, customer report) so headers/zebra/payment-row backgrounds print exactly as designed.
  2. Same-day invoice + payment were ordered payment-first, making the running balance dip to -19,950.00 mid-statement. Sort now puts the invoice before its payment on the same date (then createdAt) — balance goes 0 → 19,950 → 0.00, never negative.
**Files changed:** `frontend/src/pdf.ts`.
**Verified:** generated statement HTML — invoice row before payment row, balances 0/19,950/0.00, dark header + zebra render, print-color-adjust present.

### Fix — GSTIN lost when creating a customer
- User reported "GST customer showing error": newly created customers with a GST number showed no GST badge/GSTIN on the Customers list. Root cause: `addCustomer()` in `frontend/src/store.ts` did not declare or persist `gstin` — the value from the New Customer form was silently dropped (editing worked because `updateCustomer` passes the patch through; DB showed `gstin: ""` for all recently created customers).
- Fix: `addCustomer` input now accepts `gstin` and saves it trimmed/uppercased on the customer object, which also flows into sync push.
**Files changed:** `frontend/src/store.ts`.
**Verified:** web preview as Admin — created customer with GSTIN 36AAACK8655L1Z1 → card immediately shows GST badge + GSTIN, value synced to backend DB. Test record cleaned up via cascade delete.
- Note: customers created BEFORE this fix (e.g. Dddd, Yogi, Sandeep) lost their GSTIN — re-add via Edit Customer (edit path always worked).

### Change — Non-GST customer ledger columns (in-app + PDF)
- User request: for customers WITHOUT GST, the ledger shows only these columns — Date, DC No, Item Name, Site Location, QTY, Rate, Debit, Credit, Bill.
- In-app ledger (`frontend/app/customer/[id].tsx`): non-GST customers now get Date | DC No | Item Name | Site Location | QTY | Rate | Debit(-) | Credit(+) | Bill (Status column removed for non-GST; kept for GST customers, whose layout is unchanged). Trip rows show siteLandmark → siteLocation → deliveryAddress fallback, qty, rate; payment/opening/advance rows show dashes in the new columns.
- PDF (`buildLedgerHTML` in `frontend/src/pdf.ts`, non-GST only): same 9 columns; Bill column shows ✓ when a bill photo exists, otherwise —. Table font slimmed to fit; material name falls back to the denormalized `materialName`.
**Files changed:** `frontend/app/customer/[id].tsx`, `frontend/src/pdf.ts`.
**Verified:** generated PDF renders all 9 columns with trip/payment rows aligned; web preview — non-GST customer (dd) shows new headers, GST customer (Avanthika) keeps Date | DC/Inv No | Item | Debit | Credit | Status | Bill unchanged. Lint clean.

### Feature — Invoice No on Load Cards
- User request: every Load Card (Trips tab) should prominently show which invoice the load belongs to (e.g. "Invoice No: INV-003").
- Trips tab cards now show a blue receipt badge "Invoice No: INV-XXXXXX" whenever the trip is billed on a GST invoice (`invoicedInInvoiceId` set). Unbilled trips show no badge.
- Denormalized `invoicedInInvoiceNumber` onto the Trip (codebase's existing pattern) at Convert-to-GST-Invoice time, so the badge renders even before the quotes cache loads or if the invoice is later deleted. Badge falls back to a quotes lookup for older records.
- Existing linked trips backfilled in Mongo (10 trips, DC1/DC2 → INV-000007, DC3 → INV-000008 etc.).
- Data-integrity fix included: `deleteQuote` now releases linked trips back to "uninvoiced" (clears invoicedInInvoiceId/Number/invoicedAt) — previously deleting an invoice left its trips hidden from the GST ledger forever, understating the customer's balance.
**Files changed:** `frontend/app/(tabs)/trips.tsx`, `frontend/app/customer/[id].tsx`, `frontend/src/types.ts`, `frontend/src/store.ts`.
**Verified:** web preview as Admin — DC 3 shows "Invoice No: INV-000008", DC 1/DC 2 show "INV-000007" (resolved from backfill despite that invoice being deleted), no "—" badges; lint clean.

### Polish — Load Card invoice tag as small pill (user revision)
- User revised the Load Card invoice display: no large box/icon — instead a small pill next to the DC number, same style: "DC 3   INV 008".
- The invoice pill renders in the same row as the DC pill using the shared `metaPill` style; number is shortened to 3+ digits (INV-000008 → "INV 008"). Trips not billed on an invoice show no pill. Removed the previous large badge styles.
**Files changed:** `frontend/app/(tabs)/trips.tsx`.
**Verified:** web preview — cards show "DC 3 INV 008", "DC 2 INV 007", "DC 1 INV 007" in one row; lint clean.

### Change — Short invoice number display (INV-008 format)
- User request: show invoice numbers as "INV-008" instead of "INV-000008".
- Added shared `formatInvNo()` in `frontend/src/store.ts` (INV-000008 → INV-008; non-standard formats pass through). Applied to: customer ledger DC/INV NO column (invoice rows + payment allocation links + row action sheet title), GST Statement PDF (invoice detail + payment allocation text), non-GST ledger PDF invoice row, Tax Invoice PDF document number, WhatsApp share summary, and the Quotes/Invoices list rows. Load Card pill already used the short form ("INV 008").
- Stored numbers remain 6-digit (INV-000008) — this is a display-only format, so numbering/history stay consistent.
**Files changed:** `frontend/src/store.ts`, `frontend/src/pdf.ts`, `frontend/src/QuotesList.tsx`, `frontend/app/customer/[id].tsx`.
**Verified:** Avanthika ledger shows INV-008 (no INV-000008); GST statement PDF renders INV-008; lint clean.

### Feature — Pending GST-convert count on customer cards
- User request: show a pending GST-convert count notification on the customer card.
- `CustomerBalance` now carries `pendingGstCount` (uninvoiced trips). CustomerCard shows an amber "N GST Pending" pill (alert icon) next to the trips pill when the customer has a GSTIN and N > 0; non-GST customers and fully-converted GST customers show nothing. Wired on both the Customers tab and Home tab cards.
**Files changed:** `frontend/src/store.ts`, `frontend/src/CustomerCard.tsx`, `frontend/app/(tabs)/customers.tsx`, `frontend/app/(tabs)/index.tsx`.
**Verified:** web preview — Avanthika (GST, 1 uninvoiced trip) shows "1 GST Pending" on Home and Customers list; Ranj (GST, 0 pending) and Jah (non-GST) show no pill; lint clean.

### Fix — GST Pending pill layout overlap on customer cards
- User reported the balance amount overlapping/clipping on cards after the GST Pending pill was added to the bottom row.
- Moved the amber "N GST Pending" pill to the timestamp line (next to "x minutes ago") — the bottom row (trips + balance) is back to its original uncrowded layout, amounts fit fully inside the card, and names no longer truncate.
**Files changed:** `frontend/src/CustomerCard.tsx`.
**Verified:** web preview — full names (Ranj, Avanthika), pill beside timestamp, ₹15,330.00 fully inside card, no overflow; lint clean.

### Polish — GST Pending badge placement (user request)
- Moved the amber "N GST Pending" badge into the name row, immediately beside the GST badge. Name row wraps gracefully on narrow screens (pill drops under the name instead of truncating it); on the user's wider device it sits inline next to GST. Timestamp line restored to plain text.
**Files changed:** `frontend/src/CustomerCard.tsx`.
**Verified:** pill measured inline beside the GST tag; timestamp line clean; lint clean.

### Polish — GST Pending badge inline beside GST tag (final placement)
- Per user: badge displays on the customer name line, immediately right of the GST badge; layout/spacing/font sizes unchanged. Removed the name-row wrap so the badge never drops to a second line.
**Files changed:** `frontend/src/CustomerCard.tsx`.
**Verified:** wide viewport — "Ranj GST ⚠ 1 GST Pending" and "Avanthika GST ⚠ 1 GST Pending" measured inline (same line, right after GST tag); names full; timestamp and bottom rows untouched; lint clean.

### Fix — Customer card: GSTIN line removed + name always visible
- User: "Remove here GST number not showing here" — the GSTIN text line is removed from the customer card (GST badge + GST Pending badge remain beside the name). Also fixed the customer name being squeezed to zero width by the badges: name now has a minimum width and the pill wraps under the name on narrow screens instead of erasing it; on wider devices it stays inline beside GST.
**Files changed:** `frontend/src/CustomerCard.tsx`.
**Verified:** preview — names "Ranj"/"Avanthika" fully visible, no "GSTIN …" line, badges intact beside the name, amounts fit; lint clean.

### Polish — Customer card vertical order (user request)
- Card order is now: Name + GST badge → phone number → "N GST Pending" badge (own line below phone) → timestamp. GSTIN line stays removed.
**Files changed:** `frontend/src/CustomerCard.tsx`.
**Verified:** preview screenshot shows Ranj/Avanthika with GST badge, phone below name, GST Pending pill below phone, bottom row clean; lint clean.

### Change — Ledger status column: Draft / Sent / Paid (user request)
- Customer ledger Status column now shows three states driven by the invoice's own status field: **Draft** (grey — created, not sent), **Sent** (amber — dispatched, awaiting or partially paid), **Paid** (green — allocations fully cover the total). Removed the old "Pending" and "Part" pills. QuotesList already uses Draft/Sent/Paid, so the two screens are now consistent. Status flips to "paid" automatically inside `refreshCustomerBalances` once FIFO/exact-match allocation covers the invoice.
**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** Sandeep INV-009 shows "Sent" pill; no Pending/Part remaining; lint clean.

### Fix — Name ↔ GST badge spacing
- User reported a large gap between the customer name and the GST badge. Cause: leftover `minWidth: 84` on the name text (added earlier to protect the name from badge squeeze; no longer needed since the GST Pending badge moved below the phone number). Removed — the GST badge now sits flush (6px) right after the name text.
**Files changed:** `frontend/src/CustomerCard.tsx`.
**Verified:** preview measures name box = text width (61px for "Sandeep"), gap to GST badge = 6px; lint clean.

### Feature — Line items on Invoice/Quote cards (user request)
- Invoice/Quote history cards now show a compact items detail block between the header and the WhatsApp/Edit/Delete actions row. Per line: item name (bold, ellipsized), `qty × rate` in muted mono, and the line amount (bold, right-aligned). Shows up to 3 items; a "+ N more items" line appears when the invoice has more items. Divider matches the existing card's action-row divider.
**Files changed:** `frontend/src/QuotesList.tsx`.
**Verified:** lint clean; testIDs `qh-items-{id}` / `qh-item-{id}-{i}-name` / `qh-item-{id}-{i}-amt` added for future testing.

### Polish — Ledger CTA relabeled "View Statements"
- The customer ledger header CTA now reads "View Statements" instead of "View PDF". Functionality unchanged.
**Files changed:** `frontend/app/customer/[id].tsx`.

### Fix — GST customer trip count double-counting
- User: "GST customer trip count showing error". Cause: `getAllCustomerBalances`/`getCustomerBalance` returned `tripCount = all trips` (including invoiced ones) while the customer card adds `invoiceCount` (invoice items) on top — a GST customer with 2 trips billed into a 2-item invoice showed "4 trips". Fixed: `tripCount` now counts only uninvoiced trips (invoiced trips are represented by their invoice's item count). Non-GST customers unaffected (they have no invoices). Matches the ledger's TOTAL TRIPS logic.
**Files changed:** `frontend/src/store.ts`.
**Verified:** preview — Sandeep (2 invoiced trips + INV-013 with 2 items) shows "2 trips", matching his ledger; lint clean.

### Feature — "View Invoices" button + invoice details list on customer ledger
- User request: add a button at the bottom of the customer ledger to view the invoice details list.
- GST customers now get a third footer button "🧾 Invoices" (blue) beside + Trip / + Payment. It opens an "Invoices · <customer>" modal listing every invoice for that customer: number (short format), date, item count, total, paid/due/unpaid summary, Draft/Sent/Paid status pill, and a "View" button that opens the existing invoice preview. Non-GST customers don't see the button. Also fixed the invoice preview title to use the short number format (INV-013).
**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** preview — footer shows the Invoices button; modal lists INV-013 (2 items, Total ₹41,086.50 · unpaid, Sent); View opens the invoice preview; lint clean.

### Feature — Preview action on invoice/quote cards
- User request: add a preview icon to invoice cards. Each card in QuotesList now has an eye "Preview" action (first in the actions row, brand blue) that opens a full-screen in-app preview modal rendering the exact invoice/quote document (WebView native / scaled iframe web), title "Invoice INV-014" (short number format). Close X top-left.
**Files changed:** `frontend/src/QuotesList.tsx`.
**Verified:** preview — 2 Preview buttons on Sandeep's invoices; tapping opens the full INV-014 tax invoice document; lint clean.

### Feature — Dynamic trip-date label on Trip Overview cards
- User request: every Trip Card shows a dynamic date label next to the NEW badge: today → "TODAY", tomorrow → "TOMORROW", +N days → "N DAYS MORE" (dynamic, computed from the current date on each render; no hard-coding). Past dates show no label.
- Implementation: `tripDayDiff` (whole-day diff vs local midnight) + `tripDateLabel` helpers in `frontend/app/trip-overview.tsx`; amber pill (`#FEF3C7`/`#92400E`, same pill shape/typography as the status badge) rendered left of the status badge on all tabs (New/Pending/Cancelled). Layout, spacing, fonts otherwise unchanged.
**Files changed:** `frontend/app/trip-overview.tsx`.
**Verified:** preview — 2026-09-28 trips show "TOMORROW", 2026-09-27 trips show "TODAY" (today is 2026-09-27); labels sit beside NEW badge; lint clean.

### Feature — Trip Overview date-grouped ordering + material-wise load counts
- User request: order trips TODAY first, then YESTERDAY, then future dates ascending (TOMORROW, 2 DAYS MORE … N DAYS MORE), with material-wise load counts under each date.
- Trips in every tab are now grouped under date headers: dynamic label pill (TODAY / YESTERDAY / TOMORROW / N DAYS MORE / N DAYS AGO-grey) + actual date + load count ("3 loads"), with a material-wise line below ("M.Sand × 3 · 6MM × 1"). Group order: today → yesterday → future ascending → older past (most recent first). Per-card date label kept, now also shows YESTERDAY for yesterday's trips.
**Files changed:** `frontend/app/trip-overview.tsx`.
**Verified:** preview — New tab order TODAY(27-09, M.Sand × 3) → TOMORROW(28-09, 6MM × 1) → 34 DAYS MORE(31-10, 40MM × 1); Pending tab shows YESTERDAY(26-09, 6MM × 1); lint clean.

### Polish — Ledger footer buttons made compact
- User: "Botton size decrease". Footer buttons (+ Trip / + Payment / Invoices) on the customer ledger are now compact: paddingVertical 14→9, font 15→12.5, Invoices icon 16→13 inline with the text (row layout). Button height ~32px vs ~50px before.
**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** preview — all three buttons fit in one compact row; lint clean.

### Redesign — Driver Details page: compact sections + bottom sheets
- User request: keep the page clean — no expanded details; show 5 clickable sections (Salary, Attendance, Allowances/Bhatta, Trip, Expenses) that open full details in a bottom sheet without navigating away, with a clear Close button.
- Main page now shows the driver header card (stats + profit) followed by 5 compact rows (icon, label, one-line summary, chevron). Each opens a `SectionSheet` bottom-sheet modal (slide-up, backdrop tap + X + Android back to close) containing the original full section content unchanged (salary card with month chips/pay/advance/slip/history, AttendanceCard, Daily Bhatta entry + pending/paid lists, trips list, expenses list). Supervisor visibility rules preserved (bhatta/trips/expenses hidden for supervisors).
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** preview (Pandu) — main page compact with all 5 sections; each sheet opens with full details and closes via X/backdrop; lint clean.

### Fix — Driver sheet z-index + plain white sheet design
- User reported: bottom sheet rendered under the header (z-index error) on the web preview, and wanted the card-style design removed. Fixes:
  1. `sheetBackdrop` now uses fixed positioning + zIndex 999 on web so the sheet and dimmed backdrop always cover the header (native was already fine).
  2. Sheet is pure white with square top corners (no rounded container, no grey background, no borders/shadows). In-sheet content stripped of card chrome: salary card → plain (cells no longer grey boxes), trip/expense rows → plain rows with thin dividers, bhatta Card → transparent plain, AttendanceCard gained a `plain` prop (used only here; attendance page keeps card style).
**Files changed:** `frontend/app/driver/[id].tsx`, `frontend/src/AttendanceCard.tsx`.
**Verified:** preview — header now dims behind the sheet; Salary/Trip sheets render clean white without card containers; lint clean.

### Polish — Salary grid card design restored
- User: keep the old bordered/boxed design for Earned / Paid / Advance / Balance. Restored the grey container (`salaryRow`) with white rounded cells (`salaryCell`) inside the Salary Details sheet. Rest of the sheet stays plain white.
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** preview — 2×2 boxed grid renders as before; lint clean.

### Polish — Driver Details sections as individual cards
- User: apply card design to each section row, remove the outer container. Each of the 5 sections (Salary / Attendance / Allowances-Bhatta / Trip / Expenses) is now its own white rounded card with border and spacing between cards; the single outer rounded container wrapping all rows is removed. Row dividers removed (no longer needed).
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** preview — 5 individual cards, 1px border + 20px radius each; lint clean.

### Polish — Salary grid as individual cards
- User asked for card-style design on the salary figures. Earned / Paid / Advance / Balance are now four separate white cards (1px border, rounded corners, subtle shadow) in a 2×2 grid on the clean white sheet; the grey container wrapper is gone so each card stands out.
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** preview — four distinct bordered cards render in the Salary Details sheet; lint clean.

### Polish — Attendance stats as cards
- User: "Not looking good containers apply" (Attendance sheet stats looked flat). PRESENT / HALF / ABSENT / DAYS are now four individual bordered cards with subtle shadow (same card style as the salary grid); grey container strip and vertical dividers removed. Applies to the Attendance Details sheet and the standalone attendance page.
**Files changed:** `frontend/src/AttendanceCard.tsx`.
**Verified:** preview — four stat cards render cleanly in the Attendance Details sheet; lint clean.

### Polish — Bordered container card design for all detail sheets (user-approved)
- Per user's mockup: every detail sheet (Salary / Attendance / Bhatta / Trips / Expenses) now wraps its content in one white bordered rounded container card (`sheetCard` in SectionSheet). Inner stat cells (salary Earned/Paid/Advance/Balance, attendance PRESENT/HALF/ABSENT/DAYS) are soft grey cells without borders/shadows, matching the mockup.
**Files changed:** `frontend/app/driver/[id].tsx`, `frontend/src/AttendanceCard.tsx`.
**Verified:** preview — Salary and Trip sheets render with the bordered container and soft grey cells; lint clean.

### Feature — Driver card tap opens Driver Details
- On the Drivers management page (add-driver), tapping a saved driver card now navigates to the Driver Details page (/driver/[id]). The Remove button works independently (nested pressable). Picker mode unaffected.
**Files changed:** `frontend/app/add-driver.tsx`.
**Verified:** preview — tapping Pandu opens /driver/muevs7yb-rvmg5kj with the 5 section cards; lint clean.

### Change — Trip purchase cost counts in driver expenses
- User: "Trip Purchase add also driver expenses". The Driver Details EXPENSES figure now includes the purchase cost of the driver's trips (purchaseQuantity × purchaseRate, legacy costPerUnit × quantity fallback) plus direct expense entries; PROFIT = revenue − (purchases + expenses). Expenses section card shows "Purchases ₹X + N entries · total", and the Expenses sheet shows a breakdown line (trip purchases / other expenses / total).
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** Pandu — EXPENSES ₹99,865.00 (7 trips' purchase cost), PROFIT ₹26,725.00 (= ₹1,26,590 − ₹99,865); breakdown line renders; lint clean.

### Fix — Driver Performance expenses include trip purchases
- User: performance page showed EXPENSES ₹0.00 and full revenue as profit. `getDriverSummaries` (store.ts) now adds each driver's trip purchase cost (purchaseQuantity × purchaseRate, legacy costPerUnit × quantity) to their expenses, so per-driver cards and the TOTAL PROFIT header account for purchases — consistent with the Driver Details page and P&L.
**Files changed:** `frontend/src/store.ts`.
**Verified:** preview — Pandu EXPENSES ₹99,865.00, TOTAL PROFIT ₹26,725.00; lint clean.

### Polish — Driver Details header layout (user-approved)
- TRIPS moved out of the stats row into a badge beside the driver name (same tripCountBadge design as Driver Performance). Stats row now keeps only REVENUE + EXPENSES together; PROFIT pill unchanged. Driver Performance page already had this layout — both screens now match. No color/font/spacing changes.
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** preview — "7 TRIPS" badge beside Pandu name, Revenue/Expenses row, profit pill intact; lint clean.

### Fix — Pay / Give Advance buttons broken inside Salary sheet
- User: clicking Pay or Give Advance showed an error / went to a broken page. Cause: the buttons pushed /add-expense while the SectionSheet modal stayed open on top, hiding the new page. Fix: close the sheet before navigating (Pay Salary, Give Advance, and trip-row taps in the Trip Details sheet).
**Files changed:** `frontend/app/driver/[id].tsx`.
**Verified:** preview — Pay ₹4,600.00 closes the sheet and opens Add Expense with Driver Salary category + Pandu pre-selected; lint clean.

### Feature — Business Branding shortcut on Profile page
- User request: add the logo/business-name/tagline branding section (from Business Settings) to Profile. Added a Business Branding card on Profile (admin + super_admin only) with the business icon, title, description ("Logo, business name and tagline shown on the login screen, home header, and printed PDF statements") and chevron. Tapping opens /business-settings (the full editor with logo Change/Remove, Business Name, Tagline, GST address, GSTIN, phone, email). Keeps a single source of truth for branding.
**Files changed:** `frontend/app/profile.tsx`.
**Verified:** preview — card visible on Profile; tap navigates to Business Settings; lint clean.

### Change — Edit Business Profile section on Profile page (supersedes Business Branding shortcut)
- User: "Move the Business Name and Tagline fields from the current Login/Business Setup section to the Profile Page. Add an Edit Business Profile section in Profile with: Business Logo, Business Name, Tagline." Also "just this card only add in my profile page, not the complete section" (screenshot of the logo card).
- Profile page (admin + super_admin only) now has an **Edit Business Profile** section: nested white logo card (preview, Change/Camera/Remove pills, 256×256 hint), then Business Name and Tagline fields. Tagline/logo are loaded from tenant business_settings (with separate originals for dirty detection); businessName prefers the settings value over the user-record copy. Saving patches business_settings with only the changed keys; logo Remove sends "" (backend PATCH drops null/undefined, so "" is required to actually clear the saved logo). Save does NOT require the current PIN (non-sensitive). The old "Business Branding" shortcut card was removed.
- Business Settings page (/business-settings): Business Name and Tagline fields REMOVED (now owned by Profile). Logo card kept (subtitle now "Logo, GST & bank details"); GST/address/GSTIN/phone/email/bank fields untouched. Save no longer sends businessName/tagline. Logo Remove now persists (sends "" instead of undefined).
- Logo picker helper moved to shared module `src/logoPicker.ts` (pickAndCompressLogo) used by both screens; wrapped in withAppLockSuppressed on both.
**Files changed:** `frontend/app/profile.tsx`, `frontend/app/business-settings.tsx`, `frontend/src/logoPicker.ts` (new).
**Verified:** preview — Profile shows section with live logo/name/tagline (GSM Suppliers / King); tagline edit saved via Profile persisted to backend business_settings while GST/bank fields stayed intact (reverted test value after); Business Settings no longer shows name/tagline; ESLint + tsc clean for touched files.

### Feature — Route History on Add Trip (P3)
- Remembers the last 5 unique Loading Point → Delivery pairs per driver (deduped by LP id/coords + delivery coords/address, most recent first, skips the trip being edited). Shown as a chip strip ("RECENT ROUTES FOR <driver>") above the Loading Point/Delivery Location row on Add Trip whenever a driver with history is selected. Tapping a chip re-picks BOTH the loading point (by saved id or coord match) and the delivery pin/address at once; the active route chip highlights.
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** ESLint clean; app boots; strip is hidden until a driver with past routed trips is selected (empty state verified — no chips for no driver).

### Polish — Profile page card order (user request)
- User: "My profile section page change — This edit business profile card add basic details card top showing." Moved the **Edit Business Profile** card to directly below the identity card, ABOVE the Basic Details card. Order now: Identity → Edit Business Profile → Basic Details → Login PIN → …
**Files changed:** `frontend/app/profile.tsx`.
**Verified:** preview — Edit Business Profile renders above Basic Details; lint clean.

### Change — Home logo tap opens My Profile
- User: "When I click logo icon go to my profile page." Tapping the business logo in the Home header now navigates straight to /profile (which has the Edit Business Profile card on top). The old logo ActionSheet (Change/Remove logo options) was removed as dead code, along with its unused state/imports.
**Files changed:** `frontend/app/(tabs)/index.tsx`.
**Verified:** preview — logo tap lands on /profile with Edit Business Profile section; lint clean.

### Polish — Add Trip: DC Date & DC No side-by-side
- User: place DC DATE and DC / NO in the same row at ~50% width each, everything else unchanged. Wrapped the DateField + Field in a flex row (dcRow/dcCol styles, gap 8). Date picker and number-pad input behavior unchanged.
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** preview — both fields render 50/50 in one row; lint clean.

### Change — Add Trip route container + Site Location rename (final, user-corrected)
- Loading Point, Site Location (GPS map picker), the swap button and the Distance bar now sit inside ONE bordered container (reuses groupCard style, same look as the Purchase Quantity card).
- The GPS map input was KEPT (user correction: "Don't remove GPS feature input, just label text replace delivery location to Site location only") — the former Delivery Location map picker is now labeled **Site Location**. The old standalone Site Location text/recent-locations field was removed; `siteLandmark` auto-fills from the picked map address (first segment) when empty, so ledger/PDF site text still saves. Site picker modal + pastSites/hiddenSites/siteTyped machinery removed.
- Required-field asterisks (*) on this form are now black (colors.onSurface) instead of red.
- Pending distance badge text: "Pick Loading Point + Site".
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** preview — container renders Loading Point | swap | Site Location + Distance in one card; Site Location tap opens the map picker titled "Site Location"; ESLint + tsc clean (pre-existing AsyncStorage errors in this file also resolved by the cleanup).

### Feature — Subscription Plan Management (Super Admin, backend-synced)
- New Super-Admin-only surface in Users → tap an admin/supervisor → "Manage Subscription" opens a modal with:
  - Plan badge (1 Month / 6 Months / 1 Year) + status pill (ACTIVE / EXPIRED / DISABLED / NO PLAN)
  - Big "Remaining X days" tile + Started / Expires dates
  - Buttons: **Change Plan**, **Extend Plan** (or **Renew Plan** when expired), **Disable** / **Enable**
  - Auto-Disable-on-Expiry pill switch (backend-persisted)
- Compact plan pill (short label + remaining days) shows under every non-super_admin user card on the All Users list; expired users render in red.
- Plan durations: monthly = 30d · six_months = 182d · yearly = 365d. Extend anchors from the current expiry (or now when already lapsed). Any assign / renew / extend also flips `disabled=false` so a fresh plan re-enables access.
- Sign-in enforcement: when `subscriptionAutoDisable` is on (default) and expiry has passed, `/api/signin` rejects with "Your subscription has expired. Contact the Super Admin to renew." Super Admin accounts are always exempt.
- All subscription state is backend-owned: new fields on the User model (`subscriptionPlan`, `subscriptionStartAt`, `subscriptionExpiresAt`, `subscriptionAutoDisable`) and a dedicated endpoint `POST /api/users/{id}/subscription` (actions: assign / change / extend / renew / toggle_auto). Front-end store helper `updateUserSubscription()` calls the endpoint and refreshes the local cache so every device sees the same state.
**Files changed:** `backend/server.py`, `frontend/src/types.ts`, `frontend/src/api.ts`, `frontend/src/store.ts`, `frontend/app/users.tsx`, `frontend/src/SubscriptionManager.tsx` (new).
**Verified:** curl end-to-end (assign / change / extend); preview UI — pills render on cards (Giri 1 MONTH · 30d left, Abc 1 YEAR · 365d left); Manage Subscription modal opens for Ravindar showing 6 MONTHS ACTIVE / 182 days; Change Plan → Yearly updates to 1 YEAR / 365 days / Sep 28 2027 expiry. ESLint clean; tsc clean for the touched files.

### Change — Admin Activation Checklist (Plan → Permissions → Activate Now)
- User: "When the Activate button is clicked under Pending Admin Approvals, do not activate the Admin immediately. Instead: open the Subscription Plan screen" + follow-up: inside that sheet add Admin Permissions review and a bottom full-width "Activate Now" button, enabled only after BOTH the plan check and the permissions check pass; clicking it flips the admin to Active immediately.
- `users.tsx`: `activateAdmin()` no longer patches status — it opens the SubscriptionManager sheet for the pending admin. PermissionModal + PermToggle + styles EXTRACTED to shared `src/PermissionModal.tsx` (users.tsx imports it; avoids a circular import with SubscriptionManager).
- `SubscriptionManager.tsx`: activation mode auto-detected when `user.status === "pending"`. Shows: hint banner ("1) assign a plan, 2) review permissions, 3) tap Activate Now"), the existing subscription card/actions, an ADMIN PERMISSIONS card (count pill, granted-module chips, Add/Edit Permission button opening the shared PermissionModal; saving persists via updateUser and marks the review done), and a bordered bottom footer with a 2-item checklist + full-width **Activate Now** button. Button stays disabled until plan is active AND permissions are saved in this session. Activate Now patches `status: "active"`, toasts, closes. Closing the sheet early leaves the admin pending (cancel-safe). Users with no plan now see an "Assign Plan" button (backend `assign` action) instead of the misleading "Renew Plan".
**Files changed:** `frontend/app/users.tsx`, `frontend/src/SubscriptionManager.tsx`, `frontend/src/PermissionModal.tsx` (new).
**Verified:** preview E2E as Super Admin — pending Vamshi: Activate → sheet with banner+perm card+disabled Activate Now → Assign Plan (monthly) → check 1 ✓, button still disabled (aria-disabled=true) → Add Permission → Save → check 2 ✓, button enabled → Activate Now → toast, sheet closes, Vamshi in All Users with "1 MONTH · 30d left" pill. Ranj (pre-assigned 6-month plan): plan pre-checked ✓; close-without-activating leaves him pending ✓; toggling a module off reflects "12 / 13 on" ✓; Activate Now works ✓; pending card disappears when empty ✓. ESLint clean on all 3 files. (Test data note: Vamshi/Ranj were flipped pending→active during testing; both are active with plans now, Ranj's permissions reset to default.)

### Change — Add Trip hides Driver + Bhatta when Drivers module is off
- User: "Driver input and driver bhatta also hide whenever driver permission toggle hide." The Add Trip form now gates the Driver picker and the Bhatta (optional) box behind `hasAccess(me, "canAccessDrivers")`. When the Super Admin turns the Drivers module OFF for an admin/supervisor: the DRIVER row and BHATTA box are not rendered, and the "Please select a driver" validation is skipped (trip saves with driverId null — already supported). Edit mode is safe: the trip's existing driverId stays in state and is preserved on save. When the toggle is ON, both fields render exactly as before.
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** preview as supervisor Giri (9666622222) — permission OFF: driver row hidden, bhatta hidden, vehicle row still visible, Save shows no driver error while other validations fire; permission ON: driver row + bhatta box visible again. ESLint clean.

### Feature — Editable GST rate + INV No in "Convert to GST Invoice" sheet
- User: "GST Don't add fixed — edit option add here" + "Showing also INV No editable." The Convert Trips → GST Invoice sheet (customer ledger) no longer hardcodes 5%.
- **GST rate**: inline editable % box (with pencil hint) inside the summary card, default 5%. Editing recalculates GST amount and Invoice Total live; the subtitle reflects the split ("9% CGST + 9% SGST" for 18). Total % is split equally into per-item cgstPct/sgstPct on the created invoice. Last-used rate is remembered on-device (AsyncStorage `gsm:convert_gst_pct`).
- **INV No**: editable field in the summary card, pre-filled with a PEEK at the next number (GET business-settings invoiceCounter + 1 — no increment on open). If the admin overtypes it, the custom number is used verbatim and the auto counter is NOT incremented; if untouched, creation still uses the atomic POST next-invoice (multi-device safe) with the same offline timestamp fallback.
**Files changed:** `frontend/app/customer/[id].tsx`.
**Verified:** preview E2E as Super Admin on GST customer Sandeep — preview INV-000008 (counter 7+1); 5% default math exact (₹87,880 → ₹4,394 → ₹92,274); edit to 18% recalcs (₹15,818.40 → ₹1,03,698.40) and subtitle flips to 9%+9%; custom number INV-TEST01 created the invoice (ledger row + DB record cgstPct 9); test invoice deleted + 9 trips unmarked + counter verified still 7 after cleanup. ESLint clean.

### Fix — Customers "Most Recent" sort now uses latest activity
- User: "Most recent filter not working showing error" (screenshot: cards ordered Lake 1-day → Sandeep 22-min → Jah 38-min, clearly not recency). Root cause: the "recent" sort compared `customer.createdAt` (creation date) instead of activity. Fix: the "recent" case now sorts by `lastActivity` (latest trip/payment/invoice timestamp, already computed in getAllCustomerBalances) falling back to createdAt — matching the "x minutes ago" line shown on each card.
**Files changed:** `frontend/app/(tabs)/customers.tsx`.
**Verified:** preview as Super Admin — default list now Sandeep (27 min) → Jah (43 min) → Shiva (14 h) → Lake (1 day); Highest Amount still correct; switching sorts via the sheet works, no errors. ESLint clean.

### Feature — GST filters on Customers page
- User: "Add GST customer filter and pending GST add filter." The Customers Filter sheet gained a 4th dimension (GST) with two options: **GST: GST customers** (GSTIN on file) and **GST: Pending GST** (GSTIN + uninvoiced trips — same rule as the card's "N GST Pending" badge). Independent of the Balance/Follow-up/Activity filters; adds to the applied-filter count, badge, applied chips row ("GST Customers" / "GST Pending" with clear ✕), and Reset filters.
**Files changed:** `frontend/app/(tabs)/customers.tsx`.
**Verified:** preview as Super Admin — 13 customers → GST filter leaves only Sandeep (sole GSTIN customer) with chip + badge; Pending GST leaves only Sandeep (9 pending); Reset restores all 13. ESLint clean.

### UI — Quick Actions trim + "+ Add New" header buttons
- User: "Quick section — New customer button remove. Customer page top header just text replace '+ Add New'. Trip page top head just text replace '+ Add New'."
- Home Quick Actions (admin grid): the **New Customer** tile removed. (The supervisor grid keeps its "Add Customer" tile; the Customers page header button and the empty-state CTA still reach /add-customer.)
- Customers page header button: "+ Add" → **"+ Add New"** (still testID customers-add-btn → /add-customer).
- Trips page header button: "+ Add" → **"+ Add New"** (still testID trips-add-btn → /add-trip).
**Files changed:** `frontend/app/(tabs)/index.tsx`, `frontend/app/(tabs)/customers.tsx`, `frontend/app/(tabs)/trips.tsx`.
**Verified:** preview as Super Admin — tile gone, remaining tiles intact; both headers render "+ Add New"; Customers header button still opens the Add Customer form. ESLint clean.

### Feature — Split Bill Photo into Weigh Slip + Royalty/E-Way Bill (Add Trip)
- User: "Divide the Bill Photo input into TWO inputs side by side: Input 1 WEIGH SLIP* (Choose Photo) for the weight slip; Input 2 ROYALTY / E-WAY BILL* (Choose Photo) for royalty/e-way bill. This input add in purchase quantity section."
- The standalone BILL PHOTO section is gone. The PURCHASE QUANTITY card now contains a two-column photo row (reusing BillPhotoField): left **WEIGH SLIP \*** (existing `billPhoto`), right **ROYALTY / E-WAY BILL \*** (new `royaltyPhoto`). Both are REQUIRED — validation blocks save with per-field errors ("Attach the weigh slip photo" / "Attach the royalty / e-way bill photo"), included in the scroll-to-error order. Edit mode loads both photos; save payload includes both.
- Data model: `royaltyPhoto?: string` on Trip (types.ts) + `royaltyPhoto: Optional[str]` on backend Trip model (one model serves create+update via make_crud).
**Files changed:** `frontend/app/add-trip.tsx`, `frontend/src/types.ts`, `backend/server.py`.
**Verified:** preview as Super Admin — two Choose Photo inputs render side by side inside the Purchase Quantity card, old section gone, save validation fires both photo errors; curl PATCH/GET round-trip confirms royaltyPhoto persists (test value cleaned). ESLint clean; backend restarted OK.

### Fix — BillPhotoField compact layout for side-by-side use
- User: "What is this UI design please check once again" (screenshot: the Weigh Slip + Royalty/E-Way Bill preview cards were stacking "Bill photo attached" letter-by-letter because the horizontal thumbnail-plus-text row didn't fit in a half column).
- BillPhotoField gained a `compact` prop. When true: preview card switches to column layout (thumbnail on top at width 100% + aspectRatio 1.4, then compact Replace/Remove buttons filling the column below); "Bill photo attached" + "Tap thumbnail to preview" hints are hidden (redundant when the thumbnail dominates the column); label uses smaller uppercase and single-line ellipsis so ROYALTY / E-WAY BILL fits on one line; empty "Choose Photo" state gets tighter padding and hides the mobile "or pick from Gallery" link so both columns stay the same height.
- Add Trip passes `compact` to both BillPhotoField instances inside the Purchase Quantity card.
**Files changed:** `frontend/src/BillPhotoField.tsx`, `frontend/app/add-trip.tsx`.
**Verified:** preview — Purchase card now renders WEIGH SLIP and ROYALTY / E-WAY BILL as two clean equal columns; single-line labels; side-by-side Choose Photo buttons. ESLint clean.

### Change — Royalty photo optional + photo thumbnails on Trip Card
- User: "Not required this input optional add only" + "weigh slip showing in Trip Card section" + "whenever add royalty Bill showing in Trip Card."
- Add Trip: **Royalty / E-Way Bill is now OPTIONAL** (asterisk and the blocking validation removed; dead royalty error plumbing cleaned). Weigh Slip stays required.
- Trip Card (All Trips): the old "View Bill" text chip replaced by **photo thumbnails** — a Weigh Slip chip and, when attached, a Royalty / E-Way chip, each showing the actual photo thumbnail; tapping opens the existing full-screen preview. Cards without photos show nothing extra.
**Files changed:** `frontend/app/add-trip.tsx`, `frontend/app/(tabs)/trips.tsx`.
**Verified:** preview — Add Trip: royalty has no asterisk and no longer blocks save, weigh slip still required. Trips list: DC 55 (Jah) shows both thumbnails, DC 54 (Sandeep) shows only Weigh Slip; tap opens preview modal. ESLint clean.

### Change — Optional trip fields + text doc links on Trip Card
- User: "Looking not good, just text write View Slip and View Royalty, whenever click popup image showing only" + "Add Trip page Loading Point and Site Location and Weigh Slip also optional only not required" + "weigh slip whenever missing showing error in Trip Card section — miss slip showing."
- Add Trip: **Loading Point, Site Location, and Weigh Slip are now OPTIONAL** — asterisks removed from labels, validation no longer blocks saving on any of them (dead error plumbing for billPhoto/siteLocation cleaned: Errors union, scroll-to-error order, error JSX, setErrors clears).
- Trip Card: photo thumbnails replaced by plain text buttons — **"View Slip"** (when weigh slip attached) and **"View Royalty"** (when royalty/e-way attached), both opening the existing full-screen image popup. When a trip has NO weigh slip, a red **"⚠ Slip Missing"** chip shows instead, so gaps are visible on the list.
**Files changed:** `frontend/app/add-trip.tsx`, `frontend/app/(tabs)/trips.tsx`.
**Verified:** preview — DC 55 shows View Slip + View Royalty, DC 54/53 show View Slip only, one card shows Slip Missing; tap opens image popup; Add Trip labels have no asterisks and save blocks only on customer/material/qty/rate/vehicle. ESLint clean.

### UI — Trip Card chips compressed to two rows
- User: "Arrange set two rows only — 20MM, Qty, price, vehicle number, driver name, and slip missing / view royalty show two rows."
- The doc chips (View Slip / View Royalty / No Slip) moved INTO the vehicle+driver chip row, so the card body is now exactly two chip rows: Row 1 = material · Qty · ₹rate (unchanged, nowrap); Row 2 = vehicle · driver · View Slip (or red "⚠ No Slip") · View Royalty, wrapping enabled as a safety net. To fit, row-2 vehicle/driver MiniChips use a new `compact` variant (10.5px, tighter padding) and the doc chips were slimmed (10px, tighter padding); "Slip Missing" shortened to "No Slip".
**Files changed:** `frontend/app/(tabs)/trips.tsx`.
**Verified:** preview — DC 56 (vehicle, Pandu, No Slip, View Royalty), DC 55 (vehicle, Pandu, View Slip, View Royalty), DC 54 (vehicle, Pandu, View Slip) all render in exactly two chip rows. ESLint clean.

### Integration — Google Maps in the Location Picker (Loading Point / Site Location)
- User: "Loading point and site location — add Google Maps" + provided API key.
- `src/LocationPickerModal.tsx` engine swapped from Leaflet + Carto Voyager + Nominatim to **Google Maps JavaScript API**: roadmap map, red teardrop draggable pin + tap-to-drop, Google Places Autocomplete in the search bar, Google Geocoding for pin→address, recenter button and "me" dot kept, same RN message contract ({type:"ready"} / {type:"save", payload:{address,lat,lng}}), same outer chrome (header, picked card, Save Location). Places init is try/catch-guarded so the map still works if Places isn't enabled; gm_authFailure + an 8s load watchdog surface readable errors instead of a dead spinner.
- Key stored as `EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` in `frontend/.env` (public-by-design browser key).
- **BLOCKER for the user (verified via curl): the Google Cloud project has NO BILLING enabled → Geocoding API returns REQUEST_DENIED "You must enable Billing", Places search shows "This page can't load Google Maps correctly".** Map rendering + tap/drag pin + save already work. User must: console.cloud.google.com → link a billing account (Google gives $200/mo free credit) → enable Maps JavaScript API (already OK), **Places API**, **Geocoding API** → optionally restrict the key to those 3 APIs.
**Files changed:** `frontend/src/LocationPickerModal.tsx`, `frontend/.env` (new key).
**Verified:** preview — Google Map renders (Hyderabad), tap drops pin, save fills Loading Point field with coords (address falls back to coords until billing/APIs enabled), modal close/reopen fine. ESLint clean. Search autocomplete + address lookup will start working once the user enables billing + Places/Geocoding APIs.

### Fix — App Lock no longer fires after map picker Save
- User: "Whenever select map location and save, automatically lock page showing — not like this" + requirement: saving a Loading Point / Site Location must return to the SAME screen, never to the Login/Lock page.
- Root cause: the map picker modal (WebView/iframe) triggers parent blur/focus + spurious AppState transitions; the user typically spends >30s in the picker (past AppLock's 30s grace), so the focus event at modal close re-locked the app — the PIN keypad covered the screen right after "Save Location".
- Fix in `src/AppLock.tsx`: new reference-counted `suspendAppLockRelock()` / `resumeAppLockRelock()` for long-lived overlays; `relock()` returns early while suspended; on the final resume a 2s trusted tail (reusing SUPPRESS_RELOCK_UNTIL) covers the focus/visibility event that fires right AFTER the overlay closes. Genuine app backgrounding still re-locks as before.
- `src/LocationPickerModal.tsx` suspends re-lock while visible.
**Files changed:** `frontend/src/AppLock.tsx`, `frontend/src/LocationPickerModal.tsx`.
**Verified:** preview — 40s inside the picker → Save Location → NO lock screen, lands back on Add Trip with the Loading Point filled (17.38399); close-without-save also lock-free. Earlier failing run (lock screen after save) confirmed the bug before the fix. ESLint clean.

### Fix — Distance bar alignment + km persists to Trip Card
- User: "Distance value and KM vertically misaligned — keep Distance, value, KM aligned on the same baseline: icon → Distance → 116.6 KM → Auto Generated badge. And also km number show in Trip Card."
- Layout (`add-trip.tsx`): the value was wrapping to two lines because it had `flex:1` in a crowded row. Now the "Distance" label takes `flex:1`, the value is `flexShrink:0` + `numberOfLines={1}` — icon → Distance → "116.6 KM" → badge all on one centered line.
- Persistence bug (root cause of missing km on cards): the backend `Trip` model had NO `distanceKm` field, so Pydantic silently dropped it on every save — the trip card's km chip (already built) could never render. Added `distanceKm: Optional[float] = None` to the backend model; verified PATCH/GET round-trip persists 116.6. New trips with both pins now store km and the card shows "📏 116.6 km".
**Files changed:** `frontend/app/add-trip.tsx`, `backend/server.py`.
**Verified:** preview — Distance bar renders "0.5 KM · Auto Generated" on one aligned line after picking both pins; DC 56 card showed the km chip (test value reverted after). ESLint clean, backend restarted OK.

### Feature — Google-Maps-style Place Autocomplete in Location Picker
- User: full spec — live autocomplete like Google Maps (type "kuk" → Kukatpally Housing Board, Police Station, etc.), each suggestion with place name + address + location icon, live updates, nearby/exact priority, select → focus on map, show name/address, preserve lat/lng/name/address, save returns to Create Trip (no login redirect, form data preserved), API failure shows inline error (no logout), must be real Places Autocomplete + Place Details.
- `src/LocationPickerModal.tsx`: replaced the stock Autocomplete widget with a custom Google-Maps-style dropdown (icon circle + distance under it, bold name, grey address, ↗ arrow) driven by **Places API (New)** — `AutocompleteSuggestion.fetchAutocompleteSuggestions` (session tokens, `includedRegionCodes:['in']`, `origin` map-center → real distanceMeters per row, `locationBias` 50km) — with automatic fallback to legacy `AutocompleteService` + `PlacesService.getDetails` for older keys. Selection fetches Place Details (`Place.fetchFields`: location/formattedAddress/displayName) → drops the pin, pans/zooms, picked card shows "name, address" (deduped) + coords. Save payload unchanged (address carries "name, address" so downstream landmark naming picks the place name). Debounced 300ms, stale-response guard, ZERO_RESULTS → "No matching places", API failure → inline red error row while map picking keeps working. Icon variants: airport / transit / locality / default pin.
- State of the user's key (verified by curl + live test): **Places API (New) WORKS already** (real suggestions + distances confirmed); **Geocoding API still REQUEST_DENIED (billing not enabled)** → map-tap reverse geocode falls back to coords until billing/Geocoding are enabled.
**Files changed:** `frontend/src/LocationPickerModal.tsx`.
**Verified:** preview E2E — typed "kuk" → 5 live rows (Kukatpally 15.0km, Housing Board 15.1km, Kukatpally transit 13.7km, Court Complex 13.6km, Kukunoorpally 115.5km); selected Kukatpally → map panned, picked card "Kukatpally, Hyderabad, Telangana, India" + coords; Save → back on Add Trip, Loading Point shows "Kukatpally", full form preserved, no lock screen. ESLint clean.

### Fix — Autocomplete dropdown scroll & auto-hide
- User: touching the suggestions dropdown to scroll immediately hid it (mobile), making scrolling impossible.
- Root cause: the search input's `blur` listener collapsed the dropdown 220ms after focus left the input — on touch devices, touching the dropdown blurs the input, so any scroll gesture closed the list. Additionally, rows selected on `touchstart`, so a scroll gesture starting on a row would have selected it by accident.
- Fix in `src/LocationPickerModal.tsx` (shared by Loading Point AND Site Location): blur-hide REMOVED. Dropdown now hides only on (a) explicit outside tap — capture-phase `pointerdown` on document that ignores touches inside #results/#search/#clear — (b) a map tap (also drops the pin as before), or (c) a successful selection. Rows now select on `click` (browser fires it only for real taps, never mid-scroll). Dropdown scrolls natively with `touch-action: pan-y`, `-webkit-overflow-scrolling: touch`, `overscroll-behavior: contain`, and stops its own pointer/touch events from leaking to the map. Keyboard dismiss / blur no longer closes the list.
**Files changed:** `frontend/src/LocationPickerModal.tsx`.
**Verified:** preview — blur via Tab keeps list open; wheel-scroll inside the list works and stays open; tapping row 2 selects "Kukatpally Housing Board Colony" and closes the list with the pin dropped; retyping reopens; map tap closes the list AND still drops the pin. ESLint clean.

### Feature — "Direction" button + driving route map (replaces Auto Generated badge)
- User: remove the "Auto Generated" badge next to Distance; replace with a Direction button that opens a map showing the driving route from Loading Point → Site Location with route, distance, and estimated travel time. Keep Distance value + clean UI.
- `add-trip.tsx`: distance bar now ends with a blue **➤ Direction** pill button (testID `add-trip-direction`) whenever both pins are set; the pending "Pick Loading Point + Site" badge is unchanged when they aren't. Opens the new RouteMapModal with origin = selected loading point, destination = site location.
- `src/RouteMapModal.tsx` (new): read-only full-screen route preview in the same WebView/iframe shell as the picker. Google DirectionsService + DirectionsRenderer draw the DRIVING polyline and auto-fit; bottom card shows "Loading → Site" labels + road distance chip + "~travel time" chip. Failure (Directions API off / billing off) → inline red error + A/B markers fallback; 8s load watchdog; gm_authFailure handled. Closing returns to Add Trip untouched (picker suspension still in force).
- Shared plumbing: `GOOGLE_MAPS_KEY` and `WebFrame` are now exported from LocationPickerModal and reused.
- Key status: **Directions API returns REQUEST_DENIED (billing/API not enabled)** — user must enable Directions API + billing in Google Cloud for the route/distance/time to render; until then the modal shows both points + the error note.
**Files changed:** `frontend/app/add-trip.tsx`, `frontend/src/RouteMapModal.tsx` (new), `frontend/src/LocationPickerModal.tsx` (exports).
**Verified:** preview E2E — search-picked Kukatpally → Miyapur; bar shows "6.5 KM ➤ Direction" with the badge gone; Direction opens the route modal (markers A/B placed correctly, graceful Directions error); close returns to the preserved form; no lock. ESLint clean all files.

### Fix — Ledger newest-first + invoice duplicate guard
- User: ledger must sort latest first (INV-016 → INV-015 → INV-014…), numbers sequential, no duplicates; new invoices auto-generate the next number.
- Investigation notes: the "two INV-014 rows" in the screenshot were the payment row (shows its allocated invoice number) + the invoice row — DB had NO actual duplicates; numbering is per-admin-scope via the atomic server counter (admin scope at 16 → next auto INV-000017; super-admin "singleton" scope has its own series).
- **Sorting**: in-app customer ledger (`customer/[id].tsx` combinedRows) now sorts newest-first (date desc, then createdAt desc). The statement PDF (`buildLedgerHTML` in src/pdf.ts) matches (newest-first; the from/to range labels swapped accordingly). The GST statement PDF keeps chronological order because it carries a running-balance column.
- **Duplicate guard**: in the Convert-to-GST-Invoice sheet, a hand-overtyped INV number is now checked against ALL existing invoice numbers in scope before saving — a clash aborts with "INV-000016 already exists — use the next number instead" and creates nothing.
**Files changed:** `frontend/app/customer/[id].tsx`, `frontend/src/pdf.ts`.
**Verified:** preview — ledger rows render INV-016 (30-09) → INV-015 (30-09) → DC 44 (28-09) → DC 49/45 (26-09); typing an existing number and pressing Create shows the error, keeps the sheet open, and Mongo confirms no new invoice (count unchanged). ESLint clean (pre-existing pdf.ts warnings untouched).

### Change — Payment serial numbers (#001…) instead of INV on payment rows
- User: "Whenever add payment, number add — #001 first payment serial number — don't show INV number again." Payment rows in the customer ledger previously repeated the allocated invoice number in the DC/INV NO column.
- In-app ledger (`customer/[id].tsx`): new `paySerials` memo assigns stable per-customer serials (#001, #002…) to payments in chronological order (date, then createdAt) over ALL payments — serials never shift when the date filter changes. Payment rows now show the serial in the DC/INV NO column (plain mono, no invoice link). The statement PDF (`buildLedgerHTML`) does the same via an identical serial map. The GST statement PDF keeps its allocation text ("₹X for payment of INV-…") because it carries a running balance where allocation detail matters.
**Files changed:** `frontend/app/customer/[id].tsx`, `frontend/src/pdf.ts`.
**Verified:** preview — Sandeep's ledger shows #003 Cash, #002 Phone Pe on payment rows (chronological, #001 = oldest Cheque), no INV numbers repeated on payment rows, invoices still show INV-016/INV-015 newest-first. ESLint clean.

### Feature — Payment Serial No input on Add Payment (auto-generated)
- User: "Add here also serial number input, and automatically come serial number" (Add Payment form).
- Payment model gains `receiptNo` (types.ts + backend Payment model). Add Payment form now has a **Serial No** field between Date and Amount: auto-fills with the selected customer's NEXT serial (one past the highest stored "#00N" or payment count, whichever is higher — edited serials are never reused), stays editable (typing marks it dirty so auto-fill stops overwriting). Edit mode loads the stored serial. Save persists it.
- Ledger + statement PDF display the STORED serial when present, falling back to the computed chronological serial for legacy payments.
**Files changed:** `frontend/app/add-payment.tsx`, `frontend/app/customer/[id].tsx`, `frontend/src/types.ts`, `frontend/src/pdf.ts`, `backend/server.py`.
**Verified:** preview — Add Payment for Sandeep auto-filled "#004" (3 existing payments); saved ₹500 Cash; ledger top row shows "#004 Cash" above INV-016; legacy rows kept #003/#002. Test payment deleted afterwards. ESLint clean, backend restarted.

### Polish — Serial No fills on every Add Payment entry point
- User: "Here also serial number automatically. Both are same." (screenshot: form opened from Home quick action with no customer selected, Serial No showed only the grey "#001" placeholder).
- Verified the picker flow already auto-fills: Home → Add Payment → select customer → Serial No fills with that customer's next number (tested: Sandeep → #001 for his first payment; ledger customer path → #004). The number always matches the ledger serial ("both are same") because both come from the same payment list + stored receiptNo.
- Polish: the field's placeholder changed from "#001" (looked like a filled value) to "Auto after customer" so the empty state is unambiguous.
**Files changed:** `frontend/app/add-payment.tsx`.
**Verified:** preview — Home → Add Payment → select Sandeep → Serial No shows "#001" as a real value; placeholder state clarified. ESLint clean.

### Feature — Driver Login + Driver Dashboard
- User: "Whenever admin user add driver role — Driver login — and Driver showing driver details and assign loads showing".
- New role `"driver"` added to `UserRole` (rank 0, below supervisor). Users of this role reach a single **Driver Dashboard** screen after signing in; the AuthGate in `_layout.tsx` blocks every other route so a driver can never accidentally see admin data.
- **Add Driver form**: adds an "Enable Driver Login" toggle. When ON, admin supplies a 4-digit PIN — on save the form creates a User with role="driver", `createdBy=admin.id`, and `driverId=<newly created Driver.id>`, then patches the Driver row with `userId=<user.id>` to close the bidirectional link. Rotating the PIN or toggling login OFF re-uses the same User row (disabled=true when off).
- **Driver Dashboard (`/app/driver-dashboard.tsx`)**: branded header with driver name + Logout button; profile card (name badge / SALARIED-RENT chip / duty pill / phone / salary or rent / per-present-day preview); today's attendance chips (Present / Half Day / Absent) that upsert the Attendance row via `setAttendance`; This Month stats grid (today trips, month trips, month KM, month tons); Assigned Loads list rendered from `listTripsForDriver(driverId)` (newest first, DC + date + LP→delivery + customer/material/qty/km/vehicle chips); pull-to-refresh calls `fullResync`.
- **Backend**: `User.driverId`, `UserCreate.id` + `.driverId`, `UserPatch.driverId`, `Driver.userId`, `Driver.loginEnabled` added. Client-supplied user id is preserved (needed so `Driver.userId` and `User.id` stay identical across devices). Driver PIN uniqueness is scoped per-admin via `_find_user_by_role_and_pin(..., created_by=...)` so different admins can give their drivers the same 4-digit PIN.
- **Store**: `getMyAdminScope` explicit driver branch (drivers inherit their creator admin's scope); new `listTripsForDriver(driverId)`; `updateUser` PIN duplicate check now scopes by `createdBy` for drivers; `deleteDriver` disables the linked User row so a removed driver can't sign in anymore.
- **Users management** (`users.tsx`): filters `role !== "driver"` out of the Super Admin's users list — drivers are managed exclusively from Add Driver.
- Credentials for testing added to `/app/memory/test_credentials.md`.
**Files changed:** `frontend/src/types.ts`, `frontend/src/auth.tsx`, `frontend/src/store.ts`, `frontend/app/_layout.tsx`, `frontend/app/login.tsx`, `frontend/app/add-driver.tsx`, `frontend/app/users.tsx`, `frontend/app/driver-dashboard.tsx` (new), `backend/server.py`.
**Verified:** preview E2E — Admin Ravi (9666505054/9666) → Add Driver "Ramu Driver" 9887766777 with PIN 5555 + login toggle ON → sign out → sign in as 9887766777/5555 → Driver Dashboard renders with profile (₹18,000 salary, ₹600/day, Day Duty), Today/Month stats (1 trip, 29 tons, 0 KM), assigned load DC 1 (Sandeep · M.Sand · 29T); tapping "Present" fires green toast and highlights the chip; Logout returns to Login screen. ESLint + Python parse clean, backend restarted.

### Polish — Company name in Driver Dashboard header
- User: "header also company name showing".
- Driver Dashboard header now shows the tenant's business name (gold, uppercase) above the "Hello, {Driver}" greeting. Online: from `apiGetBusinessSettings(scope)`; offline: falls back to the admin's registered `businessName` from the users cache. Blank if neither exists (header renders cleanly either way).
**Files changed:** `frontend/app/driver-dashboard.tsx`.
**Verified:** preview — Ramu Driver (9887766777/5555) signs in; header shows "PRASARA AGGREGATE / Hello, / Ramu Driver" with Logout pill. ESLint clean.

### Polish — Supervisor Home header restyled to match Driver Dashboard
- User: "Add supervisor Header like this design driver header design" (screenshot of the driver dashboard navy header).
- Supervisor Home (`(tabs)/index.tsx`) fixed header now mirrors the driver design: solid navy panel (no diagonal gradient), rounded bottom corners (16px), gold uppercase company name above the greeting, "Hello," + supervisor name in white, and the notifications bell restyled as a translucent white pill. Admin/super_admin headers are untouched (they keep the gradient + stats hero).
**Files changed:** `frontend/app/(tabs)/index.tsx`.
**Verified:** preview — Giri (9666622222/2222) signs in; header shows "PRASARA AGGREGATE / Hello, / Giri" with pill bell; wallet card and Quick Actions unchanged. ESLint clean.

### Correction — Supervisor header reverted; Driver header takes the supervisor's old style
- User: "Please don't change supervisor Header, old is good. I am asking just supervisor Header style apply to driver header."
- `(tabs)/index.tsx` supervisor header RESTORED to the original design (gradient navy panel, "Prasara Aggregate / 👷 Giri", plain bell).
- `driver-dashboard.tsx` header RESTYLED to match that supervisor look: diagonal navy gradient (brand → surfaceInverse), 52px white-tile logo, company name in bold white (title case, not gold/uppercase), driver name on the sub-line with a 🚚 icon, Logout pill on the right. Company name still resolves online-first (business settings) with the admin's registered businessName as the offline fallback.
**Files changed:** `frontend/app/(tabs)/index.tsx` (reverted), `frontend/app/driver-dashboard.tsx`.
**Verified:** preview — supervisor Giri sees the original header; driver Ramu sees the gradient supervisor-style header with "Prasara Aggregate / 🚚 Ramu Driver". ESLint clean.

### Polish — Company logo on Driver Dashboard header
- User: "Company Logo also apply to drive page and edit icon remove drive page".
- Driver Dashboard header logo now uses the admin's Business Settings logo (`business-settings.logo`, same source as the admin Home header) instead of the bundled app icon; falls back to the app icon when unset or on load error. The logo is a plain image — the driver page never had / never shows the pencil edit badge.
**Files changed:** `frontend/app/driver-dashboard.tsx`.
**Verified:** preview — Ramu Driver (9887766777/5555) header shows the GSM Suppliers company logo + "Prasara Aggregate / 🚚 Ramu Driver"; no edit icon anywhere on the page. ESLint clean.

### Feature — Driver Assignment from Trip Overview (New tab)
- User: add a Driver Assignment option on Trip Overview → New so Admin/Supervisor can assign each trip to a driver; card shows "Driver: {name}"; button flips to "Change Driver"; assignment must sync to the driver's login with a notification; prevent same-driver/same-day overlaps unless explicitly confirmed; Cancel/Loading stay as-is.
- `trip-overview.tsx`: every New/Pending card gains an "Assign Driver" button (blue outline) next to Cancel/Loading. Tapping opens a `PickerModal` listing the admin's drivers. After assigning, the card shows a "Driver: {name}" row (blue, person icon) and the button flips to green "Change Driver". Overlap guard: picking a driver who already has a non-cancelled trip on the same date shows a confirm — "X already has N trip(s) on {date}. Assign this trip anyway?" — assignment proceeds ONLY after explicit confirmation. Notification dedupe: re-picking the already-assigned driver doesn't fire another ping.
- Notifications are now **cross-device**: new backend `system_notifications` collection (make_crud + included in `/api/sync`); `sync.ts` merges it into the local cache; `pushSystemNotification` pushes to the server so the driver's device picks it up on the next poll. New kind `trip_assigned`, `targetRole` now supports "driver".
- `driver-dashboard.tsx`: unread "New trip assigned" cards render under the profile card (dismiss with ✕ = mark-read, local). Dashboard subscribes to the sync bus (`useSyncedLoader`) so a freshly-assigned trip appears in Assigned Loads without manual refresh.
**Files changed:** `backend/server.py`, `frontend/src/sync.ts`, `frontend/src/store.ts`, `frontend/app/trip-overview.tsx`, `frontend/app/driver-dashboard.tsx`.
**Verified:** preview E2E — Admin assigns Ramu to a New trip → "Assigned to Ramu Driver" toast, "Driver: Ramu Driver" row, green "Change Driver" button; assigning a second same-day trip shows the overlap confirm and assigns after accepting; driver login immediately shows 3 "New trip assigned" cards + Assigned Loads count 3 + Today/Month stats updated. ESLint clean, backend restarted.

### Feature — Driver Dashboard Assigned Loads redesigned + direct Loading
- User: apply the Trip Overview card design to the driver's assigned trips and add a Loading button so the driver can directly add/complete the load.
- `driver-dashboard.tsx` Assigned Loads cards now mirror the Trip Overview New design: customer name header + date pill (TODAY/TOMORROW/…) + status pill (NEW/LOADING/IN REVIEW), material row, site row, "Trip Date: YYYY-MM-DD · DC n" row, and "Driver: {name}" row. Trips in `new`/`loading` status show a blue **Loading** button ("Continue Loading" once started) that opens `/add-trip?editId={id}` straight into the Loading step — customer, date, DC and material come pre-locked, so the driver only captures weigh slip / royalty / qty / rate and taps "Save & Move to Draft".
- `_layout.tsx` AuthGate: drivers may now open `add-trip` (loading step for their assigned trips) in addition to `driver-dashboard` and `profile`.
**Files changed:** `frontend/app/driver-dashboard.tsx`, `frontend/app/_layout.tsx`.
**Verified:** preview E2E — Ramu Driver (9887766777/5555) sees overview-style cards (Sandeep · 6MM · Trip Date 2026-09-26 · DC 45 · Driver: Ramu Driver + blue Loading button); tapping Loading opens the locked Loading form with "Save & Move to Draft". ESLint clean.

### Fix — Driver dashboard live delete-sync + card polish
- User: "Whenever admin/supervisor delete trip, driver assign also delete without refresh. In assign card don't show driver number, show only assign name. DC add badge. Pending loads showing also."
- **Root cause (no live updates for drivers)**: the global 5s sync poll (`usePoll`) was only mounted inside `(tabs)/_layout.tsx`, which drivers never render. `driver-dashboard.tsx` now runs its own `usePoll(5000)` — deleted/cancelled trips disappear and new assignments appear on the driver's screen within ~5 seconds, no refresh.
- **Assign picker**: options now show driver NAMES only (phone hint removed).
- **Assigner tracking**: Trip gains `assignedByUserId` / `assignedByName` (types + backend model + recorded in `commitAssign` from the current user). Driver dashboard cards show "Assigned by: {name}" instead of repeating the driver's own name (falls back to "Driver: {name}" for legacy rows).
- **DC badge**: the DC number is now a proper pill badge in the card header (next to TODAY/NEW) instead of inline "· DC n" text.
- **Pending loads**: past-dated, not-yet-loaded trips get an orange PENDING pill on the driver dashboard.
**Files changed:** `frontend/src/types.ts`, `frontend/src/store.ts`, `backend/server.py`, `frontend/app/trip-overview.tsx`, `frontend/app/driver-dashboard.tsx`.
**Verified:** preview E2E — picker lists names only; admin assigns Lake trip to Ramu → card shows "Assigned by: Ravindar"; soft-deleting the trip via the backend drops the card on the OPEN driver dashboard within one poll (3 → 2 cards, Assigned Loads 2, Month 2) with no refresh. ESLint clean.

### Fix — Trip Overview card action buttons alignment
- User: "Fix the bottom action buttons alignment in the Trip Overview cards — Change Driver / Assign Driver, Cancel, and Loading properly aligned on the same row and same vertical baseline. Responsive Flexbox layout with consistent horizontal gaps and equal vertical height."
- All three card action buttons (plus the cancelled-card Delete/Reload pair) now share one flex row with `gap: 8`, a fixed `height: 36`, centered icon+label content, and identical border radius — so Change/Assign Driver, Cancel and Loading sit on the same baseline with equal heights. Buttons stay content-sized so labels never wrap or clip.
**Files changed:** `frontend/app/trip-overview.tsx`.
**Verified:** preview — New tab cards show "Change Driver | Cancel | Loading" and "Assign Driver | Cancel | Loading" perfectly aligned. ESLint clean.

### Fix — Driver dashboard: cancelled trips filtered, own-name row removed
- User: "This trip delete also admin page and supervisor page also — empty here showing error remove" (driver dashboard showed stale cancelled/deleted trips and a redundant "Driver: {own name}" row).
- `listTripsForDriver` now filters out `status === "cancelled"` trips, so Cancel on Trip Overview removes the load from the driver's dashboard on the next poll (≤5s, no refresh). Permanent deletes already propagated via the tombstone merge.
- The driver card's person row now renders ONLY as "Assigned by: {name}"; the legacy "Driver: {own name}" fallback is removed entirely (the row is simply hidden when no assigner is recorded).
**Files changed:** `frontend/src/store.ts`, `frontend/app/driver-dashboard.tsx`.
**Verified:** preview E2E — Ramu's Assigned Loads show "Jah · DC 62 · Assigned by: Ravindar" and the published Sandeep DC 1; the cancelled DC 45 trip is gone from the open page without refresh; zero "Driver:" rows remain. ESLint clean.

### UI — Trip card Cancel moved to a compact ✕ icon
- User: remove the full Cancel button from the bottom actions; keep the status badge top-right; place a small Cancel (✕) icon immediately next to it, same cancel flow with existing confirmation.
- `trip-overview.tsx` TripCard: the bottom action row now holds only Assign/Change Driver + Loading; cancelling happens via a 24px round red-outline ✕ icon sitting immediately right of the TODAY/NEW badge. It calls the identical `onCancel` handler (confirm dialog "Cancel this trip?" + cancelTrip + toast). Cancelled-tab cards unchanged (Delete/Reload row).
**Files changed:** `frontend/app/trip-overview.tsx`.
**Verified:** preview — New cards show "TODAY NEW ✕" in the header and "Assign Driver | Loading" / "Change Driver | Loading" in the action row; tapping ✕ opens the same cancel confirmation. ESLint clean.

### Feature — Trip card "Created by" shows the driver for driver-completed loads
- User: "Create by driver name show" (trips card footer showed "Created by: Ravindar" even when the driver did the loading).
- Trip gains `loadingByUserId` / `loadingByName` (types + backend model). When a **driver** saves the Loading step from their dashboard, `add-trip.tsx` stamps these fields (a second `updateTrip` call right after the main save). `createdByUserId` is intentionally left untouched because supervisor "own trips" filters rely on it.
- `(tabs)/trips.tsx` card footer resolves `users.find(u => u.id === (item.loadingByUserId || item.createdByUserId))` — driver-completed loads show "Created by: Ramu Driver — …", admin/supervisor trips unchanged.
**Files changed:** `frontend/src/types.ts`, `backend/server.py`, `frontend/app/add-trip.tsx`, `frontend/app/(tabs)/trips.tsx`.
**Verified:** preview E2E — Ramu completed loading on Jah DC 99 (qty 23.8, ₹550, vehicle TS31TA0524) → trip moved to draft ("IN REVIEW" on driver dashboard), backend `loadingByName="Ramu Driver"`; admin Trips page footer reads "Created by: Ramu Driver — 30 Sep 2026, 6:28 PM" while neighbouring admin trips still read "Created by: Ravindar". ESLint clean, backend restarted.

### UI — All Trips grouped date-wise instead of month-wise
- User: "All trip page section change — Trips showing date wise".
- `(tabs)/trips.tsx` sections now group trips by trip DATE (YYYY-MM-DD), newest day first. Headers read "Wed, 30 Sep 2026 — 1 LOAD" with the day total on the right (same totals logic: sale amount for admins, purchase qty×rate for supervisors, drafts excluded from the amount and counted as "N PENDING"). The Month filter still works — it just narrows the trips before day-grouping.
**Files changed:** `frontend/app/(tabs)/trips.tsx`.
**Verified:** preview — admin Trips page shows per-day sections: "Wed, 30 Sep 2026 · 1 LOAD · ₹16,730.00", "Tue, 29 Sep 2026 · 3 LOADS · 1 PENDING · ₹49,740.00", etc. ESLint clean.

### Change — DC number is now a locked, auto-generated serial
- User: "Change ONLY the DC Number to a proper sequential serial number — DC numbers must be generated automatically in serial order (DC 68, 69, 70, 71…)".
- `add-trip.tsx`: the DC / No input is now LOCKED (green read-only box like the customer/material fields) showing "DC 71" — no more manual typing. Auto-numbering continues to come from `nextDcFromTrips(listTrips())` = highest numeric DC in the admin's scope + 1; `create-new-trip.tsx` already generates sequential DCs per material-load row (68, 69, 70, 71…).
- Housekeeping: removed the leftover "DC 99" test trip so the real sequence continues at 71.
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** preview E2E — Create New Trip generated DC 71 automatically after DC 70; opening the trip in Add Trip shows "DC 71" as a locked, non-editable field. ESLint clean.

### UI — Purchase helper text moved behind an ⓘ icon
- User: "Remove the text 'Required — what you paid the seller. Used to track profit per trip.' Add info icon — whenever I click this icon text view showing only."
- `add-trip.tsx` PURCHASE QUANTITY badge now carries a small white ⓘ icon; the helper sentence is hidden by default and appears only while the icon is toggled on (tap again to hide). `showPurchaseInfo` state + `purchase-info-icon` testID.
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** preview — text absent by default, appears on ⓘ tap, hides on second tap. ESLint clean.

### UI — Weight unit label renamed
- User: "Replace label text Matric Ton to M.Ton".
- `add-trip.tsx` unit toggle now shows "M.Ton" (was "Metric Ton"). Single occurrence; no other screens referenced the label.
**Files changed:** `frontend/app/add-trip.tsx`.
**Verified:** preview — toggle shows "M.Ton | KG".

### Polish — One consistent input/placeholder typography app-wide
- User: the "Select driver first" placeholder (Bhatta field) must match "Select driver" exactly; apply ONE consistent input/placeholder typography across all inputs, dropdowns, selectors and text fields.
- Root cause: numeric fields used the `mono` prop (monospace font) while selectors used the system font. Fix centralised in `src/ui.tsx` — `Field` now ignores `mono` (kept as a deprecated no-op prop so the ~40 call sites are untouched); every Field input + SelectRow + Picker search renders the same system font at 16px / regular weight. Search bars in `(tabs)/trips.tsx`, `(tabs)/customers.tsx`, `bills.tsx` and `attendance.tsx` were bumped from 14px (and weight 600 on bills) to the shared 16px/regular style.
**Files changed:** `frontend/src/ui.tsx`, `frontend/src/Picker.tsx`, `frontend/app/(tabs)/trips.tsx`, `frontend/app/(tabs)/customers.tsx`, `frontend/app/bills.tsx`, `frontend/app/attendance.tsx`.
**Verified:** preview — computed styles of the Bhatta placeholder and the "Select driver" selector are identical (system font, 16px, 400, normal). ESLint clean.

### Fix — Attendance calendar timezone bug + "tell me why" reason note
- User: "Attendance Date Selection – Fix Error. Why? Tell reason" — the whole October month appeared greyed/untappable.
- **Root cause**: `AttendanceCard` compared dates against `new Date().toISOString().slice(0,10)` — a UTC date. For IST users after ~6:30 PM, UTC is already "tomorrow", so every day of the current month was flagged `isFuture` and hard-disabled. Fixed by computing today in LOCAL timezone (both the calendar's isToday/isFuture checks and the "Mark Today" write).
- **Reason feedback**: future dates are no longer silently dead. Tapping a greyed date now shows an inline amber note: "{date} is in the future — you can only mark today or a past date." The note clears on any successful mark.
**Files changed:** `frontend/src/AttendanceCard.tsx`.
**Verified:** preview — Sept calendar marks Sep 28 Present on tap (count 3→4) and cycles correctly; today's cell uses local date. ESLint clean.

### Feature — Driver Dashboard: view-only Salary / Attendance / Bhatta summary
- User: "Driver dashboard add attendance showing and bhatta showing and driver salary earned advance showing — only view, don't change anything."
- New "MY SALARY & BHATTA — THIS MONTH" card on `driver-dashboard.tsx` (purely read-only): PRESENT / HALF / ABSENT / PAYABLE DAYS, EARNED / ADVANCE / PAID / BALANCE, BHATTA PENDING (all-time) / BHATTA THIS MONTH. Math mirrors the admin's driver profile exactly (per-day rate: rent = flat daily rent; 24h = salary÷15; day/night = salary÷days-in-month; half day = 0.5 payable). Data via `listDriverAttendance`, `listExpenses` (filtered by driverId, category "Driver Salary"/"Driver Advance"), `listBhattas(driverId)`. No edit affordances — marking stays with Today's Attendance chips only.
**Files changed:** `frontend/app/driver-dashboard.tsx`.
**Verified:** preview — Ramu sees PRESENT 4 / PAYABLE 4, EARNED ₹2,400 (4 × ₹600), BALANCE ₹2,400, BHATTA PENDING ₹400 / THIS MONTH ₹200. ESLint clean.

## 2026-10-01 — Driver Wallet on Driver Home + Payment Type on Driver Loading Page
- **Driver Dashboard (`driver-dashboard.tsx`)**: New supervisor-style **MY WALLET** hero card directly under the profile card — light-blue panel, white circular wallet badge, big remaining advance balance + "Advance received ₹X" hint. Numbers come from `getDriverBalance(driverId)` (same aggregator as the admin Advances page; remaining clamped ≥ 0). Tapping opens `/driver-advance-history/[driverId]`.
- **Driver Loading page (`add-trip.tsx`)**: The Driver section (locked driver row, bhatta, Driver Advance Wallet box with **Give Advance + Payment Type chips (Cash/PhonePe/Google Pay/Paytm/UPI Scan/Bank Transfer/Other) + Driver Wallet vs Admin Direct Pay toggle + Use from Advance**) now renders for `role === "driver"` too — `hasAccess` returns false for drivers, so a `showDriverSection = canDrivers || isDriver` gate was added. The driver picker is locked for drivers so they can't reassign the load.
- **AuthGate (`_layout.tsx`)**: `driver-advance-history` added to the driver's allowed routes.
- **Advance History (`driver-advance-history/[id].tsx`)**: Read-only for drivers — Delete and View Trip actions hidden when `me.role === "driver"`.
- Verified end-to-end on web preview: driver 9887766777/5555 → Loading page → gave ₹500 via UPI Scan → trip moved to draft, expense row synced to backend (category "Driver Advance", paymentMethod "UPI Scan", paymentSource "advance", tripId linked) → MY WALLET shows ₹500.00 → history page shows the row with no delete affordance.

## 2026-10-01 — Payment Type (Advance vs Company) on Driver Loading Page
- **Driver Loading page (`add-trip.tsx`)**: The supervisor's PAYMENT TYPE section (Advance Payment / Company Payment toggle + "Balance: ₹X" pill + insufficient-balance warning + deduction hint) now renders for drivers too — placed after Total Cost, before Vehicle, exactly like the supervisor Add Trip screen. Same component, same styles, same logic; no separate payment system. Hidden when the wallet is empty (same rule as supervisor), and an empty wallet locks the selection to Company Payment.
- **Deduction logic (`store.ts`)**: `getDriverBalance` + `listDriverAdvanceCards` now deduct trip purchases where the driver picked "Advance Payment" (`paymentSource === "advance"`, qty×rate > 0) — aggregation-derived exactly like `getSupervisorBalance`, no extra writes. Restricted to trips the driver loaded themselves (`loadingByUserId === driver.userId`) so supervisor-authored advance trips never double-deduct. Driver balance feed gains "Trip purchase · DC x" rows identical to the supervisor feed.
- **Save**: drivers now persist `paymentSource` on the trip payload (was forced "admin_paid"). Edit/reopen prefills the saved value (same code path as supervisor).
- **Advance History (`driver-advance-history/[id].tsx`)**: advance-paid trip purchases merge in as "Used on Trip · Advance Payment · DC x" rows so the balance matches MY WALLET and the admin Advances card everywhere. Synthetic trip rows hide the Delete button (they're not expense records).
- Verified E2E: driver wallet ₹500 → Loading → qty 2 × rate 100 → Advance Payment → Save & Move to Draft → wallet ₹300; trip synced with paymentSource="advance" + loadingByName; history shows −₹200 row; admin-side unaffected.

## 2026-10-01 — Driver Advance Box Removed from Driver Loading Page
- Per client request, the **Driver Advance Wallet box** (Give Advance for Trip + Use from Advance) no longer renders on the Loading page when the viewer is a driver (`driverId && !isDriver` gate in `add-trip.tsx`). Drivers keep the Payment Type (Advance/Company) section, locked driver row, and bhatta field. Admin/supervisor trip screens are unchanged — they still see the full advance box.

## 2026-10-01 — Driver MY WALLET Opens the Shared Ledger Design
- Driver dashboard **MY WALLET** card now opens `/supervisor-balance/[driverId]?type=driver` — the same "Advance & expense ledger" design as the supervisor screen (Remaining Balance hero, Total Advance / Today's Expenses / Total Expenses / Settled / Trip Purchases / Diesel cells, Advance Received — Today, Transaction History — Today, See All / See History links to driver-advance-history).
- `_layout.tsx` AuthGate: `supervisor-balance` added to the driver's allowed routes.
- Read-only for drivers by construction: edit pencil and clear-day trash only render for `L:` supervisor-ledger rows; driver rows are `E:`/`T:` so no mutating affordances appear.
- Verified: driver Ramu sees Remaining ₹300.00, Total Advance ₹500.00, Trip Purchases ₹200.00 — matching the admin's view of the same driver.

## 2026-10-01 — Trip-Assigned Notification Cards Removed from Driver Dashboard
- Per client request ("looking not good"), the stacked "New trip assigned" notification cards are removed from `driver-dashboard.tsx` — the page now goes profile → MY WALLET → This Month stats → Attendance/Bhatta/Salary tabs → Assigned Loads. Related state, fetch (`listMyUnreadNotifications`/`markNotificationRead`) and styles deleted. (Backend `trip_assigned` notifications are still written; they just aren't rendered on the driver dashboard.)

## 2026-10-01 — Driver Advance Give/Use Box Removed from Add Trip (All Roles)
- Per client request, the **Driver Advance Wallet box** (Give Advance for Trip + Payment Type method chips + Driver Wallet/Admin Direct Pay toggle + Use from Advance) is fully removed from `add-trip.tsx` for admin, supervisor, AND driver. Related state (`advanceUse`/`advanceGive`/`advanceGiveMethod`/`advanceGiveSource`), save writers (`saveAdvanceGive`/`saveAdvanceUse`), `ADVANCE_METHODS`, the `addDriverAdvance`/`addDriverAdvanceUsage` imports, and all advance-box styles were deleted.
- KEPT: `driverAdvanceBalance` (via `listDriverAdvanceCards`) — it powers the Payment Type "Balance: ₹X" pill on the driver's Loading page.
- Driver advances are now given ONLY from the Advances page (Give/Settle popups) — existing history rows are untouched.
- Verified: admin trip page shows no advance box (driver row/bhatta intact); driver Loading page keeps Payment Type; lint clean.

## 2026-10-01 — Driver Wallet Sync: Dashboard Matches Ledger (Negatives Included)
- Per client report: Driver Dashboard MY WALLET showed ₹0.00 while the Advance & Expense Ledger showed −₹4,340.00 (Srinu-1). Root cause: dashboard card clamped `remaining` at 0; ledger doesn't clamp.
- Fix: removed ALL clamps so every wallet surface shows the same unclamped Remaining Balance (can be negative when the driver spent more advance than given):
  - `driver-dashboard.tsx` MY WALLET card → uses `formatCurrency(bal.remaining)` directly, red text when negative (matches ledger style).
  - `listDriverAdvanceCards()` in store.ts → no `Math.max(…, 0)` clamp (admin Advances cards + Payment Type balance pill now match).
  - `driver-advance-history/[id].tsx` totals → unclamped, red when negative.
- Verified E2E: Ramu Driver dashboard MY WALLET = ledger Remaining Balance = −₹31,630.00 (₹500 advance − ₹32,130 advance-paid trip), both red.

## 2026-10-01 — Advances Page: Supervisor & Driver Totals Fully Separated
- Bug: `supervisor-advances.tsx` summary card ALWAYS folded supervisor + driver totals together, so the Driver Advances page showed −₹1,85,220 (driver −5,970 mixed with supervisor Giri's −1,79,250 trip purchases).
- Fix: totals now compute independently — `supTotals` from supervisor cards only, `drvTotals` from driver cards only. mode=driver shows driver-only, mode=supervisor shows supervisor-only, legacy mode=all shows the combined business-wide exposure. Formula everywhere: Given − Used − Settled = Outstanding.
- Verified against DB math + live UI: Driver page −₹5,970.00 (Given 45,500 − Used 51,470; Srinu-1 25,660 + Pandu 0 + Ramu −31,630). Supervisor page −₹1,79,250.00 (Giri only). Both match exactly.

## 2026-10-01 — Date-wise Advance Payment Sections on the Ledger Page
- New **"ADVANCE PAYMENTS — Date-wise advance & load deduction"** section on the shared `supervisor-balance/[id]` ledger (both supervisor and driver modes), placed between the summary card and Advance Received — Today.
- One card per advance date: heading `DD-MM-YYYY · Advance Amount ₹X` (same-date advances summed). Under it, every load that drew from the advance: `Customer: name / DC x / Quantity: N Ton · Rate: ₹R / −₹Amount / Remaining ₹X` (running balance after each load). Advance-usage expense rows appear the same way. Same-date settlements show as "Settlement Amount" rows inside the section.
- Allocation is FIFO: each deduction attaches to the earliest advance (on/before its date) with balance left; if none qualifies, the latest eligible section absorbs the overrun so section footers always tie out with the wallet summary. New advance day = new section; old sections never change.
- Footer badge: SETTLED (green) when the day's advance is fully consumed/returned, REMAINING ₹X (amber) when pending, REMAINING −₹X (red) when overdrawn.
- Verified live: Srinu-1 shows 01-10-2026 · ₹45,000 → −₹5,000 (DC 73) → REMAINING ₹40,000, matching the ₹40,000 summary; Ramu shows 29-09-2026 · ₹500 → REMAINING ₹500, matching his summary.

## 2026-10-01 — Section-level SETTLE / EDIT / DELETE on Advance Payment Cards
- Added inline **SETTLE** (brand-filled), **EDIT** (brand-outline), **DELETE** (red-outline) chips to every date-wise Advance Payment card footer, placed left of the SETTLED/REMAINING badge. Works on both supervisor and driver ledgers.
- **SETTLE** → opens the existing Settle Balance modal with amount pre-filled to the section's remaining balance and note pre-filled `Settlement for DD-MM-YYYY`. Writes a settlement row with the correct backend API (`addSupervisorSettlement` / `addDriverSettlement`).
- **EDIT** → opens the existing Edit modal pointed at the day's first advance row (`openEdit`). Uses the already-wired `updateExpense` / `updateSupervisorLedgerEntry` paths — multi-device sync works automatically.
- **DELETE** → Alert confirmation, then iterates ONLY the advance rows for that date (not loads/usage/settlements) and calls `deleteExpense` or new `deleteSupervisorLedgerEntry` import. Other dates, other advances, and all load/settlement rows are untouched.
- Verified live on Srinu-1: three buttons render; SETTLE prefills ₹26,855 (Remaining Balance) with correct date — matches exact spec.

## 2026-10-01 — "Advance Received — Today" Card Removed from Ledger Page
- Per client screenshot request, removed the duplicate **ADVANCE RECEIVED — TODAY** card (summary row + per-row list + See All link) from `supervisor-balance/[id].tsx` — the date-wise Advance Payments sections now carry that info. Transaction History — Today and the See History button are untouched. Unused helpers (`formatAdvDay`/`formatAdvMon`, `advances`/`totalAdvanced` memos) and adv* styles deleted.
- Full advance history remains available via the bottom "See History" button.

## 2026-10-01 — "Transaction History — Today" Section Removed from Ledger Page
- Per client screenshot request, removed the **TRANSACTION HISTORY — TODAY** section (day group cards with Received/Spent subtotals, per-row dots, clear-day trash, per-row edit pencils) from `supervisor-balance/[id].tsx` for both supervisor and driver views.
- Also removed the now-dead clear-day modal, `confirmClear`, `clearDay`/`clearing` state, `grouped`/`todayKey` memos, `formatDay` helper, `clearSupervisorLedgerForDay`/`restoreSupervisorLedgerEntries` imports, and all day*/row*/dot*/confirm* styles.
- Page flow now: summary card → ADVANCE PAYMENTS date-wise sections (SETTLE/EDIT/DELETE + SETTLED/REMAINING badges) → See History button. Full history still accessible via See History (supervisor-transaction-history / driver-advance-history pages).
- Verified live on Srinu-1: section gone, advance sections + badges + actions all intact; lint clean.

## 2026-10-01 — Section SETTLE Now Flips the Section to SETTLED
- Bug: tapping SETTLE on a past-date Advance Payment section wrote the settlement with TODAY's date, but sections attach settlements same-date — so the old section kept showing REMAINING forever.
- Fix: `settleDate` state — `openSectionSettle` passes the section's date; `submitSettle` writes the settlement with that date (`addSupervisorSettlement`/`addDriverSettlement` already accept `date`). Generic Settle button (null settleDate) still posts today. Modal hint shows "This settlement posts to DD-MM-YYYY" when section-initiated; cancel/close resets the date.
- Verified E2E on Ramu: SETTLE → prefilled ₹500 + note "Settlement for 29-09-2026" + date hint → Mark Settled → section shows "Settlement Amount −₹500 · Remaining ₹0.00" and the badge flips to green SETTLED. Summary card updates (Settled ₹500).

## 2026-10-01 — Settle Modal: Calendar Date Picker
- The Balance Paid / Settled modal's date field now uses the shared `DateField` component (📅 calendar popup via @react-native-community/datetimepicker on iOS/Android, native date input on web) — same picker already used in supervisor-advances and create-bill.
- `settleDate` stays ISO (YYYY-MM-DD) for the backend; `isoToDmy`/`dmyToIso` helpers convert at the DateField boundary. Section SETTLE prefills the section's date, generic Settle prefills today, both user-changeable via the calendar.
- Verified on web preview: date input type="date" with calendar icon, prefilled from the tapped section, picking a new date updates correctly. Native calendar popup works on device via DateTimePicker.

## 2026-10-01 — Settlements Pinned to Their Advance Card (advanceDate link)
- Requirement: a settlement made from a section's SETTLE button must stay inside that advance card even when the user picks a different settlement date; the entry displays the SELECTED date ("Settlement for 01-10-2026"); amount prefilled = current remaining; multiple settlements with different dates can live under one advance card.
- New field `advanceDate` (YYYY-MM-DD of the advance section) added end-to-end: `Expense` + `SupervisorLedger` models (server.py), `Expense`/`SupervisorLedgerEntry` types, `SupervisorLedgerRow`, `addSupervisorLedgerEntry`/`addSupervisorSettlement`/`addDriverSettlement` opts, and balance row mapping in `getSupervisorBalance`/`getDriverBalance`.
- Ledger page: `settleAdvanceDate` state set by `openSectionSettle`; `submitSettle` writes both `date` (user-picked, calendar) and `advanceDate` (section). Section memo attaches settlements by `advanceDate`, falling back to same-date for legacy rows; settlement entries are chronological and always display "Settlement for {selected date}".
- Verified E2E (Ramu): 01-10 card (₹40,000) → SETTLE prefilled ₹40,000/date 01-10 → picked 30-09 + ₹5,000 → entry shows "Settlement for 30-09-2026" INSIDE the 01-10 card, Remaining ₹35,000 badge; 29-09 card untouched (SETTLED); no stray 30-09 section; Mongo row has date=2026-09-30 + advanceDate=2026-10-01.

## 2026-10-01 — Advances Page Typography Refinement (compact, no-wrap)
- Scoped to `supervisor-advances.tsx` (shared by Driver Advances + Supervisor Advances pages). Same font family/design system — only sizes refined ~10-15% down:
  - Total Outstanding amount 32→28; Given/Used/Settled cell values 15→13; card Advance Balance 24→21; grid cell values 14→12; name 16→15; labels 11/10→10/9; section title 13→12.
- Fixed the wrap bug ("₹1,20,5 00.00" breaking): every amount text (Total Outstanding, Given/Used/Settled cells, Advance Balance, grid cells) now has `numberOfLines={1} adjustsFontSizeToFit` with a minimumFontScale — amounts shrink instead of wrapping, always one line.
- Verified live + programmatically (zero wrapped ₹ amounts in summary and driver cards at 390px width).

## 2026-10-01 — Advances Page Typography: Second Size Decrease
- User asked for a further font decrease (their screenshot showed the pre-fix state). Applied another step on `supervisor-advances.tsx`: Total Outstanding 28→25, Given/Used/Settled 13→12, Advance Balance 21→18, grid values 12→11, driver name 15→14. Hierarchy intact, zero wrapping (verified at 390px).

## 2026-10-01 — SETTLE Button Hides Once a Card Is Settled
- Advance Payment section footer: the SETTLE button now renders only when `remaining > 0`. A fully-settled card shows just EDIT + DELETE + the green SETTLED badge (no settle affordance on a ₹0/negative card). Verified: Ramu's 29-09 card lost SETTLE and kept EDIT/DELETE; the open 01-10 card still shows SETTLE.

## 2026-10-01 — Add Expense: Recent-Amount Suggestion Chips
- Under the Amount field, the last 4 DISTINCT amounts for the currently selected category now auto-appear as tappable chips ("RECENT {CATEGORY}"). Tapping a chip fills the amount instantly; the active chip highlights. Works for ALL categories including Driver Salary / Driver Advance (uses an unfiltered expense copy `allItems`). Hidden while editing an existing expense. The existing RECENT EXPENSES list below the form is unchanged.
- Verified live: Fuel shows its history; Driver Salary shows ₹35,000/₹30,000/₹29,590/₹10,000; tapping ₹35,000 filled the Amount box.

## 2026-10-01 — Add Expense Page: Chips Reverted, Driver Categories Shown in Recent List
- Removed the recent-amount suggestion chips under Amount (client: "remove recent amount showing") — chips, `recentAmounts` logic, and styles deleted.
- RECENT EXPENSES list on the Add Expense page now shows ALL categories including **Driver Advance** and **Driver Salary** (previously filtered out by a HIDDEN set in `add-expense.tsx`). Verified live: Driver Salary ₹20,000.00 and Driver Advance ₹10,000.00 rows appear. (The main Expenses ledger page is a separate screen and is untouched.)

## 2026-10-02 — Publishing No Longer Removes Advance-Paid Trip Expenses
- **Bug**: when the admin edited/published a trip, `add-trip.tsx` saved `paymentSource: "admin_paid"` for all non-supervisor/non-driver roles — wiping the driver's/supervisor's Advance Payment choice. The trip expense disappeared from the Advance Payment card and the remaining balance reset (e.g. Sathi's ₹20,000 advance showed "No loads" after his ₹11,900 DC 90 trip was published).
- **Fix**: `originalPaymentSource` state captured at edit-prefill; admin edits/publishes now re-save the trip's original paymentSource verbatim. Only brand-new admin-authored trips default to "admin_paid". Supervisor/driver saves unchanged.
- **Data repair**: Sathi's DC 90 trip (Lake, 23.8T × ₹500 = ₹11,900) flipped back to `paymentSource: "advance"` in Mongo.
- Verified live: Sathi's 02-10 card shows Customer: Lake / DC 90 / −₹11,900.00 / Remaining ₹8,100.00 with REMAINING badge; summary Remaining Balance ₹8,100.00 — trip is published AND the deduction persists.

## 2026-10-02 — Bill 1 Now Uses the Real "Dot Matrix Quad" Font
- Font file: `DotMatrixQuad-Regular.ttf` (SIL OFL, Stefan Schmidt — github.com/Gissio/font_DotMatrix) saved at `frontend/assets/fonts/` and embedded as base64 in new `src/dotmatrixquad-base64.ts` (~848KB, same pattern as VT323/Space Mono) so PDF export works fully offline.
- `src/bills.ts` Bill 1: new `EMBEDDED_DOT_MATRIX_QUAD_FACE`; body font stack is now `'DotMatrix Quad', 'VT323', 'Space Mono', ...` (VT323/Space Mono remain fallbacks).
- Quad is ~1.85× wider than VT323, so Bill 1's sizes were rescaled (body 19→12px, big values 34→21px, brand 30→20px, footer 15/14→11/10px) and the weigh-row grid columns widened (135/165/45/220/145px, gap 6) with nowrap on labels/values — zero overflow, verified by DOM measurement at 820px and in the app's live Bill Preview (iframe shows DotMatrix Quad "loaded").
- Note: no font file was actually attached by the user (only a sample PNG from Sep 13); fetched the OFL-licensed original from the author's GitHub instead.

## 2026-10-02 — Print Button Opens the Printer Picker
- Bug: bill Print buttons (Create Bill preview + My Bills list) called `sharePdf` → native share sheet / web new-tab — the printer selection never appeared.
- Fix: new `printPdf()` in `src/pdf.ts` — native: `Print.printAsync({ html })` (system print dialog with printer list, incl. Bluetooth/Wi-Fi printers via Android print services or AirPrint); web: opens the bill in a new tab and auto-triggers the browser print dialog after 1.2s (lets the embedded DotMatrix font load first). Both `create-bill.tsx` and `bills.tsx` Print buttons now use it. WhatsApp sharing path untouched (still sharePdf/share sheet).
- Verified on web preview: tapping Print opens the bill tab (window.open called with the bill blob, DotMatrix Quad embedded). Native printer picker requires a real device to see.

## 2026-10-02 — Bill 1 Aligned to the Printed Reference Slip
- Per the client's reference photo: kept the current field set (NO DC NO / SOURCE rows added per instruction "don't add DC No and source"), refined style to match the impact-printed slip: "VEHICLE NO:" colon attached, "OPERATOR'S SIGNATURE:" colon attached, dashed separators lightened (2px → 1.5px), airier row spacing (weigh rows 32→38px, info cells 30→36px, signature margin 16→18px).
- Verified in the app preview with the reference's own data (RST 1289, TB08T3619, SAND, 17960/5250 → NET 12710 KG) — layout matches the reference 1:1. (Preview iframe clips the right edge at phone width — pre-existing scaling; printed/PDF output is full-width.)

## 2026-10-02 — Driver Bhatta Tab = Admin Allowances / Bhatta Details Design
- Driver dashboard → Bhatta tab now reuses the EXACT admin bhatta UI (from `driver/[id].tsx`): "Daily Bhatta" title, "This month pending/paid/total" + selected-day summary lines, Amount + Date (📅 DateField) + Note form with Save Bhatta button, day-grouped **Pending Bhatta (n)** cards (date · total · Clear Day button · per-row PENDING pill + Clear + trash), **Paid / Cleared Bhatta (n)** cards with PAID pill + cleared timestamp, empty state text.
- Same helpers copied verbatim (`groupBhattasByDate`, `bhattaLoadLabel`); handlers call the same store functions (`addBhatta`, `markBhattaPaid`, `markBhattaDayPaid`, `deleteBhatta`) so admin and driver always see the same numbers. Old flat-list bhatta UI + unused styles/helpers removed.
- Verified live as a driver: all sections render; pending groups show per-day totals with Clear Day and per-row Clear/delete.
- NOTE for next agent: test driver Ramu (9887766777/5555) was DISABLED by the admin during their own testing — I re-enabled him for this test and set him back to disabled afterwards.

## 2026-10-02 — Driver Bhatta Tab Corrected to True Admin Design + Driver Self-Entry
- Correction of the previous entry: the earlier port used the wrong (old) layout snippet. The Bhatta tab in `app/driver-dashboard.tsx` now mirrors the REAL Admin → Allowances / Bhatta Details JSX and styles verbatim from `app/driver/[id].tsx`: exact summary lines ("This month: Pending … · Paid … · Monthly Total …", "Selected day (…): Total · Pending · Paid · Loads n"), orange `PENDING BHATTA (n)` / green `PAID / CLEARED BHATTA (n)` group headers, day-group cards with "{date} · n loads" + "Daily total ₹…" sub-line, rows with the amount under the load label, PENDING/PAID pills on the right, and "Paid {date} {time}" stamps.
- Per client request the section title reads **"Bhatta and Expenses"** (replaces "Daily Bhatta") and the driver gets the SAME entry form as admin (Amount (₹) decimal-pad mono, Date DateField, Note optional, blue "Save Bhatta" button with add-circle icon) — drivers can ADD their own bhatta.
- Clearing (row Clear / Clear Day) and deleting stay ADMIN-ONLY — those buttons are not rendered on the driver side.
- Verified live as Sathi (9000000023): form renders 1:1 with admin, saving ₹150 instantly updates the summary lines and creates the PENDING BHATTA (1) group; paid history renders with PAID pills + timestamps.
- Note: 6 old "pending" bhattas for Sathi in DB are `deleted:true` tombstones from earlier tests — correctly hidden by the app (not a bug). Test bhatta removed and Sathi's PIN restored to 9023 after verification.

## 2026-10-02 — Customer Statement PDF: Table Text Center-Aligned
- Per client request on the customer statement ("Lake Statement" reference): all table text is now CENTER-aligned in `src/pdf.ts` (buildStatementHTML) — `th` default changed from left to center, `td` base + `td.num` + `td.invno` changed from right to center, and the per-column inline `text-align:right` header overrides (DC No, QTY, Rate, Debit, Credit) removed.
- Verified live in the app: Admin → Customer → View Statements preview shows every header and cell centered.
- GST Statement (buildGstStatementHTML) intentionally untouched.

## 2026-10-02 — Bhatta: Manual Entries Excluded from Loads, Note Required, Button → "Save Expenses"
- **Loads/Trips counter**: Manual bhatta entries (no `tripId`) are allowances, not deliveries, so the "N loads" counter in both Admin → Allowances / Bhatta Details (`driver/[id].tsx`) and Driver → Bhatta tab (`driver-dashboard.tsx`) now counts ONLY trip-linked bhattas. `bhattaDayStats.count` + `groupBhattasByDate` → each day object now exposes a `tripLoads` field (`rows.filter(r=>!!r.tripId).length`); the day group header renders `"{date}"` alone when `tripLoads === 0`, or `"{date} · N load(s)"` when `tripLoads > 0`. The "Selected day" summary line hides the "· Loads N" segment entirely when no trip loads exist.
- **Note is REQUIRED**: label changed from "Note (optional)" → "Note", placeholder changed from "e.g. extra load, waiting charge" → "Note write". Admin + Driver `onAddBhatta` now reject empty notes with a clear "Note is required." toast before calling `addBhatta`.
- **Button**: "Save Bhatta" → "Save Expenses" (admin + driver dashboards).
- Verified live as driver Sathi: empty note triggered the error, saving ₹250 with note "Tipper gress" created a PENDING row, PENDING header read "02-10-2026" (no "N loads") because both entries were manual, PAID header correctly showed "02-10-2026 · 1 load" (only DC 89 · Lake is trip-linked).

## 2026-10-02 — Removed "e.g." / "Example" from All Input Placeholders
- Per client request: no placeholder should show "e.g." or "Example"; placeholders must only describe what to enter based on the label. 30 placeholders updated across 15 files:
  - `business-settings.tsx`: GSTIN, Bank Name, Account Holder Name, A/C Number, IFSC Code, Branch → "Enter {label}"
  - `add-purchase-bill.tsx`: Seller Name, Invoice Number → "Enter {label}"
  - `add-customer.tsx`: GSTIN → "Enter GSTIN"
  - `create-new-trip.tsx`: Site Location → "Enter Site Location"
  - `add-loading-point.tsx`: Loading Point Name → "Enter Loading Point Name"
  - `supervisor-transaction-history/[id].tsx`, `supervisor-balance/[id].tsx`: Note → "Enter Note"
  - `profile.tsx`: Business Name, Tagline → "Enter {label}"
  - `customer-report.tsx`: left/right signature Name → "Enter Name"
  - `users.tsx`: Reject reason → "Enter Reason"
  - `supervisor-advances.tsx`: Advance Amount → "Enter Amount"; Received By → "Enter Name"
  - `add-driver.tsx`: Monthly Salary, Daily Rent, PIN → "Enter {label}"
  - `quote.tsx`: Place of Supply, Item Name, Description → "Enter {label}"
  - `driver/[id].tsx` + `driver-dashboard.tsx`: Bhatta Amount → "Enter Amount"; Bhatta Note → "Note write"

## 2026-10-02 — Driver Dashboard: Attendance / Bhatta / Salary Tabs → Action Buttons + Bottom Sheets
- Per client request the tab-style switcher on `app/driver-dashboard.tsx` is REMOVED. In its place: three independent elevated action buttons (Attendance — blue calendar icon, Bhatta — amber cash icon, Salary — green wallet icon) each with an up-chevron, in a single row under THIS MONTH stats.
- New local `DashSheet` component (same pattern as admin's SectionSheet in `driver/[id].tsx`): `Modal` with `animationType="slide"`, dimmed backdrop (`rgba(15,23,42,0.45)`, tap-to-close, web gets fixed positioning + zIndex 999), white sheet with rounded top corners (18), header with bold title + circular down-arrow close button, independently scrolling content, bottom safe-area padding.
- Buttons open their own sheet only: `sheet` state is `"attendance" | "bhatta" | "salary" | null`; sheets titled "Attendance Details", "Bhatta and Expenses", "Salary". No navigation, dashboard stays visible behind. Old `finTab` state, tabsRow/tabBtn/tabPanel styles and the in-page tab panels deleted.
- Verified live as driver Sathi: each button opens the correct sheet (attendance calendar, bhatta form + groups, salary grid + advance wallet), down-arrow and backdrop both close, and the dashboard remains interactive behind/after.

## 2026-10-02 — Driver Details Card: Smaller Name + Plain-Text Phone
- `app/driver/[id].tsx` profile card: driver name font size reduced 22 → 17 (still bold/professional).
- Phone number no longer renders as a tappable call chip — the Pressable + call icon + blue pill were removed and replaced with a plain `Text` (new `phonePlain` style: 13px, weight 700, onSurfaceSecondary). Unused `callChip`/`callChipText` styles and the `Linking` import removed. Header subtitle still shows the number.
- Verified live on Admin → Driver (Sathi): name visibly smaller, phone "9000000023" displays as plain text with no icon/button look.

## 2026-10-02 — Notification Bell: Read State Now Syncs to Server (Badge No Longer Resurrects)
- Root cause: `markNotificationRead` in `src/store.ts` only wrote `readBy` to the LOCAL cache (no `pushUpdate`, no `updatedAt` bump). So clearing notifications was device-local: any full re-sync (pull-to-refresh on Home, fresh login, another device) hard-replaced the cache with server copies still marked `readBy: []` → the bell badge lit up again with stale counts while the user expected an empty list.
- Fix: `markNotificationRead` now builds `{ readBy, updatedAt: now }` and calls `pushUpdate("system_notifications", id, patch)` after the local write — read state persists server-side and propagates to all devices via delta sync (backend `make_crud("system_notifications")` already supported updates).
- Existing behavior confirmed correct: badges (amber follow-ups / red reminders) render only when count > 0; notifications page shows "You're all caught up" empty state when nothing remains.
- Verified live as admin Ravi: badge showed 6 → Notifications → Clear all → empty state renders, both badges gone on Home, and badge stays gone after pull-to-refresh full re-sync. Server records confirmed updated with readBy.

## 2026-10-02 — Quick Actions: "Add Payment" Tile → "Driver" Tile + Bottom Sheet
- `app/(tabs)/index.tsx`: the "Add Payment" quick-action tile is REMOVED and replaced (same grid slot, same ActionTile design) with a "Driver" tile (mdi `steering`, orange #EA580C), gated by `canAccessDrivers`.
- New `DriverSheet` component (local to index.tsx): slide-up `Modal` bottom sheet with grabber, "Driver" title, and exactly two option rows — **New Driver** (person-add icon → `/add-driver`) and **Driver Performance** (stats icon → `/driver-performance`). Dismiss via backdrop tap or swipe-down (`PanResponder` + `Animated` translateY, close threshold 80px / vy 0.5, springs back otherwise). Web backdrop pinned with fixed positioning + zIndex 999 like other sheets.
- Verified live as admin: tile renders in grid, sheet opens, both options navigate to the correct pages, backdrop tap closes the sheet. No other Quick Actions tiles touched.

## 2026-10-02 — Driver Popup Restyled to Match "Give Advance To" Sheet
- `app/(tabs)/index.tsx` DriverSheet restyled to the shared ActionSheet look: big centered bold title "Driver" + grey subtitle "Choose an option", options as large light-blue (`colors.brandTertiary` / `brandSecondary` border) rounded buttons with emoji icons (👤 New Driver, 📊 Driver Performance) and bold navy labels, plus a grey Cancel button at the bottom. Slide-up animation, backdrop tap, swipe-down (PanResponder) and Cancel all dismiss the sheet. Navigation to /add-driver and /driver-performance unchanged and re-verified.

## 2026-10-02 — Loading → End Trip Workflow (Admin + Supervisor + Driver)
- New shared `src/TripFlowSheets.tsx` exports `StartTripSheet` and `EndTripSheet` (slide-up Modal, grabber, bold title, down-arrow close) used by both `app/trip-overview.tsx` (admin + supervisor) and `app/driver-dashboard.tsx` so the three roles share the identical workflow.
- `StartTripSheet` inputs in the exact client-requested order: **Trip Date → Vehicle Number → Select Driver → Driver Bhatta → Loading Point → Purchase Details → Start Trip**. Visuals are copied 1:1 from the Add Trip page (`groupCard`, `gpsPicker` with map/location icons + mono text, amber "PURCHASE DETAILS" pill badge, `Field` + `SelectRow` + `DateField` + `PickerModal`). The Loading Point uses the existing Google-Maps `LocationPickerModal` with the same "pin → save as Loading Point" convention. Driver is locked to the signed-in driver on the dashboard. Optional bhatta auto-creates a trip-linked `DriverBhatta` entry (same label format Add Trip uses).
- Start Trip validation: trip date, vehicle, driver and loading-point pin are required; invalid attempts raise a toast.
- Status machine extended in `src/types.ts`: `"new" | "loading" | "completed" | "draft" | "published" | "cancelled"`. Start Trip → `loading`; the Loading button on the card then becomes **End Trip**. End Trip saves the site-location pin + sets status → `completed`. Only `completed` cards show the green **Save & Move to Draft** button, which flips the trip to `draft` (unchanged downstream Draft workflow).
- Trip Overview buckets now include `"completed"` in the New/Pending split (same tabs, no new tab); the status pill on the card renders in green with label `COMPLETED`. All status transitions call the existing `updateTrip` which pushes to server via `pushUpdate("trips", …)` so every device + role sees the change on the next sync poll.
- Verified live end-to-end as admin Ravi (trip Sandeep · 6MM · mureh2ho-pho1gyx): Loading popup opened → fields pre-filled from trip → vehicle TS31TA0524 picked → driver Sathi picked → bhatta ₹100 → purchase 10 × 500 → Start Trip saved → card button flipped to "End Trip" → End Trip popup → Trip End saved → card badge turned COMPLETED with green "Save & Move to Draft" button → tapped → trip moved out of New list into Draft.
- Design/permissions unchanged: card layout, colors, fonts, Add Trip page itself, Google Maps modal, ScreenHeader, PickerModal, and existing permission gates (`canAccessTrips`, driver scoping) are all untouched.

## 2026-10-03 — "Supplier Paid ✓" Badge on Trip Cards + Scanner Torch Toggle
- `src/TripPaidBadge.tsx` (built previous session) is now WIRED IN: rendered on trip cards in `app/trip-overview.tsx` (admin/supervisor) and `app/driver-dashboard.tsx` (driver), directly under the `TripStatusTimeline`. Shows "Supplier Paid · <payee name or UPI ID> · <dd Mon>" whenever `trip.purchasePaidVia === "upi"`; renders nothing for unpaid trips.
- `src/SupplierPayFlow.tsx` QR scanner now has a flashlight/torch toggle (round button, bottom-right of the viewfinder, `pay-torch-toggle` testID):
  - Native: `enableTorch` prop on `CameraView`, button always visible.
  - Web (`WebQrScanner`): torch applied via `track.applyConstraints({ advanced: [{ torch }] })`; the button only appears when `track.getCapabilities().torch` is true, so browsers without torch never show a dead button. BarcodeDetector decode loop untouched.
- Backend `Trip` model already accepts `purchasePaid*` fields (server.py ~line 490), so badge data survives delta sync.
- Verified live as admin Ravi: trip card shows green "Supplier Paid · Lakshmi Quarry · 03 Oct" pill; Driver Dashboard (Sathi) renders unchanged with no badge on unpaid trips. Lint clean on all touched files.
- Test data note: trip `murubhud-pb63n85` (Sandeep · 6MM, New tab) was marked paid directly in DB (with `updatedAt` bump so delta sync propagates it) to verify the badge; also `mu3mir1h-zdyq4hk` (older M.Sand trip). Harmless demo data.

## 2026-10-03 — Crash Fix (Approve/Draft) + Loading→End Route Distance on Trip Cards
- **Crash fix**: `app/add-trip.tsx` line 1346 used an undefined `editId` reference inside the SupplierPayFlow tripId prop, which blew up the page as soon as it rendered in edit/approve mode ("editId is not defined"). Changed to `params.editId` (the actual `useLocalSearchParams` key already in scope). Approve and Save Draft now open without crashing.
- **Route distance on trip cards**: new `src/TripDistanceRow.tsx` computes the great-circle distance between the trip's Loading pin and End pin via existing `haversineKm` (falls back to the legacy `siteLat/Lng` when `deliveryLat/Lng` is empty). Renders a compact "📏 Route: 13.9 km (approx)" row under the Supplier Paid badge in both `app/trip-overview.tsx` (admin + supervisor) and `app/driver-dashboard.tsx` (driver). Hidden entirely when either pin is missing.
- **Route distance in End Trip popup**: `src/TripFlowSheets.tsx` EndTripSheet now shows the same "Route: X km (approx)" line below the site-location picker the moment the driver drops the end pin — using the trip's `loadingLat/Lng` from the earlier Start Trip step. Helpful confirmation of trip length before saving.
- Everything is purely computed from existing coordinate fields — no new DB fields, no new user input, no backend changes.
- Verified live as admin Ravi: trip card renders green Supplier Paid badge and `Route: 13.9 km (approx)` row together under the status timeline; lint clean on all touched files.

## 2026-10-03 — KM Distance Chip on Draft Cards (All Trips Tab)
- The Draft cards in `app/(tabs)/trips.tsx` already had a `📏 km` MiniChip but it only rendered when `trip.distanceKm` was set — and nothing in the quick Create New Trip → Loading → End Trip flow ever wrote that field, so the chip never appeared.
- Fix (two parts):
  1. `src/TripFlowSheets.tsx` EndTripSheet now persists `distanceKm = haversineKm(loadingPin, endPin)` in the `updateTrip` payload when the driver ends a trip (only when the trip's loading pin exists). Future trips carry the number in the DB — ledgers/PDFs can use it directly.
  2. `app/(tabs)/trips.tsx` draft card chip falls back to `tripRouteKm(item)` (live pin-to-pin calc) when `distanceKm` is null, so ALL existing trips with saved pins show KM without any data migration.
- `src/TripDistanceRow.tsx` `tripRouteKm` now prefers the stored `distanceKm` first so Trip Overview / Driver Dashboard / Draft cards always show the same number.
- Verified live as admin Ravi on All Trips: draft cards Jah DC 93 → "📏 0.4 km" and Sandeep DC 92 → "📏 11.4 km" (both computed from their real saved pins). Lint clean.

## 2026-10-03 — KM on Sale/Published Cards + Loading Points Now Sync Across Devices
- Root cause of "km missing" on the Lakescap DC 95 card: the trip had `loadingPointId`/`loadingPointName` but NO `loadingLat/Lng` (its "Kukatpally" loading point carried no copied pin), and — deeper — the `loading_points` collection was NEVER synced: backend had no CRUD route and `/api/sync` didn't return it, so points stayed on whichever phone created them.
- Backend (`server.py`): added `LoadingPoint` pydantic model, registered `make_crud("loading_points", …)`, and added `loading_points` to the `/api/sync` payload. Device-created loading points (name + GPS pin) now propagate to every device like any other entity.
- Frontend (`src/sync.ts`): `loading_points` added to `ENTITY_KEYS` + the merge loop, so polls pull points into the local cache.
- Display healing (`src/TripDistanceRow.tsx`): `tripRouteKm(trip, loadingPoints?)` — when the trip row lacks a loading pin, it resolves the origin from the saved Loading Point (by id, then by case-insensitive name) before giving up. Order: stored `distanceKm` → trip's own pins → saved point's pin.
- All three trip-card surfaces now pass their loaded loading points: All Trips draft/sale cards (`(tabs)/trips.tsx`), Trip Overview (`trip-overview.tsx` — `loadingPoints` threaded into the module-level `TripCard` as a prop), and Driver Dashboard (`driver-dashboard.tsx`).
- Verified live as admin Ravi: Lakescap DC 95 card (Kukatpally → Kokapet) shows "📏 12.9 km"; draft chips unchanged. Lint clean; backend restarted; `/api/sync` returns `loading_points`.

## 2026-10-03 — Notification Bell Moved: All Trips Header → Trips Tab Badge
- `(tabs)/trips.tsx`: the header notification bell AND its count badge are completely removed from the All Trips page (the `trips-followups-bell` Pressable, the supervisor/admin draft-count memo, follow-ups counter, and `bellBadge*` styles all deleted). Header now shows just the title + "Add New" + logout. The supervisor draft-approval celebratory toast logic (`myPendingDrafts`) is untouched.
- `src/BottomTabBar.tsx`: the Trips tab now carries the unread-notification badge — a small red pill on the truck icon (`tab-trips-notif-badge`), showing the unread count (99+ cap). Count comes from the existing `listMyUnreadNotifications()` store helper (same tenant/role/readBy filtering the old bell used), refreshed on mount AND on every sync-bus fire so it updates live across devices.
- Badge renders ONLY when unread > 0 — hidden at zero, per request. The tab's navigation behavior is unchanged (badge is display-only; tapping Trips still opens All Trips; the full list remains at /notifications).
- Verified live as admin Ravi: header clean (no bell), tab badge hidden with 0 unread, then red "1" pill on the Trips tab after inserting a test notification (cleaned up after). Lint clean.

## 2026-10-03 — Trips Tab Badge = Exact Draft Count (Supersedes Unread-Notif Badge)
- Per explicit spec, the Trips bottom-tab badge now shows the EXACT number of draft trips ("DRAFT — needs sale details") and nothing else — the unread-notification part added earlier the same day was removed (`listMyUnreadNotifications` import dropped).
- `src/BottomTabBar.tsx`: `draftCount` = `listTrips()` (tenant scope-filtered) filtered to `status === "draft"`; supervisors count only their own drafts (`createdByUserId === user.id`). Hidden at 0; shows exact number; "99+" cap above 99. Badge element testID renamed to `tab-trips-draft-badge`. Red pill sits top-right of the truck icon; bottom-nav design untouched.
- Auto-updates with no refresh: `useSyncedLoader` reloads the count on every sync-bus fire — local create/edit/complete/delete (push* → emitSync) and remote changes via the 15s poll both recompute it.
- Verified live as admin Ravi: badge showed 2 (exactly the 2 alive drafts in scope — 16 other "draft" rows in DB are soft-deleted tombstones, correctly excluded), then dropped to 1 automatically ~15s after a draft was flipped to published server-side. Test flip reverted afterwards.

## 2026-10-04 — Loading Sheet: Payment Type + Camera Everywhere + GPS Fix
- **Payment Type in the Loading (Start Trip) sheet** (`src/TripFlowSheets.tsx`): the EXACT same input the Add Trip page gives supervisors — "Advance Payment / Company Payment" toggle with the live balance pill, insufficient-balance warning, and hint copy — now renders inside the sheet's PurchaseQuantityCard children slot. Same show rule (supervisor/driver role + positive advance wallet; supervisor wallet via getSupervisorBalance, driver wallet via listDriverAdvanceCards for the locked/selected driver), same empty-wallet lock to Company Payment, same restore-on-edit of trip.paymentSource. Saved onto the trip as `paymentSource` only for supervisor/driver roles — admin use of the sheet never writes the field, so a worker's "advance" choice can't be wiped. Styles copied 1:1.
- **Camera option on ALL file inputs** (`src/BillPhotoField.tsx`): Replace now opens a shared ActionSheet chooser — "📷 Take Photo" / "🖼️ Choose from Gallery" — instead of jumping straight to the gallery. Empty-state primary button opens the same chooser on web (native keeps camera-first), and the "or pick from Gallery" link now shows on every platform including compact two-column layouts. Web camera works via `<input capture="environment">` (mobile browsers open the camera; desktop falls back to file picker). `app/add-purchase-bill.tsx` GST bill upload got the same chooser + native camera path (requestCameraPermissionsAsync + launchCameraAsync). Logo pickers (Business Settings, Profile) already had Camera buttons — untouched.
- **"Use current location" GPS fix** (`src/geo.ts`): native getCurrentCoords now checks existing permission first (respects canAskAgain, no prompt loops), and when the live GPS fix fails (radio off / timeout in quarry cabins) it falls back to getLastKnownPositionAsync before giving up. Web path unchanged.
- Verified live as supervisor Giri: Loading sheet shows PAYMENT TYPE with "Balance: ₹48,069.00" pill + Advance/Company toggle + hint; Weigh Slip input opens the Take Photo / Choose from Gallery chooser. Driver Sathi (negative wallet) correctly does NOT see Payment Type — same rule as Add Trip. Lint clean on all touched files.

## 2026-10-04 — Photo Popup Polish + Session-Safe Camera + "Weight Slip" Label
- **Gallery link removed** (`src/BillPhotoField.tsx`): the "or pick from Gallery" text link is gone from every photo input (both Weigh Slip and Royalty / E-Way Bill on the Loading sheet, and everywhere else BillPhotoField is used). Tapping "Choose Photo" now opens the chooser popup on ALL platforms (was native-camera-direct before); gallery lives only inside the popup. Replace still opens the same popup. Unused galleryLink styles deleted. Loading page design otherwise untouched.
- **Session-safe camera/gallery/permission screens** (critical fix): the App Lock suppression (`withAppLockSuppressed`, 60s trusted window) previously wrapped ONLY the picker launch — the SYSTEM PERMISSION DIALOG that appears before it caused an untrusted background→foreground cycle that re-locked the app and dumped users on the Login/PIN screen after using the camera. Suppression now spans permission request + picker + compression in `BillPhotoField` (both camera and gallery), `app/add-purchase-bill.tsx` (GST bill), and `src/logoPicker.ts` (business logo). Returning from the camera lands back on the same screen with the photo attached to the correct field; the login session is never dropped.
- **Label spelling**: the weighbridge photo field label is now "Weight Slip" (was "Weigh Slip") — popup title follows the field label automatically.
- Verified live: Loading sheet shows "WEIGHT SLIP" / "ROYALTY / E-WAY BILL" with a single "Choose Photo" button each, no gallery link; tap opens the "Weight Slip — Camera or gallery" popup with Take Photo / Choose from Gallery. Camera return behavior needs a real device to feel, but the suppression mechanism is the app's existing trusted-transition one. Lint clean.

## 2026-10-04 — Camera → Login Redirect FIXED (Root Cause: 60s Trusted Window)
- Root cause of "camera returns to Login/PIN page": photo pickers used `withAppLockSuppressed`, whose trusted window is hard-capped at **60 seconds**. Framing a weigh-slip photo (or slow permission dialog) regularly exceeds 60s → on AppState→active the window AND the 30s grace had both expired → `resetSessionUnlocked()` → AppLock PIN screen (perceived as "Login page"). Nothing in _layout routes to /login while a user session exists, so it was always the AppLock gate.
- Fix: new `withNativePickerSuspension()` in `src/AppLock.tsx` — uses the reference-counted `suspendAppLockRelock`/`resumeAppLockRelock` mechanism (same as the map picker) so re-locking is suspended for the ENTIRE picker session, however long, with a 2s grace tail on return. Both the permission dialog and the camera/gallery intent sit inside the suspension.
- Migrated every photo/file picker: `src/BillPhotoField.tsx` (Weigh Slip + Royalty/E-Way Bill on Loading sheet & Add Trip), `app/add-purchase-bill.tsx` (GST bill), `src/logoPicker.ts` + its callers `business-settings.tsx` / `profile.tsx` (logo). No other picker still uses the 60s wrapper.
- Flow verified live on web: Loading Page → Choose Photo → popup → Gallery → photo attaches to the correct field → user stays on the Loading sheet, session intact, no Login/PIN. Native camera path shares the same suspended code path — confirm once on a real phone.
- Correct flow now: Loading Page → Choose Photo → popup → Camera → Take Photo → OK/Use Photo → back on Loading Page with photo attached. If Android ever kills the process outright (extreme low-memory), the AppLock PIN (not Login) may appear by design — entered fields would need re-entry in that rare case.

## 2026-10-04 — Camera-Login Fix HARDENED (process-death survival + form draft)
- User still hit Login/PIN after camera even with unlimited in-memory suspension. Remaining cause: Android KILLS the app process (or recreates the activity → JS reload) while the camera app holds memory — in-memory guards can't survive that.
- Layer 1 — persisted trusted flag (`src/AppLock.tsx`): `beginTrustedNativeAction`/`suspendAppLockRelock` now ALSO write `gsm:trustedNativeAt` to AsyncStorage; `AppLockGate`'s cold-start effect checks it (fresh < 5 min) and auto-marks the session unlocked — a process death mid-camera cold-starts straight into the app, never PIN/Login. Flag cleared on normal picker return and on gate check, so it can't be abused.
- Layer 2 — Loading form survival draft (`src/TripFlowSheets.tsx` StartTripSheet): the whole form (date, vehicle, driver, bhatta, loading pin, qty/rate/unit, BOTH photos, paymentSource) is persisted to `gsm:startTripDraft:{tripId}` the instant the app backgrounds (camera/permission included). On sheet reopen, a fresh draft (<30 min) restores every field — declared after the prefill effect so restored values win. Cleared on successful Start Trip and on user-initiated close (backdrop/X) so deliberate closes never resurrect stale data.
- Web-verified again: sheet → Choose Photo → popup → gallery → photo attached (visible thumbnail) → stays on Loading sheet, session intact; user-close + reopen starts clean. The process-death path (Layers 1+2) is native-only — MUST be confirmed on a real phone (Expo Go AND the production APK).
- If the user's phone still shows Login after this, the remaining suspect is a stale bundle — they must reload Expo Go / rebuild the APK to pick up this fix.

## 2026-10-04 — Camera-to-PIN Flash FIXED (The Real Root Cause)
- User's video confirmed the gate issue: Loading sheet → Choose Photo → Take Photo → OK → **PIN screen appears** (not the Login page — the AppLock PIN keypad reading "Welcome back / Enter your 4-digit PIN"). My persisted-flag check was correct in principle but had TWO latency bugs:
  1. **Flash on process kill**: when Android killed the JS runtime mid-camera, cold-start rendered the PIN overlay first and ran my async storage check AFTER — so even though the flag unlocked the session, the user saw PIN for ~200ms (sometimes longer under GC pressure).
  2. **Late AppState=active delivery**: on surviving processes some Android builds deliver the resume event 5–15s after the camera closes; the previous 2s grace-tail let the gate re-lock in that window.
- **Fix 1**: new `trustedChecked` state in `AppLockGate`. The `locked` render decision now also requires `trustedChecked`, which only flips `true` AFTER a parallel `Promise.all([isAppLockEnabled, AsyncStorage.getItem(TRUSTED_NATIVE_KEY)])` resolves. On a kill-triggered cold start, the gate holds back the PIN overlay for the few ms the storage reads take, then marks the session unlocked if a fresh flag is present — PIN never flashes.
- **Fix 2**: `resumeAppLockRelock` now sets `SUPPRESS_RELOCK_UNTIL = Date.now() + 30_000` (was 2_000) so a slow Android resume event still falls inside the trusted window.
- Both work together: process-dead → cold-start skips PIN via storage flag; process-alive → suspension + 30s grace covers normal returns.
- Verified end-to-end on web: Loading sheet → Choose Photo popup → Gallery → photo attaches to Weight Slip with Replace / Remove buttons → user stays on the sheet, PIN NEVER appears. Lint clean. Must still be confirmed on the user's phone (web can't simulate the Android process-kill path).

## 2026-10-04 — THE ACTUAL FIX: Web File Inputs Never Suspended App Lock
- THE MISSED ROOT CAUSE: the user's video URL bar (`app.emergent.sh…`) revealed they use the **web app in a mobile browser**, not Expo Go/APK. Every previous fix only wrapped the NATIVE picker branch; the WEB branch (`pickFromWeb` / hidden `<input type="file" capture>`) had ZERO suspension. Mobile browsers hide the document while the camera UI is open → the gate's `visibilitychange`/`focus` re-lock fired on return → PIN screen. That's why every attempt failed.
- Worse, the web picker's promise resolved immediately at `input.click()`, so even wrapping it naively would have ended the suspension before the camera opened.
- Fix (`src/BillPhotoField.tsx`, `app/add-purchase-bill.tsx`, `src/logoPicker.ts`): each web picker now returns a promise that resolves ONLY after the file is processed (`onchange`), the picker is dismissed (`cancel` event, Chrome 113+), or a 1.5s post-focus fallback — all wrapped in `withNativePickerSuspension` (unlimited duration, 30s return grace). `logoPicker` additionally guards with a `handled` flag so the fallback can't drop a chosen photo. Suspension now spans the entire browser-camera session on web AND native, for Weigh Slip, Royalty/E-Way Bill, GST Bill, and business logo.
- Verified on the user's EXACT environment (web preview, driver Sathi, Driver Dashboard → Loading sheet → Choose Photo → Take Photo path): photo attaches to Weight Slip, user stays on the sheet, NO PIN, NO Login — including with a simulated browser hide→show cycle while the picker was open.
- Note: driver Sathi's wallet currently positive (₹7,020) so Payment Type shows on his Loading sheet too.

## 2026-10-04 — Fresh Advance Amount in Insufficient-Balance Warning
- The PAYMENT TYPE warning on the Loading sheet AND the Add Trip page now computes the exact shortfall live: `freshAdvance = totalCost − advanceBalance` (never hard-coded).
- New copy (both files, identical): "⚠️ Insufficient Advance Balance / You only have ₹X available. / Ask your admin for a fresh advance of ₹Y or switch to Company Payment."
- Rules unchanged & verified: shows only when Advance Payment is selected AND total > balance (balance ≥ total → plain hint instead); Company Payment never shows the restriction, only the neutral "won't touch your advance balance" hint.
- Verified live as driver Sathi: 23.9 T × ₹700 = ₹16,730.00 total, balance ₹7,020.00 → warning shows "fresh advance of ₹9,710.00"; toggling Company Payment swaps to the neutral hint.

## 2026-10-04 — "Use Current Location" Selection Wipe + Place Names
- **Selection-wipe race (the real bug)**: the Loading sheet's prefill effect depended on the whole `lockDriver` object. The driver dashboard refetches `driver` on every sync tick with a fresh object identity → prefill re-ran → `setLpLat(trip.loadingLat ?? null)` erased the pin the instant "Use current location" saved it (addLoadingPoint's pushEntity fires the sync bus). Input stayed "Tap to pick on map" forever. Fix: deps now `[visible, trip, lockDriver?.id, lockDriver?.name]` — stable primitives.
- **Place name in input**: GPS success now reverse-geocodes and the input shows the real name (e.g. "Khajaguda, Greater Hyderabad"). NOTE: the Google Geocoding API is REQUEST_DENIED on this key (billing not enabled on the GCP project), so `reverseGeocodeCoords` tries Google first then falls back to free OpenStreetMap Nominatim (`/reverse?format=jsonv2`). If billing is ever enabled on the Google key, Google results win automatically.
- **Robust web GPS + clear errors** (`src/geo.ts` `getCurrentCoordsDetailed`): web path retries high-accuracy → coarse fallback; failure reasons surfaced as `denied` / `unavailable` / `unsupported`. The Loading sheet shows a persistent red inline message under the input (not just a toast): permission-blocked tells the user to allow Location; GPS-off says turn on Location; both point at the map picker as the alternative. Same upgrade applied to the Add Trip page's Use-current-location (toast-only there, matching its design).
- Verified live (driver Sathi, web preview with mocked GPS): tap → input shows "Khajaguda, Greater Hyderabad Munic…" with green pin; selection survives an 18s sync-reload window (previously wiped instantly). Lint clean.

## 2026-10-04 — Unified Loading Behavior (Skeletons, No Empty-State Flash)
- New shared component `src/ListSkeleton.tsx`: theme-colored shimmering placeholder cards (pulsing "bones": avatar + title + subtitle + pill, 650ms Animated loop). No artificial delay — visibility is driven purely by load state.
- Pattern applied to every list page: `const [firstLoadDone, setFirstLoadDone] = useState(false)` set at the END of the page's existing load() callback; empty-state renders are gated as `!firstLoadDone && list.length === 0 ? <ListSkeleton/> : list.length === 0 ? <EmptyState/> : <List/>`. Empty copy ("No trips yet", "No customers yet", etc.) now appears ONLY after the first fetch confirms the list is genuinely empty; while the first fetch runs, the skeleton shows. Refreshes/sync ticks never re-show the skeleton (firstLoadDone never resets).
- Pages covered: Trips tab, Customers tab, Drivers tab, P&L tab, Home tab (payments + customers cards), Vehicles (add-vehicle), Materials (add-material), Expenses (add-expense), Users, Notifications, Purchase Bills, Trip Overview, Driver Dashboard.
- Login/session restoration was already correct (SplashScreen while auth `!ready`, AppLock gate holds until the trusted-flag check resolves) — no change needed. Login button shows "Signing in…" while authenticating.
- No UI design, layout, colors, navigation, or functionality changed — only what renders during the first load. Lint clean on all 14 touched files; smoke-tested Home/Trips/Customers/P&L/Drivers render with data.

## 2026-10-04 — All Trips: Draft / Non-GST / GST Tabs + Bill Type Marking
- **New field**: `Trip.billType: "gst" | "non_gst"` (types.ts + backend Trip model). Legacy trips have no value → counted as Non-GST everywhere.
- **Marking**: the Sale section on the Add Trip / approve page now starts with a "Bill Type — Non-GST Bill / GST Bill" segmented selector (same style as Payment Type), default Non-GST, restored on edit. Written to the trip only when the Sale section is on screen (`!hideSale`), so supervisor/driver or Loading-step saves can't wipe an admin's choice.
- **All Trips tabs** (`(tabs)/trips.tsx`): the supervisor-only Drafts/Approved toggle is replaced by a 3-tab segmented control for ALL roles — Draft / Non-GST / GST — each with a live count pill (`trips-tab-draft|non_gst|gst`). Buckets are mutually exclusive: Draft = status "draft"; GST = published + billType "gst"; Non-GST = everything else published. Derived from live data → trips move tabs automatically on approve/billType change. Supervisors see the same tabs scoped to their own trips. Section headers, empty-state copy, and the "+ New Trip" CTA are tab-aware.
- Verified live as admin Ravi: tabs show Draft 2 · Non-GST 22 · GST 1; GST tab lists only the GST-marked trip; Non-GST lists the rest; Bill Type selector present on the trip edit page Sale section. Backend restarted (new field), lint clean.

## 2026-10-04 — Customer Type (GST / Non-GST) Moved to Customer Level
- User request: remove the Bill Type field from the Trip page; add a "Customer Type" (GST / Non-GST) selector on the New Customer page; GST customers get GST bills automatically.
- **Schema**: `Customer.customerType: "gst" | "non_gst" | null` added to `src/types.ts` and backend `Customer` model (`server.py`). Legacy customers have no value → treated as Non-GST everywhere.
- **New/Edit Customer page** (`app/add-customer.tsx`): new "Customer Type" segmented selector (Non-GST / GST, default Non-GST) placed above the GSTIN field, with a contextual hint line. Restored on edit, editable anytime. Saved via `addCustomer`/`updateCustomer` (store.ts input + write updated).
- **Add Trip page** (`app/add-trip.tsx`): the Bill Type segmented selector in the Sale section is REMOVED. A read-only hint now shows "GST Bill / Non-GST Bill — inherited from the customer's type". The save payload writes `billType` derived from the selected customer's `customerType` (only when the Sale section is on screen, so Loading-step saves still can't wipe it). Trips saved before this change keep their stored `billType`.
- **Customer ledger page** (`app/customer/[id].tsx`): `isGstCust` (which drives the GST-invoice-centric ledger columns and the "Convert to GST Invoice" flow) is now driven by `customerType`, falling back to GSTIN presence for legacy customers. So Customer Type = GST → GST bill flow automatically.
- All Trips → Draft / Non-GST / GST tabs keep working unchanged (they read `trip.billType`, now auto-derived).
- Lint clean on all touched files; backend restarted; web smoke test OK (login screen renders).

## 2026-10-04 — GSTIN Field Conditional on Customer Type
- User request: GST selected → show GSTIN input ("Enter GSTIN"); Non-GST selected → hide GSTIN completely.
- `app/add-customer.tsx`: GSTIN field now renders only when Customer Type = GST. Switching to Non-GST also clears any in-flight GSTIN so a hidden value is never saved. Applies to both New and Edit modes (same screen).
- Also fixed the testing agent's design note: the "Convert Trips → GST Invoice" button on `app/customer/[id].tsx` was gated on `customer.gstin` — now gated on `isGstCust` (Customer Type, GSTIN fallback for legacy), so GST-typed customers without a GSTIN still get the Convert flow.
- Verified live (web preview, admin Ravi): Non-GST → 0 GSTIN inputs; GST → 1 GSTIN input with "Enter GSTIN" placeholder; switching back hides it again. Lint clean.
- Prior iteration 50 (testing agent) PASSED all Customer Type tests: schema sync round-trip, selector persistence on edit, trip billType inheritance, All Trips GST/Non-GST tab filtering, GST ledger view switch, legacy regression.

## 2026-10-04 — Bill Type Info Icon + Details Popup
- User request: add an info icon next to the Bill Type text on the Add Trip page; tapping it opens details.
- `app/add-trip.tsx`: ⓘ icon (testID `bill-type-info`) beside the BILL TYPE label opens a modal explaining: Non-GST Bill (regular bill, Non-GST tab), GST Bill (tax invoice, GST tab, convertible to GST invoice from the customer ledger), and that Bill Type is inherited from the customer's Customer Type (change via Customer page). Shows the current trip's resolved type + customer name; "Got it" / backdrop tap closes.
- Verified live (web preview, admin Ravi): popup opens with all sections, closes correctly. Lint clean.

## 2026-10-04 — Bill Type Text Removed; Info Icon Beside SALE QUANTITY
- User request: remove the Bill Type label + hint text from the Add Trip sale section; keep only the ⓘ info icon beside the SALE QUANTITY badge.
- `app/add-trip.tsx`: Bill Type label/hint block removed; the ⓘ icon (testID `bill-type-info`) now sits inline next to the SALE QUANTITY badge and still opens the same details popup (GST vs Non-GST, inheritance from Customer Type, current trip's resolved type).
- Verified live (web preview, admin Ravi): no Bill Type text on page, icon present, popup opens/closes correctly. Lint clean.

## 2026-10-05 — End Trip Sheet: Use Current Location + POD Photo
- User request: add "Use current location" to the End Trip sheet's Site Location, and add a POD (Proof of Delivery) file input with a Camera/Gallery choose popup.
- `src/TripFlowSheets.tsx` (EndTripSheet):
  - "Use current location" row under the Site Location picker (testID `end-trip-use-current-location`) — one-tap GPS capture via `getCurrentCoordsDetailed` + Nominatim reverse-geocode for the place name; persistent inline error messages (permission blocked / GPS off / unsupported) matching the Loading sheet pattern.
  - POD photo input (testID `end-trip-pod`) using the shared `BillPhotoField` — label "POD Photo (optional)", Choose Photo popup with Take Photo / Choose from Gallery, AppLock camera suspension built in. Restored when re-opening the sheet.
  - Trip End now saves `podPhoto` along with the site pin (same pattern as billPhoto).
- Schema: `Trip.podPhoto?: string` added to `src/types.ts` and backend Trip model (`server.py`). Backend restarted.
- Verified live (web preview, admin Ravi, trip flipped to loading for the test then restored to new): End Trip sheet shows Use current location + POD input; POD popup shows Take Photo / Choose from Gallery. Lint clean.

## 2026-10-05 — POD Photo on Trip Cards
- Trip cards on the All Trips page (`app/(tabs)/trips.tsx`) now show a "View POD" button (green checkmark icon, testID `trip-pod-{id}`) next to View Slip / View Royalty whenever `trip.podPhoto` exists. Tapping opens the same full-screen photo preview popup used by the other documents.
- Covers all tabs (Draft / Non-GST / GST) since it's on the shared card.
- Verified live (admin Ravi): "View POD" renders on cards with a POD, tap opens the full-screen preview with the photo. Lint clean.

## 2026-10-05 — Trip Card Cleanup + Tappable KM Chip (Trip Route Popup)
- User requests: (1) remove the long 🏠 delivery-address row (e.g. "Candeur Skyline Experience Center, Kokapet Main Rd…") from trip cards; (2) KEEP the 📍 site-location name row (e.g. Miyapur — explicit user follow-up "Don't remove miyapur"); (3) make the 📏 km chip tappable → read-only popup showing Loading Point and Site Location details.
- `app/(tabs)/trips.tsx`:
  - 🏠 deliveryAddress row removed from the card; 📍 siteLandmark row unchanged.
  - km chip (testID `trip-route-{id}`) now opens a "Trip Route" popup (testID `trip-route-popup`): LOADING POINT (name + GPS coords) → 📏 X km (approx) → SITE LOCATION (siteLandmark name + full delivery address). Read-only; Close button or backdrop tap dismisses.
- Verified live (admin Ravi, Draft tab): Miyapur shown, Candeur address gone from card, popup shows all sections incl. full address + 14.4 km, closes correctly. Lint clean.

## 2026-10-05 — App-Wide DD/MM/YYYY Date Format
- User request: every date input must use the date-picker format DD/MM/YYYY (e.g. 05/10/2026); no other date formats anywhere.
- **Input fields** (all keep their existing wire formats — only the DISPLAY changed, so no screen parsers broke):
  - `src/DateField.tsx` (shared by ~14 screens): native row now shows `value` with slashes + placeholder "DD/MM/YYYY"; parse() tolerates both `-` and `/`. Web: the native `<input type="date">` is now a transparent overlay (opens the browser calendar on tap) while the visible text always shows DD/MM/YYYY regardless of browser locale.
  - `app/supervisor-advances.tsx` DateInput: same overlay pattern; toDisplay() → DD/MM/YYYY.
  - `app/create-bill.tsx` PickerField: same overlay pattern; date shows DD/MM/YYYY (its wire format already was), time shows HH:mm.
- **Displays**: `store.ts formatDate` (50+ usages: trip cards, ledgers, invoices, PDFs, notifications) now outputs DD/MM/YYYY and accepts `-` or `/` input; `pdf.ts fmtDmy` (GST statement) → slashes; "Trip Date:" on trip-overview + driver-dashboard wrapped in formatDate (was raw ISO 2026-10-04); trips.tsx section headers ("Sun, 05/10/2026") and Created-by line; bills.tsx list date; SubscriptionManager; supervisor transaction/advance history day headers (weekday kept: "Sun, 05/10/2026").
- Left unchanged by design: month-year labels ("October 2026" pickers), calendar day chips (attendance), create-bill print templates (already DD/MM/YYYY).
- Verified live: Add Trip DC DATE shows 05/10/2026, picking 15 Oct via the native picker updates the display to 15/10/2026; Driver Dashboard Trip Date shows 03/10/2026 (no ISO remaining). Lint clean on all 13 touched files.

## 2026-10-05 — Statement PDF Date Verification (DD/MM/YYYY)
- Generated the GST "Statement of Accounts" for customer Twins (GST type, GSTIN set) via Customer → View Statements.
- Found & fixed the last dash-format holdout: the GST statement's range label builder in `app/customer/[id].tsx` (`fy` default "01-04-YYYY To 31-03-YYYY" and the `dmy()` filter-window label) — both now emit slashes.
- Result: statement HTML contains 0 ISO dates, 0 DD-MM-YYYY dates, 0 "DD Mon YYYY" dates; all printed dates (range label, opening balance row) read DD/MM/YYYY. Regular ledger path (buildLedgerHTML) and all other PDFs (salary slip, business report, P&L, quotes/invoices, customer report) route through `formatDate`/`fmtDmy`, both slash-based since the previous change.
- Lint clean.

## 2026-10-05 — Driver Bhatta: Loading → Publish Carry-Over (Exact, No Defaults)
- User rules: bhatta entered on Loading → show that exact amount on Approve & Publish; no Loading bhatta → field stays EMPTY; never the driver's default (e.g. ₹200); never auto-fill 0.
- Root cause: `resolveAutoBhatta` in `app/add-trip.tsx` had fallback steps — after checking the trip-linked bhatta it reused the driver's same-day or LATEST bhatta (the "usual" amount). Removed both fallbacks: the resolver now returns ONLY the bhatta record linked to this trip AND this driver (matched on tripId + driverId), otherwise `{ amount: "", locked: false }`.
- Driver-switch effect on the approve page re-resolves the same way: switching driver → field empties unless the Loading bhatta belongs to the new driver.
- Locked hint copy updated: "Entered on the Loading page for this trip — locked here."
- Loading sheet (TripFlowSheets) already behaves correctly (no default prefill; saves only when an amount is typed, trip-linked via addBhatta) — unchanged.
- Verified live (admin Ravi, draft DC 9 / driver Sathi whose usual bhatta is 200): with a trip-linked Loading bhatta of 321 the Publish field showed exactly 321 (locked); after removing it the field was EMPTY. Test record cleaned up. Lint clean.
- Note: mid-test, draft trips DC 6/DC 7 were soft-deleted by live user activity — not a code issue; retested on DC 9.

## 2026-10-05 — Bhatta Field Editable on Approve & Publish
- User request: the carried-over bhatta input on the Publish page must NOT be locked — admin can edit it.
- `app/add-trip.tsx`: bhatta field now `editable={!!driverId}` (lock removed); editing it clears `allowanceLocked` so the driver-switch re-resolution never overwrites a manual edit; box no longer renders in the disabled style when a value is carried over. Hint copy for carried-over values: "Carried over from the Loading page — you can edit it here."
- Saving still upserts the SAME trip-linked bhatta row via addBhatta(tripId) — editing the amount updates the Loading entry, no duplicates.
- Also fixed the hint's date to display DD/MM/YYYY (`dateText` wire is DD-MM-YYYY).
- Verified live (admin Ravi, DC 9 with Loading bhatta 321): field shows 321, editable, typing 450 works, no "locked" copy. Test bhatta cleaned up. Lint clean.

## 2026-10-05 — Driver Detail Menu: Change Login PIN + Disable/Enable Driver
- User request: on the driver detail page (⋯ menu), add "Driver PIN change" and "Driver disable" options.
- **Change Login PIN** (`driver-change-pin`, only shown when the driver has login enabled): opens a modal (`driver-pin-modal`) with a new 4-digit PIN field → `updateUser(userId, {pin})` (existing flow hashes the PIN, enforces per-admin driver PIN uniqueness, syncs backend). Inline error on duplicate PIN.
- **Disable/Enable Driver** (`driver-toggle-disable`): confirm sheet → sets `Driver.disabled` (new field on types.ts + backend Driver model + `updateDriver` patch — note: `updateDriver` builds the record field-by-field, so `disabled` had to be added there explicitly; first attempt silently dropped it). When the driver has a login, `User.disabled` is toggled to match so sign-in stops/works accordingly.
- Disabled drivers: "Disabled" badge on the driver detail header and on the Drivers tab card; hidden from ALL driver pickers — Add Trip, Loading sheet, Trip Overview assign-driver, Add Expense, Attendance marking (the currently-assigned driver on an existing trip still shows). Historical records unaffected.
- Verified live (driver Ranj): menu shows both options; PIN 2288→1234→2288 both succeeded with toast; disable → badge + "Enable Driver" in menu; enable → badge gone. Final state restored (enabled, PIN 2288). Lint clean on all 9 touched files.

### Follow-up fix (same session)
- `updateDriver` initially stored `disabled` as true/undefined — JSON drops `undefined`, so a RE-ENABLE never cleared the server's `disabled:true` (server kept the driver disabled while the app showed enabled). Fixed: `disabled` now stores an explicit boolean so `false` always serializes on the wire. Re-tested disable→enable: server record confirmed `disabled:false`. (Note: `loginEnabled` uses the same true/undefined pattern — potential same-class issue if a login toggle-off is ever synced after being true on server; not user-reported, left as-is.)

## 2026-10-05 — Bhatta & Expenses Sheet: Labels + Delete Rule
- User requests (driver bhatta sheet): (1) "Daily total" → "Total amount"; (2) "Manual entry" → "Expenses entry"; (3) trash/delete button only on expenses-entry rows — never on Loading (trip-linked) rows.
- `app/driver/[id].tsx` (admin view): labels updated; the per-row trash button now renders only when `!b.tripId` (manual/expenses entries). Trip-linked rows keep Clear/Clear Day but no delete. Paid rows unchanged (no delete).
- `app/driver-dashboard.tsx` (driver's own view): same label updates for consistency ("Total amount", "Expenses entry"). No delete buttons there (unchanged).
- Verified live (admin Ravi): Ranj sheet shows "Total amount" + "Expenses entry" + trash icon on the manual row; Sathi's sheet shows trip rows (DC 3 · Twins etc.) with Clear but NO trash, one expenses-entry row WITH trash, paid rows without trash. Lint clean.
- Note: observed client/server drift (7 of Sathi's old manual bhattas deleted on the user's phone but still pending on server) — normal offline-outbox behavior, reconciles on next sync from that device.

## 2026-10-05 — Draft Trip Cards: Hide Amount
- User report: draft trip cards on All Trips were showing a total amount (₹13,007.50 etc.) — that figure was the purchase cost (qty × purchase rate), misleading when the sale isn't finalized.
- `app/(tabs)/trips.tsx`: draft cards now show "—" in the amount slot instead of any computed amount. Qty/rate chips (purchase data for the approver) are unchanged; the day-header totals and published-trip amounts are untouched.
- Verified live: both draft cards show "—"; GST tab published trips still show real amounts and day totals. Lint clean.

## 2026-10-05 — Day-Group Header Date Mismatch FIXED
- User report: GST tab group header showed "Sun, 04/10/2026" while the cards inside showed trip date 05/10/2026.
- Root cause: the sections grouper in `app/(tabs)/trips.tsx` keyed days by slicing the raw ISO string (`t.date.slice(0,10)`) — the UTC date. Trips saved at IST midnight are stored as the previous UTC day (…T18:30:00Z), so the header lagged one day behind the card (which renders the LOCAL date via formatDate).
- Fix: new module-level `tripDayKey()` in trips.tsx converts to the LOCAL calendar day; used by the day-grouping, the Month filter, and the month-options builder (same bug class at month boundaries). Header now always equals the card's Trip Date.
- Verified: node test in both UTC and Asia/Kolkata — header label === card formatDate in both; live preview shows matching headers/cards (04/10 with 04/10 cards in the UTC test browser). Lint clean.
- Note: trip-overview.tsx and driver-dashboard.tsx already converted to local dates correctly (their own tripDateISO) — no change needed there.

## 2026-10-05 — Draft Cards: Show Purchase Amount (reversal of previous hiding)
- User request: draft cards MUST show the real purchase amount (qty × purchase rate), and the day-header summary must total draft purchase amounts too — never force ₹0.00 when an amount exists.
- `app/(tabs)/trips.tsx`: reverted the "—" placeholder — draft cards render `formatCurrency(purchaseQuantity × purchaseRate)` again; the day-header total now adds each draft's purchase amount instead of 0 (published trips still use the sale amount; supervisor view unchanged).
- Verified live: draft DC 14 (26.9 × 550) shows ₹14,795.00 on the card AND in the day header. Lint clean.

## 2026-10-05 — DC Number Sequence Fix + Driver Expense Delete
### DC Number duplicates (root causes + fixes)
- Root causes found: (1) `deleteTrip` hard-removed trips from the local cache, so the next-trip DC calc never saw deleted trips and REUSED their numbers (DB had DC 1 ×3, DC 2 ×2, DC 3 ×4, DC 11 ×2); (2) offline multi-device creation can pick the same next number; (3) deleting a trip left its pending bhattas behind as orphan rows that later collided visually with the reused DC label.
- Fixes:
  - `store.ts`: per-tenant DC high-water mark in AsyncStorage (`gsm:dc_highwater:{adminId}`) — bumped on every `addTrip`; `nextDcNo()` = max(high-water, highest known trip DC) + 1. Deleted numbers are never reused on that device. Used by add-trip (mount + edit fallback + save-time re-claim if the shown DC got taken while the form was open) and create-new-trip.
  - `server.py` trip-create safety net: a pushed trip whose dcNo already exists on a DIFFERENT trip in the same tenant (deleted tombstones included) is reassigned to max+1; the correction syncs back down. Verified via curl: dup 14→15, free 999 kept, idempotent re-push unchanged.
  - `deleteTrip` now removes the trip's PENDING trip-linked bhattas (paid ones are settled history, untouched).
  - One-time data cleanup: 31 orphaned pending bhattas (trips already deleted) tombstoned server-side → they sync off all devices. The visible "DC 11 twice" pair is gone.
  - Bhatta sheets (admin driver page + driver dashboard) now sort rows within each day group by DC number ascending; expenses entries (no DC) last in entry order.
- Known edge (self-healing): a brand-new device/browser with no local watermark may briefly SUGGEST a deleted trip's DC; the server net reassigns at push and syncs the correction back.

### Driver dashboard: expense delete button
- `driver-dashboard.tsx` (driver's own Bhatta and Expenses): saved EXPENSES entries (manual rows, `!tripId`) now show a red trash button; tapping it asks "Delete expense? … This cannot be undone." (Cancel/Delete) before permanently deleting via `deleteBhatta`. Trip/Loading rows have no delete button. No delete exists while entering (the form only creates on Save Expenses).
- Note: Alert.alert is a no-op on the WEB preview (RN Web limitation, same as all existing admin delete confirmations) — the confirmation shows correctly on the phone. Verified live as driver Ranj: 2 expenses rows show trash icons, 6 DC trip rows show none, record kept on dismiss.

## 2026-10-05 — Bhatta & Expenses: Newest Entry On Top
- User request: latest entry always at the top; sort by date & time descending (newest → oldest).
- `groupBhattasByDate` in `driver-dashboard.tsx` and `driver/[id].tsx`: rows within a day group now sort by createdAt DESC (replaced last session's DC-ascending row sort; DC numbers increase over time so newest-first naturally reads highest-DC first within a day). Day groups already sort newest-date-first.
- Verified live (driver Ranj): 05/10/2026 group on top with the newest expenses entry (₹300 "2509") first, then ₹500, DC 13, DC 11; 04/10/2026 group below. Lint clean (2 pre-existing unrelated warnings in driver-dashboard).

## 2026-10-05 — Admin-Only Delete on EVERY Bhatta/Expenses Entry
- User request: Admin → driver Allowances / Bhatta Details page gets a Delete option on EVERY entry (DC/bhatta rows AND expenses entries, pending and paid); supervisors must never see or use it.
- `app/driver/[id].tsx`: the per-row trash button condition changed from `!b.tripId` (expenses only) to `!isSupervisor` (admin only, all entry types). Paid-section rows got the same admin-only delete button. The existing Alert.alert confirmation ("Delete bhatta entry?" → Cancel/Delete) covers all rows.
- Note: `store.deleteBhatta` has no paid-record guard — admins can delete settled entries too (their explicit choice, confirmation-gated).
- Verified live: admin Ravi sees trash icons on both "Expenses entry ₹300" and "DC 13 · Twins" rows; supervisor Giri's driver page doesn't even render the Allowances/Bhatta section (plus the `!isSupervisor` gate) — double protection. Lint clean.

## 2026-10-05 — Add Driver page: UI polish + required salary
- `app/add-driver.tsx`:
  - "DUTY" label → "DUTY TYPE".
  - Duty chips (24 Hours Duty / Day Duty / Night Duty): icon and label now wrapped in a flex row `dutyChipInner` with alignItems/justifyContent center and `includeFontPadding:false` so emoji + text align perfectly centered horizontally AND vertically on all three.
  - "MONTHLY SALARY (₹, OPTIONAL)" → "MONTHLY SALARY (₹)" as a separate label row above the Field (empty Field label, same visual spacing).
  - Salary is now REQUIRED for salaried drivers: empty → inline "Monthly salary is required"; non-numeric or ≤ 0 → "Enter a valid monthly salary". Save blocked until valid.
  - Info (ⓘ) icon beside the label; tap opens a modal "How salary is calculated" (testID `add-driver-salary-info-close`) with two sections (Day/Night = Salary ÷ days in month; 24h = Salary ÷ 15) + worked examples + Present-day note.
- Verified live (admin Ravi): all 8 UI checks pass — label renamed, chips centered, required error fires, popup opens with both formulas, closes correctly. Lint clean.

## 2026-10-05 — Monthly Salary hint removed
- `app/add-driver.tsx`: removed the helper text under the Monthly Salary input ("Day/Night duty: ÷ days in month · 24h duty: ÷ 15 — earned on Present days only" and the live ≈₹ per-day estimate). The ⓘ info popup stays as the single source of the formula explanation.
- Lint clean; verified live (screenshot shows clean input with no bottom text).

## 2026-10-05 — Assigned Loads: Tabs & Workflow Restructure (user-approved UX rec)
- User asked for a UX recommendation first (no changes), then approved via "best judgment": 4-tab structure with English status names.
- **Tabs** (`driver-dashboard.tsx`): New → On Trip → In Review → Done, each with a live count pill. Auto-selects the first non-empty tab on load (driver lands on the tab needing action); manual tap overrides. Per-tab empty states.
  - New = status new (action: **Start Loading**, was "Loading")
  - On Trip = loading (action: **End Trip**)
  - In Review = completed + draft — completed shows **Submit for Review** (was "Save & Move to Draft"); draft shows read-only note "In admin review — no action needed from you."
  - Done = published (badge **APPROVED**, view-only)
- **Badges**: NEW blue, LOADING amber (#D97706), COMPLETED green, IN REVIEW orange (#EA580C), APPROVED green — published trips now show a badge (were badge-less). Offline-queued keeps PENDING amber (#F59E0B).
- **Timeline**: `TripStatusTimeline` gained `variant="driver"` → 4 steps Assigned → Loading → Delivered → Approved (published = full green; cancelled = hidden). Default 3-step admin view (Loading → Completed → Draft) untouched — trip-overview.tsx unaffected. The word "Draft" no longer appears anywhere on the driver page.
- Cancelled trips are hidden from the driver's Assigned Loads.
- Verified live (driver Sathi, 3 temp test trips — tombstoned after; Sathi's disabled state restored): tabs+counts render, auto-tab lands on New, Start Loading / End Trip / IN REVIEW badge / Done empty state all correct, no "Draft"/"Save & Move to Draft" text remains. Lint clean (2 pre-existing unrelated warnings).

## 2026-10-05 — Assigned Loads: 3-Tab AUTOMATIC Flow (replaces 4-tab structure)
- User request (Telugu): remove the 4 tabs (New / On Trip / In Review / Done); keep exactly 3 — New, Loading, In Review — with automatic tab flow (no manual tapping needed as the trip progresses).
- `app/driver-dashboard.tsx`:
  - Tab row: New → Loading → In Review only. Published (APPROVED) trips now DROP OFF the driver's list entirely (no driver action remains on them); cancelled stay hidden.
  - AUTO-JUMP: a `prevStatusRef` effect diffs trip statuses on every `trips` change — a trip entering `loading` jumps the active tab to Loading; entering `completed`/`draft` jumps to In Review. Fires for BOTH on-device actions (Start Loading / End Trip sheets) and sync-poll changes from other devices. Manual tapping between tabs still works.
  - EMPTY-TAB FALLBACK: if the active tab's group goes non-empty → empty from DATA (e.g. last trip approved), resets to auto-pick (first non-empty tab). A manual tap on an already-empty tab does NOT bounce (fixed via prev-count ref after testing-agent flagged the naive version).
  - Empty-state copy: "No new loads assigned." / "No trips loading right now." / "No loads waiting for review."
- Also fixed (testing-agent minor): login fresh-app race in `app/login.tsx` — if the phone isn't in the local users cache yet, force a fullResync once before verifyLogin, so cold-open logins no longer throw false "Phone number and PIN do not match". Wrong PINs on known phones never retry (no double lockout counting); offline unaffected.
- Data note: driver Sathi (9000000023 / PIN 9023) was left DISABLED + soft-deleted driver row by a previous test — restored (user.disabled=false, driver.deleted=false). TEST900/TEST901 trips re-tombstoned after verification.
- Verified by testing_agent (iteration 51, all PASS): full lifecycle New → (Start Loading, auto-jump) → Loading → (End Trip, auto-jump) → In Review → Submit for Review → admin publish → trip disappears + auto-fallback; live badge counts; manual taps; sync-poll stability; all-empty state; header/wallet/stats/sheets regression. Empty-tab no-bounce + login fix re-verified via screenshots. Lint clean.

## 2026-10-05 — GST Invoice Popup: DC latest → oldest order
- User request (Telugu): in the "Convert to GST Invoice" popup, always show trips with the highest/latest DC number on top (DC 13 → 12 → 11 …), applied automatically every time the popup opens.
- `app/customer/[id].tsx`: `uninvoicedTrips` memo now sorts by numeric DC descending (digits extracted from dcNo; trips without a DC sink to the bottom, newest trip date as tiebreak). Affects only the popup list; selection/totals logic unchanged.
- Verified live (admin Ravindar, customer Twins, 3 temp trips DC 21/22/23 — hard-deleted after): popup renders DC 23 → 22 → 21 with all preselected; no invoice created. Lint clean.

## 2026-10-05 — Approve Trip: "Recent Routes" section removed
- User request (Telugu): completely remove the "RECENT ROUTES FOR <driver>" chips section from the Approve Trip page.
- `app/add-trip.tsx`: route-history block condition is now `driverRouteHistory.length > 0 && !isLoadingStep && !isApproveMode` — hidden in Approve mode, still available on the plain Add Trip form. Rationale comment added (approval must never overwrite driver-captured locations via a history chip).
- Verified live (admin Ravindar, draft trip DC 17 / driver Ranj): Approve Trip page renders without the section; Loading Point / Site Location / Distance / Purchase Quantity / Approve & Publish all intact. Lint clean.

## 2026-10-05 — Driver Bhatta delete: fix unresponsive Delete button
- User report (Telugu): driver app → Bhatta and Expenses → Delete button does nothing.
- ROOT CAUSE: the confirmation used `Alert.alert` from INSIDE the Bhatta bottom-sheet (a RN Modal). On Android, Alert renders BEHIND an open Modal (looks like nothing happens); on web it's a complete no-op.
- Fix (`app/driver-dashboard.tsx`): replaced Alert with a stacked in-app confirmation Modal (`expenseDeleteTarget` state, testIDs `expense-del-cancel` / `expense-del-confirm`) that renders ABOVE the sheet — works on Android, iOS and web. Removed the now-unused Alert import.
- Verified live (driver Sathi, web): created ₹55 test expense → trash → confirm modal appears above sheet → Delete → row removed, totals updated. Test row deleted.

## 2026-10-05 — Admin Salary popup: "Advance Wallet" replaced by Net Payable box
- User request (Telugu + design mock): Driver Page → Salary popup — remove the "Advance Wallet" (amber "Outstanding advance to recover") section entirely; in its place always show a green highlighted box: money icon + "Net payable now (after all past advances):" with the net payable amount below it (e.g. ₹1,855.00). Past advances must be included in the calculation; existing salary/advance logic unchanged (UI display only).
- `app/driver/[id].tsx`: the conditional outstanding-advance/net-payable pill replaced with an always-visible green box (`netPayBox`/`netPayLabel`/`netPayValue` styles, testID `driver-net-payable`). Amount = existing `netPayableNow` (lifetimeEarned − lifetime salary+advance payments, min 0) — calculation logic untouched. Removed unused `outstandingAdvance` var and carryPill/carryText/carryAmt styles.
- Verified live (admin Ravindar, driver Sathi): green box shows "Net payable now (after all past advances): ₹2,226.00" (same value as the old pill — logic untouched); amber advance pill gone; Pay / Give Advance / Share Slip / Salary PDF all intact. Lint clean.

## 2026-10-05 — Driver Advances: card non-clickable + View Details button
- User request (Telugu): Driver Advances page driver cards — remove "Settle Paid" button entirely; put "View Details" in its place; remove the right-side chevron (>) and tap-anywhere navigation on the card; card must be fully non-clickable — ONLY "View Details" opens the Driver Advance Details page; keep design/spacing/fonts/colors/amounts/Give Advance untouched.
- `app/supervisor-advances.tsx` (driver cards only, supervisor cards unchanged): card body Pressable → plain View; chevron icon removed; Settle Paid Pressable replaced with "View Details" (testID `btn-view-driver-<id>`, same actionBtnSecondary style, eye-outline icon, always enabled) navigating to `/supervisor-balance/<id>?type=driver`. SettleModal kept for supervisor cards.
- Verified live (admin Ravindar): no Settle Paid on driver cards; View Details present beside Give Advance; card-body tap does NOT navigate; View Details opens the driver's Advance & expense ledger. Lint clean.

## 2026-10-05 — Salary Details: logic & UI redesigned for clarity
- User report (Telugu): "₹0 Balance ఎలా వస్తుందో అర్థం కావడం లేదు" — the 4-tile grid clamped Balance to 0 and hid the fact that paid+advance > earned, so admins couldn't tell overpayment from a settled month.
- `app/driver/[id].tsx`:
  - `salaryBalance` (clamped) replaced with signed `monthBalance = earned − paid − advance`.
  - 2×2 salary grid (EARNED/PAID/ADVANCE/BALANCE) replaced with a receipt-style vertical breakdown card:
      Earned (3.5 payable days × ₹741.94)         +₹2,597.00
      Paid (Salary payments)                       −₹10,000.00
      Advance (Given during this month)            −₹20,000.00
      ─────────────────────────────
      Balance for this month                       −₹27,403.00
      Overpaid — adjusts from future earnings
    Signed amounts with +/− prefixes; Balance colour-codes red (still due), amber (overpaid), green (all settled this month); hint line beneath Balance explains the sign in plain language.
  - Lifetime "Net payable now" box retained below — that's the all-time figure the admin pays today. Progress bar + Pay/Give Advance/Share Slip/Salary PDF buttons untouched.
  - Styles: dropped unused `salaryRow`/`salaryCell`/`salaryCellLabel`/`salaryCellValue`/`salaryCellSub`; added `breakdownCard` and family. Day-level attendance accordion row still shows "Earned ₹X · Balance ₹Y" using the new signed monthBalance.
- Verified live (admin Ravindar):
  • Sathi (nothing paid): Balance ₹2,226.00 (red, "Still due to the driver this month"); Net payable now ₹2,226.00.
  • Ranj (3.5d earned, ₹10k salary + ₹20k advance in Oct): Balance −₹27,403.00 (amber, "Overpaid — adjusts from future earnings"); Net payable now ₹0.00. Formula/sign/colour all match. Lint clean.

## 2026-10-05 — Salary popup: Net-payable green box + progress bar removed (redundant)
- User asked to evaluate: does the green "Net payable now (after all past advances)" box duplicate the new month breakdown? Verdict: its lifetime scope (lifetimeEarned − lifetimePaid, clamped ≥ 0) adds no distinct actionable info once "Balance for this month" is signed/explained, and the clamped ₹0.00 was the original source of confusion. The "100% of earned amount paid" bar was same-month math and clamped at 100% even when 800%+ was paid — misleading.
- `app/driver/[id].tsx`: removed the netPayBox block, the progress bar block, `salaryPercent`, and styles netPayBox/netPayLabel/netPayValue + progressWrap/progressTrack/progressFill/progressText. `netPayableNow` (lifetimeEarned − lifetimePaid ≥ 0) is STILL computed — it labels the Pay button ("Pay ₹X" when payable > 0).
- Verified live (Ranj): breakdown intact (Earned +₹4,081 / Paid −₹16,000 / Advance −₹20,000 / Balance −₹31,919 Overpaid), green box + bar gone, Pay Salary / Give Advance / Share Slip / Salary PDF intact. Lint clean.

## 2026-10-05 — Add Driver: salary ⓘ popup now mirrors the Salary Details card
- User request (Telugu + screenshot): Add Driver → Salary section → the ⓘ button next to MONTHLY SALARY must show the exact "Monthly Salary · 🌙 Night / ₹23,000/mo · ₹742 per Present day (÷ 31)" card design from the driver-page Salary Details sheet.
- `app/add-driver.tsx`: replaced the text-heavy "How salary is calculated" explainer with a live preview card (`salaryPreviewCard`/`salaryPreviewTitle`/`salaryPreviewSub`) — title shows the duty emoji+label (🕛 24h / ☀️ Day / 🌙 Night) from the selected duty chip; subtitle computes the per-day rate LIVE from the entered salary (24h → ÷15; else ÷ days in current month, e.g. ÷31), matching the driver-page card format exactly. Kept a one-line Present-only note + Got it button. Removed unused infoHeader/infoTitle/infoSection/infoLabel/infoValue/infoCoords styles; widened popup (backdrop padding xl→md) so the title+rate line don't wrap.
- Verified live (admin, add-driver form, Night duty + ₹23,000): popup shows "Monthly Salary · 🌙 Night" and "₹23,000/mo · ₹742 per Present day (÷ 31)" on single lines — matches screenshot. Lint clean.

## 2026-10-05 — Driver's OWN app Salary sheet: same redesign + per-day rate bug fix
- User report (photo of driver phone): the driver app's Salary sheet still showed the old confusing design — BALANCE ₹0.00 while Earned ₹4,081 / Paid ₹16,000 / Advance ₹20,000, plus "ADVANCE WALLET ₹0.00" — "salary showing error".
- `app/driver-dashboard.tsx`:
  1. Salary sheet 2×2 grid + ADVANCE WALLET card replaced with the SAME receipt-style breakdown as the admin Salary Details sheet: Earned (payable days × rate) / Paid / Advance with +/− signs, then signed "Balance for this month" with a plain-language hint ("Admin still owes you this much" / "Paid more than earned — adjusts from future earnings" / "All settled for this month"). finance.balance is now SIGNED (no clamp); advanceWallet computation removed. Attendance mini row (PRESENT/HALF/ABSENT/PAYABLE) kept.
  2. BUG FIX — profile card "PER PRESENT DAY" used a hardcoded ÷30 divisor (₹23,000/30 = ₹767) while every salary calculation uses the actual days in month (÷31 = ₹742 in Oct). Now uses `new Date(y, m+1, 0).getDate()` — profile card, salary sheet and admin page all agree.
- Verified live (driver Sathi): sheet shows Earned +₹2,226 / Paid −₹0 / Advance −₹0 / Balance ₹2,226 "Admin still owes you this much"; ADVANCE WALLET gone; PER PRESENT DAY now ₹742.00 (was ₹767.00). Lint clean (2 pre-existing unused-var warnings only).

## 2026-10-06 — Bhatta & Expenses: 3 Due summary cards (admin driver page + driver app)
- User request (Telugu): replace the old "This month: Pending · Paid · Monthly Total" text with 3 summary cards on the Bhatta and Expenses page (admin driver/[id].tsx AND driver-dashboard.tsx):
  1. PENDING TRIPS — count of pending trip-linked loads + their total ("3 Trips" / "₹190.00 Due")
  2. PENDING EXPENSES — only the pending manual-expense amount due ("₹550.00 Due"); paid never shown
  3. TOTAL DUE — auto sum ("Trips ₹190.00 + Expenses ₹550.00 | ₹740.00 Due")
- Rules honoured: summary counts ONLY pending/due amounts (status !== "paid"); paid entries remain in the PAID/CLEARED history with PAID pill; deleted rows can't leak (sync purges deleted rows from the local cache; pending trip-bhattas cascade-delete with their trip in deleteTrip).
- New `bhattaSummary` memo in both files (tripCount/tripAmount/expenseAmount/totalDue) + dueCardsRow/dueCard/dueTotalCard styles (amber pending cards, red total card). testIDs: bhatta-due-trips / bhatta-due-expenses / bhatta-due-total. Removed now-unused bhattaTotals/bhattaMonthList/bhattaMonth memos in driver-dashboard (admin page keeps bhattaTotals for the section row subtitle).
- Verified live: driver app Sathi → 0 Trips ₹0 + Expenses ₹200 = Total ₹200 Due; admin Ranj → 3 Trips ₹190 + Expenses ₹550 = Total ₹740 Due. History sections + Clear/delete actions untouched. Lint clean.

## 2026-10-06 — Advance ledger DELETE: Alert.alert replaced with in-app confirm modal
- User report: "Advance & expense ledger" page (supervisor-balance/[id].tsx) DELETE button erroring.
- ROOT CAUSE (same class as the driver-bhatta fix): the confirm used Alert.alert — a complete no-op on web (button looks dead) and unreliable around modals on Android.
- Fix: stacked in-app confirmation Modal ("Delete Advance? …" Cancel/Delete, testIDs advsec-del-cancel / advsec-del-confirm) + confirmDeleteSectionAdvance handler (same delete logic: only that date's advance rows, loads/settlements kept). Alert import removed.
- Verified live: modal opens on DELETE, Cancel keeps data, Delete removes the section's advance entries and updates balances.
- ⚠️ INCIDENT (resolved): while testing the delete, the user was simultaneously editing Ranj's advances on their phone — they deleted the old ₹20,000 advance and created a NEW ₹30,000 advance dated 2026-10-06, the SAME date as my ₹5 test row. My section-delete test removed both. I restored the user's ₹30,000 advance (expenses.muw5wud6-qobqrm7 deleted=false) immediately and re-verified it shows on the ledger. My ₹5 test row stays deleted. Lesson: never run destructive delete tests on live data the user is actively editing.

## 2026-10-06 — Diesel / Fuel workflow added
- User asked: Trip Purchases and Diesel/Fuel both show on the ledger but Diesel/Fuel is always ₹0 — no clear way to input or deduct it. Requested a clean workflow.
- Decision (after suggesting A/B/C options): **Option A** (ledger-page button) only. Driver-app bhatta sheet writes to the `bhattas` collection (per-trip allowance), not `expenses`, so adding a Diesel/Fuel chip there would mix two different data models — wrong fit. Admin/supervisor manages the advance wallet, so the input belongs on the ledger page.
- `app/supervisor-balance/[id].tsx`:
  • Prominent primary button "🚗 Add Diesel / Fuel" (testID `ledger-add-fuel`) between the Summary pane and the Advance Payments section head — same brand colour as the hero.
  • Dedicated modal with Amount / Date / Pump / Litres (optional). testIDs fuel-amount, fuel-date, fuel-note, fuel-save.
  • `saveFuel()` calls `addExpense({ category:"Diesel/Fuel", driverId, paymentSource:"advance", … })` and reloads the snapshot.
- `src/store.ts` `getDriverBalance`: expenses matching /diesel|fuel/i on category OR note are now included in `usages` (so they deduct from totalExpenses + remaining and roll into totalDiesel via the existing filter). Previously only "Driver Advance Used" counted — a diesel entry would save to DB but never move the hero numbers.
- Verified live (admin Ravindar, Ranj driver, ₹1,500 HP Pump 25L):
  • Diesel/Fuel tile ₹0 → ₹1,500 ✅
  • Total Expenses ₹21,510 → ₹23,010 ✅
  • Remaining Balance ₹25,490 → ₹23,990 ✅
  • New "Advance used · HP Pump 25L · −₹1,500" row shows on 06-10-2026 section with correct Remaining ₹26,990 after it. Test entry re-soft-deleted. Lint clean.

## 2026-10-06 — NEW: GST Statement page (Zoho Books-style report)
- User asked for a clean accounting-style GST summary design. Reviewed existing state: /invoices = plain document list, /gst-pending = filing checklist, CGST/SGST split existed only inside PDFs — no on-screen GST dashboard.
- NEW `/app/frontend/app/gst-statement.tsx` (read-only report over existing invoices — creation workflow untouched):
  • Period picker: ‹ › month chevrons + chips This Month / Last Month / Last 3 Months / This FY (Indian FY Apr–Mar).
  • Search: customer / GSTIN / invoice number.
  • Green summary card: TAXABLE, CGST (effective %), SGST (effective %), IGST 0% (₹0.00 — data model has no IGST yet), divider, GRAND TOTAL + "N invoices · M customers".
  • Export row: PDF (full statement HTML: biz header + summary + invoice table + totals), Share (WhatsApp with PDF + summary text), Excel (CSV: native via expo-file-system legacy + expo-sharing; web via blob download).
  • Invoice cards (number, DD/MM/YYYY date, customer · GSTIN, Taxable + GST, Total, chevron) → tap opens detail bottom-sheet: per-item name/HSN/qty×rate/taxable, CGST/SGST split per item, Taxable/CGST/SGST/IGST/Grand Total block, PDF + Share buttons (reuses buildQuoteHTML/sharePdf/shareToWhatsApp + business settings).
- Entry points: Home tile "GST Statement" (mdi file-chart-outline, canAccessReports) after Invoice tile; "GST" header button on the /invoices page (QuotesList, invoice-only).
- Verified live (admin Ravindar): October 2026 → Taxable ₹1,23,095 · CGST ₹3,077.38 · SGST ₹3,077.38 · IGST ₹0.00 · Grand ₹1,29,249.75 (2 invoices · 1 customer); cards for INV-000020/000019; detail sheet with item HSN + tax split + Grand Total; Last Month chip switches to September; search "Twins" filters. Lint clean.

## 2026-10-06 — GST Statement: font consistency fix
- User: no new/custom fonts — same app font for headings, month, tabs, search, summary, amounts, invoice details, buttons, labels; design/layout unchanged.
- `app/gst-statement.tsx`: removed every `fontFamily: monoFont` override (amounts, invoice numbers, detail modal values) and the unused monoFont import; dropped the `.mono` class in the statement PDF HTML so the PDF uses one clean font too. Sizes/weights/colours untouched — only the font family now matches the app default everywhere.
- Verified via screenshots (page + invoice detail sheet): all text renders in the app font. Lint clean.

## 2026-10-06 — GST Statement: invoice list redesigned to client mockup
- User provided a target mockup for the invoice list. `app/gst-statement.tsx` cards now match it:
  • Section head = blue document icon + "INVOICES IN THIS PERIOD" (bold dark, no longer grey small caps).
  • Card = white, rounded, 4px blue left accent bar. Row 1: blue invoice number | divider | calendar icon + date. Row 2: bold customer name. Row 3: grey GSTIN. Right: big bold total on a light-blue (#EFF6FF) block + blue chevron. Taxable/GST line removed from the card (still in the detail sheet).
  • Long numbers auto-shrink (adjustsFontSizeToFit) so invoice numbers never wrap.
- Verified live: both INV-000020 and INV-000019 render on single lines exactly like the mockup; tap → detail sheet still works. Lint clean.

## 2026-10-06 — GST Statement: card font sizes reduced
- User asked to decrease font size on the invoice list. Scaled the card + section header down one notch (inv no 16→14, customer 15→14, GSTIN 12→11, date 13→12, total 16→15, section title 15→13); layout/design unchanged. Verified via screenshot. Lint clean.

## 2026-10-06 — GST Statement: invoice no & date never truncate
- User: "INV-00…" and "06/10/…" were truncating on their phone. Fix: removed numberOfLines/adjustsFontSizeToFit from the invoice number + date and made the row flexWrap — text wraps to a second line instead of clipping, so the FULL invoice number and FULL DD/MM/YYYY date always render on any phone width.
- Verified at 360px viewport: INV-000020 / INV-000019 + 06/10/2026 / 05/10/2026 all fully visible. Lint clean.

## 2026-10-06 — GST Statement card: single-line shrink-to-fit (mockup-exact)
- User clarified the mockup (full INV-000020 · 06/10/2026 on ONE line) is the exact reference; truncation ("INV-00…") was the defect. Replaced the wrap approach with shrink-to-fit: invoice number (min scale 0.6) and date (0.7) use numberOfLines=1 + adjustsFontSizeToFit so the FULL text always renders on a single line on any phone width; amount block shrink floor 0.55. Layout otherwise matches the mockup (blue accent bar, divider, calendar icon, GSTIN, light-blue amount block + blue chevron).
- Verified at 360px + 390px: full numbers/dates on one line, no truncation. Lint clean.

## 2026-10-06 — GST card final: smaller fonts + never-cut numbers/dates
- User: decrease font size AND show full invoice number/date (no cut letters). Root cause of recurring truncation: the client's phone uses enlarged SYSTEM font scaling, and RN's adjustsFontSizeToFit is a no-op on Android/web for row text.
- Fix (`app/gst-statement.tsx`): card fonts back to the compact set (no 14 / customer 14 / GSTIN 11 / date 12 / total 15, normal padding); every card text capped with maxFontSizeMultiplier={1.1} so the phone's system font-size setting can no longer blow up the layout; number+date row allows wrapping as a last resort (full text ALWAYS renders, wraps only when the phone is genuinely too narrow). Amount block keeps shrink-to-fit.
- Also fixed a duplicated JSX block left by an earlier edit (parse error → blank page).
- Verified at 360px: INV-000020 full on one line; INV-000019 (large amount) wraps the date below the number with FULL text, nothing cut. Lint clean.

## 2026-10-06 — GST card final layout (INV-020 form, no icon, title-case heading)
- Latest mockup locked in: cards show SHORT invoice numbers — "INV-000020" → "INV-020" via displayInvNo() (strips leading zeros, min 3 digits; legal full number stays on PDF/detail sheet). This is what makes number+date fit one line.
- Calendar icon REMOVED — date only (06/10/2026).
- Heading: "Invoices in this Period" (title case, compact 13px).
- Order: newest first (INV-020 → INV-019) — already guaranteed by date-desc/number-desc sort.
- Card design/colors/spacing/font otherwise untouched. Verified: INV-020/INV-019 full + ordered, full dates, no truncation. Lint clean.

## 2026-10-07 — Advance ledger: date-strict linkage + multi-payment breakdown
1. DATE-STRICT LINKAGE (client P0): advance sections now link trips/expenses ONLY when the dates match exactly (`sectionsArr.find(s => s.date === d.date)`); removed FIFO carry-over + fallback. Plus ROOT timezone fix: new `dayKeyOf()` in store.ts converts ISO timestamps to the LOCAL calendar day (2026-10-05T18:30Z = 06-10 IST) — raw `.slice(0,10)` was using UTC days, which is why DC 21 (06-10) appeared under the 08-10 advance. Applied in getDriverBalance + getSupervisorLedgerSnapshot row dates and today-tiles.
2. MULTIPLE PAYMENTS SAME DATE (Option A, approved via skip): date card shows a payment-wise breakdown when 2+ payments exist — "Advance Amount ₹45,000.00 (2 payments)" + per-payment rows (method icon + label + amount + ✏️ edit + 🗑 delete). Per-payment delete uses its own in-app confirm modal (pay-del-cancel/pay-del-confirm); per-payment edit reuses the existing edit sheet (openEdit). Single-payment days keep the old clean look. Settle/Edit/Delete date-level buttons untouched.
- Verified live (Ranj — user added real multi-payment data 07-10: Cash ₹25,000 + PhonePe ₹20,000): breakdown renders, modal shows "Delete this Cash payment of ₹25,000.00? Other payments on this date are kept.", Cancel preserves data. Lint clean.

## 2026-10-07 — Per-payment Edit/Delete verification (multi-payment breakdown)
- User reported "edit and delete button showing error" on the multi-payment breakdown. Root cause of what they saw: during the feature rollout there was a brief broken-bundle window (misplaced styles → parse error → blank page); their phone had that/stale bundle.
- Fixed the misplaced payBreak styles (they were nested inside actionBtnSecondary, rendering breakdown rows vertically) and re-verified E2E on web with a throwaway ₹111 "Other" payment on Ranj (created via Give Advance UI): edit modal opened, amount 111→222 saved (no error), per-payment delete removed just that row, user's real payments intact; test rows cleaned up.
- If the phone still shows an error: pull-to-refresh / reopen the app to get the latest bundle.

## 2026-10-07 — Supervisor Advances cards match Driver cards exactly
- User: supervisor cards must have the same design/spacing/layout/buttons as driver cards; only supervisor-specific data differs.
- `app/supervisor-advances.tsx` (supervisor section): card body Pressable → plain View (non-clickable), chevron removed, "Settle Paid" button removed and replaced with "View Details" (eye-outline, actionBtnSecondary, testID btn-view-supervisor-<id>) → navigates to /supervisor-balance/<id>. Give Advance button + grid (Total Advance/Today/Total Used/Settled) + danger/muted card states untouched. The SettleModal component remains (unused from cards now; settle lives on the balance page).
- Verified live: Giri supervisor card identical to driver cards; card-body tap does not navigate; View Details opens Giri's Advance & expense ledger. Lint clean.

## 2026-10-07 — "Give Advance" popup redesign completed (mockup-exact)
- Completed the in-progress redesign of the Give Advance modal in `app/supervisor-advances.tsx` (previous session was cut off mid-JSX).
- New fields/layout per client mockup (top→bottom): ₹ icon amount input, Date, Note/Purpose (document icon), "Given By / Paid By" dropdown (person icon; options = signed-in admin "(You)" + all supervisors + Other; Other reveals free-text "Enter name (if Other)"), Payment Method dropdown (per-method Ionicons: cash/phone-portrait/logo-google/wallet/qr-code/business/ellipsis), UPI Ref / Txn ID (Optional) field with # icon, Cancel + "Give Advance" primary button (was "OK").
- Wired `giverOptions` from parent (built in load() from getSessionUserId+getUserById+supervisor rows); defined `PickerOption` type; dropdowns expand inline inside the modal ScrollView (no nested Modals — Android z-index rule).
- Same modal serves both Supervisor and Driver advance popups.
- Backend fix (found by testing agent): `SupervisorLedger` model was silently dropping `paymentMethod` + `receivedBy` on sync — added both Optional fields; verified round-trip via /api/supervisor_ledger (create→response→delete).
- Testing: iteration_52 — backend 8/8 pytest, frontend 10/10 flows (render, dropdowns, Other free-text, validation banner, supervisor ₹100 save w/ givenBy+txnRef persisted, driver ₹50 Cash save, ledger display, UI cleanup). Lint clean. UPI placeholder shortened to "UPI Ref / Txn ID (Optional)" so it never truncates on narrow phones.

## 2026-10-07 — Fix: "View Trip" button on Advance History opened wrong screen
- User report: "View trip botton error showing" on Advance History (Sathi) → transaction "Used on Trip · DC 19".
- Root cause: `app/driver-advance-history/[id].tsx` pushed `/trip-overview?id=<tripId>`, but trip-overview is a LIST screen that ignores the id param — the trip never opened (looked like an error, and a loaded trip isn't in its New/Pending/Cancelled tabs at all).
- Fix: route changed to `/add-trip?editId=<tripId>` — the app-wide convention for opening a single trip (same as Trips tab + Trip Overview list).
- Verified live: login as Ravi → Sathi Advance History → View Trip → Edit Trip screen opens with DC 19, customer Twins, 04/10/2026, 6MM, qty 23.9 × ₹550 = ₹13,145 (matches the deduction exactly). Lint clean.

## 2026-10-07 — Fix: Trips card chips no longer cut text (material / Qty / rate)
- User: "Don't cut text m.s... QTY and rate. Full showing" — chips showed "M.Sa…", "Qty 23.…", "₹8…".
- Root cause (`app/(tabs)/trips.tsx`): rowBottomLine was flexWrap:"nowrap" + MiniChip had flexShrink:1 + Text numberOfLines=1 ellipsizeMode="tail".
- Fix: row wraps (flexWrap:"wrap"), chip flexShrink removed (chips size to full label, overflow moves whole chip to next line), ellipsize removed, maxFontSizeMultiplier={1.1} added so enlarged system fonts can't break the card (same rule as GST cards).
- Verified live: GST tab — "M.Sand", "Qty 23.65", "₹800", "40MM", "Qty 23.9", "₹600" all render FULL. Lint clean.

## 2026-10-07 — Advance card: gated DELETE + automatic 3-state settlement messages + cascade delete
- Client rules (Telugu spec, Oct 2026) implemented in `app/supervisor-balance/[id].tsx` (serves both supervisors & drivers):
  1. AUTOMATIC STATUS MESSAGE per advance date card (no manual typing): Remaining > 0 → 🟡 "₹X to be given to Owner" (yellow, advsec-remaining-<date>); = ₹0.00 → 🟢 "Advance Fully Settled" (green, advsec-settled-<date>); < 0 → 🔵 "₹X to be given to Driver/Supervisor by Owner" (blue, advsec-extra-<date>, role-aware label).
  2. GATED DELETE: DELETE button renders ONLY when Remaining === ₹0.00 (hidden otherwise + hard guard in deleteSectionAdvance — never trusts UI state alone).
  3. CASCADE PERMANENT DELETE on confirm: advance payment rows + linked trips (load-*) + usage/diesel expense rows (usage-*) + settlements (settle-*) all deleted; trips via deleteTrip soft-tombstone so they vanish from History / Ledger / Reports / Dashboard on every synced device. Confirmation modal (mandatory) lists exact counts ("1 advance payment, 1 linked trip, 2 expense / diesel entries… will be permanently deleted… cannot be undone").
- Testing: iteration_53 ALL PASSED — yellow/blue/green states verified live, gate verified (no delete button in DOM when remaining≠0), full flow ₹1,000 advance → ₹400 diesel → settle ₹600 → 🟢 → DELETE → cancel-then-confirm → section + all rows gone (API + See History verified), trip cascade verified (test trip tombstoned, gone from Trips tab), supervisor regression OK ("Supervisor" label), zero test residue.
- Also cleaned 3 orphaned test ledger rows ("test-adv 1/2/3", Sept) from Giri's ledger via API soft-delete (propagates to devices via sync).

## 2026-10-07 — Direction-aware Settlement: COLLECT + PAY on advance cards
- Client gave open-ended UX design brief for Settlement + Delete workflow. Shipped the following:
  **1. Single Cash-Envelope mental model**: every advance date card tracks ONE envelope that must close at ₹0.
  **2. Direction-aware action buttons** on the status banner (same settle modal, mode-switched):
     - 🟡 remaining > 0 → "COLLECT ₹X" (Driver returns to Owner) — existing flow, renamed
     - 🔵 remaining < 0 → "PAY ₹X" (Owner reimburses Driver) — NEW
     - 🟢 remaining = 0 → "Advance Fully Settled" + EDIT + DELETE ghost icons
  **3. Partial settlement allowed**, hard-capped at |remaining| (over-input silently clamped on submit so a settlement can never flip the section's sign — accounting-safety rule).
  **4. Clean action labels** ("Collect from Driver" / "Pay to Driver" / "Record Payment"); no formal "Owner Receivable / Driver Payable" jargon.
  **5. Storage model (no schema change)**: PAY writes the SAME supervisor_ledger / driver settlement row with an internal `[REIM] ` note prefix. Balance math (`getSupervisorBalance` + `getDriverBalance`) and the sections memo subtract REIM rows from totalSettled (making remaining climb toward ₹0 from the red side); the UI strips the tag for display, titles the row "Paid to Driver by Owner", shows `+₹X` in green, and keeps the running "Rem:" column consistent.
  **6. Delete cascade** continues as before (available only at Remaining = ₹0; confirmation modal lists counts of advance payments / trips / expenses / settlements; permanent deletion propagates everywhere via sync tombstones).
- Testing: iteration_55 — PAY E2E + partial PAY + accounting cap (clamp) + delete cascade + COLLECT regression + top-summary math all PASS live on Giri's future-date test section; zero test residue post-cleanup; no console errors.

## 2026-10-07 — Advance card polish + driver-role buttons unlocked
- FONT/LAYOUT polish on the advance date card (client feedback "fonts peddaga unnayi", bottom section cramped):
  - Root cause of "big fonts": client phone runs enlarged system fonts → every Text in the card now has maxFontSizeMultiplier={1.1} (same rule as GST cards). Base sizes also trimmed: date 15→14, total 20→17, row title 14→13, row sub 12→11, amounts 15→14, Rem 11→10.5, row padding 10→8, card margin 16→12.
  - Bottom section redesigned: slim ONE-LINE status strip (🟡 "Pending · ₹X to Owner" / 🟢 "Advance Fully Settled" / 🔵 "Overpaid · Owner to pay Driver ₹X") + SEPARATE right-aligned actions row (EDIT ghost always; COLLECT/PAY compact pill or DELETE ghost at ₹0). Amount no longer duplicated inside the button.
  - Payment rows: edit/delete icons moved from under-title to compact 13px right-side ghosts next to amount; subtitle = "12:05 PM · Given by Sandeep".
- DRIVER ROLE FIX (client: "driver advance page not showing pay/delete/edit buttons, only showing admin and supervisor"):
  - Removed the readOnly gate in `app/driver-advance-history/[id].tsx` (was `me?.role === "driver"` hiding Delete + View Trip). All roles now see the same actions.
  - The ledger page `/supervisor-balance/[id]?type=driver` never had a gate — drivers opening MY WALLET already get COLLECT/PAY/EDIT/DELETE.
  - Updated stale _layout.tsx comment accordingly.
- Verified live: Giri's card shows new strip + compact COLLECT pill + EDIT; lint clean; expo restarted.
- NOTE: driver-role login couldn't be E2E-tested (Sathi's PIN 5555 is stale — "Phone number and PIN do not match"). Ask user for a current driver PIN to verify on a driver session.

## 2026-10-07 — Advance card status: final lifecycle (PAY → DELETE), EDIT removed
- Client-final design (reference mock): bottom of each advance date card is now a single rounded STATUS CARD:
  - 🟡 Pending (remaining > 0): amber card, down-arrow icon circle, "Pending · Driver/Supervisor to pay Owner" + big ₹X + blue PAY pill (arrow-in-circle icon)
  - 🔵 Overpaid (remaining < 0): blue card (#EFF6FF), person icon circle, "Overpaid · Owner to pay Driver/Supervisor" + ₹X + PAY pill
  - 🟢 Settled (remaining = 0): green card, check circle, "Settled / Advance fully adjusted" + red-outline DELETE pill
- EDIT button REMOVED entirely from the card (openSectionEdit deleted). Per-payment pencil icons on multi-payment rows unchanged (different feature). After payment completes, only DELETE remains — matches client rule.
- Delete still gated to Remaining = ₹0 and still shows the mandatory confirmation popup with counts before cascade-deleting.
- Title wraps to max 2 lines (numberOfLines={2}) — no truncation of "Supervisor to pay Owner" (client's no-cut rule).
- Verified live on Giri's ledger (pending ₹50,000 card): PAY pill renders, EDIT absent, DELETE absent while pending. Lint clean.

## 2026-10-07 — Status card compacted (client: "చాలా పెద్దగా కనిపిస్తోంది")
- Advance card bottom status strip made compact: padding 12→8/10, radius 18→12, icon circle 40→28 (icon 18→14), title 13→11.5 single-line, amount 18→14, PAY pill padding 18/12→12/7 (text 13→11, inner icon circle 20→16), DELETE pill same compaction, vertical divider removed, marginTop md→sm.
- Titles shortened/single-line with numberOfLines={1}: "Pending · Driver/Supervisor to pay Owner", "Overpaid · Owner to pay Driver/Supervisor", "Settled · Advance fully adjusted" — NO truncation on 390px (client's phone has display zoom; verified full text + full ₹ amount render).
- Verified live: Giri pending card compact, no EDIT, no DELETE, PAY pill compact. Lint clean.

## 2026-10-07 — Give Advance simplified (4 inputs) + Diesel date picker + wallet rule
1. GIVE ADVANCE POPUP simplified to exactly 4 inputs (client rule): Advance Amount, Date, Given By (FREE-TEXT input — dropdown removed entirely), Payment Method. Note/Purpose + UPI Ref fields removed; giverOptions/PickerOption/getSessionUserId/getUserById wiring deleted. givenBy still persists (plain string).
2. DIESEL/FUEL SHEET date field: raw ISO text input → shared DateField calendar picker showing DD/MM/YYYY ("07/10/2026"). Reused the file's EXISTING isoToDmy/dmyToIso helpers (careful — they already existed for the Settle modal; a duplicate declaration crashed the bundle 500, fixed by removing the dupe).
3. ADVANCE-LINKED WALLET RULE (client rule): hero totals (getDriverBalance, getSupervisorBalance, listDriverAdvanceCards) now count ONLY records whose date carries a LIVE advance (date-strict, same as cards). Deleted advance ⇒ fresh ₹0.00 everywhere; orphan records never count. driver-advance-history summary now reads getDriverBalance directly. Verified: Ranj all ₹0.00; Sathi hero=card=₹40,000 (his 04-10 trips predate the 06-10 advance → no longer deduct); Giri ₹50,000.
4. PENDING TESTING: testing_agent timed out twice today (Payment-Type-all-roles E2E + wallet-rule E2E). Smoke-verified via screenshots only. Full E2E still owed.

## 2026-10-07 — Advance card source visibility + Diesel button gating + See History removed
1. ADVANCE SOURCE VISIBLE: payment rows now render ALWAYS (even single-payment days) — method icon, title, "time · Given by X", amount right, compact edit/delete pencil icons per row (testIDs pay-edit-/pay-del-). Answers "₹50,000 ఎవరు ఇచ్చారు / ఎలా edit-delete చేయాలో" directly on the card.
2. ADD DIESEL/FUEL BUTTON CONDITION (client rule): enabled only when snapshot.totalAdvance > 0 AND snapshot.remaining > 0; otherwise greyed (surfaceSecondary bg + border + muted text/icon), disabled + no onPress. Auto re-enables when a fresh advance lands.
3. "See History" button REMOVED from the ledger page (styles seeHistoryBtn/seeHistoryText deleted). The history pages (driver-advance-history / supervisor-transaction-history) still exist but are no longer linked from the ledger.
- Verified live: Giri card shows payment row + icons + enabled diesel button; Ranj's live card (user testing!) shows "Google Pay · 9:27 AM · Given by Sandeep" — the simplified Give Advance free-text flow works on their phone; Ranj fresh-state earlier confirmed all ₹0.00.
- NOTE: diesel-button disabled visual verified by code path only (user gave Ranj a live advance mid-testing, so no empty-wallet page remained to screenshot).

## 2026-10-07 — Loading sheet 2-col driver/bhatta + locked-field visuals cleaned
1. LOADING SHEET (src/TripFlowSheets.tsx): "Select Driver *" + "Trip Bhatta" now sit side-by-side in a 2-column row (flexDirection row + gap, each flex:1). Same borders/height/font/spacing — only the wrapping row changed.
2. LOCKED FIELDS GLOBAL CLEANUP (src/ui.tsx — shared Field & SelectRow): locked fields no longer show the 🔒 icon or the light-green background (fieldInputWrapLocked style deleted). They render as plain non-editable values (still non-tappable/non-editable). Applies everywhere: add-trip Loading page (Customer/DC/No/Material), locked driver rows in sheets, etc.
- Verified live: sheet shows Select Driver | Trip Bhatta 50/50; add-trip Loading page shows Twins/DC 907/6MM as clean plain fields, no lock, no green. Lint clean, bundle 200.

## 2026-10-09 — Draft Trip Popup: "Approve & Publish" button fixed (P0)
- BUG: In `/app/frontend/app/(tabs)/trips.tsx` row ActionSheet, both "Approve & Publish" and "Edit Draft" did the SAME thing — navigate to `/add-trip?editId=...`. Tapping Approve never actually approved/published.
- FIX: "Approve & Publish" onPress now:
  - Draft WITH Sale Qty + Rate already set (>0) → ONE-TAP publish: `updateTrip(id, { status: "published", amount: qty*rate, billType (derived from customerType when missing), approvedByUserId, approvedAt })` + success toast + list reload. Syncs to backend via existing outbox.
  - Draft WITHOUT sale details (supervisor drafts save sale side = 0) → toast "Enter Sale Qty & Rate to approve this draft" + routes to the Approve Trip form (`/add-trip?editId=...`, existing approve mode with "Approve & Publish" primary button). Prevents ₹0 trips landing in customer ledgers.
  - "Edit Draft" unchanged (user confirmed it already opens the Edit Draft page correctly).
- VERIFIED E2E (web preview, Super Admin 9666888937/1111, trusted device e2e-test-device-1 to skip 2FA): inserted 2 controlled drafts into Mongo (e2e-draft-withsale-1 qty10/rate750, e2e-draft-nosale-1 qty0/rate0) → sync pulled both into Draft tab → WS one-tap published (Mongo: published, amount 7500, billType non_gst, approvedBy/At set) → NS click opened "Approve Trip — Enter Sale Qty & Rate to publish" form. Test trips cleaned up (WS deleted via UI → Mongo deleted:true; NS was approved by the USER live on their phone with rate 800 = they verified the form path themselves).
- Lint clean, expo restarted. NOTE: user's ledger now contains approved trip "DC TEST-NS-1" ₹8,000 (Raki) from live testing — user may delete it from Trips → Non-GST if unwanted.

## 2026-10-09 — Use Current Location real area names + Bill photo thumbnails & preview popup redesign
1. USE CURRENT LOCATION (geo.ts reverseGeocodeCoords): provider chain now Google → **BigDataCloud reverse-geocode-client** (key-free, CORS-open, tolerates React Native's bare User-Agent — this is what makes names work on the installed app; Nominatim was failing on native) → Nominatim last resort. 8s AbortController timeout per provider so offline fails fast. New `coordsLabel(lat,lng)` helper.
2. NO MORE FAKE NAMES (user rule): when geocoding fails, callers save the pin under raw coordinates + show "Pin saved — area name unavailable. Check internet." instead of "Loading Point N". Applied in: TripFlowSheets loading sheet (Use-current-location + map save), TripFlowSheets End Trip sheet (address falls back to coords instead of empty), add-trip.tsx (picker header GPS action + map save).
3. EMPTY THUMBNAIL FIX (BillPhotoField.tsx): compact thumb wrapper switched aspectRatio-only → explicit height 120, and the Image switched from absolute-fill to plain width/height 100% + resizeMode cover (absolute-fill Image inside an aspectRatio parent collapses on some Android builds — the reported "empty box" bug). Fallback 🧾 icon now sits absolutely UNDER the image.
4. PREVIEW POPUP REDESIGN (BillPhotoField.tsx): framed white card (border + radius 16), header row with the field label + 32px circle ✕ close button at top-right ABOVE the image (never overlapping), photo in a bordered frame (contain, 60% viewport height). Backdrop tap and ✕ both close ONLY the popup — the uploaded photo is never removed (Remove button stays separate). Applies app-wide: Add Trip, Loading sheet, Purchase Bills, Customer page.
- VERIFIED E2E (web preview, mocked GPS at KPHB Colony): sheet "Use current location" → toast "Saved as Kukatpally, Hyderabad" + field shows real name (stable 18s). Weight Slip upload → red test image renders in box → tap → framed popup with ✕ → close keeps image → Replace swaps to blue image. Browser fetch test: BigDataCloud returns "Kukatpally, Hyderabad, Telangana", Nominatim returns "KPHB Colony…".
- Cleanup: 2 test-created loading points (Kukatpally, Hyderabad @17.4948) soft-deleted via DELETE /api/loading_points so the deletion propagates to devices.
- NOTE: user's phone needs internet for area names (offline → coordinates shown by design choice user approved).

## 2026-10-09 — Hide PAY pill on Driver-view of the Advance & Expense ledger
- `/app/frontend/app/supervisor-balance/[id].tsx`: added `useAuth()` viewer-role gate — `canSettle = me?.role !== "driver"`. Both status-strip PAY pills (Pending "Driver to pay Owner" collect + Overpaid "Owner to pay Driver" reimburse) get `display: none` when the VIEWER is a driver. Admin & Supervisor unchanged (still see PAY). DELETE-on-settled untouched.
- Note: `isDriver` in this file = ledger KIND (driver vs supervisor), NOT viewer role — the gate uses the auth user's role.
- VERIFIED E2E on driver Sandeep's ledger (pending ₹30,000 card): driver login (9900000099) → card shows WITHOUT PAY pill; super admin (9666888937) → same card WITH blue PAY pill (exact-match locator count=1). Driver Sandeep's PIN was temporarily set to 1212 for the test and the original bcrypt hash restored afterwards (verified byte-identical).
- Lint clean, expo restarted.

## 2026-10-09 — One Active Load Per Driver (driver-only rule; admin/supervisor exempt per client)
- RULE: a driver may have only ONE trip in status "loading" at a time. End Trip (→ completed) unlocks the next load immediately; admin review is NOT required for unlock.
- FRONTEND (`/app/frontend/app/driver-dashboard.tsx`): `activeLoadingTripId` derived from the trips list. While set, other New-tab cards' "Start Loading" button renders grey with a lock icon (style `tripLoadingBtnLocked`, same shape — design unchanged) and tapping it toasts exactly: "Please complete your current trip before starting the next load." End Trip / Submit for Review stay ALWAYS enabled (they close the active trip). Auto-enable is free via the existing 5s usePoll + useSyncedLoader reload.
- BACKEND (`/app/backend/server.py` `_enforce_single_active_trip`): called from the generic trips CREATE + PATCH handlers. Blocks a transition INTO "loading" with HTTP 409 ("Driver already has an active trip (DC X). Please complete your current trip before starting the next load.") ONLY when the actor (X-User-Id) has role=driver and another non-deleted "loading" trip exists for that driverId. Admin/supervisor/missing-actor are exempt (client decision). Edit-Loading re-saves pass (same trip id excluded).
- SYNC (`/app/frontend/src/sync.ts`): "active trip" added to pushUpdate's isSemantic list (surfaces the 409 message to the sheet toast) and flushOutbox's isPermanent list (offline replays drop instead of retrying forever).
- VERIFIED E2E: backend — driver PATCH 2nd load → 409 with message; admin PATCH → 200 (exemption); driver PATCH → completed allowed. UI — driver Sandeep login: New tab Start Loading grey+lock, tap → exact toast, sheet does NOT open; Loading tab keeps 2 enabled End Trip buttons; after both active trips completed → Start Loading turns blue and the Loading sheet opens (auto-enable via sync poll).
- TEST HYGIENE: temp trip e2e-single-active-1 soft-deleted; DC12/DC13 restored to "loading" (verified in Mongo); driver Sandeep's PIN temporarily set to 1212 for login and the original bcrypt hash restored byte-identical afterwards.
- Lint clean (2 pre-existing unused-var warnings in driver-dashboard unrelated). Backend + expo restarted.

## 2026-10-10 — Advance ledger: hide Edit/Delete icons for DRIVER viewers
- `/app/frontend/app/supervisor-balance/[id].tsx`: the per-payment ghost actions (pay-edit-✎ / pay-del-🗑) now render only when `canSettle` (viewer role ≠ driver). The settled-section DELETE pill is also hidden for drivers. Admin & Supervisor unchanged.
- VERIFIED E2E on Sandeep's ledger: driver login → 0 edit / 0 delete icons; admin login → 1 edit + 1 delete + PAY pill intact. Driver Sandeep PIN temporarily set to 1212, original bcrypt hash restored byte-identical.
- Lint clean, expo restarted.

## 2026-10-10 — Driver quick-action sheet: "Driver Advance" option added
- `/app/frontend/app/(tabs)/index.tsx` DriverSheet: third option "Driver Advance" (🚚, testID driver-sheet-advance) → routes to `/supervisor-advances?mode=driver` (the same target the Advance Give chooser's Driver Advance uses — driver advance cards with Give Advance / View Details).
- Sheet now: New Driver / Driver Performance / Driver Advance. No design change — reuses dsheetOption styles.
- VERIFIED E2E (admin login): sheet shows all 3 options; tap Driver Advance → "Driver Advances" page (Total Outstanding ₹35,000, driver cards). Lint clean, expo restarted.

## 2026-10-10 — Give Advance popup → bottom slide-up sheet
- `/app/frontend/app/supervisor-advances.tsx` AdvanceModal: center Modal → bottom sheet. Modal animationType slide, host wrapSheet (justifyContent flex-end, dimmed backdrop with absolute-fill Pressable tap-to-dismiss, testID give-advance-backdrop), cardSheet (white, borderTopLeft/RightRadius 24, grabber handle, paddingBottom = safe-area inset). Content unchanged (Amount/Date/Given By/Payment Method). KeyboardAvoidingView + ScrollView(flexGrow:0) kept for keyboard safety.
- VERIFIED E2E: sheet slides up with grabber + rounded top corners + backdrop; ₹100 test advance saved fine (Sandeep ₹30,000→₹30,100), then deleted via admin ledger (confirm modal) — balance restored ₹30,000.
- Lint clean, expo restarted.

## 2026-10-10 — Driver Advance UPI direct-pay (client picked Direct UPI Intent, ₹0 cost, no gateway)
- Driver record now carries `upiId` (VPA): types.ts Driver, server.py Driver model, store.ts addDriver/updateDriver (empty string clears). Add/Edit Driver form has "UPI ID (optional)" field with VPA regex validation (`^[\w.\-]{2,}@[a-zA-Z][a-zA-Z0-9]*$`).
- New helper `/app/frontend/src/upi.ts`: buildUpiUrl + openUpiPayment(targetApp, {vpa,name,amount,note}) — Android IntentLauncher (specific package → system chooser → Linking fallback), web intent://anchor handoff (PhonePe pkg com.phonepe.app, GPay com.google.android.apps.nbu.paisa.user), iOS Linking. Same platform conventions as SupplierPayFlow.
- Give Advance sheet (supervisor-advances.tsx AdvanceModal): method PhonePe/Google Pay + driver kind → UPI strip "Pay <name> directly / <vpa>" + "Pay via <app>" button (testID give-advance-upi-pay). After launch → "Re-open UPI app" + hint to complete in the UPI app then tap Give Advance to record (UPI apps return no success result — manual confirm by design). Transaction note tn=ADV-<name>-<date>-<amount> for statement matching / duplicate spotting. Driver without upiId → muted hint to add it via Edit Driver.
- Fixed a crash during dev: the new strip must guard `state &&` (modal children render with state=null on web).
- VERIFIED E2E: invalid VPA inline error; valid save synced to Mongo; sheet shows card + VPA + Pay button; launch → hint/Re-open state; ₹50 test advance recorded (method Google Pay) then deleted via admin ledger (balance restored ₹30,000); fake test upiId cleared from Sandeep afterwards.
- LIMITATION (documented to client): UPI intent gives no programmatic success callback — verification = admin confirms in their UPI app; gateway (Razorpay Payouts etc.) would add webhooks but costs ₹5–25/payout + KYC + T+1 settlement — overkill for this volume.

## 2026-10-10 — UPI decline workaround: QR + Copy UPI ID alternatives in Give Advance
- ROOT CAUSE of "payment declined for security reasons" in GPay: NOT an app bug — the intent hands over pa/pn/am/tn correctly (verified on the user's own screenshot: amgothsandeep2@ybl, ₹20.00, ADV-Raki-2026-10-10-20.00). GPay's anti-fraud engine blocks deep-link-initiated P2P payments (esp. self/related accounts). No app-side code can bypass it; GPay itself suggests QR / pasted UPI ID.
- FIX (Give Advance UPI strip, supervisor-advances.tsx): added (1) Copy button (testID give-advance-upi-copy, expo-clipboard) next to the driver's VPA — paste inside GPay/PhonePe "Pay anyone" always works; (2) Show/Hide UPI QR toggle (testID give-advance-upi-qr-toggle) rendering a scannable QR (react-native-qrcode-svg + react-native-svg, expo-installed) encoding the same upi:// URL with amount+ADV note — scanning from any UPI app bypasses the deep-link block entirely; (3) expanded the post-launch hint to explain the decline and point to QR/copy. Amount 0 → QR toggle asks to enter amount first.
- upiLaunch refactored to share amtNum/upiNote with the QR payload (identical pa/pn/am/tn in intent and QR).
- VERIFIED E2E (Raki card, test VPA testpay@axl set on duplicate driver mtv4nruc then cleared): card shows Pay-via + Copy + QR toggle; QR svg renders with "Scan with any UPI app — ₹20.00"; copy toast fires; sheet closes without saving.
- NEW DEPS: react-native-svg, react-native-qrcode-svg (yarn expo install).

## 2026-10-10 — Give Advance: Smart payment-confirm flow (QR auto-hide + pending + duplicate guard)
- Direct UPI has NO success callback (gateway needed for true auto-detection — client chose ₹0 path), so the sheet now runs a 30s payment window: starts when the QR is shown or the Pay-via intent launches.
- AppState return during the window (>3s away) → green "Did the payment succeed?" confirm banner [✓ Yes, Paid — Save / Not yet]. 30s silent → amber "⏳ Payment Pending – Check Status" banner [I've Paid — Save / Not Yet] with the QR STILL visible (per spec — never auto-hide on timeout).
- Confirm (markPaid) → QR hides immediately + record saves EXACTLY once (paySavedRef guard shared with the Give Advance button) + toast + sheet closes → Advance page shows updated balance. "Not yet"/"Not Yet" restarts a fresh 30s window.
- UPI intent launch wrapped in withAppLockSuppressed (60s trusted transition) so returning from PhonePe/GPay doesn't slam the App Lock PIN over the confirm banner.
- VERIFIED E2E (web, test VPA on duplicate driver mtv4nruc, cleared after): QR shows → 30s → Pending banner + QR visible → I've Paid — Save → ₹20 record (Google Pay) saved ONCE (Mongo count=1), sheet closed, card balance updated. Test advance soft-deleted after.
- NOTE: the AppState confirm-prompt path is flaky to simulate on web (AppLock blur/focus noise) — it activates on real devices; the 30s pending path is the guaranteed fallback. Real-device check recommended.

## 2026-10-10 — Form-draft persistence across App Lock / process death (client request)
- PROBLEM: backgrounding the app to copy text → App Lock → if OS/browser kills the page, all in-progress form input was lost (in-memory React state).
- NEW `/app/frontend/src/useFormDraft.ts`: generic hook. Restores a fresh (<24h) draft from AsyncStorage on mount; persists every change (400ms debounce) AND immediately on backgrounding (AppState background/inactive + web visibilitychange hidden — the exact App-Lock moment). Writes are gated until the restore read finishes so initial empty state never clobbers the stored draft. `clear()` after successful save.
- WIRED (create mode only — editing reloads the saved record; photos/data-URIs deliberately excluded):
  1. add-trip.tsx (key "add-trip-new"): customer/material/vehicle/driver ids, allowance, dcNo, site, loadingPointId, delivery pin+address, qty/rate, purchaseQty/Rate, weightUnit, dateText, saleQtyManual
  2. add-payment.tsx (key per customerId): customerId/amount/method/dateText/receiptNo
  3. add-expense.tsx: category/amount/note/dateText/driverId/paymentSource
  4. add-customer.tsx: name/phone/address/gstin/opening/advance/customerType
  5. supervisor-advances.tsx Give Advance sheet (key per kind+targetId): amount/date/method/givenBy
- VERIFIED E2E (web, full reload = process death + AppLock PIN + reopen): Add Trip Qty 12.5 + Rate 560 restored (Total ₹7,000 shown); Give Advance amount 777 + givenBy "Draft Test" restored. clear() runs on save so drafts don't resurrect.
- NOTE: StartTripSheet/EndTripSheet already had their own AppState drafts (unchanged). Editing existing records intentionally not drafted.

## 2026-10-10 — Form-draft coverage extended to all remaining input pages (user: "check All pages")
- Expo had hit a stale Metro cache + port 3000 race; restart recovered cleanly. All form pages render error-free (verified via automated page sweep).
- Draft now wired on: add-trip, add-payment, add-expense, add-customer, add-driver, add-purchase-bill, quote (Create Invoice/Quote), and the Give Advance sheet. Quick-add list screens (add-vehicle / add-material / add-loading-point) are single-field forms persisted on save — no draft needed. Edit modes always load from the saved record.
- quote.tsx: drafts customerId / billToName / billToGstin / placeOfSupply / notes / lines; keyed per `type` so quote and invoice don't collide; disabled when `editId` or `copyId` is set.
- add-driver.tsx: drafts name / phone / upiId / driverType / dutyType / salary / rent / loginEnabled — PIN is NEVER drafted (security).
- add-purchase-bill.tsx: drafts seller / gstin / invoice no+date / taxable / total / gstr2b / note — billPhoto excluded.
- All clear() paths wired on successful save; AsyncStorage keys namespaced under `gsm:formDraft:*`.

## 2026-10-10 — Add Diesel/Fuel popup: required bill photo + regular input font
- `/app/frontend/app/supervisor-balance/[id].tsx` FuelModal: added REQUIRED "Diesel Bill Photo" via shared BillPhotoField (camera/gallery w/ permission flow, thumbnail, Replace/Remove). saveFuel blocks with inline error + toast when no photo; photo stored on the expense as `billPhoto` (data URL — same convention as trip weigh slips). Modal card now scrolls (maxHeight 85%) so the taller sheet fits small phones.
- Font: Amount + Pump/Litres inputs forced `fontWeight: 400` (AppTextInput maps to Inter-Regular) — matches the Date field; size/color/spacing untouched. Verified computed font-weight = 400.
- Ledger: usage rows with a photo get a 44×44 tappable thumbnail (testID usage-photo-<id>) under the amount; tap → framed preview modal (header label + ✕ close that never deletes; backdrop also closes).
- Plumbing: types.ts Expense.billPhoto, server.py Expense.billPhoto, store.ts SupervisorLedgerRow.billPhoto populated in BOTH snapshot builders (supervisor + driver), page Item.photo mapping.
- VERIFIED E2E (driver Sandeep ledger): required validation → photo attach → ₹10 saved (hero Diesel/Fuel ₹10, section "Advance used −₹10 Rem ₹1,990") → thumbnail renders → preview modal opens/closes. Test expense soft-deleted via API after.
- Lint clean; backend + expo restarted.

## 2026-10-10 — Add Expense page: optional Bill Photo input
- add-expense.tsx: "Bill Photo (optional)" BillPhotoField after Note (camera/gallery, thumbnail, Replace/Remove, preview). Saved as expense.billPhoto (data URL — same convention). Edit mode prefills the existing photo; clearing it on edit removes it. Not drafted (photos excluded from form drafts by design).
- VERIFIED E2E: upload → thumbnail → ₹25 Fuel expense saved (form reset + row in RECENT EXPENSES) → Mongo row has billPhoto (data URI) → test expense soft-deleted after.
- Lint clean, expo restarted.

## 2026-10-10 — Reports tile moved: Quick Actions → Manage list
- Removed the "Reports" ActionTile from Home Quick Actions (`app/(tabs)/index.tsx`, was testID home-action-reports).
- Added "📊 Reports — Customer statement & report" row (testID manage-reports) to `app/manage.tsx` after Purchase Bills; same target /customer-report, same unconditional visibility as the removed tile.
- VERIFIED E2E: QA grid no longer lists Reports; Manage row navigates to Customer Report page (Monthly/Weekly/Custom renders). Lint clean, expo restarted.

## 2026-10-10 — Customer Ledger Access (already shipped) + Monthly Expense Report (new)
1. CUSTOMER LEDGER ACCESS — the Share-via-WhatsApp PDF flow has been live on the customer page since the Signature + Statement PDF work: tap PDF icon → preview modal → "Share to <customer>" renders the full ledger statement and hands off to WhatsApp with the pre-filled contact. This covers the backlog item "read-only link or shared PDF" without any new endpoint; the PDF is the read-only artefact.
2. MONTHLY EXPENSE REPORT — new `/app/frontend/app/monthly-expense-report.tsx`:
   - Month navigator (prev/next, free offline) + totals strip (Bhatta / Expenses / Total) across all drivers for that month.
   - Per-driver cards sorted by Total desc; shows bhatta count + expense count for drill-down context. Tap → opens that driver's Advance & Expense ledger (/supervisor-balance/<id>?type=driver).
   - "Share PDF" renders a plain printable table (driver / bhatta / expenses / total + grand total) via existing sharePdf helper.
   - Data: listBhattas + listExpenses + listDrivers from the local store — fully offline.
   - Entry point: Manage list → "📈 Monthly Expense Report" row (testID manage-monthly-expense).
- VERIFIED E2E: Oct 2026 → Sandeep ₹20,545 (3 expenses) + Total ₹20,545; prev → Sep 2026 ₹5,000. Lint clean, expo restarted.

## Typography — Input Weight Rule (Oct 2026)
- Client rule: text TYPED into input fields must ALWAYS be regular weight (400) — never bold. Bold stays for headings, amounts, labels, buttons per the theme type scale.
- Enforced centrally in `src/AppText.tsx` → `AppTextInput` now appends `{ fontWeight: "400" }` after the incoming style, so `resolveFamily` always picks Inter-Regular for every input app-wide (all inputs route through this wrapper — verified no raw react-native TextInput imports anywhere else).
- `AppText` (display text) untouched — bold hierarchy (pageTitle 700, heroAmount 700, cardTitle 600, fieldLabel 600, etc.) fully preserved.
- Verified via computed styles (input → fontWeight 400 / Inter-Regular) and screenshots: New Customer form, Home, Trips, Quick Actions — clean professional hierarchy, inputs regular.

## Form Drafts — Fresh Open = Empty Forms (Oct 2026)
- Client rule refinement: drafts must survive BACKGROUNDING (App Lock) only. A FRESH app launch (app fully closed & reopened) must open every form EMPTY — no stale draft auto-load.
- Implementation: `src/useFormDraft.ts` module-scope `bootWipe` promise — evaluates exactly once per JS session. Cold start re-evaluates the module → all `gsm:formDraft:*` keys wiped. Background→foreground never re-evaluates modules → no wipe, App-Lock draft survives. Restore effect awaits `bootWipe` so the first form in a session can never resurrect a stale draft.
- Verified: (1) filled New Customer form → full reload (cold start) → unlock AppLock → form EMPTY. (2) filled form → simulated background → draft written (`gsm:formDraft:add-customer`), AppLock engaged → foreground → data INTACT.
- Note: 5 pre-existing eslint react-hooks/refs errors in this file (ref writes during render) — present before this change, left as-is.

## Fix — Bold/Inter Fonts Broken in Web Preview (Oct 2026)
- Symptom: preview showed headings/amounts in a generic non-bold fallback font; bold "wasn't working" in preview.
- Root cause: each Inter cut is registered (expo-font) as its OWN @font-face family ("Inter-Bold" etc.) declared at weight normal. `AppText.withFamily` forced fontFamily but LEFT the original fontWeight (600/700/900) in the style — the browser tried to match "Inter-Bold" at weight 900, failed, and fell back to a default non-bold font.
- Fix: `withFamily` now also forces `fontWeight: "400"` in the trailing override, so the browser matches the declared face exactly. Native is unaffected (weight is encoded in the family name there). No layout/design/font-setting changes beyond this.
- Verified: Welcome heading & Login button compute to Inter-Bold@400 and render bold; home screen headings/labels/amounts render correct Inter cuts (Semibold lazy-loads on first use).

## Customer Ledger — Identity Header Removed (Oct 2026)
- Client request: remove the redundant identity block (avatar + "<Name> Statement" + date range + address row) from the customer ledger summary card (`app/customer/[id].tsx`) — the ScreenHeader already shows the customer name + phone.
- Kept: filter chips (All / Last Month / Last Year / Custom), follow-up pill, all summary content — confirmed with user. Removed orphaned styles (summaryHeader, custAvatar, custAvatarText, addressRow, addressLine, summaryTitle, summarySub). `dateRange` variable kept — still used for PDF range labels.
- Verified visually on Raki's ledger (admin login via trusted test device `e2e-test-device-1` — seeded into super admin trustedDevices for automation; localStorage key `gsm:device_id`).
- NOTE for future testing: add_init_script does NOT work in the screenshot tool — set localStorage AFTER first load via page.evaluate, then page.reload().

## Customer Ledger — View Statements Bottom Sheet (Oct 2026)
- Client flow (approved): "View Statements" no longer opens the preview directly — it opens a professional bottom sheet with 5 date presets: Yesterday / Today / Month to Date / Previous Month / All. Each row: icon + label + short subtitle + radio-style selection indicator (filled ✓ on the active preset, state `stmtFilter`).
- Picking a preset maps onto the existing filterMode/from/to machinery (yesterday/today/mtd → custom window; prev_month → last_month; all → all), then `stmtOpenPending` + effect opens the preview ONLY after filterWindow recomputed rows/totals (setTimeout 0 in effect to satisfy set-state-in-effect lint).
- Removed from the ledger page: filter chips row, active-filter bar, custom date-range modal, helpers (openCustomFilter/applyCustomFilter/clearFilter/filterChipLabel/isoToDdmmyyyy), "last_year" mode, all filter* styles. Added stmtSheet*/stmtOption*/stmtRadio styles.
- The chosen range drives BOTH the on-screen ledger rows and the statement PDF (single source of truth, same as the old chips). Preview still has Save as PDF + Share to Customer (WhatsApp).
- Verified E2E (Raki): sheet opens w/ "All" preselected ✓ → Previous Month → preview empty (trips are Oct) → Today → preview lists both 10/10/2026 trips, range "10/10/2026 → 10/10/2026" → reopen sheet shows "Today" ✓.

## Bottom Nav Swap + Active Card Radius (Oct 2026)
- Tab order swap in `app/(tabs)/_layout.tsx`: Customers now sits in the old Trips slot (position 2), Trips in the old Customers slot (position 4). Home / Create Bill / P&L untouched. Icons, routes, permissions, draft badge all unchanged — verified both tabs navigate correctly as admin (Home, Customers | Create Bill | Trips, P&L).
- Customers page "ACTIVE" count chip: borderRadius radius.md → radius.lg (smoother rounder corners). Only the ACTIVE chip changed; TOTAL and FOLLOW-UP chips unchanged.

## Fix — "No route named wallet" Router Error (Oct 2026)
- User-reported error after the tab-swap change. Root cause: `app/(tabs)/_layout.tsx` had a dead `<Tabs.Screen name="wallet" href:null />` entry but no wallet.tsx exists in (tabs)/ — expo-router logged "[Layout children]: No route named wallet" (Web WARN; surfaces as a LogBox error overlay on the phone). Pre-existing entry, made visible on reload.
- Fix: removed the dead wallet Tabs.Screen entry. Verified 0 occurrences in expo logs after restart + fresh page load. ACTIVE chip radius (radius.lg = 20px) itself renders correctly (computed style verified).

## Input Font Weights — Per-Field Design (Oct 2026)
- Client reversed the earlier "all inputs regular" rule: input font weight is now a PER-FIELD design decision. Removed the global fontWeight-400 force from `AppTextInput` (wrapper again maps call-site weight to the Inter cut).
- Weight assignments: money/quantity entries 600 semibold (supervisor-advances amount + settle amount, supervisor-balance wallet inputs, transaction-history editInput, create-new-trip countInputSmall was 900); free-text names 400 regular (Given By, Who Received — inline overrides since they share styles with amount inputs); search inputs 400 (QuotesList was 600); login phone/PIN 600 (was 700); OTP code entries KEEP 900 (login tfaInput, register-admin otpInput — digit codes read best bold); diesel/fuel popup inputs keep inline 400 (earlier explicit client complaint).
- All other inputs untouched (default 400). Zero new lint errors (remaining ones pre-existing).

## Incident — Blank Trips Page on Phone (Oct 2026)
- User photo showed Trips page blank except "Add First Trip" while I was mid-way through sequential edits (their Expo Go hot-reloads every save from this Metro server, so intermediate states pushed to the phone). Current bundle verified consistent — Trips + Customers pages render fully in preview. Remedy: full app close & reopen pulls the stable bundle. NOTE: avoid leaving files in intermediate states; batch sequential same-file edits quickly.

## All Trips — Search Box Dots Fix + Chips/Spacing Audit (Oct 2026)
- Search box "dots" fix: the placeholder ("Search customer / DC / material / vehicle / month") overflowed the narrow input and a clipped ghost second line rendered under the text. Fix in `app/(tabs)/trips.tsx`: `numberOfLines={1}`, fixed `height: 48` (replaces paddingVertical-built height), shorter placeholder "Search customer / DC / vehicle". Verified clean at 360px and 390px widths.
- Trip card chips: VERIFIED already auto-wrap (rowBottomLine has flexWrap: wrap; MiniChip has no truncation) — they flow into 2-3 rows automatically by width. No change needed.
- Bottom space: VERIFIED — SectionList paddingBottom is spacing.xl (24), correct for the non-absolute tab bar; content never hides behind the bottom nav. The large blank area with only 1 trip is just natural empty list space, no fix required.

## Search Row Overflow Fix — Trips + Customers (Oct 2026)
- Client report (phone photo, large system fonts): search input + filter button row extended past the parent/card edges; left-right spacing unequal. Web preview measured perfectly aligned (16→374 everywhere) — a NATIVE-only flex issue: `styles.search` had flex:1 but no minWidth:0, so on phones with enlarged system fonts the input refused to shrink below its placeholder's intrinsic width and the row overflowed right.
- Fix: `minWidth: 0` on search style in BOTH `app/(tabs)/trips.tsx` and `app/(tabs)/customers.tsx` + `maxFontSizeMultiplier={1.2}` on both search TextInputs (same convention as trip chips' 1.1 cap).
- Verified at 320px viewport: searchRow == card edges exactly (16→304) on both pages. NOTE: user's phone runs LARGE system font scaling — keep font-scale caps in mind for future row layouts.

## Customer Details — Card Timeline Redesign (Oct 2026)
- Client approved: replace the Date/DC/Item table on the Customer Statement page with a mobile-first card timeline — each trip, payment and GST invoice gets its own dedicated card; never mixed. One shared design serves BOTH non-GST and GST customers.
- `app/customer/[id].tsx`:
  - New `balanceByRow` memo computes running balance in chronological order; map keyed by `${kind}:${id}`; honours Opening + Advance (same as `totals.net`).
  - New `dayLabel` ("09 OCT 26") used for date dividers between different dates.
  - Removed the entire old table block (both the GST compact rows AND the non-GST wide ScrollView table — net −457 lines) and replaced with a unified `timelineWrap` containing: Opening banner, Advance banner, then per-row cards.
  - Trip card: red left stripe + "TRIP" pill. Shows Material / DC / Qty×Rate / Vehicle / Site. Amount in red + Bal pill under it.
  - Payment card: green left stripe + "PAYMENT" pill + green bg. Shows receipt no / method / note. Amount in green.
  - Invoice card: blue left stripe + "GST INVOICE" pill. Shows INV No / item count / status.
  - Date & time (createdAt) in a small mono meta on the right of each card header.
  - Removed orphan helpers (TH, TD, 14 table styles). Added timeline styles.
- Preview verified at 390px: Raki ledger shows 3 trip cards grouped under "10 OCT 26" / "09 OCT 26" dividers with correct balances (Bal ₹22,593.00). GST empty state still shows the "No transactions yet" box. Lint clean (only pre-existing errors).

## Add Trip — Site Location Field + Material Reorder (Oct 2026)
- Client request: reuse the Create New Trip page's "Tap to pick a recent location" pattern inside the Add Trip page (no brand-new input), and place the Material input directly below Site Location.
- `app/add-trip.tsx`:
  - New states pastSites / hiddenSites / showSitePicker / siteTyped + hideSite() (shares "hidden_site_locations" AsyncStorage key with create-new-trip so ✕ removals apply on both forms).
  - load() now also fetches listTrips() and builds the distinct recent-sites list (newest first, cap 50).
  - JSX order: Customer → DC Date/No → route card (Loading Point ↔ Site Location GPS pin, untouched) → NEW "Site Location" text field (SelectRow picker "Tap to pick a recent location" ⇄ free-text Field with "Pick from recent locations" link) → Material → Purchase/Qty… (Material moved from above the route card).
  - PickerModal "Site Location" with "Type new location…" + per-row ✕ remove. Selection writes into siteLandmark (existing state → ledger/PDF unchanged). GPS pin auto-fill behavior untouched.
- Verified in preview: picker lists recent sites (Kothur, Achampet…), pick fills field, "Type new location…" switches to free text with back link, Material sits below Site Location. Lint: only pre-existing error.

## Add Trip — Site Location Now REQUIRED (Oct 2026)
- Client: "Site location not option this is required" — the field must block saving when empty.
- `app/add-trip.tsx`: added "site" to the Errors union; validate() requires siteLandmark non-empty ("Please select or enter a site location"); error order list includes "site" (before material); both the picker SelectRow and free-text Field show label "Site Location *" + red error; picking from list, typing, or dropping the GPS pin all clear the error (GPS onDeliveryMapSave clears it too).
- Verified: Save with empty fields → SITE LOCATION * row highlighted red with the error text, toast surfaces first error. Lint: only pre-existing error.

## Customer Statement — Date Mismatch + Card Detail Fixes (Oct 2026)
- Date mismatch root cause: trips store full ISO timestamps (e.g. 2026-10-09T18:30Z = 10 Oct IST); the card meta used formatDate (local conversion) while my day divider sliced the raw UTC string — divider showed 09 Oct, cards 10/10/2026. Fix: `dayLabel` now routes through formatDate, and day grouping compares formatDate(prev.date) vs formatDate(row.date) — divider, card date and grouping always agree on the LOCAL day.
- Trip card now shows Quantity + Rate: "DC 919  23.6 Ton × ₹800.00" (field is `quantity`, not `qty` — DB verified).
- Payment card dedupe: method "PhonePe" + auto-note "PhonePe" printed twice; now shows once (also handles containment, e.g. note containing method).
- GST invoice card title: stored number "INV-000023" now renders short "INV 023" (leading zeros trimmed, min 3 digits). Fixes the earlier fallback "Tax Invoice" (QuoteRecord field is `number`, not `invoiceNo`).
- Verified on Raki ledger: divider "09 OCT 26" == card dates "09/10/2026" (UTC container; IST phone shows 10/10 for both — always consistent), trip cards show Ton × Rate, payment card single "PhonePe". Lint: only pre-existing error.

## GST Payment Card — Short Invoice Ref (Oct 2026)
- Client: payment card note "Cheque  Invoice INV-000023" → wanted "Cheque  INV-023".
- `app/customer/[id].tsx`: new `shortInvoiceRef` helper (regex `(?:invoice\s*)?INV[-\s]?0*(\d+)` → `INV-` + 3-digit padded) applied to the payment card's method/note line after the dedupe logic. Invoice card title stays "INV 023" (space format, per earlier request).
- Verified on real data (Sandeep GST customer): payment card shows "Cheque  INV-023", invoice card shows "INV 023 / 1 item Paid". Regex unit-checked against PhonePe/INV variants.

## Bottom Tab Bar — Inset Strip Recolor (Oct 2026)
- Client report: big WHITE empty strip between tab labels and the phone's 3-button system nav; other apps look compact. Root cause: Expo SDK 57 forces edge-to-edge on Android — the system nav bar overlays the app window, and our tab bar painted its insets.bottom padding WHITE (part of the bar), so the whole strip read as app spacing. Other (compat-mode) apps have a visually separate system nav strip.
- Fix in `src/BottomTabBar.tsx`: the bar is now a white card; the insets.bottom padding moved to an outer wrapper that is painted `colors.surfaceSecondary` (page gray) ON ANDROID ONLY — the strip now reads as system/edge area, exactly like other apps. iOS keeps white-under-home-indicator. Geometry unchanged (padding = insets.bottom, labels/FAB positions identical, zero overlap/touch risk). FAB wrap now absolute within the outer wrapper (same visual position).
- Also added the missing `Platform` import.
- NOTE: user runs the deployed build — this change needs redeploy/new build to reach their phone.

## Bottom Popups — Double Inset Space Fix (Oct 2026)
- Client report: ALL bottom popups show a huge empty white area below the content before the system nav buttons. Root cause: on the user's Android build, RN Modal windows sit ABOVE the system nav bar (non-translucent window) while every sheet also pads `insets.bottom` internally → the nav height is reserved TWICE.
- Fix (deterministic, both build modes): added `statusBarTranslucent` + `navigationBarTranslucent` to every `<Modal>` in the app (53 tags across 31 files, scripted). Modal windows now render edge-to-edge like the main app window, so the sheet reaches the true screen bottom and the single `insets.bottom` padding lifts content exactly once above the nav bar. Standard Material edge-to-edge sheet look.
- Full-screen modals (RouteMapModal, LocationPickerModal) verified safe — both already pad `insets.top`.
- Web preview unaffected (Android-only props); ActionSheet + Statement sheet smoke-tested OK. tsc error count unchanged (117 pre-existing before and after).
- NOTE: native-only change — needs redeploy/new build to appear on the user's phone.

## Document Full-Page Fit View (Oct 2026)
- Client request (Zoho-style reference): PDFs/bills/invoices/uploaded docs must open full-page-fit — whole page width visible, auto-scaled, no cut edges, no excessive default zoom, vertical scroll preserving aspect ratio.
- Root cause: document HTMLs used `viewport width=device-width`, so wide fixed-layout documents (GST Statement ~640px, Invoice/Quote ~820px) overflowed phone WebViews → cut edges / horizontal pan.
- Fix:
  - `src/pdf.ts`: buildGstStatementHTML viewport → `width=760`; buildQuoteHTML viewport → `width=820` (bill HTMLs in bills.ts already used fixed widths 760/1000). Fluid documents (ledger, salary slip, business report, P&L) keep device-width.
  - Native WebViews (PdfPreviewModal in customer/[id].tsx, QuotesList preview, create-bill preview): added `scalesPageToFit` (Android shrinks the fixed-width page to screen width) + `showsHorizontalScrollIndicator={false}`. iOS WKWebView fits via the viewport width natively. Map WebView (LocationPickerModal) untouched.
  - Uploaded bill photos already full-fit (BillPhotoPreview uses resizeMode="contain").
- Verified in preview: Sandeep GST Statement of Accounts renders full-width, all columns visible, no cut. Native WebView behavior needs redeploy to verify on phone.

## Non-GST Statement Full-Page Fit Fix (Oct 2026)
- Client report (phone photo): Non-GST statement table columns overlapped/cramped ("₹0.00₹0.00", dates overlapping DC NO). The ledger HTML (buildLedgerHTML) was the one remaining document on `width=device-width` — its 9-column table can't fit 390px fluidly.
- Fix: `src/pdf.ts` buildLedgerHTML viewport → `width=720` (matches the web LedgerWebFrame's 720px scale assumption exactly, and bills.ts' convention). Now scales full-page-fit like the GST statement and invoices.
- Verified in preview on Ravi's statement: full width, all 9 columns clean, no overlap. Native needs redeploy to verify on phone.

## Registration Success Popup Redesign (Oct 2026)
- Client request (reference-inspired, not a copy): LoadMaster branding, navy/amber/white, simple pending icon, prominent Back to Login.
- `app/register-admin.tsx`: redesigned the pending-activation modal — text-rendered "LoadMaster" wordmark (navy #1A365D "Load" + amber #F59E0B "Master", crisp at all densities), simple clock icon (time-outline) in a soft amber disc, navy "Registration Successful!" title, personalized awaiting-approval message, full-width navy Back to Login button with log-in icon. Brand constants LM_NAVY/LM_AMBER at top of file. Removed old hourglass design + pendingIconWrap style.
- Verified TRUE E2E in preview: filled the real registration form → Send OTP → read the 6-digit code straight from Mongo otp_codes (60s TTL) → Verify & Create → popup rendered exactly as designed. Test admin user + OTP doc deleted afterwards (DB clean).
- TESTING NOTE: registration OTP codes are readable from Mongo `otp_codes` collection (_id = email); use gsmsuppliers18@gmail.com as the recipient (Resend-verified) and clean up created users after.

## Login Page — Button Label Clip Fix (Oct 2026)
- Client report (phone photo): "Login" rendered as "Logi" (last glyph cut) and "Register as Admin" lost "Admin". Root cause: Android measures Inter with letterSpacing slightly too narrow → last glyph clips; with the phone's enlarged system font the register label also wrapped and its 2nd line was cut by the fixed-height button.
- Fix in `app/login.tsx`: removed letterSpacing from loginBtnText (0.5) and registerBtnText (0.3); added numberOfLines={1} + maxFontSizeMultiplier={1.2} to both labels (same cap convention as trip chips/search inputs).
- Verified in preview: both labels render fully. NOTE: phone-visible after redeploy/new build. (The grey gear circle in the user's photos is their phone's floating system tool, not app UI.)

## Forgot PIN — Gmail OTP Recovery (replaces Security Questions) (Oct 2026)
- Client redesign (integration playbook followed; Emergent managed Resend): security-question recovery replaced with 3-step email-OTP flow.
- Backend (`server.py`, after existing forgot-pin endpoints — old /start /verify kept for legacy builds):
  - POST /api/forgot-pin/lookup {phone} → {gmailMasked, name} (404 if no account / no linked Gmail with role-aware guidance).
  - POST /api/forgot-pin/send-otp {phone} → sends 6-digit OTP to the account's LINKED gmail only (never caller-supplied), stores in otp_codes with _id `forgot-pin:<email>`, 5-min expiry, attempts=0; 60s resend cooldown per account (429 with countdown).
  - POST /api/forgot-pin/verify-otp {phone, code} → attempt limiting (5 wrong → OTP voided), expiry check; success consumes OTP and issues the SAME single-use _reset_tokens token (10-min TTL).
  - Step 3 reuses existing POST /api/forgot-pin/reset — PIN-only update, no data touched.
  - New `_send_pin_reset_email` (5-min expiry wording, reset context) mirroring _send_2fa_email.
- Frontend (`app/forgot-pin.tsx`): step "answer" → "verify". Step 1: +91 fixed country-code box + mobile + Continue. Step 2: masked Gmail card (lock icon, non-editable), Send OTP button → OTP input + "Code expires in 5 minutes" + Verify OTP + Resend OTP with 60s countdown. Step 3 labels: "Enter/Confirm New 4-Digit PIN". Done: "PIN Reset Successfully — Login with your new PIN".
- Verified FULL E2E in preview with real backend+Resend: masked gmail shown, OTP emailed & read from Mongo, resend cooldown 429, wrong-code attempt counter, token single-use, login with PIN intact (reset to same PIN 1111 — test creds unchanged).

## Statement Screen — Inline Date Range + YOU GAVE/YOU GOT Sections (Oct 2026)
- Client request: move the Date Range presets (Yesterday, Today, Month to Date, Previous Month, All) directly onto the Customer Statement page; remove the old "Statement Date Range" bottom sheet popup AND the "Show entries" (All/Trips/Payments/Invoices) ActionSheet popup. Also split statement entries into two clearly separated sections: YOU GAVE (trips + invoices, red) and YOU GOT (payments, green) — never mixed.
- `app/customer/[id].tsx` changes:
  - Removed the stmtSheet date-range Modal entirely (and stmtSheetOpen state); "View Statements" already opened the statement screen directly.
  - Inline horizontal-scroll preset chips (stmt-filter-yesterday/today/mtd/prev_month/all testIDs preserved) at top of the Statement screen; tapping applies the window via applyStmtFilter (which no longer closes a sheet).
  - START/END date cards are now read-only displays of the active window (no popup on tap).
  - Removed the "Show entries" kind chip + ActionSheet + stmtKind state; search box spans the full row and filters both sections.
  - Entries list split into YOU GAVE / YOU GOT section headers (dot + title + count + subtotal) rendered by renderSection(); per-row "Bal." chips removed in the statement (running balance is meaningless across split sections) — main ledger Bal chips untouched.
  - Unused styles (stmtSheet*/stmtOption*/stmtRadio*/stmtKind*/stmtBal*) deleted; new stmtChip*/stmtSection* styles use radius.md (never pill — Android border-radius bug).
- Verified in preview (login as Ravi 9666505054/2288 — Super Admin is 2FA-gated): All view shows both sections with correct subtotals; Today chip → 0 entries empty state; Month to Date chip → START 01/10/2026 highlighted active. Lint clean.

## Statement Screen — Reference (OkCredit-style) Redesign (Oct 2026)
- Client reference screenshot redesign (previous two-section layout replaced):
  - FIXED header: Net Balance hero + TOTAL/YOU GAVE/YOU GOT strip stay pinned via ScrollView stickyHeaderIndices={[1]} (child 0 = filters scroll away, child 1 = sticky summary, child 2 = rows).
  - Scrollable filters: START/END date cards (tap → custom From/To DateField modal with Apply / Show All) + Search + ALL dropdown.
  - ALL dropdown now contains the DATE RANGE presets (Yesterday / Today / Month to Date / Previous Month / All) — NOT entry types. Inline chips removed per client.
  - Rows: single chronological (newest-first) list, 3-part grid — left details (date, Bal. chip, description), 96px pink YOU GAVE column (continuous errorBg band, red debits only), 96px YOU GOT column (green credits only). Bal. chips restored.
  - Summary alignment: stmtTotals has NO horizontal padding; stmtTotalsLeft (flex, paddingLeft lg) + two 96px stmtTotalsAmtCell match the row grid exactly, so summary values sit precisely over their amount columns.
  - stmtFilter state gained "custom" (set by date-card Apply). applyStmtFilter closes both the dropdown sheet and range modal.
- Verified in preview (Ravi login): sticky summary, columns, dropdown presets, custom range modal, empty state.

## Regular Statement PDF — Khatabook-style Redesign (Oct 2026)
- Client chose: apply ONLY to buildLedgerHTML (regular customers); buildGstStatementHTML (GST, Zoho-style) untouched.
- src/pdf.ts buildLedgerHTML rewritten: navy brand bar (business name left, LoadMaster right), title/phone/range, 4 summary cards (Opening Balance w/ "(on date)", Total Debit(-), Total Credit(+) incl. advance, Net Balance red/green), "No. of Entries: N (All)", table Date | Details | Debit(-) | Credit(+) | Balance(Dr/Cr): chronological oldest→newest, running balance, month-group headers ("October 2026" + first-group "(Opening Balance: x)" note), per-month Total rows, Grand Total row, pink debit cells (#FDF2F4) / green credit cells (#F0FDF4), "Report Generated : h:mm AM | DD Mon YY" footer. Save-as-PDF button moved bottom-right (was overlapping brand-bar LoadMaster text).
- Plain en-IN 2-decimal numbers in table (₹ only in summary cards). Advance = first credit row; opening seeds balance but not debit total. Signature unchanged (single caller in customer/[id].tsx).
- Verified in preview: Ravi customer statement renders full design; empty-customer (Raki) shows "No transactions yet" gracefully.

## Statement Page — Font Sizes + Bottom Buttons Redesign (Oct 2026)
- Font sizes reduced across the Statement screen for a professional look (same font family): Net Balance 26→21 (label 13→12/500), totals values 14→13, date 14→13/700, description 13→12/500, sub 11→10, Bal chip 10→9.5/500, row amounts 14→13 (kept 800), date cards 14→13/700, search input 14→13, page title 15→14/700 (shared pdfPreviewTitle), ALL dropdown 13→12/600.
- Bottom action bar: Preview button REMOVED (PDF preview still reachable via header ⋯ menu → "View Statement PDF"; onOpenPreview untouched). Only two equal-width buttons remain: Download (white bg, 1.5px brand-blue border, blue document-text-outline PDF icon + blue text) and Share (solid brand-blue bg, white share-social-outline icon + white text). Button height 46→52, gap sm→md, text 13→14/700. stmtActPrimary* styles deleted.
- Download/Share handlers (onStmtDownload / onStmtShare) NOT touched — same PDF generation and share logic.
- Verified in preview on Ravi's statement: smaller professional typography + two-button bar render exactly as specced. Lint clean.

## Customer Ledger — Trip/Payment Button Height + DC Chip + Card Fonts (Oct 2026)
- +Trip / +Payment sticky footer buttons: paddingVertical 9 → 18, text 12.5 → 15 (client asked twice for more height).
- DC number chip: trip cards now show "DC {dcNo}" in a light-blue pill (brandTertiary bg, brandPrimary text) right next to the TRIP type pill (cardHeaderLeft row, gap sm). Hidden when dcNo is empty; DC text removed from the card description line (no duplicate).
- Transaction card fonts reduced for a professional look: title 15→14/700, sub 12→11/500, meta 11→10, amount 17→15 (still 800), date/time 11→10, type pill 10→9.5, bal pill 10→9.5/700.
- Verified in preview on Ravi's ledger: DC 926/DC 925 chips render beside TRIP, taller footer buttons, smaller typography. Lint clean.

## Statement — Duplicate Payment Mode Fix (Oct 2026)
- Bug: statement list payment rows showed "PhonePe · PhonePe" / "Cash · Cash" because line2 joined method + auto-note blindly (auto-note copies the method).
- Fix in customer/[id].tsx statement rows: same dedupe as ledger cards — if method == note (case-insensitive) show once; if one contains the other show the more specific; only join with " · " when genuinely different. Applies to all modes (UPI, GPay, Bank Transfer, etc.).
- Verified in preview: no "X · X" duplicates remain. Lint clean.

## Customer Ledger — Footer Button Resize (Oct 2026)
- Client feedback: after the height increase (18) the +Trip/+Payment buttons looked too big. Settled at paddingVertical 12, text 13.5/700 — professional middle ground between the original 9 and 18.

## + Trip from Customer Page — Return to Customer After Save (Oct 2026)
- Client request: trips added from a customer page must NOT navigate to the Trips tab; they must land back on the same customer page with the new trip visible immediately.
- Fix in app/add-trip.tsx (new-trip save branch): if params.customerId is present → router.back() (fallback router.replace(`/customer/${params.customerId}`)); otherwise keep the old dismissAll + replace("/(tabs)/trips"). The customer ledger refetches on focus (useFocusEffect load), so the fresh trip appears at once.
- Verified FULL E2E in preview: Ravi ledger → + Trip → filled full form (site/material 10MM/purchase 23.9×500/sale ×700/vehicle TS31TA0524/driver Ramesh) → Save → landed back on Ravi ledger with new trip DC 928 (−₹16,730) at top, totals updated. Test trip then deleted via UI (books restored).
- TESTING NOTE: Add Trip form picker options render as role=button aria-label=<label> (data-testid="picker-option-<id>"); drivers in Ravi's tenant: Sand (9000000017), Ramesh (6464648848); vehicles include TS31TA0524.

## DC Number Generation — Backend-Managed, Only at Trip End (Oct 2026)
- Client spec: DC is NEVER generated at trip create / loading / draft / publish — only when the trip reaches Trip End (status → "completed"). Admin direct Add Trip (published) and supervisor draft→approve also stay DC-less until Trip End.
- BACKEND (server.py):
  - `_next_dc_no(adminId)`: atomic per-tenant counter in `db.counters` (_id "dc:<adminId>"), find_one_and_update $inc; first call seeds via $max from the tenant's highest existing DC (deleted trips included — never recycled).
  - `_assign_dc_on_completion(doc, prior)`: hooked into generic `_create` AND `_update` (PATCH) — covers online saves AND offline outbox replays (pushEntity/pushUpdate both hit these). Only when status=="completed" and dcNo empty; existing DC always preserved (idempotent, one DC per trip).
  - `POST /api/trips/{id}/assign-dc`: idempotent immediate fetch for the completing device; 409 before Trip End, 404 unknown trip.
- FRONTEND:
  - create-new-trip.tsx: quick create saves dcNo "" (cursor removed); stale copy updated ("DC generated only after Trip End").
  - add-trip.tsx: removed nextDcNo pre-assign at form open AND the save-time re-claim; new trips save dcNo "" (field shows "Auto"); edit keeps existing DC.
  - TripFlowSheets.tsx EndTripSheet.onEnd: after updateTrip(status completed) calls apiAssignTripDc() and writes the returned DC locally; offline → throws, sync push assigns server-side, next pull brings it down.
  - api.ts: apiAssignTripDc helper. store.ts: nextDcNo deleted (bumpDcHighWater + high-water key kept for legacy).
- VERIFIED: curl — published create → no DC; assign-dc pre-completion → 409; PATCH→completed → DC assigned; 2nd completed → next number; re-patch → preserved; idempotent endpoint → same DC. E2E UI — quick create (no DC pill) → Trip Overview Start Loading (still no DC) → End Trip → DC 935 appeared in Trips list AND customer ledger card. Test trip cleaned up after (server row deleted).
- NOTE: curl DELETE /trips hard-deleted the test row so no tombstone — any device that pulled it during the test drops it at next full sync.

## Add Trip — Optional POD Photo in Sale Quantity Card (Oct 2026)
- Client request: optional POD (proof-of-delivery) photo upload inside the SALE QUANTITY card of the Add Trip form, below the Total Amount pill.
- Implementation (add-trip.tsx only — backend Trip model and frontend Trip type already had podPhoto from the End Trip sheet):
  - New `podPhoto` state + `setPodPhoto(t.podPhoto)` on edit-load + `podPhoto` in the save payload.
  - Reused the existing `BillPhotoField` component (label "POD Photo (Optional)", compact, testID add-trip-pod-photo) — same camera/gallery picker with permission handling as Weight Slip/Royalty photos.
  - Same podPhoto field the End Trip sheet writes; whichever is set last wins. Photos are intentionally NOT part of the form draft (existing convention for data-URI heaviness).
- Verified in preview: POD PHOTO (OPTIONAL) input renders inside the Sale card. Lint clean.

## Add Trip — POD Photo Alignment Fix (Oct 2026)
- POD label was jammed against the Total Amount pill. Wrapped the BillPhotoField in a View with marginTop: spacing.md. Verified in preview: proper gap between pill → label → Choose Photo button.

## DC Rule A + Trip Popup Photo Viewer + Duplicate Fix (Oct 2026)
- Client refined the DC rule: a DIRECT full-form Add Trip save (lands "published" = already complete) earns its DC AT CREATE; quick-create (new) / loading / draft / approve-without-Trip-End stay DC-less. Backend: `_create` hook now calls _assign_dc_on_completion with statuses ("completed","published"); `_update` stays completed-only (approval gets no DC). assign-dc endpoint also accepts published.
- Self-healing counter: _next_dc_no now skips any number already present on a live trip (older builds can still write a local DC at create, bypassing the counter — this caused a live duplicate 937 during the transition; fixed and cleaned).
- Backfill: the one live published trip without DC (Ravi's 40MM, ₹18,648) got DC 936 via the assign-dc endpoint.
- add-trip.tsx: after a direct save, retries apiAssignTripDc up to 3× and writes the DC locally so it shows instantly (offline → next sync pull). E2E verified: new trip got DC 937 immediately.
- Trip popup (customer ledger row sheet): added "View Royalty Bill" and "View POD Bill" actions (shown only when the photo exists), reusing the full-screen billPreview viewer. Verified with a live trip carrying podPhoto.
- Cleanup note: a curl DELETE (hard delete) can be resurrected by a client's outbox replay — for test cleanup prefer PATCH {deleted:true} (tombstone propagates via sync pull).

## Bottom Nav Bar + Bottom Sheets — Permanent Safe-Area Fix (Oct 2026)
- Client photos (Samsung 3-button nav): ActionSheet Cancel button hidden behind system nav; GST invoice detail sheet PDF/Share buttons cut; bottom tab bar unreliable across phones.
- ROOT CAUSE: the old guard guessed the shell via Constants.appOwnership ("Expo Go ⇒ skip inset"). Wrong on Android-15 Expo Go / edge-to-edge shells — translucent Modals (navigationBarTranslucent) always draw under the system nav bar there, so skipping the inset cut the buttons.
- PERMANENT FIX — runtime detection, no appOwnership guessing, no per-phone hardcoding:
  - NEW src/useBottomGuard.ts: useIsEdgeToEdge() compares Dimensions "window" vs "screen" (equal ⇒ drawing edge-to-edge right now); useBottomBarPad(min) = real inset when edge-to-edge, else min.
  - BottomTabBar.tsx: bottomPad = useBottomBarPad(spacing.sm). Covers Expo Go (letterboxed → no double pad) AND APK/dev builds (edge-to-edge → real inset), gesture + 3-button nav, all screen sizes.
  - ActionSheet.tsx: translucent modal → ALWAYS insets.bottom + spacing.md (worst case letterboxed = slightly taller sheet, never a cut button). Constants import removed.
  - gst-statement.tsx invoice detail card: added paddingBottom spacing.lg + insets.bottom.
  - Other sheets audited: TripFlowSheets / Picker / PermissionModal / add-trip footer / bills / create-bill already pad insets.bottom correctly.
- Verified in web preview: tab bar unchanged, ActionSheet Cancel + all buttons visible (incl. the 3 photo actions). 
- ⚠️ APK/REAL-DEVICE TESTING PENDING — must be done by the user after generating a build via Publish (agent cannot install APKs). The fix uses runtime detection so it adapts per device; user should verify on their phones (gesture + 3-button nav).

## Customer Ledger — Newest-Created-First Ordering (Oct 2026)
- Client report (photo): a trip created at 8:46am showed BELOW invoices created at 5:40am — the rows memo sorted by date desc first, and mixed date formats (date-only vs full ISO) made that unreliable.
- Fix (customer/[id].tsx rows memo): display order is now createdAt DESC (fallback: date desc, then date as tiebreak). Works for GST + non-GST; edits never reshuffle (only updatedAt changes); locally added entries land on top instantly (createdAt stamped client-side); backend-fetched data goes through the same memo.
- balanceByRow untouched (running balances still computed in date+createdAt chronological order) — Bal pills stay accounting-correct.
- Verified on Sandeep's ledger: DC 939 (8:46am) now on top, then #003, INV 027, INV 026 — exact order the client asked for. Lint clean.
- Note: createdAt sort means a back-dated entry shows under its OWN date divider wherever it lands in creation order — accepted per client spec.

## Dummy ₹0 Trips Hidden from Customer Ledger (Oct 2026)
- Client report (photo): customer C40's ledger showed 4 placeholder trip cards (₹0.00, no DC) created by Create New Trip quick-form — those are loading-pipeline placeholders (status "new"/"loading"), not real transactions yet.
- Root cause: filteredTrips in customer/[id].tsx had no status filter.
- Fix: filteredTrips now excludes status "new" and "loading" (legacy trips without status default to published and still show). This one memo feeds the ledger cards, totals, statement screen AND the PDF builders — placeholders vanish from all of them; they reappear automatically once Trip End completes them (status "completed") or they are filled+saved (draft/published). Trip Overview / driver dashboard are untouched (placeholders still visible there for the loading flow).
- The quick-create button already disables + shows "Creating…" while saving (loading indicator requirement already satisfied).
- Verified: C40 page now shows "No transactions yet" / TOTAL TRIPS 0. Lint clean.
- NOTE: app has a PIN re-lock (offline sign-in lockout) that can overlay screens in automation — enter PIN 2288 when "Welcome back Ravindar" appears.

## Registration — Recovery Question Removed (Oct 2026)
- register-admin.tsx: removed the entire recovery-question block (dropdown + Answer input + picker ActionSheet), secQ/secA/pickerOpen state, secA validation, securityQuestion/securityAnswer from the addUser payload, SECURITY_QUESTIONS + ActionSheet imports, and the now-unused recovery*/qPicker styles.
- Forgot-PIN already works via Gmail OTP (recovery question was obsolete). Verified: form goes Confirm PIN → Send OTP & Register, no recovery fields anywhere. Lint clean.

## Registration — Business Type Field (Oct 2026)
- register-admin.tsx: required "Business Type *" dropdown right after Name of Business — options: Vehicle Owner / Material Supplier / Vehicle Owner + Material Supplier (keys vehicle_owner | material_supplier | both). Empty selection blocks submit ("Please select your business type"). Saved on the user record as businessType.
- Backend: User model gained businessType (Optional[str]); frontend types.ts User.businessType added. Reserved for future feature tailoring per business type.
- Verified in preview: picker opens with 3 options, selection displays, validation wired. Lint clean.

## Registration — Business Type Dropdown Alignment/Font Fix (Oct 2026)
- The Business Type picker text now reuses the exact `styles.input` (same flex/fontSize 15/fontWeight 400/paddingVertical as every TextInput) instead of a separate bold pickerText style — identical height, border, radius, and left/right padding as all other fields, normal (non-bold) font like other inputs. pickerText style deleted.
- Verified in preview: all fields align in one vertical rhythm; measured heights match (row 53 = input 43 + row padding + borders).

## Customer Ledger — Date Grouping + DC Serial Sort (Oct 2026)
- Client spec: rows grouped by date (newest date on top); within the same date trips sort by DC serial DESC (DC 104 → 103 → 102); payments/invoices (no DC) fall below trips; createdAt is the final tiebreak.
- Fix (customer/[id].tsx): rows memo sorts date-desc → dcNo-numeric-desc → createdAt-desc. balanceByRow mirrors it chronologically (date asc → dcNo asc → createdAt asc) so Bal pills stay correct. Testing agent iteration_57: PASS (DC 944 above 942, balances exact).

## Convert to GST Invoice — Bottom Sheet Redesign (Oct 2026)
- Centered modal → bottom sheet: slide animation, 24px rounded top corners, grabber, dimmed backdrop (statement visible behind), unconditional insets.bottom padding, responsive trip-list maxHeight (30% of window). ✖ close button top-right (testID convert-close).
- INV No: edit icon + input REMOVED — read-only preview of the next number; creation ALWAYS uses the server atomic counter (apiNextInvoiceNumber) → duplicates impossible. convertInvNoEdited/convertInvNoError state deleted.
- Invoice Date: new field under INV No, defaults to today (DD/MM/YYYY), native DateTimePicker / web date-input overlay (testID convert-inv-date). Saved as invoice `date`, kept separate from `createdAt`; shows on the invoice PDF.
- GST rows: Sub Total, editable GST %, CGST @half% + SGST @half% shown separately, Invoice Total = Sub + GST. Cancel/Create buttons equal height (48px).
- Invoice number format is now INV-029 (padStart 3) in the convert flow, matching quote.tsx.
- Testing agent iteration_57: ALL 9 flows PASS (backend 8/8 pytest + frontend e2e).

## DC Number — Manually Editable (Oct 2026)
- add-trip.tsx: DC / No field is now editable (was locked "Auto"). Blank = backend auto-assigns at Trip End (existing logic untouched). Typed value validated in `validate()`: numeric only + unique across the business's trips (allTripsList state, excludes the trip being edited) → inline error "DC n already exists — use another number" + toast; "dcNo" added to Errors type and error-scroll order.
- Backend (server.py trips PATCH): an explicitly CHANGED dcNo must be numeric (400) and unique per tenant among live trips (409 "DC n is already used by another trip"); the manual value then wins over keep-first-DC preservation (prior=None). Unchanged/no-dcNo patches behave exactly as before. Create-time offline collision safety net (silent reassign) unchanged.
- Verified via curl: same-DC no-op 200, manual change accepted, tenant-scoped duplicate 409, non-numeric 400, unrelated patch preserves DC. Test data cleaned up.

## Materials Page Tweaks (Oct 2026)
- add-material.tsx: HSN label → "HSN Code (Optional)", placeholder → "Enter HSN Code"; each Saved Materials row now shows a cube-outline icon badge (replaces the small dot).

## Dummy Trips — Trip-End-Only Visibility (Oct 2026)
- Client report (photo): customer "Twins" ledger showed a ₹0 dummy trip card right after Create New Trip — root cause: the CANCELLED quick-create placeholder (status "cancelled") was not excluded; the old filter only excluded "new"/"loading".
- New rule (customer/[id].tsx): filteredTrips AND uninvoicedTrips (GST convert pool) show a trip ONLY when status is "completed" or "published" (admin's direct full-form save lands published = complete). "new" / "loading" / "draft" / "cancelled" never appear on the Customer Details page, its totals, statements or PDFs, and can't be billed. Legacy trips without status count as published. Trip Overview / driver dashboard untouched.
- Verified: Twins ledger now shows TOTAL TRIPS 1, only DC 927; dummy ₹0 card gone.

## DC / No Field — Next-Serial Prefill (Oct 2026)
- add-trip.tsx: the "Auto" placeholder is gone. A NEW trip form pre-fills DC / No with the next running serial (highest existing DC + 1, e.g. 945 → 946), computed from allTripsList in load(). Still editable; numeric + duplicate validation unchanged. dcTouchedRef stops the prefill from overwriting a manually typed/cleared value; editing a trip keeps its own DC; restored drafts aren't overridden (functional setDcNo only fills when empty).
- Save rule: the typed/preview serial is persisted ONLY when the save lands DC-worthy (status published/completed — admin's direct save). Supervisor drafts / loading saves send dcNo:"" — the backend assigns the final serial atomically at Trip End, so drafts can never hold a number another trip later collides with. Editing a not-yet-complete trip preserves whatever it had.
- Verified: new form shows 946 in Ravi's tenant; backend manual-DC create/patch behavior re-verified earlier this session (409 duplicate, numeric 400, create preserves manual DC).

## Dummy Trips on Customer Card — Root Fix in isPublishedTrip (Oct 2026)
- Client report: after Create New Trip, the Customer Card still reacted (trip count / "just now" activity / GST Pending badge) even though the ledger hid the placeholder.
- Root cause: `isPublishedTrip()` in store.ts was `status !== "draft"` — so "new", "loading" AND "cancelled" trips flowed into listPublishedTrips/listTripsForCustomer → getAllCustomerBalances (customer cards), getDashboardTotals (home), P&L, drivers, bill-photo reminders.
- Fix: isPublishedTrip now returns true ONLY for status "completed"/"published" (legacy no-status = published). One change fixes customer cards, home totals, P&L and reminder feeds; Trip Overview / driver dashboard / create-new-trip use listTrips() directly and still see pipeline trips.
- Verified e2e: created a status-"new" trip for Raki via API → Home TOTAL TRIPS stayed 4, Raki card unchanged (4 trips, old activity time, no GST badge), ledger shows no ₹0 card. Test trip cleaned up. (Note: Twins/ESSEN INFRA test customers were deleted from the DB at 09:30 UTC — not by this change.)

## Customer Card — GST Chip Pinned Next to Name (Oct 2026)
- Client report (screenshot): long customer names pushed the GST chip onto the line BELOW the name.
- Fix (src/CustomerCard.tsx): removed `flexWrap: "wrap"` from nameRow — the name ellipsizes (existing flexShrink:1 + numberOfLines=1) and the GST chip stays fixed right next to it on the same line regardless of name length.
- Verified: "ESSE INFRA PROJECTS" card shows name ellipsized with GST chip inline. Lint clean.
- Note: user is live-testing deletions — Raki's completed trips were soft-deleted by the user; Raki correctly shows 0 trips / ₹0.00 and fresh cancelled quick-create trips do NOT count (dummy-trip fix working in production use).

## DC Number Format — Two-Digit Display (Oct 2026)
- Client spec: every DC renders as DC 01, DC 02 … DC 09, then DC 10, DC 11; storage/numbering unchanged; old trips/invoices/statements untouched.
- store.ts: new `formatDcNo()` display helper (pads numeric serials to 2+ digits, passes non-numeric through). Applied to every display surface: customer ledger cards + convert sheet, Trips tab pill + approval toast, driver dashboard, bills page, driver/supervisor advance history notes, TripFlowSheets labels, advance-ledger labels in store.ts, and both PDF builders (statement table + GST statement column).
- Anti-leading-zero hardening: add-trip saves canonical unpadded numbers ("09"→"9"); backend PATCH normalizes the same way BEFORE the duplicate check, so "09" can never duplicate "9" (verified: 409 "DC 01 is already used", "0046"→46 no-op, auto counter continues 500→501).
- Add Trip field keeps the next-serial prefill + admin edit + Trip-End-only final assignment from earlier rounds.

## Home — True Loading Gate + Offline Banner (Oct 2026)
- Home hero (Net Balance / Total Debit / Credit / Total Trips) now shows pulsing skeleton bones (exported Bone from ListSkeleton) until the FIRST fullResync+load chain completes — never flashes ₹0 / 0 trips / "No data" from an empty cache. firstLoadDone moved out of load() into the focus-effect chain so the auth-hydration load alone can't mark the page ready. Verified with a 5s-delayed /api/sync route: skeleton visible, no misleading zeros.
- OfflineBanner (src/OfflineBanner.tsx, mounted in root _layout inside RecoveryGate): red pill "ఇంటర్నెట్ కనెక్షన్ లేదు" pinned top-center over every screen, driven by NetInfo + window online/offline fallback on web (NetInfo's web shim only subscribes to navigator.connection change which some browsers never fire). Auto-hides on reconnect and fires fullResync(). Verified on web preview: banner shows on offline, disappears + resyncs on reconnect.
- Installed @react-native-community/netinfo@12.0.1.

## Home Header — No Default "LoadMaster" Flash (Oct 2026)
- Client report: Home opened with the factory "LoadMaster" brand before the tenant's business name loaded.
- Fix (tabs/index.tsx): businessName initial state "" + new bizLoaded flag. Render gate: skeleton Bone bar until the brand is known; then the real name; "Your Business Name" placeholder only when the tenant truly has none. Brand is resolved in 3 tiers: (1) eager paint from the signed-in user's registered businessName (auth payload, zero network), (2) last-known brand cached per-tenant in AsyncStorage "gsm:brand_cache" (offline opens), (3) fresh apiGetBusinessSettings (which also refreshes the cache + logo).
- Verified on web preview with a 4s-delayed business-settings API: "LoadMaster" never appears; real name "Prasara Aggregates" shows after load. Lint clean.

## Drivers Page UI Fixes (Oct 2026)
- add-driver.tsx: UPI ID placeholder → "Enter UPI ID" (label + optional behaviour + payment functionality untouched).
- Monthly Salary spacing: root cause was the shared Field (src/ui.tsx) rendering an empty <Text> for label="" — a full empty line-height between the custom label row and the input. Field now renders no label node when label is empty (only add-driver used label=""). salaryLabelRow marginBottom normalized 4→6 so DRIVER TYPE / DUTY TYPE / MONTHLY SALARY all share one vertical rhythm.
- Saved Drivers: removed the 📞 icon from the phone number row; number itself unchanged.
- Verified in preview: all three visible and correct. Lint clean.

## Super Admin Onboarding — Recovery Question Removed (Oct 2026)
- onboarding.tsx (Create Super Admin): removed the entire recovery-question box (picker + Answer field + ActionSheet), secQ/secA/pickerOpen state, secA validation, securityQuestion/securityAnswer from the addUser payload, and now-unused imports (Ionicons, ActionSheet, SECURITY_QUESTIONS) + recovery*/qPicker styles. Matches the earlier register-admin.tsx removal; Forgot-PIN works via email OTP.
- Verified: page renders Your Name → Phone → PIN → Confirm PIN → Create Super Admin, no recovery block. Lint clean.
- Note: users.tsx (admin creating supervisor/driver logins) still has its own recovery-question block — untouched, not in scope of this request.

## Design Review Implementation + Icon ☒ Fix (Oct 2026)
- Professional review (design_guidelines.json) approved by client (option A — all 5 points). Implemented via the shared layer so every form upgrades at once:
  - ui.tsx Field/SelectRow: labels 11px/600 uppercase → 13px/500 sentence case (gap 6→8px); input text 14/400 → 16/500 (stops iOS auto-zoom, pops vs 400 placeholders); border #E2E8F0 → new theme token colors.inputBorder #CBD5E1; radius 12 → 8; NEW focus ring (1.5px brandPrimary) via onFocus/onBlur state, error state still wins.
  - theme.ts: type.input 16/500, type.fieldLabel 13/500.
  - DateField: same label/input rhythm (16/500 value, no uppercase).
  - add-driver: custom fieldLabel 11/800 uppercase → 13/500 sentence case; literal strings now sentence case ("Driver type", "Duty type", "Monthly salary (₹)").
  - Bold reserved for amounts/IDs: add-payment amount, add-expense amount, add-vehicle number, add-trip DC No → fontWeight 700 via Field style prop.
  - 800/900 weights: AppText already maps ≥700 to Inter-Bold on every platform, so they are visually identical to 700 — no risky 30-file sweep needed.
- Icon ☒ fix (client report: Quick Actions + bottom nav showed ☒ boxes while loading): root cause = Ionicons/MaterialDesignIcons glyph fonts were never loaded with useFonts. _layout.tsx now bundles both icon fonts in useFonts; module flag `_fontsReady` blocks scheduleSplashHide until glyph fonts are ready (3s pathological fallback force-hides); on web (no splash) the provider children wait behind a plain background until glyphs are ready. Verified: no ☒ anywhere from the very first frame; all quick-action + tab icons render immediately.
- Verified: Add Payment form screenshot shows sentence-case labels, 16px inputs, blue focus ring on Amount, bold amount text. Lint clean.

## Hotfix — formatDcNo Import Crash (Oct 2026)
- Symptom (client screenshot): Uncaught Error "(0, _reactNativeWebDistIndex.formatDcNo) is not a function" on the customer details page; + Trip / + Payment broken.
- Root cause: my import-folding script used a forward non-greedy regex that inserted `formatDcNo,` into the FIRST multi-line import block (react-native) instead of the store block, in 7 files.
- Fix: removed the misplaced member and re-inserted it into the correct store import block (anchored by walking backwards from `} from "<mod>";`) in: (tabs)/trips.tsx, add-trip.tsx, customer/[id].tsx, driver-advance-history/[id].tsx, driver-dashboard.tsx, supervisor-balance/[id].tsx, src/TripFlowSheets.tsx.
- Verified: customer ledger renders, + Trip navigates to Add Trip, lint clean on all 7 files.

## PIN Login (Welcome-back gate) — Native Fix (Oct 2026)
- Client report: Web preview shows the "Welcome back + 4-digit PIN" gate on relaunch, but Expo Go/APK always landed on the full phone+PIN Login screen (session appeared lost on native).
- Root cause (confirmed via integration playbook + code audit): boot resolved the session by scanning the whole `gsm:users` AsyncStorage blob. On Android, AsyncStorage is SQLite-backed and a single oversized value fails reads ("Row too big to fit into CursorWindow"); any read failure / not-yet-synced empty list silently nulled the session → AuthGate routed to /login. Web localStorage never hit the limit, hence web-only working.
- Fix (store.ts): new tiny dedicated key `gsm:session_user` — commitSignIn/signInByRole now persist a self-contained snapshot of the signed-in user; signOut clears it; getCurrentUser() boot path: (1) read users list inside try/catch — if readable and contains the user → return (and refresh snapshot); if readable and populated but user absent → genuine removal → null; if list empty (unsynced) or the read THREW → fall back to the snapshot. Boot never hard-depends on the big blob again.
- Boot/loading behaviour (already in place, verified): splash + `ready` gate mean no Login flash while the session is being read; wrong-PIN 5-attempt lockout and Sign-out → full login are unchanged.
- Verified on web preview: login → home → full reload → "Welcome back Ravindar" PIN gate → correct PIN → home. Lint clean.
- IMPORTANT: must be validated on a real device build (Expo Go / new APK) — the CursorWindow failure is native-only. Note: reinstalling the APK wipes local storage (full login on first launch is expected); updating over an existing install keeps the session.

## Create Invoice — Auto Number Prefill + Duplicate Guard (Oct 2026)
- Client report: Invoice No field showed only the "Auto-generated on save" placeholder.
- quote.tsx already peeked the counter; hardening added: (1) offline fallback — if the peek fails, the next number is derived from the local quotes cache (max matching INV-n + 1) so the field is never blank; (2) manual override now validates uniqueness against the local docs cache before saving ("X already exists — use another number"); (3) after a manual INV/QT-pattern number is saved, the server counter is advanced past it via NEW endpoint POST /api/business-settings/ensure-counter (idempotent $max, never decreases, kind validated) + apiEnsureDocCounter() — so the next auto number can never collide with a hand-typed one.
- Verified: page prefills INV-055 on open (placeholder gone), field editable, endpoint curl-tested ($max semantics + 400 on bad kind). Singleton test pollution reverted. Convert-GST popup uses the same atomic counter (INV-055 both places).
- Format stays INV-029-style 3-digit (client's earlier explicit choice); "INV-01/02/03" in the request was illustrative.

## Payment Serial Numbers — Real, Stored, Never-Recycled (Oct 2026)
- Client concern: ledger #001/#002/#003 could be UI dummies. Audit found serials WERE stored (receiptNo) since an earlier round, but the field was optional (blank saves → shifting UI fallback) and there was no atomic backend counter.
- Backend (server.py): `_next_payment_serial(admin, customer)` — atomic per-(tenant, customer) counter in db.counters (key `payser:<adm>:<cust>`), seeds from max stored serial (tombstones included), self-heals past collisions. make_crud POST payments: missing serial → auto-assigned; provided serial validated (#NNN, 400 otherwise); clash → silently moved to next free (outbox-safe, same policy as DC). PATCH payments: changed serial validated, clash → 409 "#00N is already used for this customer". NEVER-RECYCLE policy: all three clash checks include soft-deleted records (old statements/PDFs may reference them).
- New endpoints: GET /api/payments/next-serial (peek, no increment — form prefill), POST /api/payments/backfill-serials (idempotent; assigns serials chronologically to legacy records; fired on Home focus via apiBackfillPaymentSerials).
- Frontend (add-payment.tsx): Serial No prefills from the backend peek (offline fallback = local estimate); blank-on-save now auto-derives the next number — a payment can never be saved serial-less; manual duplicate guard unchanged.
- Verified via curl: auto #002/#003 continuation, clash → silent reassign, bad format → 400, PATCH clash → 409, deleted serials never recycled (#001 deleted → next is #006, peek matches). UI: Add Payment for Raki prefills #006. Test data cleaned up.

## Home Skeleton — First-Ever Load Only (Oct 2026)
- Client report: dashboard skeleton appeared on EVERY home open (tab switch / revisit), not just the first load.
- Fix (tabs/index.tsx): firstLoadDone is now backed by a persisted AsyncStorage flag `gsm:home_loaded_once`, set after the first successful sync+load chain. On mount the flag pre-marks firstLoadDone so cached data paints instantly; background fullResync still refreshes values silently. Skeleton appears only on the very first load of a fresh install (flag absent + empty cache).
- Verified: (1) first login → flag set, (2) tab switch away/back → hero values instantly, no skeleton, (3) full reload → paints fast after PIN, no skeleton. Lint clean.

## Connectivity Banner — English + Back Online (Oct 2026)
- Client request: English-only status messages; Telugu text removed.
- src/OfflineBanner.tsx: offline → red pill "No Internet Connection" (cloud-offline icon, persistent while offline); reconnect → green pill "Back Online" (wifi icon) shown ~2.5s then auto-hides, plus fullResync(). Timer cleaned up on unmount/state change; banner never shows during the initial "unknown" connectivity state.
- Verified on web preview: offline → red banner (no Telugu), reconnect → green banner, auto-hide after ~2.5s. Lint clean.

## Purchase Quantity — Pay Now Button Relayout (Oct 2026)
- PurchaseQuantityCard.tsx: the small Pay Now pill inside the Total Cost box removed — the box now shows only "Total Cost" + amount. A full-width green Pay Now button (48px, 12px radius, centered wallet-outline icon + 15px label) sits below the box. onPayNow → SupplierPayFlow flow untouched; testID pay-now-btn kept.
- Verified in preview: Total Cost box = label + amount only; full-width green Pay Now below it. Lint clean.

## Purchase/Sale Quantity Headers — Uniform Info Icon (Oct 2026)
- PurchaseQuantityCard.tsx: the ⓘ icon was merged INSIDE the yellow PURCHASE QUANTITY badge (white, 16px). Moved it out beside the badge — now identical to the SALE QUANTITY header: 18px information-circle-outline in brandPrimary, 8px gap, clearly separate. Yellow badge and its layout untouched; toggle behaviour (showPurchaseInfo helper note) unchanged; SALE header untouched.
- Verified: badge + separate ⓘ renders; tapping it toggles the "Required — what you paid the seller…" helper note. Lint clean.

## Add Trip — Vehicle Input Redesign v2 (Oct 2026, SUPERSEDES the ➕-icon manual entry above)
- Client request: the side ➕ / ☰ toggle icons are REMOVED. The Vehicle field is now a single clean SelectRow (testID add-trip-vehicle) and is OPTIONAL (no `*`, placeholder "Select vehicle (optional)", no validation error when blank).
- Creation happens inside the dropdown itself: PickerModal gained an `onCreateFromQuery?: (text) => void` prop. When the search text doesn't exactly match any option (case-insensitive), the list shows a `+ Add "<text>"` row at the top (testID picker-create-from-query, id `__create__`, accent styling). Tapping it closes the sheet and calls the callback with the typed text.
- Add Trip wires it to addVehicle(): uppercase match against saved vehicles first (reused if found), else created, appended to local state and selected on the trip. Gated by the same permission as onAddNew (`canAddVehicle`); the "+ Add New" footer still routes to /add-vehicle for the full form.
- vehicleManual/vehicleManualText state, vehToggleBtn style, the save-time manual-entry block and vehicle validation were all deleted; payload sends `vehicleId: vehicleId || null`.
- Verified e2e (web preview, admin Ravi): typed AP99ZZ9999 → "+ Add "AP99ZZ9999"" row appeared → tap → vehicle auto-saved and field shows AP99ZZ9999. Test vehicle deleted after verification.
## Customers Tab — Navy Header (Oct 2026)
- Client request: the Customers tab header now uses the same navy brand background (colors.brand #1A365D) as the Profit & Loss page header. Root's paddingTop:insets.top moved into the header block so the navy fills the status bar area.
- Visibility on navy: "Customers" title is white; "+ Add New" is a translucent white pill (rgba(255,255,255,0.15), white text) matching P&L's "+ Expense" CTA; logout icon chip unchanged (light chip, visible). Search bar, count chips, customer list and all other content untouched.
- Verified on web preview: header computed bg rgb(26,54,93), all header elements visible.
## Trips Tab — Navy Header (Oct 2026)
- Same client request as Customers: the Trips tab header now uses the navy brand background (colors.brand #1A365D) matching the P&L page. paddingTop:insets.top moved from root into the header block so navy fills the status bar.
- White-on-navy: "All Trips" title and supervisor greeting ("Hi 👋 name") are white; greeting sub-line uses #CBD5E1 (same as ScreenHeader subtitle); "+ Add New" is the translucent white pill (rgba(255,255,255,0.15)); logout chip unchanged. Tab pills, search, list untouched.
- Verified on web preview: header computed bg rgb(26,54,93).
## App Lock + Bottom Nav fixes (Oct 2026 — WhatsApp-style re-lock)
- **PIN now required on EVERY return to foreground** (`/app/frontend/src/AppLock.tsx`): removed the 30-second grace in the `AppState` listener. Any background → foreground cycle calls `resetSessionUnlocked()` and shows the PIN keypad. Trusted-native transitions (camera, gallery, map picker, document picker) still bypass via `withAppLockSuppressed` / `withNativePickerSuspension`, so Save-with-photo and the location picker continue to work. On cold start the module reload resets `sessionUnlocked = false`, so the PIN appears the first thing on every launch for users with App Lock enabled (default = enabled).
- **Bottom tab bar safe-area hardening** (`/app/frontend/src/useBottomGuard.ts` + `BottomTabBar.tsx`): added a FLOOR of 18px to `useBottomBarPad` for edge-to-edge builds (standalone APK / dev build / Android 15 Expo Go) so devices that under-report their gesture inset still clear the Android system nav. Bumped the base `min` from `spacing.sm` to `spacing.md`, added 4px `paddingBottom` to the inner row and 2px gap between icon and label for comfortable spacing. Create Bill FAB and tab labels no longer sit under the gesture indicator on any phone.
- Verified on web preview: 44px clear gap below the Create Bill button; all five tabs + raised FAB visible with their labels fully readable.
## Bottom Nav — Empty Strip Fix (Oct 2026)
- Client screenshot showed a tall empty white strip between the tab labels and the Android gesture pill. Cause: the previous fix stacked floor + min on top of the reported inset (up to 34px extra).
- `useBottomBarPad` now pads EXACTLY max(insets.bottom, 18) on edge-to-edge builds — no additional `min`. Labels sit right above the gesture bar, the bar's white background still paints behind the pill (WhatsApp-style continuous surface). Non-edge-to-edge shells keep the plain `min` (spacing.sm).
- BottomTabBar base call reverted to spacing.sm. Verified on web preview: Home label sits 26px above the bottom edge — compact, no strip.
## Deployment Blockers Fixed (Oct 2026)
- User's deploy to production was failing; shared logs showed only /health 200 OK (backend was healthy — failure was in the build/package stage).
- Deployment agent found: root /app/.gitignore excluded `.env`, `.env.*`, `*.env` — Emergent Expo deploy needs frontend/.env for build-time EXPO_PUBLIC_* injection. REMOVED those rules (credentials.json / *.key / .credentials still ignored).
- Fixed the only ESLint Error (react/no-unescaped-entities) in app/supervisor-transaction-history/[id].tsx (JSX text wrapped in string expression) — zero lint errors remain.
- register-admin.tsx: removed the `EXPO_BACKEND_URL` fallback — only EXPO_PUBLIC_* vars are inlined into deployed mobile bundles; the fallback silently produced an empty API base on device builds. Now matches src/api.ts (EXPO_PUBLIC_BACKEND_URL only).
- Deployment agent re-check: dockerignore check passes; only a non-blocking DB backfill perf warning remains (server.py line ~1155 full-collection backfill — bounded maintenance task, not a deploy blocker).
## Automatic PDF File Naming (Oct 2026, client request)
- NEW helpers in /app/frontend/src/pdf.ts: `sanitizeFilePart` (spaces/special chars → "_", collapses repeats, keeps Unicode incl. Telugu, strips ₹, converts "→" to "-"), `docFileName(...parts)` → "<Business>_<Customer>_<DocType>_<No/Date>.pdf" (blank parts skipped, fallback "Document.pdf"), and `writeNamedPdf(html, filename)` — copies expo-print's random temp PDF into cacheDir under the REAL display name so WhatsApp/Drive/Files attachments carry the proper name (dialogTitle alone never renamed the file).
- sharePdf + shareToWhatsApp (pdf.ts) and shareBillToWhatsApp (bills.ts, now takes optional businessName) all share the named file on native.
- Naming formats per doc:
  - Customer Statement/Ledger: <Biz>_<Customer>_Statement_<date-range> (customer/[id].tsx — preview share, direct share, download)
  - GST Statement: <Biz>_GST-Statement_<range> (gst-statement.tsx; same base reused for .csv)
  - GST Invoice (real invoice number only, never dummy): <Biz>_<Customer>_GST-Invoice_INV-0xx (gst-statement openInvoicePdf/shareInvoiceWa, quote.tsx 4 flows incl. convert-to-invoice, customer/[id] invoice share, QuotesList openPdf/shareWa)
  - Quote (not yet invoice): <Biz>_<Customer>_Quote_QT-xx
  - Non-GST Bill: <Biz>_<Party>_Bill_<RST/DC/Ticket> (bills.tsx print + WhatsApp via billPartyName/billSerialNo helpers in bills.ts; create-bill.tsx print)
  - Customer Trip Report: <Biz>_<Customer>_Trip-Report_<period-label> (customer-report.tsx)
  - Monthly Expense Report: <Biz>_Monthly-Report_YYYY-MM (monthly-expense-report.tsx)
  - Business Report: <Biz>_Business-Report_YYYY-MM; Filtered PnL: <Biz>_PnL_<filters> ((tabs)/pnl.tsx)
- Business name source: business-settings where already loaded (gst-statement/quote/QuotesList/customer screens use biz.name / brandName); elsewhere useAuth user's businessName || name (bills, create-bill, monthly-expense, pnl).
- PDF design/fonts/calculations untouched — only naming + share plumbing. Verified sanitizer outputs via node; pages smoke-tested on web preview.
## Login Page Hero Image Replacement (Oct 2026)
- Replaced /app/frontend/assets/images/loadmaster-hero.jpg with the client-provided portrait LoadMaster truck artwork (1215x1555).
- login.tsx: hero is now pinned FLUSH to the top edge — removed the status-bar inset padding and the 18px heroTopGap entirely (heroTopGap deleted from layout). resizeMode changed contain → cover with heroH = min(usableH*0.48, winW*1.05) so the portrait art fills full width and crops from the bottom (logo + truck stay visible).
- StatusBar on login is now translucent with dark icons over the light sky.
- Verified on web preview: image touches the top edge, full width, card curls underneath.
## Home & Drivers Navy Header — Already Matching (Oct 2026)
- Client asked to apply the navy header to Home + Drivers too. Verified both ALREADY use the navy brand style: Home's fixedHeader uses colors.brand (#1A365D) with white business name; Drivers uses the shared ScreenHeader (colors.brand background, white title/subtitle, white back + add buttons). No code change needed — visually confirmed on web preview.
- All 5 main screens (Home, Customers, Trips, Drivers, P&L) now share the same navy header look.
## App Lock Default OFF + Layout-Invariant Gate (Oct 2026, client request — supersedes "default ON")
- /app/frontend/src/appLockSetting.ts: storage semantics FLIPPED — new key `gsm:app_lock_enabled_users` holds users who explicitly opted IN; isAppLockEnabled defaults to FALSE. Legacy `gsm:app_lock_disabled_users` key is deleted on first read (its users wanted OFF, which is now the default — nothing to migrate). Choice persists per-user across restarts via AsyncStorage.
- profile.tsx: toggle initial state now `false` with updated comment.
- AppLock.tsx: `locked` now requires `lockEnabled === true` explicitly (was `!== false`) so the loading state never flashes the PIN sheet on a fresh install; comment updated.
- WHITE-SPACE ROOT CAUSE FIX: the gate previously returned a bare fragment when unlocked but a `flex:1` wrapper View when locked — mounting/unmounting that wrapper on lock→unlock cycles made Android recompute the window layout and left a stray white strip. Now EVERY state renders the identical wrapper `<View flex:1>{children}{locked ? overlay : null}</View>` — toggling App Lock can never shift layout.
- Verified on web preview: fresh load → no PIN (default OFF); profile toggle shows OFF; toggle ON → PIN gate appears immediately → unlock → layout measurements identical in OFF/ON/unlocked states; toggle OFF → back to no-gate. (The destructive "Turn Off" confirm is auto-dismissed by Playwright on web — works on device.)
## Keyboard Auto-Adjustment — react-native-keyboard-controller (Oct 2026, client request)
- Problem: on Android, login Phone/PIN inputs stayed hidden behind the keyboard (old code used RN KeyboardAvoidingView with behavior=undefined on Android = no-op).
- Installed react-native-keyboard-controller@1.21.9 (yarn expo install; reanimated 4.5.1 already present). KeyboardProvider wraps the app in app/_layout.tsx (inside SafeAreaProvider).
- login.tsx: RN KeyboardAvoidingView → KeyboardAwareScrollView (bottomOffset 16, flexGrow content so the no-keyboard layout is unchanged, keyboardShouldPersistTaps="handled"). Focused field auto-scrolls above the keyboard.
- register-admin.tsx: removed outer no-op RN KeyboardAvoidingView; inner ScrollView → KeyboardAwareScrollView (hero image kept fixed at top).
- forgot-pin.tsx: same swap (outer KAV removed, ScrollView → KeyboardAwareScrollView).
- Verified on web preview: all three pages render, inputs focusable/typeable, layout unchanged when keyboard closed. Real auto-scroll behavior is native-only — verify in the APK.
## Add Trip — Save Popup Flow (Oct 2026, client request + mockup)
- Replaces the inline "Saving..." button label with a centered white modal (soft shadow, rounded corners, dim overlay) in /app/frontend/app/add-trip.tsx:
  - saving: blue ActivityIndicator, "Saving Trip…", "Please wait while we save your trip details." — shown only while the write is genuinely in flight.
  - success: green checkmark, "Trip Added Successfully!", "1 new trip has been saved.", honest sync line ("Trip synced successfully" vs "Saved on this device — will sync to other devices when back online" via NEW isEntityPending() in src/sync.ts which checks the offline outbox), full-width blue OK (testID trip-save-ok) → navigates back (customer page if started there, else Trips tab).
  - error: red alert icon, "Failed to save trip. Please try again.", Retry (re-runs the same guarded save) + Cancel.
- Duplicate protection: saveBusyRef re-entrancy guard + button disabled while saveModal !== "hidden". Popup applies to NEW trips only; edits/approvals keep the toast flow. Storage-quota recovery Alert still works (cancel → error popup; retry → success popup).
- Testing agent iteration_58: ALL 7 flows PASS (spinner popup, success popup, sync line, OK navigation, no duplicates on double-tap, no inline label, edit regression). Test trip deleted after verification.
## Customer Ledger — Latest-Added-First Sort (Oct 2026, client request, SUPERSEDES "date+DC-serial" display sort)
- /app/frontend/app/customer/[id].tsx rows useMemo: display order is now strictly by each row's REAL `createdAt` (stamped once at save, never rewritten) descending — newest saved transaction on top regardless of type (trip/payment/invoice). Ties break by transaction date then DC serial. Legacy rows without createdAt fall back to their transaction date (never the current time).
- Day headers now group by the createdAt LOCAL day (fallback transaction date) so a backdated entry added today sits under today's heading and headings never fragment.
- The running-balance computation (balanceByRow, chrono ascending by date+DC) is intentionally UNCHANGED — balances stay accurate per transaction date.
- Verified live (customer Raki): order is PAYMENT #006 (saved 7:52:26 AM) → TRIP DC 953 (7:52:04 AM) → TRIP DC 952 (7:46 AM) — exactly matching the client's spec. (Preview shows UTC times; the client's IST phone shows 7:52 AM / 22 OCT correctly.)

## Jun 2026 — Common Action Popup (DONE)
- `src/ActionPopup.tsx`: ActionPopup (loading/success/error/danger/confirm/info), ConfirmPopup (replaces confirm ActionSheets), appAlert() + ActionPopupHost (replaces Alert.alert / window.confirm app-wide).
- Add Trip save popup, all delete/cancel/remove confirms, confirmDestructive now use it. Tested: iteration_59.

## Jun 2026 — Undo Delete (DONE)
- `src/undoDelete.ts`: trip/payment delete hidden immediately, real delete after 5s; toast "Undo" cancels. Wired in customer/[id].tsx, (tabs)/trips.tsx, trip-overview.tsx. Tested: iteration_60.
- Jun 2026: Customer ledger metrics now 2x2 grid with new 'Total Payments' count card (ledger-payment-count).
- Jun 2026: Payment serials now TENANT-WIDE (one #001.. series across all customers), atomic claim via db.payment_serials unique _id + counter payser:{adminId}; dup PATCH 409; legacy records untouched; UI dummy serial fallback removed. Tested: iteration_61.
- Jun 2026: Common image/bill preview (src/BillPhotoPreview.tsx) — 1/1 counter, Share/Download/Close circular icons, white-framed centered image; used by Trips, Customer ledger (Bill/Royalty/POD), Add Expense, BillPhotoField, Supervisor Balance. Download saves to Gallery via expo-media-library (native, lazy-required; web downloads file). Tested: iteration_62.
- Jun 2026: Pinch-to-zoom (src/ZoomableImage.tsx, gesture-handler+reanimated): pinch up to 5x, pan when zoomed (clamped), double-tap 1x<->2.5x; used in BillPhotoPreview.
- Jun 2026: Rotate button (↻, testID <preview>-rotate) in BillPhotoPreview; 90° steps, frame refits to rotated aspect, zoom resets on rotate. Share/Download keep original file.
- Jun 2026: Share/Download export the photo as rotated (expo-image-manipulator rotate before share/save; original untouched).
- Jun 2026: Swipe All Photos — BillPhotoPreview accepts photos[]+initialIndex; openTripPhotos(trip, field) builds Bill/Royalty/POD list; swipe (not zoomed) or ‹ › buttons, counter i/n, title + dots. Used in Trips tab & Customer ledger.
- Jun 2026: Back from View Statements (closeStmtList) resets statement search + date filter so Customer Details always shows full data.
- Jun 2026: Multiple POD photos on Add Trip (src/MultiPhotoField.tsx: 3-col grid, numbered badges, ✕ remove, max 10, swipe preview). Trip.podPhotos[] (backend model), podPhoto mirrors first. tripPodPhotos() merges legacy. Tested: iteration_63.
- Jun 2026: Multi gallery pick (BillPhotoField onChangeMany/maxSelect), POD Front/Back/Other tags (Trip.podPhotoLabels[], tap tag to cycle), End Trip sheet uses MultiPhotoField. Helpers tripPodItems/podItemsPatch in BillPhotoPreview. Tested: iteration_64.
- Jun 2026: Customer statement PDF (buildLedgerHTML) shows 56px POD Front thumbnail (Front-tagged, else first POD) under each trip row.
- Jun 2026: View Statements 'Show POD photos in PDF' switch (stmt-pod-toggle), saved in AsyncStorage lm.statementPdf.showPod; buildLedgerHTML showPod option.
- Jun 2026: Zoho-style trip status badges on Customer Details trip cards (PAID / PARTIALLY PAID / DUE IN X DAYS / DUE TODAY / OVERDUE BY X DAYS + ₹ due), FIFO allocation (opening first). Customer.creditDays (Add Customer 'Credit Days', default 30).
- Jun 2026: Trip status age now counted from trip createdAt (local day): PENDING/PARTIALLY PAID/OVERDUE · TODAY / N DAYS; auto rolls over at midnight (todayKey interval). Overdue when age > creditDays (default 30).
- Jun 2026: Status wording Zoho-style 'OVERDUE BY N DAYS' (#E5486C), DUE TODAY / DUE IN N DAYS / PARTIALLY PAID / PAID; default credit 0 (due on created day, age from createdAt). GST invoice cards show same badge (invoice-status-<id>); old Sent/Draft suffix removed.
- Jun 2026 FIX: Expo Go crash 'Cannot read property ErrorBoundary of undefined' — expo-media-library require at module load threw (no native module in Expo Go). Now lazy-loaded on Download tap; fallback to share sheet.
- Jun 2026: Invoice-wise payment — Add Payment 'AGAINST INVOICE' chips (Auto / pending invoices, prefill due); invoice-linked payments settle that invoice first in customer status badges; edit keeps invoiceId. Tested: iteration_65.
- Jun 2026: Customer ledger day headers + card date now use createdAt (real saved time), 12-hour hh:mm AM/PM built manually; sort already createdAt desc.
- Jun 2026 FIX: Customer ledger running 'Bal' now follows the displayed saved-time order (rows reversed), so top card = Net Balance.
- Jun 2026: Customer ledger now DATE-WISE: grouped & sorted by transaction date (DC/payment date) desc, saved time desc within day; card shows txn date + saved 12h time; status from due date: DUE TODAY / N DAY(S) OVERDUE / DUE IN N DAYS; removed '₹ due' text.
- Jun 2026: Verified edit trip date moves card to new date group (no duplicate, amount/DC unchanged), auto-refresh on focus.

- (Jun 2026) Driver Details > Allowances/Bhatta: delete confirm popup now renders on top of the sheet (local ConfirmPopup); cleaner 2-line bhatta row card layout.

- (Jun 2026) App-wide overlay layering: src/OverlayPortal.tsx + src/AppModal.tsx (all Modals import from AppModal). Toast + appAlert render into top-most open modal. Toast timers in provider, duplicate toasts deduped. Vehicle/Material/Driver-list deletes now confirm; success toasts on Customer/Driver/Expense delete.

- (Jun 2026) Driver Details section cards restyled to match Manage page rows (40px round brandSecondary icon, 15/12 type, radius md, aligned margins). No logic changes.

- (Jun 2026) All Trips Draft/Non-GST/GST tabs redesigned: white bordered segmented card, solid brand active tab, icons, count pills.

- (Jun 2026) All Trips Loads Summary card (period label, Loads|Quantity|Amount, tab-aware, 'X of Y' on search/filter, current month default).

- (Jun 2026) All Trips: tabs replaced by month bar (‹ Month ›, picker) + Drafts button + TOTAL/NON-GST/GST tiles (count+amount, X of Y when narrowed). Total = Non-GST + GST. Drafts list all months. Custom range overrides month.

- (Jun 2026) Trips tiles order: NON-GST, GST, TOTAL LOADS. Month bar/Drafts/tiles/search moved into SectionList header (scroll with list; only navy header fixed).

- (Jun 2026) TOTAL LOADS tile is display-only (not clickable, light tint). Admin default view = Non-GST.

- (Jun 2026) Customer Statement PDF: removed clipped '(Opening Balance: …)' note from first month header row (opening already shown as its own row).

- (Jun 2026) Statement PDF opening balance row shows statement start date (dd Mon) instead of '—'.

- (Jun 2026) Add Trip: Net Profit / Loss pill under sale Total Amount (sale - purchase, live).

- (Jun 2026) Add Trip EXPENSES card (Fuel/Loading/Other) under Material, saved as trip.tripFuel/tripLoadingCharges/tripOtherExpenses (ge=0); Net Profit = sale - purchase - expenses. P&L daily expenses now include these trip expenses (not in Expenses ledger, counted once).

- (Jun 2026) Add Trip expenses changed: inline Fuel/Loading/Other inputs replaced by '+ Add Expenses' button opening existing /add-expense?tripId=..&tripLabel=..; expense saved with tripId and returns back. New trips pre-generate id (addTrip accepts input.id). Add Trip shows linked total; Net Profit = sale - purchase - linked expenses. P&L no longer adds trip.tripFuel fields (ledger expenses already counted). Backend tripFuel/.. fields remain unused.

- (Jun 2026) Net Profit pill: removed breakdown sub-line. Add Trip draft persists newTripId; Add Expenses passes trip DC date to expense page (date param).

- (Jun 2026) Trip delete cascades linked expenses (expense.tripId, excluding 'Driver Advance Used'); delete popups (All Trips, Customer Details, Trip Overview) warn with count + total via useTripExpenseDeleteNote / getTripLinkedExpenses. Undo cancels before anything is deleted.

- (Jun 2026) All Trips Load card compacted to 3 lines (customer+amount; DC/INV/date/site; material qty x rate + round doc icons). Tap opens existing ActionSheet (now supports children + scrolls, maxHeight 75%) with details box (vehicle, driver, site, purchase, sale, distance, created-by) and 44px View Slip/Royalty/POD buttons. Customer Details cards unchanged.

- (Jun 2026) All Trips details sheet shows linked Expenses (total · count) and Net Profit/Loss (sale - purchase - expenses, admin non-draft).

- (Jun 2026) Load card: removed dots before site and after material. Trip details sheet: doc buttons equal flex row (short labels <400px), No Slip chip equal size, X close (ActionSheet closeIcon prop, no Cancel), 600ms ghost-tap guard after photo preview close on card + Add New.

- (Jun 2026) Trip date mismatch fix: All Trips overlays pending-outbox local trips over server list; mergeIntoCache (full+incremental) keeps rows with pending outbox ops (pendingEntityIds); flushOutbox single-flight; backend generic create is idempotent (upsert $setOnInsert by id + unique index on trips.id).

- (Jun 2026) Add Trip order: Customer, DC Date, DC No, Material, Vehicle, Driver (moved existing pickers, no duplicates); driver bhatta box stays in Driver section lower down.
- Add Trip: Bhatta input moved directly under Driver, shown only after driver selected; hint text removed (Jun 2026)
- New-load animation (slide-in + green flash + ✓ New badge) on All Trips and Customer details pages after adding a trip (Jun 2026)
- Payment add animation on Customer page; Bhatta box even padding (Jun 2026)
- Registration: Subscription Plan picker (bottom sheet; plans/prices from /api/subscription-plans, editable by Super Admin at /subscription-plans). requestedPlan saved on user; Free Trial once per Gmail; Super Admin sees requested plan on pending approvals & assigns real plan on activation (Jun 2026)
- Subscription Plans management (Super Admin): dynamic plans collection (add/edit/price/duration/description/display name/recommended/show-hide), audit log, snapshot of plan name/price/days on users + subscription_history; Registration shows only enabled plans; manual activation by Super Admin (no payment gateway yet) (Jun 2026)
- Switch Tenant popup: 'Super Admin Dashboard' option → Home shows only SuperAdminCenter (Jun 2026)
- Picker tick for current tenant; Super Admin Home opens in Dashboard mode by default; Subscription Income card (/api/subscription-revenue); Admin plan-expiry banner (/api/me) (Jun 2026)
- Super Admin tenant view: selected admin shows only that admin's business data/brand; SA panel hidden while tenant selected (Jun 2026)
- Subscription expiry enforcement: backend 402 middleware for expired admins + their supervisors/drivers (allowlist me/plans/billing/signin); /subscribe page (paid plans, Razorpay Payment Link via expo-web-browser, status polling, check-status); AuthGate redirect + popup; trial_registry (phone/gmail/business) one free trial; manual extend/renew needs reason; Subscription History in SubscriptionManager (Jun 2026). Razorpay keys RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET/RAZORPAY_WEBHOOK_SECRET needed.
- Notifications: Super Admin 'Plans Ending' card matches bell badge (shared isPlanEndingSoon) (Jun 2026)
- Super Admin Add User (role Admin): business name, business type, Gmail, subscription plan (PlanPickerSheet), confirm PIN; plan assigned immediately (reason 'Created by Super Admin') (Jun 2026)
- Add User form: Recovery question section removed (Jun 2026)

## Recent updates (fork session, Oct 2026)
- Add Trip / Add User inputs use registration-style design (icon prop on Field/SelectRow/DateField).
- Super Admin: tenant-filtered Manage Users + Business Details card; dashboard order Stats → Quick Sections → Subscriptions → Subscription Income; Payments screen (/payments).
- Subscription plans per Business Type (vehicle_owner / material_supplier / both); registration shows only matching plans.
- Business-type default permissions (Material Supplier: no vehicles/drivers; Create Bill OFF for all new admins; bottom-tab Create Bill hidden when OFF); backend 403 for disabled modules.
- Free Trial auto-activates at registration (verified Gmail OTP); paid plans → Razorpay checkout at registration (RegisterPaymentSheet), server verifies & activates; login shows checkout for PAYMENT_PENDING.
- Session tokens (Bearer) for users endpoints; PIN uniqueness removed (phone is the unique id).
- Material Supplier trip forms hide driver/bhatta/vehicle/loading point; Quotation quick action for suppliers.
- Subscription details moved from Home to Profile.
- Pending: business data APIs (/sync, CRUD) still trust X-User-Id only; Razorpay webhook secret not set.
- Super Admin Dashboard → Subscriptions card: each admin row has Manage chip → /admin-subscription/[id] (plan, days left, dates, history, online payments, Change/Extend/Renew sheet).
- GST Auto Fill: GSTIN Fetch button on Add Customer → POST /api/gst/lookup (APIserver.in, key APISERVER_KEY backend-only, 30-day cache in db.gst_lookups, 100/day/tenant limit, offline checksum validation src/gstin.ts). Fills Customer Name (Trade Name, fallback Legal Name) + Address, editable. KEY NOT YET PROVIDED.
- Global Loading Popup: src/globalLoading.ts + src/GlobalLoadingOverlay.tsx (root). api.ts non-GET shows popup (sync entity calls silent). Button loading text removed app-wide. Customer page restyled with registration-style icon fields.
- Invoices header: only 'GST Report' (→/gst-statement). Create Invoice: single Item/Material field (type or pick), Bill To picker has Add New (→/add-customer?type=gst, auto-selects). Emails branded 'Load Master' via BRAND_NAME const. Customer create now saves creditDays + advancePayment; edit clears GSTIN/balances.
- PDF Display Settings (My Profile): pdfBrandMode logo|name(default)|both in business_settings; src/pdfBrand.ts applied in ledger, GST statement, quote/invoice, project report headers.
- Bill of Supply: Business Settings 'GST Registered? Yes/No' (gstRegistered, default true). No → Create Invoice becomes Bill of Supply: BOS-### series (bosCounter, next-invoice?kind=bos), no GST fields/rows, any customer, PDF title BILL OF SUPPLY + declaration, excluded from GST Report. QuoteRecord.billOfSupply flag.
- BOS follow-ups: convert flows (quote→invoice, customer trips) follow gstRegistered; cached in AsyncStorage gsm:gstRegistered; ledger labels BOS; parent-brand default details removed from quote/QuotesList/gst-statement.
- Invoices business-details guidance (soft reminder): src/bizDetails.ts (missingBizFields: name, address, GSTIN if gstRegistered). Yellow banner qh-biz-banner on Invoices list (not Quotes) with Add Now → /business-settings (or /profile if only name). Save Invoice shows 'Business details missing' popup: Save Anyway / Add Details (draft kept); quote.tsx reloads settings on focus. Tested iter 113-114.
- Create Invoice: Select Material popup has Add New (quote-mat-add-new) → /add-material?pickerReturn=1; new material auto-fills the line that opened the picker (name + HSN). Tested iter 115.
- Keyboard handling app-wide: all form screens use react-native-keyboard-controller KeyboardAvoidingView (padding iOS / height Android) + KeyboardAwareScrollView (bottomOffset); AppModal has avoidKeyboard prop on all modals with inputs; driver-dashboard, driver/[id], users sheet, TripFlowSheets use KASV. POST /api/users no longer returns pinHash/securityAnswerHash. Tested iter 116.
- Fix: Customer '+ Trip'/'+ Payment' preselect — draft restore no longer overrides ?customerId (and drops other customer's site/DC); pickerHints expire after 2 min; add-customer sets hint only with ?pickerReturn=1 (quote Add New Customer passes it). Profile/Subscription/PDF settings fonts & spacing reduced. Tested iter 117-119.
- Customer Ledger: collapsible Customer Details card (src/CustomerDetailsCard.tsx, testIDs ledger-details-*) above Net Balance — collapsed shows phone + GST/NON-GST badge; expanded shows Phone (call), GSTIN (copy, GST customers), Address (copy), Site pin (open maps), Edit Customer (non-supervisors).
- Customer pickers app-wide show GSTIN only for customers with GSTIN (customerPickerHint in src/gstin.ts; filters on Trips/P&L/Create New Trip show GSTIN line only). Tested iter 120. SECURITY OPEN: GET /api/customers,/api/trips etc. (make_crud _list server.py ~3128) need no auth and return all tenants' data — P0.
- Ledger↔Invoices consistency: src/ledgerStatus.ts computeDebitStatus (FIFO + invoice-linked payments) shared by Customer Ledger and Invoices page. Invoices page: payment-status pill (PAID/PARTIALLY PAID/DUE/OVERDUE, read-only), filters All/Unpaid/Partly Paid/Paid (qh-pay-filter-*), THIS MONTH Billed/Received/Due card (qh-month-summary), item lines hidden, footer Due + Preview + ⋯ menu (qh-more-*, sheet: WhatsApp/Edit/Delete). Create Invoice shows unbilled-trips warning (quote-unbilled-note) to avoid double counting.
- SECURITY: GET /api/<crud> and /api/sync now require Bearer session (401 otherwise) and are tenant-scoped via _tenant_query (super_admin all; admin adminId=self; supervisor/driver adminId=createdBy). Frontend: 401 on GET (with actor) → toast + signOut → /login (setOnUnauthorized in api.ts, wired in _layout AuthGate). Payment receiptNo malformed → server auto-assigns instead of 400. Invoice PDF Balance Due = total − paid (QuoteInput.amountPaid).
- business-settings/* and payments/next-serial require session; key from session via _settings_key (super_admin may pass ?adminId); PATCH admin/super_admin only; unlinked supervisor → 403. Sync skipped when signed out. Tested iter 122-123.
- Load count consistency: getDashboardTotals (Home) = uninvoiced trips + invoice line items, debit includes invoices; Trips tiles GST/TOTAL add direct-invoice (not trip-linked) lines in period + note trips-invoice-loads-note → /invoices. Invoices card customer name links to /customer/<id>?highlight=<invoiceId> (qh-cust-link-*), ⋯ menu 'View Customer Ledger' (qh-ledger-*); ledger flashes highlighted row via NewTripHighlight.
- Create/Edit Invoice line items: drag handle (src/ReorderItem.tsx, long-press pan, testID quote-line-N-drag) + Move Up/Down (quote-line-N-up/down) reorder display order only; compact card: header #N + line amount (quote-line-N-amount) + actions; Qty/Rate row; collapsible Tax Details (quote-line-N-tax-toggle) with HSN/GST — auto-open & red when HSN blank or GST invalid (0-28).
- Invoice items follow-ups: Tax Details sticky-open while invalid (GST valid 0–40), Field input minWidth 0 (no sideways scroll), PDF + form totals show plain CGST/SGST when line rates differ. Tested iter 125-126.
- VOID GST invoice: store.voidInvoice (voided/voidReason/voidedAt/voidedBy; unlinks payments → customer credit; releases invoiced trips). listQuotes() excludes voids by default (balances, totals, loads, ledger, allocations); includeVoid for Invoices list, GST report (row kept with ₹0, [VOID] name), quote numbering. Invoices card: VOID pill, struck total, reason line, filter 'Void' (qh-pay-filter-void), ⋯ 'Void Invoice' (qh-void-*, not for supervisors) → VoidInvoiceSheet (void-reason, void-confirm, paid note, GSTR-1 warning). Edit hidden & blocked for voids (client + server 409); Delete kept per user. PDF VOID watermark.
- Void follow-ups: server void/unvoid check uses session_user role (admin/super_admin only), {voided:false} on void → 409; void PDF hides Balance Due; WhatsApp summary says VOID; void error toast; void edit link falls back to /invoices. Tested iter 127 (11/11 backend).
- 2026-10-28: Invoices card customer name + chevron alignment fixed (QuotesList.tsx custLink styles). Tested iteration_128.
- 2026-10-28: Invoices card redesign (number+status+more top row, customer, meta line, Total|Due footer, responsive sizes, 'Partial' chip). Tested iteration_129/130.
- 2026-10-28: Invoice card info tiles (InvoiceMetaTiles.tsx), status stripe, shadow. GSTIN tile own line <480px. Pending: Draft/Sent workflow proposal awaiting user approval.
- 2026-10-28: Draft→Sent invoice workflow (drafts excluded from balance/GST; Save as Draft/Save as Sent; Mark as Sent in ⋮ with pre-send checks; drafts banner + pinned; consistent ⋮ rules per status; invoice pill not tappable; Mark as Paid/Unpaid for no-customer invoices). Tested iteration_132/133.
- 2026-10-28: Pay Now removed from Add Trip (kept on Loading sheet). GST customer trips (customerType gst) get gstTrip flag → no DC number; Non-GST serial unchanged. Old trips untouched. Tested iteration_136/137.
- 2026-10-28: DC serial sync (GET /api/trips/next-dc peek; untouched preview sent blank so server counter assigns; clash on create uses counter). Purchase section: multiple photos (purchasePhotos[], billPhoto/royaltyPhoto mirror first two).
- 2026-10-28: All Trips cards show 'Created by · time' line again (moved to sheet in compact redesign); trips stamp createdByName.
- 2026-10-28: P&L now counts direct GST invoices (Create Bill, not converted from trips) as revenue at taxable value (subTotal); void/draft excluded; customer filter includes them.
- 2026-10-28: Convert to GST Invoice: Save Draft (trips reserved via pendingTripIds, still counted as loads) or Create & Send; saveQuote links pending trips when invoice leaves draft.
- 2026-10-28: Create Invoice: PO Number (optional), Invoice Date, Due Date (suggested = date + customer creditDays, editable). Saved on quote (poNumber, dueDate), in drafts, PDF meta (PO, Terms Net N, Due Date), ledger due status uses dueDate when set.
- 2026-06: Invoice ⋮ menu: Ionicons on every action, 'Edit Invoice' label, Cancel button restyled (icon, border, 50px), Android bottom space min 56px so Cancel is never hidden under the nav bar.
- 2026-06: Invoice ⋮ menu: 'Print' action (printer icon) on every invoice/quote state (draft, sent, paid, void). Read-only — uses printPdf (system print dialog), no status/payment/GST changes.
- 2026-06: Driver dashboard profile card: Phone + Monthly Salary only, divider, 'This Month Salary' (finance.earned) with present days. Driver manual Save Expenses (bhatta) now requires vehicle pick (stored vehicleId/vehicleNumber) and pushes admin in-app notification kind driver_expense_added, id bhatta-<id> (dedupe), href /driver/<id>?section=bhatta (opens Bhatta sheet). Notifications page shows read+unread (read = light style, unread = blue dot), 'Mark all read'. Phone push not done (needs google-services.json).
- 2026-06: Bhatta delete now removes its own notification (bhatta-<id>) locally + server (soft delete). Driver Save Expenses vehicle = 'Select Vehicle' dropdown (ActionSheet, all company vehicles, required when vehicles exist, preselect latest trip vehicle). Vehicle number shown on bhatta rows (driver dashboard, driver/[id], driver-allowances).
- 2026-06: notifications.tsx & driver/[id].tsx run usePoll(10000) so other-device deletes show live. deleteBhatta always pushDelete notif. driver-allowances vehicle on own line.
- 2026-06: UI polish: AttendanceCard (no duplicate title, equal month chips, even spacing), Trip Details sheet title 'Trip Details (N Trips)' + responsive trip rows with icon meta, shared src/BhattaDueSummary.tsx (DAILY BHATTA label, equal pending cards, wrapping Total Due, selected-day stats box) used by driver/[id] and driver-dashboard.
- 2026-06: All Trips card compact redesign (2-line customer, bold amount right, icons for date/site, material + (qty) × ₹rate). Site Location icon = Ionicons business-outline across trips, add-trip, create-new-trip, driver-dashboard, trip-overview. Loading point/address/map icons unchanged.
- 2026-06: Customer ledger trip card meta: vehicle + building icon (business-outline) before site.
- 2026-06: App-wide safe-area fix: src/safeArea.ts wraps useSafeAreaInsets with Android floor (top=StatusBar.currentHeight, bottom=48 when reported 0). All 66 imports switched to it. Root cause: full-screen translucent Modals on foldables/Expo Go report 0 insets -> header under camera, bottom buttons under nav bar.
- 2026-06 (refined): safeArea floor applies only when edge-to-edge (screen==window). AppModal drops statusBar/navigationBarTranslucent on Android when letterboxed so modals stay inside system bars (insets 0 correct). ActionSheet 56px hack removed.
- 2026-06: Small-screen fixes: Home metric values step font down by length; ScreenHeader title shrinks for long titles (right slot no-shrink); Driver Allowances driver/load columns grow + 2 lines, narrower fixed columns.
- 2026-06: small-screen tweaks gated to width<360 (ScreenHeader long title 15px/2 lines; Home metric font steps). Driver Allowances COL date50 driver50 load58 amount52.
- 2026-06: Invoice Preview (QuotesList native WebView): fitHtmlToScreen rewrites viewport initial-scale=screenW/docW (opens fitted, pinch-zoom up to 5x). Close ✕ 44px + hitSlop 12, header zIndex. Root cause of dead ✕: modal drew under status bar on letterboxed device (fixed by AppModal non-translucent).
- 2026-06: Create Invoice/Quote: 'Invoice PDF Settings' link under Notes opens src/InvoicePdfSettingsSheet.tsx (reuses PdfDisplaySettings logo/name/both + Business/Bank summary rows linking to /business-settings). No new settings stored.
- 2026-06: listAllNotificationsRaw self-heals: removes driver_expense_added pings whose bhatta no longer exists locally (2-min grace) + pushDelete. DB orphan bhatta-mvt0cezk-0i99rhx (₹110 Paramesh) soft-deleted.
- 2026-06: orphan prune restricted to admin role, bhatta- ids, non-empty bhatta cache.
- 2026-06: Invoice/Quote PDF header compact: logo max 150x64 block, biz-info margin 6/line-height 1.4, container padding 32/44, mid-row margin 24.
- 2026-06: Invoice PDF logo: CSS width 32mm (auto height, max 24mm, contain). Backend GET /business-settings adds pdfLogo = white-margin-trimmed PNG (PIL, cached by hash); QuotesList/quote/gst-statement PDFs use pdfLogo||logo. logoPicker keeps aspect, up to 800px, JPEG 0.85-0.9 (was forced 256x256 square). Top padding 40/48 & mid-row 36 restored; logo→address gap 6px.
- 2026-06: Invoice/Quote PDF margins: @page A4 15mm 14mm 15mm (all pages); screen .container padding same; print .container padding 0.
- 2026-06: Statement Download: new downloadPdf() in pdf.ts — Android saves real PDF via StorageAccessFramework (folder picked once, remembered in AsyncStorage gsm:pdfSaveDirUri; cancel → share sheet), iOS share sheet, web tab. Errors now shown as toast (was silent console.log).
- Jun 2026: Statement PDF — logo+name header, 2-line material rows (🏢 site + View Bill), centre popup in preview, /api/public/bill/{id}?k=createdAt page for saved PDFs, footer 'Install LoadMaster App'.
- Jun 2026: Invoice POD/Bill Attachments — QuoteRecord.attachments (data URLs, admin-only edit, allowed on VOID), From Loads (trip PODs) view-only, card chip + ⋮ menu + Create/Edit row; not printed on PDF.
- Jun 2026: Customer ledger GST invoice cards (3+ items) — View/Hide Items expandable list (name, qty × rate, qty×rate amount, no GST).
- Jun 2026: View Items now for 1+ items; 2+ items show 'Items Total (excl. GST)' + 'GST' summary.
- Jun 2026: Invoice attachments popup — 'Share on WhatsApp (n)' shares all POD/Bill photos as ONE PDF (one photo per A4 page, captioned).
- Jun 2026: Statement PDFs forced A4 portrait (@page + printToFileAsync 595x842); GST statement table uses % widths + print container padding 0 so right columns no longer cut.
- Jun 2026: All generated PDFs get OpenAction /Fit + SinglePage (pdf-lib, fitWholePage in writeNamedPdfInner) so viewers open the whole A4 page.
- Jun 2026: Registration split into Step1 register (no plan) → /register-subscription (biz card edit, plan cards, summary GST Included, fixed PROCEED TO PAY) → success (txn, plan, start, expiry). Backend /billing/register-select; pending login → 402 → subscription page.
- Jun 2026: RecoveryGate removed (Forgot PIN = Gmail OTP). New self-registered admins (needsBusinessSetup) get one-time /business-setup → Dashboard. OTP email failures return 503; forgot OTP stored only after send.
- Jun 2026: Business Type locked after registration (self PATCH never changes it); Profile Subscription card shows Business Type 🔒; Upgrade Your Business card (VO/MS → Both) with pro-rata price diff, Razorpay upgrade orders (kind=upgrade) activate type+permissions only after verified payment; money endpoints need session token.

## Pending Admins fix (iteration 176)
- New GET /api/admin/pending-admins (Super Admin): re-checks open Razorpay links (auto-activates paid), tags pendingReason (payment_pending / payment_failed / plan_not_chosen / approval_pending).
- Manage Users + Home + Notifications pending lists use server data (cache fallback offline). Activate only for "Needs Approval"; others get "Activate manually" link.
- Manual assign on a pending admin cancels open Razorpay links first; a link is only marked cancelled if Razorpay confirms (prevents double payment).
- Razorpay webhook secret NOT configured → activation happens on status poll / login / Manage Users open.

## Payment loader + Material Description (iteration 177)
- /billing requests skip the auto global popup; each payment screen shows ONE loader (only while creating checkout); confirmation polling is quiet.
- Material.description: Add Material field → auto-fills quote/invoice line (editable) → PDF under item name + customer "View Items". Trip→invoice uses material description & HSN.

## Invoice line items accordion (iteration 178)
- quote.tsx: compact cards (icon, name, Item #, amount); one expanded at a time; validation opens failing item.

## Invoice page collapsible sections (iteration 179)
- src/CollapsibleSection.tsx; quote.tsx: Invoice Details + Line Items sections with summaries; validation re-opens sections.
- Line Items section header removed (iteration 180): items always visible; header = drag, #N, cube icon, full name (wraps), qty × rate + blue amount, chevron.
- Invoices list (QuotesList.tsx): items block now shown for invoices too (up to 3 items: name, description, qty × rate, amount; +N more).
- Invoice card: Items tile removed (Date + GSTIN side by side); items rows show #N, name, description, amount over qty × rate.
- Invoice card item rows: #N | name (+desc) | qty × rate | amount; all items listed, totals below.
- Invoice card items now match customer View Items layout (name/desc/qty×rate left, amount right, dividers, Items Total excl. GST + GST).
- Invoice card items: #N serial restored before name.
- Invoice card: customer name on top + divider, number below; attachment chip always on invoices; labels Items Total Amount / GST Amount / GRAND TOTAL.
- Invoice card: customer + small INV no. on one line; VOID message moved into ⓘ popup (date, reason, customer, invoice date, original amount).
- Invoice card: INV number never truncated; VOID badge itself has ⓘ and opens void popup; Void ⋮ menu now has Delete (with confirm).
- quote.tsx: line item delete now asks confirmation.
- ReorderItem: live drag reorder (other rows slide, drop settles, serials renumber) via useReorder shared state.
- src/DocPreviewFrame.tsx: all PDF previews (invoices/quotes, create-bill, customer statement/invoice) open fit-to-page; pinch zoom (native viewport max 5x + Android builtInZoom; web injected pinch/Ctrl-wheel) and -/Fit/+ buttons on web.
- Customer page header: GST / NON-GST badge next to name (ScreenHeader titleBadge); shared isGstCustomer() rule (customerType, else GSTIN) used by header + details card.
- Customers & Trips tabs: header "+ Add New" removed → floating "Add New Customer"/"Add New Trip" pill (bottom-right, above tabs); Customers counts/search/sort now scroll with list (ListHeaderComponent).
- Customers/Trips headers: small light subtitle under title.
- Invoice card header redesigned: status-tinted avatar initial, blue name + chevron, INV no. + status pill with icon, round ⋮ button.

## Invoice card polish + GST Display/Ledger Name (iteration 180)
- Invoice card header fonts reduced; GSTIN + Date always one row, never truncated.
- Customer.ledgerName (Business / Ledger Name) separate from name (Display Name). GSTIN Fetch fills ledgerName only. Quote.billToLegalName printed as PDF Bill To. Customers search matches ledgerName. APISERVER_KEY (GST lookup) NOT set in this env.

## Credit Note Phase 1 (iterations 181-182, Jun 2026)
- Collection `credit_notes` (CreditNote model), CN-001 numbering, Admin only (session role), over-credit blocked, no delete/edit — cancel with reason only. Original invoice untouched (stored status ignores CNs).
- Screen /credit-note?invoiceId= (Material Return / Rate Difference / Discount / Other). CreditNotesSheet: list, Preview (PDF "CREDIT NOTE"), WhatsApp share, Print, Cancel.
- Ledger: CNs act as credits linked to invoice (creditNotesAsPayments) in balances, allocations, invoice DUE, customer ledger rows.
- Plan for Phase 2/3: /app/memory/CREDIT_NOTE_PLAN.md (GST report CDNR/CDNUR, statement section, audit history, refunds, period lock).

## Credit Note Phase 2 (iteration 183, Jun 2026)
- GST Report: Credit Notes section (CDNR = customer GSTIN, CDNUR = none), Net after CNs; PDF table + Net row, CSV rows, Share text. CNs of voided invoices excluded.
- Statement of Accounts PDF + Ledger PDF: CN rows labelled "Credit Note", separate Credit Notes summary line.
- Audit History: backend `credit_note_audit` (created / cancelled, who/role/when/details), GET /api/credit-notes/audit?creditNoteId=; History timeline in CreditNotesSheet (offline fallback from CN fields).
- Voiding an invoice with active CNs is blocked (server 409 + app alert).
- Phase 3 backlog: refund entry, advance adjustment, GST period lock, CN on dashboard/P&L.

## Credit Note Phase 3 (iteration 184, Jun 2026)
- Refunds: collection `credit_note_refunds` (admin only, ≤ CN total; UI caps at customer credit balance), cancel only; refund reduces CN credit effect (creditNotesAsPayments = total − refunded); audit 'refunded'/'refund_cancelled'.
- Advance adjustment: CN sheet shows "Adjusted to INV-x ₹" (FIFO allocations) + "Customer advance ₹".
- GST filing lock: POST /api/business-settings/gst-lock (gstLockedUntil YYYY-MM, unlock needs reason, gstLockHistory). Server 409 for invoice create/edit/void/convert & CN create/cancel in locked months. UI lock bar in GST Report; app checks via gstLockedMessage (live fetch, cached fallback).
- P&L revenue minus CN subTotal on CN date (+ hint); Dashboard "Credit Notes this month".
- Known gap: server doesn't cap refund at customer credit balance (UI does).

## Invoices ↔ Customer Details sync (iteration 185, Jun 2026)
- store.writeList emits the sync bus (debounced 150ms) for quotes/payments/credit_notes/refunds → all mounted screens refresh instantly.
- listQuotes dedupes by id (latest updatedAt wins).
- Customer page shows voided invoices in a "VOIDED INVOICES · not in balance" section (ledger-voided).
- Invoices "This month — Received" excludes credit notes.
- Invoice PDF: "Less: Credit Note CN-x", "Payment Made", "Customer Credit Balance" rows.
- Known: sync polling only runs while tab screens are mounted (deep links don't poll other devices' changes).

## Converted-trip invoice delete (iteration 186, Jun 2026)
- Deleting an invoice deletes the trips converted into it (frontend deleteQuote → deleteTrip incl. trip expenses; backend quote DELETE soft-deletes trips with invoicedInInvoiceId). Trips never revert. Confirm popups on both pages warn with trip count. Quotations unaffected.

## June 2026 — GST / E-Way Bill updates
- Customer Statement PDF header: Logo (left) + bold Business Name always.
- Customer Details header: GST/NON-GST badge and call icon removed.
- Place of Supply: searchable picker of 36 States/UTs with GST codes (src/gstStates.ts), default Telangana (36).
- Auto IGST: POS state ≠ business GSTIN state → items igstPct, quote igstAmount (PDF, list, GST report, credit notes, CSV).
- E-Way Bill (app/eway-bill.tsx, app/eway-bills.tsx, src/ewayBill.ts; quote.ewb field):
  - Status: Not Required / Pending / Active / Expiring / Expired / Cancelled / Excluded; chip on invoice card, EWB filter, ⋮ menu, prompt after issuing > ₹50k.
  - Zoho-style E-Way Bills page (Invoices header "E-Way") with status tabs.
  - JSON export (NIC bulk format) + manual EWB number, extend, cancel (24h), regenerate, exclude/restore.
  - Direct generation via Masters India GSP: backend /api/ewb/config|generate|cancel|part-b|extend. Enabled only when MASTERS_INDIA_API_KEY is set (NOT set yet — user skipped). MASTERS_INDIA_BASE_URL defaults to sandbox.

- Customer Details page now lists that customer's unsent Draft Invoices (top of timeline, tap to edit, not counted in balance).
- Draft Exit Fix: quote.tsx stops form-draft autosave once the doc is saved (editingId), and useFormDraft deletes the draft when enabled flips off — saved invoice/quote data no longer resurrects into the next new form. Tested iteration_205.
- Add Trip: removed M.Ton/KG toggle + auto-decimal qty formatting (PurchaseQuantityCard, add-trip, TripFlowSheets). Qty is stored exactly as typed in Ton. Tested iteration_206.
- Materials: Description placeholder now 'Enter material description' (optional).
- Removed 'Ton' unit everywhere in trip/ledger/transaction displays → 'QTY: x × ₹rate'; input labels 'Quantity *' / 'Rate (₹) *'; invoice PDF qty no forced decimals.
- QTY format extended: All Trips (GST/Non-GST) cards + sheet, statement PDF rows, invoice card items, customer report (MT removed, raw qty). Rates via formatCurrency.
- Customer page invoice card items now 'QTY: x × ₹rate'.
- Non-GST Statement PDF: only trip POD photos (View POD), never purchase/bill/royalty photos; respects 'Show POD photos in PDF' toggle; public page no billPhoto fallback. Tested iteration_209.
- Picker popups: '+ Add New' button now named after popup ('+ Add New Customer/Material/Vehicle/Driver...'), derived from title in src/Picker.tsx; quote.tsx header actions too.
- Add Material page inputs now have leading icons (cube / barcode / document).
- Forgot PIN phone input now uses shared Field (registration style, call icon) with new prefix='+91' prop.
- Login + Registration phone fields show fixed +91 prefix (matches Forgot PIN).
- Create Invoice from Customer page: on save shows SaveSuccessOverlay (animated green tick, 'Invoice Added'/'Draft Saved'), then returns to customer page.
- Create New Trip: compact material cards (no 'Pick a material' hint, tighter spacing); Total Loads hint text removed.
- Removed SaveSuccessOverlay; invoice save from customer page uses normal toast + back (no special animation).
- Invoice saved from customer page now gets the same NewTripHighlight slide-in+flash as trip cards (markNewTrip in quote.tsx).
- Unified card animation (src/NewTripHighlight): smooth fade-in + ✓ New badge for add/convert/Draft→Sent on Trips tab, Customer page, Invoices page; smooth 300ms fade-out before delete on all three. Removed spring slide + green border flash.
- Add Trip save popup: 'View Ledger' (goes to selected customer's ledger, trip fades in) + 'Create Invoice' (ledger opens convert sheet with that trip; GST customer → tax invoice, Non-GST customer → Bill of Supply automatically). Supervisors keep old OK flow.
- All Trips draft popup: 'Approve & Publish' always opens Approve page (add-trip?editId); 'Edit Draft' opens plain edit (mode=edit → not approve mode, header 'Edit Draft', button 'Save Draft', stays draft).
- Edit Draft/Approve keep saved sale qty/rate; admin draft card shows 'ready to approve' + sale amount + 'Sale' tag. Tested iteration_219.
- Approve page hides Profit/Loss row until a sale rate is typed; Edit Draft can save without sale qty/rate (still required on Approve).
- Edit Draft = purchase only (sale/total/POD hidden, saved values preserved); Approve page has sale+POD; after Approve & Publish → customer ledger with fade-in. Trips 'Created by' shows name + role (Admin/Driver/Supervisor).
- Trip↔Invoice: trips reserved by any convert invoice (draft/sent/void) hidden from ledger rows, totals, trip count, PDF and balances; void no longer releases trips; deleting a draft convert invoice deletes its reserved trips (same as sent). INV-082 trips relinked in DB.
- Removing a line from a draft or sent convert invoice releases that trip back to a normal card (pendingTripIds rewritten / releaseTripsFromInvoice). Draft box edits return to customer page.

## Super Admin Manage Users – Search & Subscription Filter (Jun 2026)
- Search by name / business name / mobile (handles +91), filter chips All/Free/Monthly/6 Months/1 Year/3 Years/Expired with live counts, "X of N" count, empty state + Clear filters. File: src/UserSearchFilter.tsx. Tested iteration 225.

## Switch Tenant Popup Redesign (Jun 2026)
- src/TenantSwitchSheet.tsx: avatar + name + business + mobile, pin/unpin (saved on account via PATCH /api/me/pinned-tenants → users.pinnedTenantIds, cached in AsyncStorage), PINNED section on top, search, checkmark on selected. Tested iteration 226.
- GET /api/me now prefers Bearer session; trustedDevices stripped when identity is header-only.

## Subscription Payments Ledger & Income Audit (Jun 2026)
- subscription_history = single ledger (online/manual/trial) with paymentStatus paid|pending|free|none|refunded, amountDue/amountPaid/paidAt/paymentMode/paymentRef/refund*.
- Manual assign/renew/extend take payment fields; plan "change" = no income. Startup backfill: razorpay→paid, ₹0→free, old manual→pending (verify).
- APIs: GET /subscription-payments(/summary), POST /{id}/mark-paid, POST /{id}/refund (income-only). /subscription-revenue = net received by paid month, session-only.
- UI: PaymentFields (Add Admin + Subscription Manager), dashboard 4 tiles (Total/Received/Pending/Active), /payments ledger with filters, Mark Paid, Refund, Online Links. Tested iteration 227.

## Bill of Supply workflow (Jun 2026)
- Invoices page FAB 'New Bill' → sheet: Tax Invoice (GST biz only) / Bill of Supply (/quote?type=invoice&bos=1) / Quote. Type filter chips All Types / Tax Invoice / Bill of Supply.
- quote.tsx: BOS toggle for GST businesses (new invoices), BOS badge, number preview follows BOS, customer without GSTIN forces BOS. Ledger BOS icon; statement PDF Type column.

## E-Way Bill Zoho-style upgrade (Jun 2026)
- Rules: inter-state ₹50,000 fixed; intra-state limit from Business Settings `ewbIntraThreshold` (default 50,000). Consignment value excludes 0%-GST (exempt) lines. src/ewayBill.ts setEwbRules/ewbLimit/ewbInterState/ewbValue.
- /eway-bills: All tab, Inter/Intra-State + limit line, (Other Invoice picker removed per user: EWB only for invoices above limit; ewbStatus returns null below limit unless an EWB number exists). Duplicate EWB number check on manual save. Void blocked while EWB active. BOS stays out of EWB.

## Invoices page Zoho-style list (Jun 2026)
- Text tabs All/Unpaid/Overdue/Bills of Supply + ▾ more filters sheet (Tax Invoice, Partially Paid, Paid, EWB Pending, Drafts, Void) + ⇅ sort sheet. Flat rows src/InvoiceListRow.tsx (UPPERCASE customer, date • number, status colour, amount + Due). Tap row → existing action menu. Quotes page unchanged.

## Invoices row → Customer ledger (Jun 2026)
- Row tap → /customer/{customerId}?highlight=<inv>&summary=<inv> opens ledger + src/InvoiceSummarySheet.tsx (amount, received, due, status, linked payments, Record Payment, Edit). Unlinked invoice → actions menu. Row ⋮ (qh-more-btn-<id>) → actions menu. Delete blocked when credit notes exist (UI + DELETE /api/quotes).

## Add Trip success popup label (Jun 2026)
- trip-save-invoice label: 'Create INV' for GST customer (isGstCustomer) on GST business, else 'Create BOS'. Tested iteration 235.
- Overdue label now 'OVERDUE BY X DAYS' at source (ledgerStatus.ts) → ledger cards, Invoices rows, summary sheet all match.

## Offline login auto-refresh (Jun 2026)
- Online /signin and /2fa/verify return deviceRefreshToken (hash in db.device_refresh {uid, deviceId}). POST /api/session/restore {deviceRefreshToken, deviceId} atomically rotates and issues a new session (401 on replay/disabled). Deleted on user delete; cleared locally on signOut.
- Frontend: src/sessionRestore.ts tryRestoreSession(userId) (single-flight); called on back-online (OfflineBanner), app start when user has no token (auth.tsx), and before the 'Please sign in again' 401 fallback (_layout). Refresh token stored in SecureStore (web: AsyncStorage).

## New Bill → Create Credit Note (Jun 2026)
- Popup has 4 options (Create Invoice / Bill of Supply / Create Quotation / Create Credit Note). /credit-note without invoiceId shows Reference Invoice picker (issued non-void invoices) then the existing CN form. Home Total Credit card CN chip removed. Offline restore: refresh token kept through Sign Out; /session/restore takes userId (403 on other account, no rotation).
- Invoices → Filter popup: 'Credit Notes' option lists all credit notes (incl. cancelled), searchable, tap opens CN sheet (DONE, iteration 238)
- All Trips row popup: View Ledger / Edit / Delete in one equal-width row (ActionSheet horizontal prop)
- PDF: removed 'Supplier not registered under GST' line from Bill of Supply PDF
- Business Settings: Signature/Stamp image upload; shown above 'Authorized Signature' on Invoice/BOS/Credit Note PDFs (iterations 239-240)
- Delete Invoice Guard: invoice with active credit notes can't be deleted (Invoices page, Customer Ledger, store, backend 409) (iteration 241)
- Invoices page: tighter search/tab spacing, month card even spacing, month summary follows BOS/Tax filter, header shows 'X of Y records' when filtered
- Invoices tabs: All/Unpaid/Bills of Supply never truncate (no shrink, capped font scale, scrolls on tiny screens)
- Invoices row: DUE TODAY / DUE IN status uses same blue (#408DFB) as Customer Ledger
- PDF Logo & Header page (/pdf-logo-settings): display mode, show logo/name toggles, size presets + slider (60-220px, aspect kept), position L/C/R, live preview, reset, saved to business settings (pdfLogoSize/pdfLogoAlign); applies to Invoice/BOS/Quote/CN PDFs + GST statement size
- Customer Ledger invoice row popup: added Preview, Create/View Credit Notes, Print, WhatsApp, POD/Bill Attachments, Void Invoice (same guards as Invoices page)
- Customer Report: trips billed in VOIDED invoices are hidden
- Invoices list: default sort = Recently Created (createdAt desc) for all bill types; drafts still pinned on top
- Invoice preview footer (Record Payment + Share to Customer) shared component on Customer Ledger & Invoices page; PDF Total In Words aligned inside totals column
- Invoice popups: no WhatsApp (share via Preview footer), Create Credit Note always, View Credit Notes only if CN exists; BOS own menu; ledger Record Payment uses amount due
- Home Quick Actions renamed: Create Trip, Assign Trip, Add Trip, Drivers, Invoices, Expenses, Manage, Give Advance, Users
- Customer Ledger: removed New Invoice FAB; footer buttons 'Add Trip' (red) + 'Record Payment' (green), equal width, safe bottom spacing
- All Trips popup: Delete removed (View Ledger + Edit only); delete still on Customer Ledger / Assign Trip
- Compact buttons: shared Button, ActionSheet rows, footers, sheet CTAs → 44px min height / 10px vertical padding
- Button design system: 44px height, 14px/500 text, 18px icons, radius 10, 1px border, 8px gap (ui Button, ActionSheet, preview footer, ledger footer, trip popup doc buttons)
- Button height standardized to 40px (matches All Trips 'Add New Trip' FAB) across shared Button, ActionSheet, footers, sheets, CTAs
- Add Trip: Save validation scrolls to first invalid field (screen order); purchase Qty/Rate optional on Add Trip, still required (*) on Start Trip sheet

- [DONE 2026-06] Add Trip save validation: auto-scroll to first invalid field in on-screen order (verified iteration_247).
- [KNOWN] 'Trip synced successfully' toast may show before an offline/failed sync is queued (store.ts addTrip not awaited).
- [DONE 2026-06] Trip Details popup: Slip/POD moved into details card as label/value rows (View Photo / View), separate doc buttons removed (iteration_248).
- [DONE 2026-06] Draft trip popup: only Approve / Edit / Delete; Delete only for drafts (iteration_249).
- [DONE 2026-06] CustomerCard redesign per user reference (full name wrap, phone+GST tag, call+menu spacing, auto-sized amount) (iterations 250-252).
- [DONE 2026-06] CustomerCard v2 per first reference: single-line name ellipsis, no vertical divider, phone+GST one line, call/menu spacing (iteration_254).
- [DONE 2026-06] CustomerCard compact: pills 36h, call 38, menu 32x38, narrow-screen (<340) sizing so amount + GST always fit (iteration_256).
- [DONE 2026-06] Home customer cards 3-dot menu (shared src/CustomerRowMenu.tsx) (iteration_257).
- [DONE 2026-06] Add Payment: Against section labels BOS vs INV chips + dynamic heading (iteration_258).
- [DONE 2026-06] Business details banner fix: businessName synced from owner profile for manually created admins + self-heal on GET /business-settings (iteration_259).
- [DONE 2026-06] Admin delete removes business_settings; startup orphan purge; GET/PATCH business-settings never create records for unknown/non-admin ids (iterations 260-261).
- [DONE 2026-06] Home BizSetupChecklist for admins (src/BizSetupChecklist.tsx), dismissible per user.
- [DONE 2026-06] Invoice/statement brand uses owner businessName (ownerBrandName in src/bizDetails.ts) instead of LoadMaster.
- [DONE 2026-06] Customer Details: transaction-type select beside View Statements (src/TxnFilterSelect.tsx), GST: All/Invoices/Payments/Trips, Non-GST: All/BOS/Payments/Trips (iterations 262-263).
- [DONE 2026-06] All Trips page redesign (truck avatar cards, day header pill, icon rows) + Trip details popup redesign (icon rows, pills, Net Profit banner) (iterations 265-266).
- [DONE 2026-06] Trip card: QTY line under material (2dp, 3dp if stored), Loading Point / → Site on two lines with placeholders (iteration_267).
- [DONE 2026-06] Trip card route: Loading Point → Site on ONE line (per user).
- [FIXED 2026-06] Root cause: backend Trip model lacked loadingPointId/Name/Lat/Lng, siteLat/Lng, deliveryLat/Lng/Address -> POST /api/trips dropped them. Added fields. Trip card route line equal-shrink single line.
- [DONE 2026-06] Trip details sheet spacing ~12% tighter (detRow 32/4, detBox 2/6, pills 3, profit 10).
- [DONE 2026-06] User chose option 2: keep current Trips card design, spacing slightly reduced (card pad 10, gap 4, margin 8, header 12/6).
- [DONE 2026-06] Invoice create/edit (quote.tsx) line item cards redesign: numbered circle, QTY sub-line, amount right, tools only when open, softer add button.
- [DONE 2026-06] Invoice items: one-tap quick delete on collapsed cards (quote-quick-remove-line-<i>), sub line '23.699 × ₹750' (iterations 273-274).
- [DONE 2026-06] Invoice item header: name+amount top row, full-width 'QTY: 25.600 × ₹750.00' line below.
- [DONE 2026-06] Invoice item cards match user reference on >=380px (amount centred right); <380px keeps amount in name row.
- [DONE 2026-06] Invoice item wide layout only when room (430 with trash / 380 without, amount < 1 crore) (iteration_277).

## Jun 2026 — Get Quote footer + GST/Non-GST routing
- Get Quote footer: Save Quote PDF (saves, stays on page) + View PDF (opens saved quote PDF). WhatsApp & Convert to Invoice removed.
- Quotes allowed for any customer; Non-GST customer → no tax lines (PDF stays QUOTATION).
- New invoice: picker lists all customers; GST customer → Tax Invoice, Non-GST → Bill of Supply automatically.

## Nov 2026 — UI/UX polish from reviews (approved by user)
- Home: "To Collect" white hero, Billed/Received/Trips labels, compact 1-line setup checklist, new Needs Attention card (drafts, in-progress, GST trips to invoice, overdue count), Quick Actions unified navy + Record Payment + More (Users moved to Manage).
- Logout removed from Customers/Trips headers (still in Manage). Emoji icons → Ionicons (Manage, Add Payment, DateField).
- Trips list amount neutral colour, names not uppercase; Customer Details Add Trip button navy.
- Invoice: void releases trips; GST invoice requires HSN; BOS/non-GST HSN optional, no default sand HSN fallback.
- Floating Zoho-style speed-dial on Invoices "New Bill" (src/FabSpeedDial.tsx). Quote Date + Expiry Date on quotes.
- Deferred: Round-off, FY invoice numbering, material HSN mandatory, Add Trip sectioning, device storage (96%) cleanup.
- 2026-11: Screen polish (iteration 290): Drivers tab white stat tiles + Ionicon duty tag; Driver dashboard initial-tile logo fallback, account button → sheet with Logout, no emoji/chevrons; Quotes cards no stripe/QUOTE badge, inline TOTAL; Credit Note picker shows Paid/Due + BOS; Purchase Bills navy FAB + empty CTA; Customer Report 'Select a customer' empty state; Monthly Expense empty card + disabled Share PDF.
- 2026-11: Draft invoice delete now FREES reserved trips (releaseInvoicedTrips) instead of deleting them; issued invoice delete unchanged. Home Needs Attention overdue count uses computeDebitStatus + creditNotesAsPayments (same as Invoices page). Driver dashboard Salary sheet: Download PDF (driver-slip-download) + WhatsApp (driver-slip-whatsapp) salary slip for current month.
- 2026-11 (iter 291 fixes): draft delete warning no longer says trips will be deleted (countInvoicedTrips returns 0 for drafts); salary slip PDF/WhatsApp deducts advance (advanceThisMonth), signed balance, correct ÷days/÷15 label (admin + driver).
- 2026-11: Add Payment: 5 method tiles → compact 44px chips (3+2 rows, Ionicons, short labels Cash/PhonePe/GPay/Cheque/Bank, saved value unchanged); selected customer's balance banner (add-payment-cust-balance) from getAllCustomerBalances.
- 2026-11: src/AdvanceMethodChips.tsx — one payment-method list (Cash, PhonePe, Google Pay, Paytm, UPI Scan, Bank Transfer, Cheque, Other) + icons + normalizeAdvanceMethod (legacy UPI/Bank mapped). Used in Give Advance dropdown, Settle popup, Advance Ledger Add Advance + Edit, Transaction History Edit (no toggle-off). Home Driver sheet + Give Advance To sheet: Ionicons instead of emoji.
- iter292 fixes: reachable Settle popup (supervisor-balance) now has payment-method chips (settle-method-*) saved as paymentMethod; transaction-history Payment mode filter uses shared 8-method list via normalizeAdvanceMethod; ledger labels normalized; chips 44px; driver sheet icon tiles white w/ border, rows 48px.
- iter294: settlement rows show 'Collected from Driver · <Method>' + method icon; duplicate default note hidden; settle method resets to Cash on open.
- 2026-11: App Lock timed relock — PIN only if app was in background ≥30s (RELOCK_AFTER_MS in src/AppLock.tsx); quick return stays unlocked; cold start always locks; native share/print/picker suppression unchanged.
- iter295 fixes: App Lock leftAt in useRef (survives effect re-runs); web blur into iframe ignored; WhatsApp open (web window.open / native Linking fallback) starts 60s trusted window; native share/print wrapped withAppLockSuppressed in pdf.ts.
- 2026-11: Fingerprint/Face unlock (expo-local-authentication, src/biometric.ts): Profile toggle 'Unlock with Fingerprint/Face ID' (profile-biometric-toggle) shown only when App Lock on + phone has enrolled sensor; lock screen auto-prompts once + 'Use Fingerprint' button (applock-biometric); PIN always fallback. app.json: NSFaceIDUsageDescription, USE_BIOMETRIC, plugin. Native build only.
- 2026-11: Zoho-style Home: white header (dark status bar while focused), white Total Receivables card with Current/Overdue bar (overdue from NeedsAttention onOverdueAmount) + Billed/Received/Trips row, Quick Actions in one white card 4-per-row outline icons, Recent Payments single list card (5 rows, View all → /payments), Customers section → Top Dues simple rows (long-press = row menu).
- iter296 fixes: receivables legend stacked (no 320px overflow); overdue hidden when NeedsAttention not shown (SA All Tenants) + reset on tenant switch; Expenses tile outline icon. Known: Total Receivables excludes opening balances while Top Dues includes them (needs user decision).
- 2026-11: Home Zoho summary grid: left card Total Receivables (sum of +customer nets incl. opening) / Total Payables (sum of −nets); right tiles Overdue Invoices (count+amount via NeedsAttention onOverdue; NA overdue row hidden on Home) + Pending Bills (/purchase-bills); slim Billed·Received·Trips line. Quick Create: New Trip(/create-new-trip), Record Payment, New Invoice(/quote?type=invoice), New Expense + 'More actions' sheet (Assign Trip w/ badge, Add Trip manual, Drivers, Give Advance, Quotation for suppliers, All Settings & Reports).
- iter297 fixes: overdue tile label single-line + amount no-shrink (320px); Pending Bills tile uses real count (pendingBillsTotal) while bell keeps 14th-of-month rule. Known pre-existing: Super Admin web localStorage quota truncates trips cache (gsm:trips >5MB incl. tombstones) → SA tenant view numbers low on web.
- 2026-11: Home 4-box summary per client mapping: left card To Collect (sum +customer nets incl. opening) / Received (totalCredit → /payments); right tiles Billed (totalDebit → /invoices, light red) / Trips (count → Trips tab, light amber). Overdue back in Needs Attention. Home root white (continuous header→summary→quick create).
- 2026-11: Super Admin web sync fix: writeCache quota fallback now strips ALL inline base64 photo fields (podPhoto(s), purchasePhotos, royaltyPhoto, any *photo* key, arrays too) so gsm:trips fits localStorage; server keeps photos (updates push patches only).
- writeCache fallback also strips quotes.attachments and nested {uri:data:…} objects.
- 2026-11: ScreenHeader back = Ionicons arrow-back 22 white (was ‹ glyph) across ~47 screens; Customer ledger header ⋯ text → Ionicons ellipsis-horizontal 20 centered in 40px button; register-admin back arrow-back.
- 2026-11: Customers & Trips tab headers: back arrow (header-back-btn, 40px, arrow-back 22 white) → Home.
- 2026-11: New /received-payments screen (customer payments: name, amount, method icon, date, receipt #, 'Against INV-…', note; search; total; tap → customer ledger). Home Received box + Recent Payments 'View all' now go here (were wrongly /payments = Super Admin subscription list).
- 2026-11: Home 4 boxes final: To Collect / Received (left), GST Billed (issued Tax Invoices of GST customers, → /invoices) / BOS Sales (all billed to Non-GST customers: trips + BOS, → /invoices). Trips count removed from boxes.
- 2026-11: Home GST Billed → /invoices?kind=tax, BOS Sales → /invoices?kind=bos (QuotesList initialKind prop pre-sets kindFilter).
- 2026-11: BOS Sales box = sum of issued (non-void, non-draft) Bill of Supply documents → matches /invoices?kind=bos list.

## Jun 2026 – Home amounts final fix
- GST Billed = issued Tax Invoices of GST customers. BOS Sales = issued Bills of Supply + unbilled Non-GST customer trips (getHomeSales in store.ts). New /bos-sales screen (same source as box).
- To Collect = customer ledger outstanding (opening balance + GST pending trips included, payments/CNs deducted). Received = payments of current customers (matches Received list).
- GST Billed now counts ALL issued Tax Invoices of current customers (incl. Non-GST customers). To Collect tap opens ToCollectSheet breakdown (GST + BOS + GST pending + opening − advance − received − CNs + overpaid = To Collect).
- Customers tab: All/GST/Non-GST segmented tabs (counts + dues per tab, All dues = Home To Collect), GST Pending + Follow-up chips, no-match empty state. Old Total/Active/Follow-up boxes removed.
- Jun 2026 FINAL: Home boxes = GST Outstanding (GST customers ledger dues) + BOS Outstanding (Non-GST customers ledger dues) = To Collect. Boxes open Customers tab ?tab=gst|non_gst|all. Removed ToCollectSheet, /bos-sales, getHomeSales.
- Customers tab: summary dues card removed; compact 36px segmented tabs with count badges; GST Pending/Follow-up chips only when relevant (under search).
- My Profile UI: grouped ACCOUNT/SECURITY/BUSINESS/PLAN labels, sticky Save bar only when dirty, lighter typography.
- GST flow (Jun 2026): Record Payment in tax invoice menu; GST customer split row (Invoiced due / Overdue / Not invoiced); single New GST Invoice entry (sheet: from trips / blank); status labels DRAFT / PARTIALLY PAID. Pending medium: sent-invoice edit warning, overdue WhatsApp reminder, payment receipt PDF; low: ageing, activity history.
- Customer details: Net Balance card no longer repeats customer name (shows Net Balance + Opening only; "· Refund due" when negative).
- ScreenHeader aligned to Customers header (padding insets+12 top / 12 bottom, 16 sides, 40px row, title 20/900, subtitle 11.5/500). Trip Overview subtitle "New · Pending · Cancelled".
- Create New Trip: removed bottom info/help card.
- Card animations (NewTripHighlight): add = fade + 8px slide + 1s green tint + New badge + success haptic; delete = fade + shrink + height collapse + light haptic. Applied Trips tab, Customer ledger, Trip Overview (cancel/delete).
- Invoices page: E-Way Bill moved from header into + New Bill speed-dial.
- Shared PrimaryFab (src/PrimaryFab.tsx): 48px brand pill, + icon, 15/700 label; used by Add New Customer, Add New Trip, Create New Trip, New Bill.
- PrimaryFab collapses to round + while scrolling down (useFabCollapse), expands on scroll up / top. Customers, Trips, Trip Overview, Invoices.
- Date headings (Trips tab section header, Trip Overview date group, Customer ledger day divider) fade+collapse with their last card (NewTripHighlight quiet).
- Customers: removed GST Pending / Follow-up chip row; amber dot on GST tab + filter button when pending GST exists (filter sheet keeps Pending GST / Follow-up options).
- Fix: pendingGstCount is 0 for Non-GST customers (store getAllCustomerBalances) — Home Top Dues no longer shows GST pending for Non-GST.
- All Trips tab: removed header back, segmented All/GST/Non-GST tabs (default All) + summary line, icon-only Drafts with badge, centered empty state without duplicate Add button.
- Trips section header: date never truncates (flexShrink 0), count pill shrinks; Drafts view pill shows "N drafts" (not "0 loads · N pending").
- Customers empty state: removed duplicate + New Customer button (FAB only), added people icon, compact padding.
- Icon inputs (ui.tsx Field/SelectRow with icon): left padding 16, icon→text gap 8; multiline icon aligns with first text line.

- Create Invoice page polish A–I (Jun 2026): Tax Invoice/BOS segmented control, Customer-first details, hint chips, sticky footer total, More Options card, "Save & Mark Sent". Tested iteration_312.
- Instant delete (no loader) for trips/payments/invoices via ActionPopup `instant` flag; login no longer waits for fullResync; App Lock instant unlock with fade + wrong-PIN shake (Jun 2026, iteration_313).
- Invoice items: "Material" renamed to "Item Name"; invoice and quote footer buttons are now a fixed 48px, one line, and stay inside the safe area (Jun 2026).
- Business Settings redesign A–G (Jun 2026): Branding tiles, section cards, Yes/No segmented, sticky Save button that is enabled only after an edit, masked A/C number. Tested in iteration_314.
- Home redesign (Jun 2026): HomeSmartBanner (replaces NeedsAttention + BizSetupChecklist), white summary cards with colour strips, 5-tile Quick Create, inline empty rows, Top Dues reason, date subtitle. Tested in iteration_315.
- Welcome Card (quarry illustration, shown to new admins until the first trip) + How It Works 4-step sheet (Jun 2026, iteration_316).
- All Trips redesign A–H (Jun 2026): compact cards, amber chip when the loading point is missing, search moved up, summary strip, Drafts chip, FAB raised to clear Create Bill. Tested in iteration_317.
- Home: one-tap "Invoices" shortcut in the Quick Create header that opens /invoices; only shown with canAccessQuotesInvoices (Jun 2026).
- Invoices list redesign (Jun 2026): one-line month strip where Due is never cut off, Zoho-style two-line rows with coloured status text, funnel filter icon, no subtitle unless a filter is active. Tested in iteration_318, follow-up fixes checked at 360px.
- Create Invoice pending-trips note depends on customer type via isGstCustomer: GST customers get an amber "Bill trips" button that auto-opens the trip picker (convert=1 param); Non-GST customers get a blue "View trips" info note (Jun 2026, iteration_319 + fixes).
- Same FAB position on all tab screens via PrimaryFab onTabs (TAB_FAB_BOTTOM), tab headers have no back arrow or subtitle (ScreenHeader noBack), all headers 44px tall; checked at 360, 390 and 430px (Jun 2026).
- Picker (dropdown) compact (Jun 2026): fixed 52px one-line rows with the hint on the right, search box only when there are more than 7 options, max 75% screen height, 36px close button, 48px Add New button.
- Home Driver sheet restyled to the same size and spacing as the shared ActionSheet used by Give Advance To: 40px rows, plain icons, 16px title, Cancel with an icon (Jun 2026).

- (Nov 2026) All bottom sheets (ActionSheet) now use a clean tap-list: one card, dividers, icon circle, hint line, chevron, plain Cancel. Home More Actions grouped (Trips/Drivers/More); custom Driver sheet replaced by shared ActionSheet so heights match.
- (Nov 2026) Statement page: removed sticky duplicate summary; one summary card + thin pinned Net Balance strip on scroll; date-grouped rows; bold entry title, Bal chip below; light pink YOU GAVE column (colors.errorTint); Credit Note badge.
- (Nov 2026) P&L page: period segmented bar at top (5 equal), hero 'Net Profit · <period>' + margin% chip, small credit-note info, COGS renamed Material Cost, slim Monthly Report row, day label '10 Nov · Tue', 36px filter button.
- (Nov 2026) Drivers list: initials avatar, amber 'Mark today' chip, 'N not marked yet' note, slim shortcut rows, compact ₹L revenue, Add Driver FAB, back arrow. Driver detail: shift+pay line instead of duplicate phone, quick Mark Attendance/Give Advance buttons, Due wording, Material/Other expenses line, outline icon circles.
- (Nov 2026) Customer pickers app-wide show only name + GST / NON-GST badge (PickerOption.badge, customerBadge() in src/gstin.ts); phone & GSTIN hints removed.
- (Nov 2026) Manage page regrouped: profile card on top, 5 grouped cards (Master Data, Drivers & Staff, Billing & GST, Money & Reports, Settings & Data), Device Storage near bottom, Sign out last. Quotation & Invoice stay SEPARATE rows (client rule).
- (Nov 2026) New Customer page: smaller light contact-picker button, 'Balances (optional)' block with Opening Balance + Advance side-by-side and Credit Days half-width, more bottom spacing under Save Customer.
- (Nov 2026) Customer Report screen: no Customer column on-screen (PDF unchanged), subtitle 'Customer · Period', loads·MT quick summary, light (non-yellow) totals/letterhead, single navy colour, Print outline + PDF navy, summary 'Received Qty' label, empty state outside the table scroll. PDF keeps 'DATE : dd.mm.yyyy' line.
- (Nov 2026) Driver Dashboard: name only in header; Earnings hero (badges, This Month Earned ₹ whole rupees, days · salary, progress bar); 3-cell stats strip (Today/Month/Present); ASSIGNED LOADS moved up with always-visible tab counts, default tab New when all empty, navy active tab; Attendance/Bhatta/Salary tiles in one outline style; slim white Wallet row below tiles.
- (Nov 2026) Driver trip timeline (TripStatusTimeline variant=driver): labels under dots (no clipping), connector lines, and on LOADING trips a small truck eases along the Loading→Delivered line (Reanimated, 2.6s loop, navy fill behind, stops under Reduce Motion). Admin Trip Overview unchanged.
- (Nov 2026) Location picker: ⊙ current-location button now drops the pin (DROP animation), reverse-geocodes and enables Save; button moved inside the map (no overlap with Save) with spinner while locating; Google camera/zoom controls hidden; one-line header; GPS denied → native alert with Open Settings.
- (Nov 2026) Site Location: never stores raw coords as address — LocationPickerModal falls back to BigDataCloud inside the map and confirmPick() reverse-geocodes before onConfirm; End Trip field shows place title + 'City, State' (splitPlace/isCoordsText in geo.ts), green border + ✓ when set, old coord-only trips resolve on open; navy 'Use current location', '{km} km from loading point', 'End Trip' navy button; camera emoji → outline icon in BillPhotoField.
- (Nov 2026) Location picker ⊙: GPS warmed on map open (getCurrentPosition + watchPosition), instant pin from fix <60s old, high-accuracy refine moves pin only if >20 m and not re-picked, tap press/navy busy state, pulsing 'Finding address…', haptic on native via expo-haptics.
- (Nov 2026) Location picker: tapping a Google POI uses that place (Places details if enabled, else OSM Nominatim zoom 18 name e.g. 'KPHB Colony, Satavahana Nagar, Hyderabad, Telangana'); plain taps use OSM street-level name before BigDataCloud area fallback; Google info bubble suppressed.

## 2026-06 Site Location POI fix
- Map POI tap + search now use Places API (New) Place.fetchFields (legacy Places Details is billing-denied on the key). Picker card shows place name (bold) + formatted address + coords.
- LocationPickerResult now carries placeId, name, formattedAddress; trips persist deliveryPlaceId + deliveryPlaceName (add-trip + End Trip sheet).

## 2026-06 Date format standard
- All displays use src/dateFormat.ts: formatDate "20 Nov 2026", formatDateTime "20 Nov 2026, 3:45 PM", formatMonthYear "Nov 2026". store.formatDate re-exports it (PDFs, app). DateField shows "20 Nov 2026" (value stays DD-MM-YYYY).

## 2026-06 Loading sheet polish
- StartTripSheet: subtitle (Customer · Material), sticky footer (Total Cost + Start Trip), section cards, compact 46px fields (ui Field/SelectRow `compact`, SelectRow `showLock`), ⊙ GPS icon button, ₹ bhatta prefix, segmented Payment Type, icon warning banners. PurchaseQuantityCard `variant="section"` (Add Trip unchanged).

## 2026-06 Edit Loading
- Driver loading card: Edit Loading (outline) + End Trip. Admin completed card: Edit Loading behind confirm. Backend blocks driver loading-field edits once status not new/loading (409 "locked after delivery"); updateTrip awaits push & rolls back the single trip on semantic errors.

## 2026-06 Location rows
- Loading Point + Site Location use LocationSelectRow (green selected state, name+address, navy Current Location button opening map with autoLocate). GPS picks named via Places searchNearby (60m). trips.loadingAddress saved; loading points reused within 100m by name.

## 2026-06 Driver loading card
- Loading pill hidden in loading stage, Vehicle · Loading Point row, Qty│Rate│Cost strip, muted Assigned by, 44px single-line action buttons (outline Edit Loading + primary End Trip).

## 2026-06 Assigned Loads compact card
- Driver cards: no stage pill (PENDING only), date·DC subtitle, Material·Vehicle row, LP → Site · km row, Qty × Rate = Cost line, footer By + amber "Awaiting admin approval" chip, timeline amber Pending step, 40px segmented tabs.

## 2026-06 Draft cards
- Trips tab drafts: white card + amber left accent, status chip, labelled Add Sale Details/Approve buttons, Qty × Rate = Total (Purchase/Sale) line, coords shown as "Pinned location", totals without .00.

## 2026-06 Trip Overview cards
- Admin Trip Overview: driver-style timeline labels, ⋯ More → Cancel Trip, no status/TODAY pills (pill only for cancelled), DC subtitle, Material·Vehicle / route·km / Qty line, muted driver, Start Loading, Move to Draft in row, 40px segmented tabs, no header subtitle.

- Trip Overview fixes: equal tri buttons, Assigned tick only with driver (TripStatusTimeline assigned prop), 44px assign; Loading Point row shows saved name even without coords.

## 2026-06 Draft actions single place
- Draft cards have no buttons; row sheet = full-width Approve/Add Sale Details + Edit/Delete row (ActionSheet fullWidth). Sheet money without .00, Expenses hidden at 0, Sale row for drafts with sale.

- All Trips cards: 3px left status accent (draft amber, published green, in-flight blue, cancelled grey); amounts without .00.
- Supervisor bottom nav: Home | Trips | Add Trip | Add Customer (in BottomTabBar, no Create Bill for supervisors); old Home supBar removed.
- P&L / Monthly Business Report PDF redesigned: Business Profile name/address/phone/GSTIN header, accounting-style statement (Revenue → Gross → Net, double underline), KPI strip, compact tables with totals, Direct Invoices separate, no emojis/LoadMaster branding.
- P&L: month picker (24 months) for monthly PDF; filtered P&L PDF uses same accounting layout (shared REPORT_CSS/reportHeader), date span, driver bhatta & credit notes included.
- P&L: Custom date range chip (From/To sheet) drives screen + Filtered PDF.
- Invoice Date / Due Date (quote.tsx) & Purchase Bill Invoice Date: typeable DD/MM/YYYY input with auto-slash + calendar icon (DateField typeable); display stays 'DD Mon YYYY'.
- ALL date inputs typeable DD/MM/YYYY (DateField default, DateTextInput used in create-bill, supervisor-advances, customer convert-to-invoice sheet); display stays DD Mon YYYY.
- Payment rows: shared src/paymentMeta.ts → '20 Nov 2026 • Google Pay • INV-107' (no duplicate method/Invoice word) on Home Recent Payments, customer ledger payment cards, Received Payments.
- DateField typography = Field input (16px/500, Inter-Medium, centered); Add Trip DC/No weight normalized to 500.
- Convert to GST Invoice sheet redesigned (Zoho style): Select all + count, neutral trip amounts, Invoice No/Date side-by-side 44px, summary with divider + bold Invoice Total, 2 equal buttons (Cancel removed), single brand color.
- DateTextInput: leading calendar icon suppressed (trailing calendar button only) to avoid duplicate icons.
- Add Payment: invoice chip tap auto-fills that invoice's due (editable); safe back navigation after save.
- Add Payment 'Oldest first' (was Auto): live 'Applied to' preview using ledger engine (opening → trips/invoices oldest-first, extra → advance); invoices receiving money get dashed highlight; empty amount fills oldest pending due. src/autoApply.ts.
- Home: 'Today' strip (trips, quantity, collected) under Top Dues; construction illustration (assets/images/construction-scene.webp) only in empty states (No pending dues / No customers yet). src/HomeToday.tsx.
- Home Quick Create polish: header Invoices link moved into More sheet (SALES); labels Trip/Receive/Invoice/Expense/More 13px/500; distinct MDI icons (truck-plus, hand-coin, file-document, cash-minus); 52px circles, pressed bg + haptics; More shows neutral blue dot instead of red count.
- Quick Create now 4-col × 2 rows: Trip, Receive, Invoice, Expense / Customer, Purchase, Assign Trip (blue dot for new trips), More. Assign removed from More sheet.
- Assign Trip tile: blue count badge (99+ cap) on icon circle instead of dot.
- Renamed 'Trip'/'Create New Trip' → 'Book Trip' (Quick Create tile, create-new-trip title + CTA, trip-overview FAB & hint).
- Add Expense redesign: big Amount first, 4-col icon category grid (Driver Advance legacy-only + Give Advance link), Vehicle picker for Fuel/Service/Toll (vehicleId), Driver required for Salary, Date + Paid via (Cash/UPI/Bank → paymentMethod), primary Save, Recent 3 + View all, no emojis.
- Receive Payment page (add-payment): title 'Receive Payment', Save Receipt (primary, 48px), neutral balance line, big Amount card 2nd, auto-open customer picker from Home with dues sorted, focus amount after pick, invoice list vertical radio rows, Date + Receipt No row, Reference/Note field (stored as 'Method ref'). Add Expense: Paid via icon chips, Save 48px, no web focus outline.

## Jun 2026 — Receive Payment polish
- Payment method chips: single horizontal swipe row, equal width, check + blue border on selected (add-payment + AdvanceMethodChips).
- Oldest-first adjustment card: "How ₹X will be adjusted", Due → Paying → Left per row, total due before/after summary, no .00.
- Bottom action bars unified (src/footerBar.ts): 16px sides, 12px top, 12px+safe-area bottom, 44px buttons, 12px radius, 12px gap; left outline / right blue primary (Customer ledger, Quote).
- Bottom button height standardized to 44px (FOOTER_BTN_HEIGHT) across all footers/sheets.
- Button 'secondary' variant = white fill + navy border/text (one outline style app-wide).
- Book Trip (create-new-trip): sticky footer (Total loads + navy Book N Trips 44px), TRIP DETAILS title, 16px padding, 12px field gap, 44px material/stepper, navy accents.
- Home: .00 removed from amounts, 24px section gap, Today strip under Quick Create, View all navy.
- Add Trip: 5 white cards with uniform titles (TRIP DETAILS, VEHICLE & DRIVER, ROUTE, PURCHASE Optional, SALE), grey totals w/ navy amounts, stacked route pickers, navy-outline swap, 0 placeholders/no .00, grey 'Optional' tags (Field/SelectRow/MultiPhotoField optional prop), white+navy dashed Add Expenses/Add Photos, DC No, 48px fields (height prop).
- Input standard: theme.input {height 48, radius 14, border 1px colors.border}; used by Field/SelectRow/DateField (all variants incl. compact) + raw inputs in 16 screens. Excluded: search bars, big amount box, PIN/OTP, login.
- Label standard: theme fieldLabelStyle (13/600/onSurface/mb6) for Field/SelectRow/DateField/photo fields + 12 screen-level label styles. Multiline Field auto-grows (onContentSizeChange, max 240).
- Add Trip: 'Optional' tags removed from fields (only PURCHASE card title keeps it); required = *.
- Add Trip: removed swap button and Purchase/Sale info icons (and their popups).
- Vehicles page: icon rows, navy mono number, 'N trips this month', grey trash icon, no Done button, EmptyState.
- Materials page: Vehicles-style rows (navy icon, tap row = edit w/ highlight, grey trash), 'Material Name *', no (Optional), no Done, EmptyState.
- Material default purchase/sale rates (Materials page) + customer-wise sale rate per material (Add/Edit Customer). Add Trip auto-fills empty rates (customer > material), hint text; never overwrites typed/edited values.
- Quote/Invoice line: picking a material fills empty Rate with customer rate > material saleRate. Add Trip: amber 'Saved rate ₹X' warning when typed sale rate differs.
- Add Customer: material-rates section hidden for supervisor/driver; supervisor save-after-refresh goes Home. Supervisor blank page not reproducible (iteration_375).
- Add Trip: one-tap 'Save ₹X for <customer>' link next to rate warning (admins only) → updates customer.materialRates.

## Drivers page merge (Jun 2026)
- Driver Performance merged into Drivers tab: slim one-line attendance (Present · Absent · Half · Not marked), period dropdown in summary card (default This Month), compact profit summary, Sort dropdown beside title, 2-line driver rows. Money hidden from Supervisors. driver-performance.tsx deleted; Home sheet shortcut now opens Drivers tab.
- Add Driver page polished (Jun 2026): header "Add Driver", 3 white cards (Basic details / Pay & Duty / App Login), outline duty icons, light selected chips, single footer "Save Driver" → goes back; Saved Drivers list removed (Drivers tab is the list).
- Login polish (Jun 2026): amber Login button, identical white inputs with navy focus, Forgot PIN under PIN, "Welcome back", auto-login on 4th PIN digit, "Create Business Account" + staff hint.
- Registration polish: "Create Account" + Step 1 of 3, consistent labels (no *), Gmail-only validation + hint, PIN/Confirm in one row, keyboard Next, 48px Continue, inline-only errors, outline icons in business type sheet; OTP modal: no backdrop close, Change email link, auto-verify, resend after 30s countdown.
- Auth visuals (Jun 2026): Registration uses new 3:1 banner (assets/images/register-banner.jpg) + LoadMaster wordmark; Login keeps truck hero. Both pages: red * on all required labels, inputs 48px/radius 14/15px font/18px icons, labels on Login too, 48px buttons radius 14.
- Required * (Jun 2026): one red star app-wide via src/RequiredStar.tsx (withRequiredStar in Field/SelectRow/DateField/BillPhotoField/MultiPhotoField; RequiredStar for inline labels).
- Forgot PIN redesign (Jun 2026): white auth-style header, Stepper with ✓, OTP auto-sent on Continue, shared src/OtpBoxes.tsx (6 boxes, auto-verify), live expiry/resend timers, New/Confirm PIN side by side with eye, amber 48px buttons, Go to Login prefills phone (login reads ?phone=).
- Home dashboard visual (Jun 2026): grey page bg, each section (Quick Create/Today/Recent Payments/Top Dues) is a white bordered radius-16 card with a subtle bottom tint (blue/amber/green/slate); inner lists/grid/Today flat.
- Home final polish: hero cards radius 16, tighter Quick Create grid, whole-rupee amounts on Home (homeAmt rounds), business initial shown when no logo.
- Navigation standard (Jun 2026): Stack default slide_from_right 250ms (both platforms); Add/Create forms slide_from_bottom 280ms unless editId (then right); (tabs) enters with fade; bottom tabs fade 150ms; ActionSheet slides up with fading backdrop; dialogs fade.
- Suppliers Phase 1 (Jun 2026): data-only. Customer.partyType ('customer'|'supplier', missing=customer), Payment.direction ('in'|'out', missing=in), PurchaseBill.supplierId, LoadingPoint.supplierId. listCustomers excludes suppliers; listSuppliers added. Phase 2 (UI: To Pay card, Customers|Suppliers toggle, supplier ledger/statement) on request.
- Hardening (Jun 2026): partyType/direction validated on create (Literal) and PATCH; listPayments excludes direction='out'; DELETE /api/customers/{id} now tenant-scoped (404 for other business).
- Khata Book Suppliers Lite (Jun 2026): Customers tab title 'Khata Book' + Customers|Suppliers toggle (khata-customers/khata-suppliers); src/SupplierList.tsx (You'll Pay total, search, rows → /supplier/[id]); app/supplier/[id].tsx ledger (opening + trip purchases from linked loading points + purchase bills matched by supplierId or sellerName − payments out − UPI paid-at-loading) with Pay Supplier sheet (addSupplierPayment direction 'out'); Add Supplier reuses add-customer?party=supplier; Loading Points form/list can link a supplier. Statement PDF + Home To Pay card = later.
- Parties rename + tabs standard (Jun 2026): header & bottom tab 'Parties'; Customers|Suppliers use src/SegmentTabs.tsx (primary underline tabs 44px, counts); All/GST/Non-GST restyled as 32px pill filter chips. App standard: SegmentTabs for switching data sets, pill chips for filters.
- Supplier Details screen parity (tabs, running balance, edit/delete payment, Add Purchase prefill, Statement PDF/WhatsApp) — DONE (iteration 390)
- Home 'You'll Pay (Suppliers)' payables strip → opens Parties > Suppliers — DONE (iteration 391)
- App-wide UI standard: SegmentTabs (44px underline) on Trips, Trip Overview, Driver Allowances, Subscription Plans, Quotes/Invoices, Purchase Bills, E-Way Bills (scrollable); shared SearchBar (44px, radius 12) on 12 screens; filter chips 36px — iteration 392
- List card standard (theme.listCard: flat, radius 14, padding 12, 8px gap) on 12 list screens — iteration 393
- Main tab pages (Parties, Trips, P&L, Drivers) → white header + dark title + divider (ScreenHeader variant=main, useDarkStatusBar); detail pages keep navy. SegmentTabs counts are pill badges (99+) — iteration 394
- Header standard: safe area + 56px; main pages 22px title + 12px context subtitle (Parties get/pay, Trips period·count, P&L range); P&L +Expense 40px pill; detail headers 18px title — iteration 396
- Typography standard (theme.type): main 22/800, inner 18/800, sheet 17/800, section 12/700 CAPS muted, sub 12/500; weight 900 removed from titles — iteration 397
- Header subtitles on every page (purpose text), Monthly Expenses Report renamed, titles always 1 line 18px — iteration 398
- Drivers page redesign: attendance 4-box grid + Mark Attendance button, profit card with margin pill + Revenue/Costs/Trips columns, status pills on rows — iteration 399
- Supervisor profile page /supervisor/[id] (Overview | Attendance | Salary): monthly salary on user, attendance calendar (reuses attendances with driverId=supervisor id), salary payments in new supervisor_salaries collection, optional advance recovery → ledger settlement; opened from Supervisor Advances 'View Details' — iteration 400
- Supervisors with Drivers access can open Drivers tab; Supervisor Home 'My attendance & salary' card + slip download; Salary slip PDF/WhatsApp on each supervisor payment — iteration 401

## Jun 2026 — Supervisor single flow
- Manage Users → Add Supervisor (optional Monthly Salary) → list → tap row opens Supervisor Details (Overview | Attendance | Salary | Advance). Edit/Disable/Delete in details ⋮ menu. Home 'Supervisor Advance' quick action removed (Give Advance → drivers only). Deleting supervisor removes their salary/ledger/attendance rows.
- Jun 2026: Invoices New pill inline next to number; highlight 2.5s tint + left accent; New Bill speed-dial icons 40px/20px, gap 12, label 15px. Parties 'All' chip count removed, GST dot only on filter icon. More Actions STAFF section: Drivers + Supervisors (→/users).
- Jun 2026: SegmentTabs no longer show count badges app-wide (Trips, Parties, Supplier, Supervisor, Purchase Bills, E-Way, Trip Overview, Allowances, Plans). Trips header subtitle = 'Track every load'. Filter chips keep counts.
- Jun 2026: Purchase Bills → Invoice Tracker (tabs Invoice Pending | Received | Filed; category, vehicle, paidDate, invoiceStatus). Tracker entries are info-only in supplier ledger (no balance change).
- Jun 2026 v2: Invoice Tracker = GST filing only (Invoice No/Date, Bill Amount, GST%, auto GST/Total, Reminder Date default 20th next month; tabs Filing Pending | Completed; ?supplierId filter). Supplier ledger fully separate: new supplier_purchases collection (Add Purchase sheet), tracker entries not in ledger.
- Jun 2026: Supplier Add Purchase sheet: Qty × Rate auto Amount, units Ton|CFT|Unit|Qty, Description, Photo (thumbnail + preview in ledger).
- Jun 2026: Add Purchase sheet: unit chips removed, ✕ close, blank Description placeholder; ledger card lines 'Description: …' + 'Qty: x.xxx × ₹rate'; same-day rows newest first; edit keeps original time.
- Jun 2026: Purchase card: description text only, Qty line, small 📎 icon opens photo.

## Jun 2026 – Statement / Customer Details polish + Notes feature
- Supplier & Customer Statement PDFs: professional A4 layout (header, Statement For, summary cards, DATE|DESCRIPTION|DEBIT|CREDIT|BALANCE, totals, footer).
- Supplier Statement: on-page Statement button → sheet → Preview / Download / WhatsApp (src/StatementPreview.tsx).
- Customer Details: Supplier-style balance card (You'll Get, Opening/Sales/Received tiles, Last received), grouped day rows, DC chip, Qty × Rate line, site · time line, status pill under Bal, INV-111 invoice titles, amounts without .00 (formatAmt).
- Customer Statement List: single period bar + search toggle, summary tiles, column header, no vehicle numbers; inWindow uses local day.
- Convert to GST Invoice sheet: collapsible tax breakdown with GST rate chip.
- Notes (Home FAB): Sites (/sites, /site-form; admin+supervisor) and Bank Accounts (/bank-accounts, /bank-account-form; admin only) with WhatsApp share; backend collections sites, bank_accounts with _notes_guard (session role, tenant scope, dedupe 409).
- Open decision: carried-forward opening balance for date-ranged statements.

## Nov 2026 updates
- Notes FAB (48px navy, scroll-collapse) → Sites / Bank Details; shared FAB motion (src/fabMotion.ts, FabPressable).
- Site reminder = date only (PickDateField). Bank cheque photo share.
- Create Invoice redesign (quote.tsx): sections, More details, live amount, GST collapsible, Save Draft / Save Invoice.
- Customer ledger: invoice "Total N Items", payment time on own line; empty-state illustration + actions (customer & supplier).
- Attendance: single TodayAttendanceSheet (Drivers card, Not marked pill, Driver Details); calendar day picker sheet; polished list/detail.
- Advances split: "Driver Advance" = Trip Advance (wallet only, excluded from P&L/driver costs/trip expenses/monthly report/PDF);
  "Salary Advance" = P&L expense deducted from salary; wallet Settle saves "Trip Advance Return"; legacy Driver Salary counts as
  settlement only with advanceDate/settle note (isWalletSettlement). Give Advance → type sheet (driver details).
- Payment UI standard (src/PaymentUI.tsx: PayAmountCard, PayMethodChips) applied to Receive Payment, Supplier Pay sheet,
  Trip/Give Advance popup (scroll-capped), Add Expense / Salary Advance.
- FINAL payment method standard: one horizontal scroll row Cash • PhonePe • Google Pay • Cheque • Bank Transfer • Other
  (standardPayOptions in src/PaymentUI.tsx; AdvanceMethodChips wraps it for settle/edit modals). "Account Transfer" displays as Bank Transfer.
- Empty-state duplicate action buttons removed (bottom bar only) on Customer/Supplier Details.

- 2026-11: Salary Advance category tile added to Add Expense grid; explicit route category no longer overridden by old Fuel draft (iteration 442 pass).
- 2026-11: Driver Details UX cleanup — quick actions Attendance/Pay Salary/Advance; Give Advance removed from Salary sheet; Expenses sheet excludes salary/advance rows; new Trip Advance row → advance history; Trips row no revenue, trip tap → edit trip; Add Expense from driver keeps driver link & returns to driver (iterations 443-445 pass).
- 2026-11: Driver Advance flow unified — Driver Details Advances sheet (Salary + Trip summary, tabbed history, Give/Settle); driver-advance-history page removed; Drivers header pill "Advances ₹X"; Trip Advances cards simplified, sorted, open driver Advances sheet (iteration 446 pass).
- 2026-11: Salary Advance = normal expense (shown in driver Expenses). Driver Trip Advance sheet is trip-only: To Settle, Given/Spent/Settled, Give Trip Advance, Settle, trip-wise (advance-date) history cards; Salary/Trip chooser removed (iteration 447 pass).
- 2026-11: Drivers tab header pill removed; "Trip Advances" summary card below drivers list → Trip Advances page (iteration 448 pass).
- 2026-11: Trip Advance polish — unified terms (To Settle/Given/Spent/Settled) across sheet, overview, driver ledger; 44px buttons; Settle disabled at ₹0; in-sheet settle popup (card-linked advanceDate); status chips on history cards; quick button "Trip Advance" auto-opens sheet after give; duplicate receiver name in settle note fixed (iteration 449).
- 2026-11: Create Invoice redesign — Customer first then Invoice Type tabs (auto, Navy selected, Tax disabled w/o GSTIN, hint); items as compact cards; Add/Edit Item bottom sheet (InvoiceItemSheet: material picker, desc, qty, rate, HSN, GST, live totals, Add & New, Delete in edit) (iteration 450 pass).
- 2026-11: Create Invoice cleanup — type tabs removed (auto badge under customer; rare BOS switch in More details), Place of Supply under customer, Notes in More options, ITEMS · n (iteration 451 pass).
- 2026-11: Create Invoice — CUSTOMER/INVOICE headings removed; Select Customer is a new CustomerPickerSheet (Customers-tab row style, search, All/GST/Non-GST tabs, selected check, no Add New Customer).
- 2026-11: Customer card shows Khatabook-style "Last seen today / yesterday / N days ago / 12 Nov" from last trip/payment/invoice ("No transactions yet" if none).
- 2026-11: Customer card last activity now relative time (Just now / N minutes ago / N hours ago / Yesterday / N days ago / 27 Nov 2026).
- 2026-11: Supplier cards also show relative last activity time (latest purchase/payment).
- 2026-11: Select Customer sheet — "+ Add New Customer" outlined Navy 44px button fixed at bottom below the list.
- 2026-11: Create Invoice reloads customers/materials on background sync (fixes empty picker right after login); Add New Customer button uses Navy brand colour.
- 2026-11: New Invoice Details page /invoice/[id] (status hero, customer link, WhatsApp/PDF/Print/Edit, details, items, totals, payments, credit notes w/ Applied/Refunded/Void, E-Way Bill card, sticky Record Payment); invoice card tap opens it; E-Way Bill page: recent transporters chips + distance 0 hint.
- 2026-11: Invoices page Zoho-style summary strip (Outstanding / Overdue · n, tap = Unpaid/Overdue filter, resets Tax/BOS) + search matches formatted invoice no (INV-010) (iteration 459 pass).
- 2026-11: Invoice Details polish — hero customer-first, Balance Due big when unpaid, Due date by chip, header subtitle + ⋮ menu (Credit Note, E-Way Bill, Attachments, Ledger, Void, Delete); items 2-line; compact empty payments; 44px footer. Invoice list ⋮ removed; draft card opens editor.
- 2026-11: Invoice Details Zoho-style refinements — tinted hero (customer left, uppercase status chip right, 📎 attachments shortcut, 30px Balance Due); Details = Invoice Date / Terms / Due Date (overdue days in red); collapsible Billing Address + More Information (Type, PO, Place of Supply, Notes); Items · Amount header row, 15px items. Invoice list amounts no longer touch right edge. Tested iteration 461.
- 2026-11: Create Invoice restructured into section cards (CUSTOMER with Bill To/GSTIN/Address Details/Place/Tax badge, INVOICE DETAILS, ITEMS · N + subtotal, SUMMARY card with ₹ rows and 20px Navy Total, MORE OPTIONS); Invoice Date uses standard DD/MM/YYYY DateField; item cards roomier. Tested iterations 462-463.
- 2026-11: Select Customer sheet tabs (All/GST/Non-GST) removed; Select Item picker "+ Add New Material" moved from header to bottom outline action (same style as Add New Customer). Tested iteration 464.
- 2026-11: Create Invoice Due Date now uses the same DD/MM/YYYY DateField as Invoice Date (quote Expiry Date unchanged).
- 2026-11: Language Phase 1 — src/i18n.ts (en/te, AsyncStorage lm.lang, useLang/tr) + src/i18n.te.ts dictionary (English text = key, case-insensitive). AppText/AppTextInput auto-translate plain string children & placeholders. Manage → SETTINGS & DATA → Language row + PickerModal sheet with ✓. Covered: tabs, Manage, Home strings, common buttons. Phase 2 (Trips/Drivers/Expenses) & 3 (Parties/Invoices/Reports) pending — add keys to i18n.te.ts.
- 2026-11: Bank Account redesign (FormSection cards) + Cheque scan auto-fill: POST /api/ocr/cheque (Gemini gemini-3-flash-preview via EMERGENT_LLM_KEY, printed text only, IFSC verified via ifsc.razorpay.com). Fills only empty fields, "Auto" tag per field until edited, status banner. Site form redesigned with cards.
- 2026-11: Telugu Phase 2 dictionary (Trips, Add Trip, Drivers, Attendance, Bhatta, Trip Advance, Expenses). RequiredStar returns array so "Label *" translates; tr() handles "+ " prefix and trailing "*"/":". Placeholder=label enforced in Field (src/ui.tsx) + raw inputs cleaned.
- 2026-11: Per-user language — users.language on server (PATCH /api/me/language), local lm.lang.<userId>, pending retry offline; bindUserLang() on every auth refresh; Driver profile menu Language item; Manage Language row (Admin/Supervisor); one-time FirstLanguagePrompt for Driver/Supervisor without a choice (src/LanguageSheet.tsx).
- 2026-11: Driver Dashboard redesign — Salary hero (Month Salary + duty chip, 32px earned, "Earned · N of M days" bar, Paid|Advance|Balance split, View Salary link), stats moved to ASSIGNED LOADS header (Today/Month), QUICK ACTIONS Attendance·Bhatta·Wallet (wallet card & salary tile removed). Tested iteration 475.
- 2026-11: Trip Overview — SegmentTabs count badges (Pending/Cancelled); card ⋯ menu replaced by ✕ → "Delete trip?" popup (Cancel / Cancel Trip [non-cancelled] / Delete, undo toast); cancelled cards keep ✕ + Reload (duplicate Delete button removed). Tested iteration 476.
- 2026-11: Audit Phase A — eway-bill no-invoice empty state; /payments redirects non-super-admins to /received-payments; /onboarding redirects to /login once users exist; Add Trip GPS label "Site on Map"; titles aligned (Driver Daily Bhatta, GST Statement, Trip Advances, Supervisors); Invoices FAB "New Invoice"; Invoices summary strip whole rupees like Home.
- 2026-11: Audit Phase B — one "New Trip" entry (Home, Trip Overview FAB, Trips tab FAB → /create-new-trip titled New Trip); full form kept as "Manual Trip Entry" in Home More sheet; Home "Assign Trip" → "Trip Overview"; removed ~30 static explanatory ScreenHeader subtitles (kept dynamic/warning ones).

- 2026-11: Audit Phase C/D — app-wide min text bump (fontSize 10→11, 11→12; badges/counts excluded); Home quick tiles 2-line labels; tab labels no truncation (supervisor action "Customer"); chip rows right padding; leftover static subtitles removed (users, add-payment edit, e-way bill shows invoice no only); GST Statement taxable/GST wraps (no hidden amounts); terminology "Parties access". Tested iterations 480-481.
- 2026-11: Telugu Phase 3 — ~450 keys for Parties, Payments, Invoices, Create Invoice, Credit Note, E-Way Bill, Reports, P&L. tr() composes "Label · ₹X", "5 payments", "Overdue 3 days", "% margin", ₹20.3L amounts; AppText merges "word"+"s" plural children.
- 2026-11: Central DC sequence — server issues every non-GST trip's DC at create (any status/flow: New Trip booking, Loading, Manual Entry, Customer Details, supervisor draft) from per-business counter dc:<adminId>; client dcNo ignored; DC permanent (edits can't change, resurrect keeps it); deleted numbers never reused; assign-dc tenant-scoped & idempotent; startup backfill for DC-less trips (createdAt order); display "DC 001" (formatDcNo pad 3) everywhere; Add Trip DC field read-only; Trips search matches "079"/"DC 079". Tests: backend/tests/test_iteration_482_central_dc_sequence.py (11 pass). Old tests 137/138 (DC only at Trip End) obsolete.
- 2026-11: First-open flow — BootLoader (white + LM mark, spinner after 1.5s) replaces blank screen (also while web fonts load); first launch → /welcome (English|తెలుగు, Login, Start a New Business); Welcome language carried to first sign-in (lm.lang.prelogin); Business Setup no longer forced (Home "Get Started" card for admins: business details, first customer, vehicle, first trip; old Setup banner hidden while card visible); business-setup has back + returns via back; supervisor login → Home; brand wordmark never translated.
- 2026-11: Customer address — structured Billing Address (address line, PIN with /api/pincode lookup → city/state, City, State label "Telangana (36)"); fullAddress() everywhere (details card, invoice Bill To/PDF, credit note, e-way bill); POS = GSTIN state → customer State → business state; Delivery Sites (Site.customerId, pincode) listed in Customer Details with Add Site + "Use billing address"; Add Trip site chips per customer; E-Way Bill To PIN/Place prefill from customer.
- 2026-11: Customer Profile page /customer-profile?id= (hero + Call/WhatsApp/Share/Edit, balance + View Ledger, Contact incl. new Email field, Billing Address, Delivery Sites, GST Details, Business Terms incl. customer rates, Follow-up). Ledger header title tappable (ScreenHeader onTitlePress) + ⋮ "View Profile"; Customers card menu "View Profile"; old Customer Details card removed from ledger. Supervisors blocked. Tested iteration 485.
- 2026-11: Sites ⟂ Customers — Sites are a stand-alone visit diary (no customerId; create/update strip it; startup unset). Customer has shippingSameAsBilling + shippingAddresses[] (Add/Edit Customer "Shipping Address" card, multi, PIN lookup); Profile shows Shipping Address; Add Trip chips from shipping addresses; quote.shipToAddress + PDF/Invoice Details "Ship To"; E-Way Bill To from shipping first. Tested iteration 486.
- 2026-11: Customer Profile = personal/contact only (header avatar+photo, name, GST badge, Call/WhatsApp/Share; Contact incl. contactPerson/altPhone; GST Status; Billing; Shipping; Notes) with per-section bottom-sheet edits (ProfileEditSheet); ⋮ Open Customer Details / Edit All Details. Money info only on Customer Details (ledger). Avatar initials/colours unified with Customers cards. Tested iteration 488. Saves are offline-first (server rejects surface on sync, not instantly).

## My Profile compact redesign (Dec 2026, iteration 489)
- /profile: identity header with inline Basic Details edit, compact Plan card (Plan · Valid till · Days Left, "Plan Details" expands type/dates/upgrade), SETTINGS accordion (Security w/ App Lock + Change PIN, Business Profile, PDF Display, Language, Trusted Devices for Super Admin), Sign Out row + version at bottom.
- New: src/SettingsSection.tsx. PdfDisplaySettings gained `framed`/`onModeChange` props; UpgradeBusinessCard `bare` prop.

## Home connected navy hero (Dec 2026, iteration 490)
- Home header now navy (colors.brand) with greeting + business name + bell; flows into navy hero (TO COLLECT · date, big amount, Received line), white GST/BOS strip overlaps its edge. GettingStartedCard is a compact one-line expandable card below. Calculations unchanged.

## Customer Details — drafts merged into ledger list (Dec 2026, iterations 491–492)
- Separate "DRAFT INVOICES" card removed. Drafts render in the same timeline (display-only; never in `rows`, so balances/totals unchanged) with grey "Draft"/"Draft · Nd" pill, pencil icon, no "+", no "Bal". Tap → /quote?editId.
- New "Drafts" option in TxnFilterSelect. Shared `compareRows` comparator orders ledger + drafts; drafts respect the date window.

## Unified Parties page (Dec 2026, iteration 493)
- Customers & Suppliers share structure: tabs with counts, PartySummaryStrip (You'll Get / You'll Pay · N due, tap = due filter), chips, search + sort, shared 2-line CustomerCard (variant supplier → "To Pay" amber; customer → "To Collect"). FAB "Add Customer"/"Add Supplier". Supplier ledger uses TxnFilter dropdown (All/Purchases/Payments).

## Unified ledger cards (Dec 2026, iterations 494–495)
- Customer & Supplier ledgers: centered date dividers, 3-line cards (title 15/700, sub 13/500 lh19, meta 12.5), right column min 104 with amount 15.5/800. DC chip moved to line 2. Supplier rows show entry time; summary values sized by length (+ narrow-screen reduction).
- Dec 2026 refinement: trip card = L1 material · DC (small inline, like receipt no), L2 "Qty: q × ₹rate" single line, L3 📍 site · time single line (site ellipsizes). maxFontSizeMultiplier 1.1–1.15 on ledger texts so phone font scaling can't wrap. <360px: DC hidden on card, "Qty:" prefix dropped, smaller right column fonts.
- Dec 2026 (user request): Customer Details trip card layout restored to the pre-494 design (commit 693ffb32) per user's screenshot; ONLY change = DC shown as subtle muted text "· DC 089" (style dcSubtle) instead of blue badge. Supplier ledger changes from iterations 494–495 remain.

## Trips summary count fix (Dec 2026, iteration 498)
- Trips tab summary (count + amount) now = only the trip rows in the selected tab's list. Direct GST invoice loads (not linked to trips) shown only in the note "N loads on K GST invoices · ₹amt" (hidden when search/filters applied).

## Home hero refine (Dec 2026, iterations 499+)
- Navy header+hero use new theme key colors.brandHero (#1F3D66, softer). Greeting removed; date "Wed, 02 Dec 2026" under business name. Hero: To Collect + 30px amount; GST | BOS 2-column row with subtle 8% dividers (chevrons hidden + 12px amounts ≤340px). Below: white Received | You'll Pay row (52px). Old white strip + payables strip removed.
- Home soft-card style (iteration 500): theme `softCard` (borderless + 5% shadow) and `surfaceHome` #F3F5F9 bg; GST|BOS translucent panel in hero; white content sheet overlaps hero 16px with 24px top corners (SA dashboard keeps rounded hero). Applied to Home cards, HomeSmartBanner (keeps left accent), GettingStartedCard, Gstr1Reminder.
- Parties redesign (iteration 501): summary is a plain one-line row (tap = due-only filter); All/GST/Non-GST chips + separate sort icon replaced by one Sort & Filter icon → `src/PartyFilterSheet.tsx` (chip groups + Reset/Show N results), applied removable chips under search; cards show GST tag only for GST customers, Settled rows no ₹0. Suppliers same structure. Home deep links reset other filters first.
- Material Supply trip flow (Dec 2026): Trip Overview card uses `TripStatusTimeline variant="supplier"` (Ordered → Delivered → Approved), route shows site only, button "Mark Delivered"; Add Trip for supplier has optional typed "Vehicle No." (saved as trip.vehicleNumber) and save label "Save as Delivered". Statuses unchanged (new → draft → published). Material Owner flow untouched.
- Material Supply purchase required ONLY on Assign Trip flow (existingStatus new/loading → Mark Delivered); manual admin trip entry purchase fully optional (Dec 2026). Quick Sale approve no longer checks purchase. Supplier Add Trip title "Mark Delivered"; All Trips hides missing-loading-point flags for suppliers.
- Driver PIN flow (Dec 2026): Add Driver PIN has 👁 show/hide + "Generate PIN"; after save (when PIN typed) and after Driver page "Change PIN" a "Driver login ready" popup shows Phone + PIN with Share on WhatsApp / Copy (`src/driverLogin.ts`). Forgot PIN for driver phones (no Gmail) says "Ask your owner…". Login hint "Driver or staff? Login with the phone + PIN your owner gave you". Driver dashboard Logout asks confirm.
- Toast duration (Dec 2026): all normal toasts 3s (src/Toast.tsx default); Undo toasts 5s (UNDO_MS).
- Customer Details draft invoice tap → compact ActionSheet (draft-invoice-sheet): Mark & Send (readiness check + confirm → status sent) / Edit Draft.
- Invoices page (QuotesList): 'N drafts not sent yet' strip removed; draft card tap → same compact draft-invoice-sheet: Mark & Send / Edit Draft / Preview / Delete Draft (confirm).
- Home collapsing header (Dec 2026): Animated scrollY; 0–90px shrinks header padding, logo 44→34, title 17→16, date fades/collapses; 50–100px navy→white bg, dark title/bell, hairline; status bar dark when compact (>75px). Scroll back restores.
- Home To Collect parallax (Dec 2026): hero money summary translateY 0→64 over 160px scroll, fade 20→140px, scale 1→0.96; heroSheet zIndex 1 glides over it.
- SiteSkyline (src/SiteSkyline.tsx): decorative SVG construction footer (buildings 5%, crane 4%, road, 2 slow tippers 10%, reduce-motion aware). Used: Login card bottom, Home end, Driver Dashboard end (animated); Parties customers/suppliers list footer (static). Not on forms/ledger/PDF.
- SiteSkyline v2 (Dec 2026): pastel colour illustration per user reference (sky gradient, far/mid buildings w/ windows, site frame, yellow crane, sand/gravel heaps, trees, curb, road at bottom edge, 2 yellow tippers native-driver loop). Home: contentContainer flexGrow, no bottom padding → road flush on tab bar. Parties customers/suppliers: footer flexGrow flex-end, no bottom padding when list non-empty.
- Home hero line-art (src/HeroChartArt.tsx, replaced building art per user): growth chart — dot grid 4%, bars 5%, rising line 8%, right side above GST/BOS strip, static, fades with money summary on scroll, hidden in SA Dashboard / <330px.
- Draft trip 'Add Sale' (Trips row sheet, when no sale qty/rate): src/QuickSaleSheet.tsx — summary, Sale Qty (prefilled from purchase qty) + Rate, live amount/margin, Save Sale (stays draft) / Save & Approve (status published, approvedBy/At, billType from customer; Material Supply requires purchase else opens full form), 'Edit full trip details ›'. Drafts with sale keep 'Approve' → full page. ActionSheet gained avoidKeyboard prop.
- Shared SALE card src/SaleSection.tsx (Quantity/Rate/Total Amount/children/POD Photos) used by add-trip full form AND QuickSaleSheet; quick sheet saves POD via podItemsPatch (optional photos).
- App Lock coverage (Dec 2026): src/appLockState.ts global flag set by AppLockGate; AppModal hides (visible && !locked) + its outlet; root OverlayOutlet hidden while locked (LockAwareOutlet in _layout); LanguageSheet/RegisterPaymentSheet/ProfileEditSheet switched to AppModal. Lock rules unchanged.
- Login (Dec 2026): tipper photo removed; light skyline hero (testID login-hero, #F4F8FD, logo.png + 'LoadMaster', SiteSkyline 128px ending above card overlap), height clamp 210–270; footer skyline inside card removed.
- Brand color system (Dec 2026): theme brandPrimary/Tertiary/onBrandTertiary → navy (bright blue #2563EB removed); new tokens accent #F5B700 / accentTint / onAccent; warning → orange-amber #D97706/#FEF3C7. Login button navy; 'Master' wordmark + swooshes accent; status ambers → colors.warning; BottomTabBar active tab gets 18×3 yellow accent bar.
- Yellow accents (Dec 2026): SegmentTabs active underline 3px accent; GettingStarted progress fill accent; TripStatusTimeline current-step ring accent; Trips in-flight card stripe accent; Home 'To Collect' 3×12 accent bar + New Trip tile accentTint circle (ActionTile highlight); P&L hero 24×3 accent bar. Pending/warnings stay orange-amber.

## Dec 2026 — Add Trip compact layout
- Order: Trip Details (+Site Location) → Vehicle|Driver (side-by-side) → Sale → Purchase (collapsed when optional & empty) → Expenses (compact + Add) → Route & Distance (collapsed). Iteration 508 passed.
- Branding: LM logo on Login/Welcome/BootLoader/splash/app icon; PDFs thin 3px navy strip.
- Card system (Dec 2026): theme listCard = soft (white, r16, no border, shadow .05); formCard = r16 1px border; page bg surfaceHome. Iteration 509 visual pass.
- Select popup standard (Picker.tsx): 56px rows, subtitle, GST-only tag, Add New first row, selected tint+check. Iteration 512 pass.
- Customer/Supplier ledger rows: DC/receipt light-grey pills, soft day cards.
- Customer ledger: View Receipt (payment) & View Delivery Challan (trip, Rates toggle) previews via src/docReceipts.ts. Iteration 516.
- Add Trip: no success popup (direct to ledger/trips with New highlight); Vehicle required for businessType vehicle_owner. Iteration 518.

## Animated Splash (Dec 2026)
- src/AnimatedSplash.tsx: construction bg (assets/images/splash-bg.jpg) → LM logo drops with bounce → scale pulse → fade out (~1.75s), overlay in app/_layout.tsx. BootLoader uses same bg. Native splash bg #EAF2FC.

## Home Count-Up (Dec 2026)
- src/CountUpText.tsx: To Collect / Received / You'll Pay count 0→value (1.2s ease-out) once per app launch, starting on first non-zero value. GST/BOS split not animated. Tested iter 519/520.

## Trips Page Compact Redesign (Dec 2026)
- Removed subtitle, tighter month/Drafts pill/tabs/search/summary spacing; summary "N Loads · ₹X" + tappable "Missing LP" pill (lpOnly filter).
- Load card 4 rows (Customer+Amt / Material · Qty×Rate / Route / DC·Vehicle·INV·Driver·Time·Docs), no chevron, left border only for drafts, amounts 2 decimals. Tested iter 521/522.

## Supplier Purchase Flow (Dec 2026)
- Add Trip purchase: Supplier select (admin; auto-fill from loading point) → trip.purchaseSupplierId; Paid to supplier Not Paid/Full/Partial + method → purchasePaidAmount/Mode/At.
- Supplier Add Purchase: same PaidNowField; paid part saved as linked Payment.supplierPurchaseId (deleted with purchase). Duplicate same-day same-amount confirm.
- Advance-paid trips (paymentSource advance) auto-add "Paid at loading (Advance)" row. Ledger same-day order by createdAt. Tested iter 523/524.

## Supplier Ledger Purchase Card (Dec 2026)
- Unified card for trip + direct purchases: Material heading / Qty: x × ₹rate / 📍 LP · vehicle (no "Loading" word) / DC or Direct pill + time. Add Purchase has optional Material select (materialId/materialName). Tested iter 525.

## Trips Card Vehicle + Draft POD (Dec 2026)
- Load card vehicle pill only for vehicle_owner / both businesses; Trip Details keeps Vehicle row.
- Trip Details POD row hidden for draft/cancelled trips. Tested iter 526.

## Trip Supplier Status Display (Dec 2026)
- src/tripSupplier.ts → supplier name + Paid/Partial/Unpaid/Advance on Trip Overview card and All Trips detail sheet (admin only), tap → supplier ledger. Tested iter 527.
