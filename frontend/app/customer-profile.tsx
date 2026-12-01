import { useCallback, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import {
  formatCurrency,
  formatInvNo,
  getCustomer,
  getCustomerBalance,
  listMaterials,
  listPaymentsForCustomer,
  listQuotes,
  updateCustomer,
} from "../src/store";
import { CustomerAvatar } from "../src/CustomerAvatar";
import { ProfileEditSheet, type ProfileSection } from "../src/ProfileEditSheet";
import { ActionSheet } from "../src/ActionSheet";
import { fullAddress, shippingList } from "../src/address";
import { isGstCustomer } from "../src/CustomerDetailsCard";
import type { Customer, Material } from "../src/types";
import { tr } from "../src/i18n";

const monthYear = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "";
const openMap = (q: string) =>
  Linking.openURL(
    Platform.OS === "ios"
      ? `http://maps.apple.com/?q=${encodeURIComponent(q)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
  ).catch(() => {});

/** Customer Profile — everything about WHO the customer is (the ledger
 *  page stays for money). Opened from the ledger header name / ⋮ menu. */
export default function CustomerProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  const [c, setC] = useState<Customer | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [net, setNet] = useState(0);
  const [lastPay, setLastPay] = useState<{ date: string; amount: number } | null>(null);
  const [mats, setMats] = useState<Material[]>([]);
  const [ratesOpen, setRatesOpen] = useState(false);
  const [recent, setRecent] = useState<{ id: string; kind: "inv" | "pay"; date: string; title: string; amount: number; href: string }[]>([]);
  const [editing, setEditing] = useState<ProfileSection | null>(null);
  const [menu, setMenu] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    {
      {
        const cust = await getCustomer(id);
        setC(cust);
        setLoaded(true);
        if (!cust) return;
        const [bal, pays, m, quotes] = await Promise.all([
          getCustomerBalance(id),
          listPaymentsForCustomer(id),
          listMaterials(),
          listQuotes(),
        ]);
        const invs = quotes.filter((q) => q.customerId === id && q.documentType === "invoice" && !q.voided);
        setRecent(
          [
            ...invs.map((q) => ({ id: q.id, kind: "inv" as const, date: q.date, title: formatInvNo(q.number), amount: q.total, href: `/invoice/${q.id}` })),
            ...pays.map((p) => ({ id: p.id, kind: "pay" as const, date: p.date, title: "Payment Received", amount: Number(p.amount) || 0, href: `/add-payment?editId=${p.id}` })),
          ]
            .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
            .slice(0, 5),
        );
        setNet(bal.net);
        const last = [...pays].sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
        setLastPay(last ? { date: last.date, amount: Number(last.amount) || 0 } : null);
        setMats(m);
      }
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!c) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Customer Profile" />
        {loaded ? <Text style={[s.muted, { textAlign: "center", marginTop: spacing.xl }]}>Customer not found</Text> : null}
      </View>
    );
  }

  const isSupplier = c.partyType === "supplier";
  const isGst = isGstCustomer(c);
  const phone = (c.phone || "").trim();
  const digits = phone.replace(/\D/g, "");
  const address = fullAddress(c);
  const ships = shippingList(c);
  const gstin = (c.gstin || "").trim();
  const canEdit = me?.role !== "supervisor" && me?.role !== "driver";
  const rates = Object.entries(c.materialRates || {}).filter(([, v]) => Number(v) > 0);

  const copy = async (v: string, what: string) => {
    await Clipboard.setStringAsync(v);
    toast.show(`${tr(what)} ${tr("copied")}`, "success");
  };
  const whatsapp = () => {
    if (!digits) return;
    const n = digits.length === 10 ? `91${digits}` : digits;
    Linking.openURL(`https://wa.me/${n}`).catch(() => toast.show("WhatsApp not available", "error"));
  };
  const share = () => {
    const lines = [
      c.name,
      c.ledgerName && c.ledgerName !== c.name ? c.ledgerName : "",
      phone ? `Phone: ${phone}` : "",
      c.email ? `Email: ${c.email}` : "",
      gstin ? `GSTIN: ${gstin}` : "",
      address ? `Address: ${address}` : "",
      ...ships.map((x) => `Ship To${x.label ? ` (${x.label})` : ""}: ${fullAddress(x)}`),
    ].filter(Boolean);
    const text = lines.join("\n");
    // Web without a share sheet → copy instead of silently doing nothing.
    if (Platform.OS === "web" && !(globalThis as any).navigator?.share) {
      Clipboard.setStringAsync(text).then(() => toast.show(tr("Details copied"), "success"));
      return;
    }
    Share.share({ message: text }).catch(() => {});
  };
  const edit = () => router.push(`/add-customer?editId=${c.id}${isSupplier ? "&party=supplier" : ""}` as any);
  const ledgerHref = (isSupplier ? `/supplier/${c.id}` : `/customer/${c.id}`) as any;

  const saveSection = async (patch: Partial<Customer>) => {
    await updateCustomer(c.id, patch);
    setEditing(null);
    toast.show(tr("Saved"), "success");
    load();
  };
  const savePhoto = async (photo: string | null) => {
    await updateCustomer(c.id, { photo: photo || "" });
    load();
  };
  const ed = (sec: ProfileSection) => (canEdit ? () => setEditing(sec) : undefined);
  const opening = Number(c.openingBalance) || 0;
  const adv = Number(c.advancePayment) || 0;
  const settled = Math.abs(net) < 0.005;

  const actions = [
    { key: "call", icon: "call", label: "Call", on: () => Linking.openURL(`tel:${phone}`).catch(() => toast.show(tr("Calling not available"), "error")), show: !!phone },
    { key: "wa", icon: "logo-whatsapp", label: "WhatsApp", on: whatsapp, show: !!phone },
    { key: "stmt", icon: "document-text", label: "Statement", on: () => router.push(`${isSupplier ? `/supplier/${c.id}` : `/customer/${c.id}`}?statement=1` as any), show: !isSupplier },
    { key: "more", icon: "ellipsis-horizontal", label: "More", on: () => setMenu(true), show: true },
  ].filter((a) => a.show);

  return (
    <View style={s.root} testID="customer-profile">
      <ScreenHeader title={isSupplier ? "Supplier Profile" : "Customer Profile"} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.md }}>
        {/* Hero */}
        <View style={[s.card, s.hero]}>
          <CustomerAvatar name={c.name} photo={c.photo} onChange={canEdit ? savePhoto : undefined} />
          <Text style={s.name} numberOfLines={2} testID="profile-name">{c.name}</Text>
          <View style={s.badgeRow}>
            <View style={[s.badge, isGst ? s.badgeGst : null]}>
              <Text style={[s.badgeText, isGst ? { color: colors.brand } : null]}>{isGst ? "GST" : "Non-GST"}</Text>
            </View>
            {c.createdAt ? <Text style={s.since}>Customer since {monthYear(c.createdAt)}</Text> : null}
          </View>
          <View style={s.actRow}>
            {actions.map((a) => (
              <Pressable key={a.key} testID={`profile-${a.key}`} onPress={a.on} style={({ pressed }) => [s.act, pressed && { opacity: 0.7 }]}>
                <View style={s.actIcon}>
                  <Ionicons name={a.icon as any} size={20} color={colors.brand} />
                </View>
                <Text style={s.actLabel}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Outstanding */}
        <View style={s.card} testID="profile-balance">
          <Text style={s.balLabel}>{settled ? "All settled" : net > 0 ? (isSupplier ? "You'll pay" : "You'll get") : "Advance"}</Text>
          <Text style={[s.balValue, { color: settled ? colors.onSurface : net > 0 ? colors.error : colors.success }]}>{fmt(Math.abs(net))}</Text>
          {lastPay ? (
            <Text style={s.muted}>
              Last received {fmt(lastPay.amount)} · {new Date(lastPay.date).toLocaleDateString("en-IN")}
            </Text>
          ) : null}
          <View style={s.balBtns}>
            {!isSupplier && canEdit ? (
              <Pressable testID="profile-record-payment" onPress={() => router.push(`/add-payment?customerId=${c.id}` as any)} style={({ pressed }) => [s.btnPrimary, pressed && { opacity: 0.85 }]}>
                <Ionicons name="cash-outline" size={18} color={colors.onBrand} />
                <Text style={s.btnPrimaryText}>Record Payment</Text>
              </Pressable>
            ) : null}
            <Pressable testID="profile-open-ledger" onPress={() => router.push(ledgerHref)} style={({ pressed }) => [s.btnGhost, pressed && { opacity: 0.85 }]}>
              <Ionicons name="reader-outline" size={18} color={colors.brand} />
              <Text style={s.btnGhostText}>View Ledger</Text>
            </Pressable>
          </View>
        </View>

        {!isSupplier ? (
          <Section title="Recent Transactions">
            {recent.length ? (
              <>
                {recent.map((r, i) => (
                  <Pressable key={r.id} testID={`profile-txn-${r.id}`} onPress={() => router.push(r.href as any)} style={({ pressed }) => [s.txn, i > 0 && s.divTop, pressed && { opacity: 0.7 }]}>
                    <View style={[s.txnIcon, { backgroundColor: r.kind === "pay" ? colors.successBg : colors.brandTertiary }]}>
                      <Ionicons name={r.kind === "pay" ? "arrow-down" : "document-text-outline"} size={16} color={r.kind === "pay" ? colors.success : colors.brand} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.txnTitle} numberOfLines={1}>{r.kind === "inv" ? `${tr("Invoice")} ${r.title}` : r.title}</Text>
                      <Text style={s.txnDate}>{new Date(r.date).toLocaleDateString("en-IN")}</Text>
                    </View>
                    <Text style={[s.txnAmt, r.kind === "pay" && { color: colors.success }]}>{fmt(r.amount)}</Text>
                  </Pressable>
                ))}
                <Pressable testID="profile-txn-all" onPress={() => router.push(ledgerHref)} style={[s.seeAll, s.divTop]}>
                  <Text style={s.seeAllText}>See all</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.brand} />
                </Pressable>
              </>
            ) : (
              <Text style={s.muted}>No transactions yet</Text>
            )}
          </Section>
        ) : null}

        <Section title="Contact" onEdit={ed("contact")}>
          {phone ? <Row label="Phone" value={phone} onCopy={() => copy(phone, "Phone")} /> : null}
          {c.email ? (
            <Row label="Email" value={c.email} onCopy={() => copy(c.email!, "Email")} divider={!!phone} />
          ) : canEdit ? (
            <AddLink label="Add Email" onPress={() => setEditing("contact")} divider={!!phone} />
          ) : null}
        </Section>

        <Section title="Billing Address" onEdit={ed("billing")}>
          {address ? (
            <Row label="Address" value={address} onCopy={() => copy(address, "Address")} onMap={() => openMap(address)} />
          ) : canEdit ? (
            <AddLink label="Add Address" onPress={() => setEditing("billing")} />
          ) : (
            <Text style={s.muted}>No address added</Text>
          )}
        </Section>

        <Section title="Shipping Address" onEdit={ed("shipping")}>
          {ships.length ? (
            ships.map((a, idx) => {
              const line = fullAddress(a);
              return (
                <Row
                  key={a.id}
                  label={a.label?.trim() || (ships.length > 1 ? `${tr("Shipping Address")} ${idx + 1}` : "Address")}
                  value={line}
                  onCopy={() => copy(line, "Address")}
                  onMap={() => openMap(line)}
                  divider={idx > 0}
                />
              );
            })
          ) : (
            <Text style={s.plain}>Same as Billing Address</Text>
          )}
        </Section>

        <Section title="GST & Business" onEdit={ed("gst")}>
          {gstin ? <Row label="GSTIN" value={gstin} mono onCopy={() => copy(gstin, "GSTIN")} /> : null}
          {c.ledgerName && c.ledgerName !== c.name ? <Row label="Legal / Ledger Name" value={c.ledgerName} divider={!!gstin} /> : null}
          {!gstin ? <Text style={s.plain}>{isGst ? "GSTIN not added" : "Non-GST · Bill of Supply"}</Text> : null}
        </Section>

        <Section title="Terms" onEdit={ed("terms")}>
          {!isSupplier ? <Row label="Credit Days" value={`${c.creditDays ?? 30} ${tr("days")}`} /> : null}
          {opening ? <Row label="Opening Balance" value={fmt(opening)} divider /> : null}
          {adv ? <Row label="Advance" value={fmt(adv)} divider /> : null}
          {!isSupplier && rates.length ? (
            <>
              <Row
                label="Customer Rates"
                value={`${rates.length} ${tr(rates.length === 1 ? "material" : "materials")}`}
                onPress={() => setRatesOpen((o) => !o)}
                chevron={ratesOpen ? "chevron-up" : "chevron-down"}
                divider
              />
              {ratesOpen
                ? rates.map(([mid, v]) => (
                    <View key={mid} style={s.rateRow}>
                      <Text style={s.rateName} numberOfLines={1}>{mats.find((m) => m.id === mid)?.name || "Material"}</Text>
                      <Text style={s.rateVal}>{fmt(Number(v))}</Text>
                    </View>
                  ))
                : null}
            </>
          ) : null}
          {isSupplier && !opening && !adv ? <Text style={s.plain}>No opening balance</Text> : null}
        </Section>

        {c.followUp ? (
          <Section title="Follow-up">
            <Row label={c.followUpAt ? new Date(c.followUpAt).toLocaleDateString("en-IN") : "Flagged"} value={c.followUpNote || "—"} />
          </Section>
        ) : null}
      </ScrollView>

      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        title={c.name}
        actions={[
          { key: "share", label: "Share Details", ionicon: "share-social-outline", testID: "profile-share", onPress: () => { setMenu(false); share(); } },
          ...(canEdit
            ? [
                { key: "basic", label: "Edit Name & Type", ionicon: "person-outline", testID: "profile-edit-basic-open", onPress: () => { setMenu(false); setEditing("basic"); } },
                { key: "full", label: "Edit All Details", ionicon: "create-outline", testID: "profile-edit", onPress: () => { setMenu(false); edit(); } },
              ]
            : []),
        ]}
      />
      <ProfileEditSheet section={editing} customer={c} onClose={() => setEditing(null)} onSave={saveSection} />
    </View>
  );
}

/** ₹1,500 / ₹1,500.50 — same look as the ledger. */
const fmt = (n: number) => formatCurrency(n).replace(/\.00$/, "");

function AddLink({ label, onPress, divider }: { label: string; onPress: () => void; divider?: boolean }) {
  return (
    <Pressable testID={`profile-add-${label.replace(/\s/g, "-").toLowerCase()}`} onPress={onPress} style={[s.addLink, divider && s.divTop]}>
      <Ionicons name="add" size={16} color={colors.brand} />
      <Text style={s.secActionText}>{label}</Text>
    </Pressable>
  );
}

function Section({ title, onEdit, children }: { title: string; onEdit?: () => void; children: React.ReactNode }) {
  return (
    <View>
      <View style={s.secHead}>
        <Text style={s.secTitle}>{title}</Text>
        {onEdit ? (
          <Pressable testID={`profile-edit-${title.replace(/[^a-z]/gi, "").toLowerCase()}`} onPress={onEdit} hitSlop={6} style={s.secAction} accessibilityLabel={`Edit ${title}`}>
            <Ionicons name="pencil" size={14} color={colors.brand} />
            <Text style={s.secActionText}>Edit</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={s.card}>{children}</View>
    </View>
  );
}

function Row({
  label,
  value,
  mono,
  onCopy,
  onMap,
  onPress,
  chevron,
  divider,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopy?: () => void;
  onMap?: () => void;
  onPress?: () => void;
  chevron?: string;
  divider?: boolean;
}) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => [s.row, divider && s.divTop, pressed && { opacity: 0.7 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={[s.rowValue, mono && { letterSpacing: 0.5 }]} selectable>{value}</Text>
      </View>
      {onMap ? (
        <Pressable onPress={onMap} hitSlop={6} style={s.iconBtn} accessibilityLabel="Open map">
          <Ionicons name="navigate-outline" size={18} color={colors.brand} />
        </Pressable>
      ) : null}
      {onCopy ? (
        <Pressable onPress={onCopy} hitSlop={6} style={s.iconBtn} accessibilityLabel={`Copy ${label}`}>
          <Ionicons name="copy-outline" size={18} color={colors.brand} />
        </Pressable>
      ) : null}
      {chevron ? <Ionicons name={chevron as any} size={18} color={colors.muted} /> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  hero: { alignItems: "center" },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 30, fontWeight: "800", color: colors.brand },
  name: { fontSize: 20, fontWeight: "800", color: colors.onSurface, marginTop: spacing.sm, textAlign: "center" },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 6, flexWrap: "wrap", justifyContent: "center" },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.surfaceTertiary },
  badgeGst: { backgroundColor: colors.brandTertiary },
  badgeText: { fontSize: 12, fontWeight: "800", color: colors.onSurfaceSecondary },
  since: { fontSize: 12, color: colors.muted },
  actRow: { flexDirection: "row", justifyContent: "space-around", alignSelf: "stretch", marginTop: spacing.md },
  act: { alignItems: "center", minWidth: 64, minHeight: 64, gap: 4 },
  actIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  actLabel: { fontSize: 12, fontWeight: "700", color: colors.onSurface },
  balLabel: { fontSize: 13, fontWeight: "700", color: colors.muted },
  balValue: { fontSize: 26, fontWeight: "800", marginTop: 2 },
  muted: { fontSize: 13, color: colors.muted, marginTop: 4 },
  balBtns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  btnPrimary: { flex: 1, minHeight: 44, borderRadius: radius.md, backgroundColor: colors.brand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnPrimaryText: { fontSize: 14, fontWeight: "800", color: colors.onBrand },
  btnGhost: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brandSecondary, backgroundColor: colors.brandTertiary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnGhostText: { fontSize: 14, fontWeight: "800", color: colors.brand },
  divTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  plain: { fontSize: 15, fontWeight: "600", color: colors.onSurface, paddingVertical: 6 },
  addLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  txn: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 52 },
  txnIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  txnTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  txnDate: { fontSize: 12, color: colors.muted, marginTop: 1 },
  txnAmt: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  seeAll: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2, minHeight: 44 },
  seeAllText: { fontSize: 14, fontWeight: "800", color: colors.brand },
  ledgerBtn: { marginTop: spacing.md, minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brandSecondary, backgroundColor: colors.brandTertiary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ledgerText: { fontSize: 14, fontWeight: "800", color: colors.brand },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6, minHeight: 32 },
  secTitle: { fontSize: 13, fontWeight: "800", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  secAction: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, paddingHorizontal: 4 },
  secActionText: { fontSize: 13, fontWeight: "800", color: colors.brand },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 8, minHeight: 52 },
  rowLabel: { fontSize: 12, color: colors.muted },
  rowValue: { fontSize: 15, fontWeight: "600", color: colors.onSurface, marginTop: 1 },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  rateRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, paddingLeft: spacing.sm },
  rateName: { flex: 1, fontSize: 14, color: colors.onSurface },
  rateVal: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
});
