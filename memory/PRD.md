# GSM Suppliers — Product Requirements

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
