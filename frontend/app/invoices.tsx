import { QuotesList } from "../src/QuotesList";

// Invoices-only page — list of invoices with a Create Invoice button.
export default function InvoicesScreen() {
  return <QuotesList fixedType="invoice" />;
}
