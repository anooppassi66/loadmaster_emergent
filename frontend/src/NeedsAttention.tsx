import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { router, useFocusEffect } from "expo-router";
import { AppText as Text } from "./AppText";
import { isGstCustomer } from "./CustomerDetailsCard";
import { computeDebitStatus } from "./ledgerStatus";
import { creditNotesAsPayments, isDraftInvoice, listCreditNotes, listCustomers, listPayments, listQuotes } from "./store";
import { colors, spacing } from "./theme";
import type { Trip } from "./types";

type Item = { key: string; icon: string; label: string; tint: string; route: string; testID: string };

/** Home "Needs Attention": today's pending work in one card — drafts to
 *  approve, trips on the road, GST trips not yet invoiced, overdue bills.
 *  Each row is one tap to the right screen; "All caught up" when empty. */
export function NeedsAttention({
  trips,
  onOverdue,
  hideOverdue,
}: {
  trips: Trip[];
  /** Reports overdue invoice count + amount (Home summary grid). */
  onOverdue?: (count: number, amount: number) => void;
  /** Home shows overdue in its own tile — skip the duplicate row. */
  hideOverdue?: boolean;
}) {
  const [extra, setExtra] = useState<{ toInvoice: number; overdueCount: number } | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          const [custs, quotes, pays, cns] = await Promise.all([
            listCustomers(),
            listQuotes({ includeDraft: true }),
            listPayments(),
            listCreditNotes(),
          ]);
          const gst = new Set(custs.filter((c) => isGstCustomer(c)).map((c) => c.id));
          // Same pool as the customer's "Convert Trips" list: skip cancelled
          // trips and trips already reserved by a draft invoice.
          const reserved = new Set(
            quotes.filter((q) => q.status === "draft").flatMap((q) => q.pendingTripIds || []),
          );
          const toInvoice = trips.filter(
            (t) =>
              !!t.customerId &&
              gst.has(t.customerId) &&
              !t.invoicedInInvoiceId &&
              !reserved.has(t.id) &&
              !["draft", "new", "loading", "cancelled"].includes(t.status || ""),
          ).length;
          // Overdue = same rule as the Invoices page: credit notes count as
          // payments, unlinked payments settle FIFO (computeDebitStatus).
          const issued = quotes.filter((q) => q.documentType === "invoice" && !q.voided && !isDraftInvoice(q));
          const allPays = [...pays, ...creditNotesAsPayments(cns, issued)];
          const d = new Date();
          const p2 = (n: number) => String(n).padStart(2, "0");
          const today = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
          let overdueCount = 0;
          let overdueAmount = 0;
          for (const c of custs) {
            const inv = issued.filter((q) => q.customerId === c.id);
            if (!inv.length) continue;
            computeDebitStatus(
              c,
              trips.filter((t) => t.customerId === c.id),
              allPays.filter((p) => p.customerId === c.id),
              inv,
              today,
            ).forEach((v, k) => {
              if (v.tone === "overdue" && v.due > 0.004 && inv.some((q) => q.id === k)) {
                overdueCount++;
                overdueAmount += v.due;
              }
            });
          }
          if (alive) onOverdue?.(overdueCount, overdueAmount);
          if (alive)
            setExtra({
              toInvoice,
              overdueCount,
            });
        } catch {
          /* offline — trip counts still show */
        }
      })();
      return () => {
        alive = false;
      };
    }, [trips, onOverdue]),
  );

  const drafts = trips.filter((t) => t.status === "draft").length;
  const onRoad = trips.filter((t) => t.status === "new" || t.status === "loading").length;
  const items: Item[] = [];
  if (drafts)
    items.push({ key: "drafts", icon: "document-text-outline", label: `${drafts} draft${drafts > 1 ? "s" : ""} to approve`, tint: colors.warningStrong, route: "/trips?tab=draft", testID: "na-drafts" });
  if (onRoad)
    items.push({ key: "road", icon: "navigate-outline", label: `${onRoad} trip${onRoad > 1 ? "s" : ""} in progress`, tint: colors.info, route: "/trip-overview", testID: "na-road" });
  if (extra?.toInvoice)
    items.push({ key: "inv", icon: "receipt-outline", label: `${extra.toInvoice} GST trip${extra.toInvoice > 1 ? "s" : ""} to invoice`, tint: colors.brand, route: "/customers", testID: "na-to-invoice" });
  if (extra?.overdueCount && !hideOverdue)
    items.push({ key: "due", icon: "alert-circle-outline", label: `${extra.overdueCount} overdue invoice${extra.overdueCount > 1 ? "s" : ""}`, tint: colors.error, route: "/invoices", testID: "na-overdue" });

  return (
    <View style={s.card} testID="home-needs-attention">
      <Text style={s.title}>Needs Attention</Text>
      {items.length === 0 ? (
        <View style={s.row}>
          <Ionicons name="checkmark-circle" size={20} color={colors.success} />
          <Text style={[s.label, { color: colors.success }]}>All caught up</Text>
        </View>
      ) : (
        items.map((i, idx) => (
          <Pressable
            key={i.key}
            testID={i.testID}
            onPress={() => router.push(i.route as any)}
            style={({ pressed }) => [s.row, idx > 0 && s.divider, pressed && { opacity: 0.7 }]}
          >
            <View style={[s.iconWrap, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name={i.icon as any} size={18} color={i.tint} />
            </View>
            <Text style={s.label} numberOfLines={2}>{i.label}</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </Pressable>
        ))
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { fontSize: 15, fontWeight: "600", color: colors.onSurface, marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  iconWrap: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  label: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.onSurface },
});
