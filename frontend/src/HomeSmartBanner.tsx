import React, { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@react-native-vector-icons/ionicons";
import { router, useFocusEffect } from "expo-router";
import { AppText as Text } from "./AppText";
import { isGstCustomer } from "./CustomerDetailsCard";
import { computeDebitStatus } from "./ledgerStatus";
import { creditNotesAsPayments, formatCurrency, getMyAdminScope, isDraftInvoice, listCreditNotes, listCustomers, listPayments, listQuotes } from "./store";
import { apiGetBusinessSettings } from "./api";
import { ewbStatus, setEwbRules } from "./ewayBill";
import { summarizeSubscription } from "./SubscriptionManager";
import { colors, radius, softCard, spacing } from "./theme";
import type { Trip, User } from "./types";

type Banner = {
  key: string;
  icon: string;
  tint: string;
  title: string;
  sub: string;
  cta: string;
  route: string;
  /** Persisted dismiss (setup); others hide for this app session only. */
  persistKey?: string;
};

const setupDismissKey = (uid: string) => `gsm:biz_setup_dismissed:${uid}`;
// Session-only dismissals (cleared on app restart) for live alerts.
const sessionDismissed = new Set<string>();

async function setupBanner(uid: string): Promise<Banner | null> {
  if (await AsyncStorage.getItem(setupDismissKey(uid))) return null;
  const s: any = await apiGetBusinessSettings(uid);
  const has = (v?: string) => !!(v || "").trim();
  const steps: [string, boolean, string][] = [
    ["Business Name", has(s.businessName), "/profile"],
    ["Address", has(s.address), "/business-settings"],
    ...(s.gstRegistered !== false ? [["GSTIN", has(s.gstin), "/business-settings"] as [string, boolean, string]] : []),
    ["Phone Number", has(s.phone), "/business-settings"],
    ["Logo", has(s.logo), "/business-settings"],
    ["Bank Details", has(s.bankAccountNumber) && has(s.bankIfsc), "/business-settings"],
    ["Signature", has(s.signature), "/business-settings"],
  ];
  const done = steps.filter((x) => x[1]).length;
  const next = steps.find((x) => !x[1]);
  if (!next) return null;
  return {
    key: "setup",
    icon: "rocket-outline",
    tint: colors.brandPrimary,
    title: `Setup ${done}/${steps.length}`,
    sub: `Next: add ${next[0]}`,
    cta: "Add",
    route: next[2],
    persistKey: setupDismissKey(uid),
  };
}

/** Home "Smart Info Banner": one slim swipeable card showing only what
 *  needs action now (overdue bills, plan renewal, setup, E-Way Bills,
 *  drafts, trips to invoice). Hidden completely when nothing is pending. */
export function HomeSmartBanner({ trips, me, hideSetup }: { trips: Trip[]; me: User | null; hideSetup?: boolean }) {
  const { width } = useWindowDimensions();
  const cardW = width - spacing.lg * 2;
  const [items, setItems] = useState<Banner[]>([]);
  const [page, setPage] = useState(0);
  const [, force] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const uid = me?.id || "";

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const list: Banner[] = [];
        let overdue: Banner | null = null;
        let ewb: Banner | null = null;
        let toInv: Banner | null = null;
        try {
          const ewbSettings = apiGetBusinessSettings(await getMyAdminScope()).catch(() => null);
          const [custs, quotes, pays, cns] = await Promise.all([
            listCustomers(),
            listQuotes({ includeDraft: true }),
            listPayments(),
            listCreditNotes(),
          ]);
          // Same E-Way Bill limits as the E-Way Bills list → counts match.
          const ewbS = await ewbSettings;
          if (ewbS) setEwbRules(ewbS as any);
          const gst = new Set(custs.filter((c) => isGstCustomer(c)).map((c) => c.id));
          const reserved = new Set(quotes.filter((q) => q.status === "draft").flatMap((q) => q.pendingTripIds || []));
          const toInvoice = trips.filter(
            (t) =>
              !!t.customerId &&
              gst.has(t.customerId) &&
              !t.invoicedInInvoiceId &&
              !reserved.has(t.id) &&
              !["draft", "new", "loading", "cancelled"].includes(t.status || ""),
          ).length;
          // Overdue = same rule as the Invoices page (credit notes count as
          // payments, unlinked payments settle FIFO).
          const issued = quotes.filter((q) => q.documentType === "invoice" && !q.voided && !isDraftInvoice(q));
          const allPays = [...pays, ...creditNotesAsPayments(cns, issued)];
          const d = new Date();
          const p2 = (n: number) => String(n).padStart(2, "0");
          const today = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
          let oc = 0;
          let oa = 0;
          for (const c of custs) {
            const inv = issued.filter((q) => q.customerId === c.id);
            if (!inv.length) continue;
            computeDebitStatus(c, trips.filter((t) => t.customerId === c.id), allPays.filter((p) => p.customerId === c.id), inv, today).forEach(
              (v, k) => {
                if (v.tone === "overdue" && v.due > 0.004 && inv.some((q) => q.id === k)) {
                  oc++;
                  oa += v.due;
                }
              },
            );
          }
          if (oc)
            overdue = {
              key: "overdue",
              icon: "alert-circle-outline",
              tint: colors.error,
              title: `${oc} invoice${oc > 1 ? "s" : ""} overdue`,
              sub: `${formatCurrency(Math.round(oa)).replace(/\.00$/, "")} past the due date`,
              cta: "View",
              route: "/invoices",
            };
          const ewbList = issued.filter((q) => ewbStatus(q)?.key === "pending");
          const ewbPending = ewbList.length;
          if (ewbPending)
            ewb = {
              key: "ewb",
              icon: "car-outline",
              tint: colors.success,
              title: `${ewbPending} invoice${ewbPending > 1 ? "s" : ""} need E-Way Bill`,
              sub: "Value is above the E-Way Bill limit",
              cta: "Create",
              // One invoice → straight to its E-Way Bill form; several →
              // E-Way Bills list (opens on "Not Generated").
              route: ewbPending === 1 ? `/eway-bill?invoiceId=${ewbList[0].id}` : "/eway-bills",
            };
          if (toInvoice)
            toInv = {
              key: "to-invoice",
              icon: "receipt-outline",
              tint: colors.brandPrimary,
              title: `${toInvoice} GST trip${toInvoice > 1 ? "s" : ""} to invoice`,
              sub: "Bill them from the customer page",
              cta: "Open",
              route: "/customers",
            };
        } catch {
          /* offline — local trip counts still show */
        }
        if (overdue) list.push(overdue);
        if (me?.role === "admin") {
          const sub = summarizeSubscription(me);
          const soon = sub.status === "expired" || (sub.status === "active" && (sub.remainingDays ?? 99) <= 7);
          if (soon)
            list.push({
              key: "plan",
              icon: "time-outline",
              tint: colors.warningStrong,
              title: sub.status === "expired" ? "Your plan has ended" : `Plan ends in ${sub.remainingDays} day${sub.remainingDays === 1 ? "" : "s"}`,
              sub: "Renew to keep using all features",
              cta: "Renew",
              route: "/subscription-plans",
            });
          // The Home "Get Started" card covers setup while it is visible.
          if (!hideSetup) try {
            const s = await setupBanner(me.id);
            if (s) list.push(s);
          } catch {
            /* offline — skip setup */
          }
        }
        if (ewb) list.push(ewb);
        const drafts = trips.filter((t) => t.status === "draft").length;
        if (drafts)
          list.push({
            key: "drafts",
            icon: "document-text-outline",
            tint: colors.warningStrong,
            title: `${drafts} draft${drafts > 1 ? "s" : ""} to approve`,
            sub: "Review and publish",
            cta: "Review",
            route: "/trips?tab=draft",
          });
        if (toInv) list.push(toInv);
        if (alive) {
          setItems(list);
          setPage(0);
          scrollRef.current?.scrollTo({ x: 0, animated: false });
        }
      })();
      return () => {
        alive = false;
      };
    }, [trips, me, hideSetup]),
  );

  const visible = items.filter((i) => !sessionDismissed.has(`${uid}:${i.key}`));
  if (!visible.length) return null;
  const cur = Math.min(page, visible.length - 1);

  const dismiss = async (b: Banner) => {
    sessionDismissed.add(`${uid}:${b.key}`);
    if (b.persistKey) await AsyncStorage.setItem(b.persistKey, "1").catch(() => {});
    force((n) => n + 1);
  };

  return (
    <View style={s.wrap} testID="home-smart-banner">
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={visible.length > 1}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / cardW))}
        onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / cardW))}
        scrollEventThrottle={64}
      >
        {visible.map((b) => (
          <View key={b.key} style={[s.card, { width: cardW, borderLeftColor: b.tint }]} testID={`smart-banner-${b.key}`}>
            <View style={[s.iconWrap, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name={b.icon as any} size={20} color={b.tint} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title} numberOfLines={2}>{b.title}</Text>
              <Text style={s.sub} numberOfLines={2}>{b.sub}</Text>
            </View>
            <Pressable
              testID={`smart-banner-${b.key}-cta`}
              onPress={() => router.push(b.route as any)}
              hitSlop={6}
              style={({ pressed }) => [s.cta, pressed && { opacity: 0.8 }]}
            >
              <Text style={s.ctaText}>{b.cta}</Text>
            </Pressable>
            <Pressable
              testID={`smart-banner-${b.key}-close`}
              onPress={() => dismiss(b)}
              hitSlop={8}
              style={s.close}
              accessibilityLabel="Dismiss"
            >
              <Ionicons name="close" size={16} color={colors.muted} />
            </Pressable>
          </View>
        ))}
      </ScrollView>
      {visible.length > 1 ? (
        <View style={s.dots}>
          {visible.map((b, i) => (
            <View key={b.key} style={[s.dot, i === cur && s.dotOn]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  // No overflow clip here (it hid the soft shadow); the pager ScrollView clips its pages.
  wrap: { marginHorizontal: spacing.lg, marginTop: spacing.sm, borderRadius: radius.lg },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 72,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    ...softCard,
    borderLeftWidth: 4,
  },
  iconWrap: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 12, fontWeight: "500", color: colors.onSurfaceSecondary, marginTop: 2 },
  cta: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  close: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: spacing.sm },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  dotOn: { width: 16, backgroundColor: colors.brandPrimary },
});
