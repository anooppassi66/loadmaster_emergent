import { useLocalSearchParams } from "expo-router";
import { QuotesList } from "../src/QuotesList";

// Invoices-only page — list of invoices with a Create Invoice button.
// `?kind=tax` / `?kind=bos` opens it pre-filtered (Home summary boxes).
export default function InvoicesScreen() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const initialKind = kind === "tax" || kind === "bos" ? kind : "all";
  return <QuotesList key={initialKind} fixedType="invoice" initialKind={initialKind} />;
}
