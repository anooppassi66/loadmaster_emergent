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
import { formatCurrency, getCustomer, getCustomerBalance, listMaterials, listPaymentsForCustomer, listSites } from "../src/store";
import { fullAddress, stateLabelFromGstin, stateName } from "../src/address";
import { isGstCustomer } from "../src/CustomerDetailsCard";
import type { Customer, Material, Site } from "../src/types";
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
  const [sites, setSites] = useState<Site[]>([]);
  const [mats, setMats] = useState<Material[]>([]);
  const [ratesOpen, setRatesOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      (async () => {
        const cust = await getCustomer(id);
        setC(cust);
        setLoaded(true);
        if (!cust) return;
        const [bal, pays, allSites, m] = await Promise.all([
          getCustomerBalance(id),
          listPaymentsForCustomer(id),
          listSites(),
          listMaterials(),
        ]);
        setNet(bal.net);
        const last = [...pays].sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
        setLastPay(last ? { date: last.date, amount: Number(last.amount) || 0 } : null);
        setSites(allSites.filter((s) => s.customerId === id));
        setMats(m);
      })();
    }, [id]),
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
      ...sites.map((x) => `Site: ${x.name}${x.location ? ` - ${x.location}` : ""}`),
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

  const actions = [
    { key: "call", icon: "call", label: "Call", on: () => Linking.openURL(`tel:${phone}`).catch(() => toast.show(tr("Calling not available"), "error")), show: !!phone },
    { key: "wa", icon: "logo-whatsapp", label: "WhatsApp", on: whatsapp, show: !!phone },
    { key: "share", icon: "share-social", label: "Share", on: share, show: true },
    { key: "edit", icon: "create", label: "Edit", on: edit, show: canEdit },
  ].filter((a) => a.show);

  return (
    <View style={s.root} testID="customer-profile">
      <ScreenHeader title={isSupplier ? "Supplier Profile" : "Customer Profile"} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.md }}>
        {/* Hero */}
        <View style={[s.card, s.hero]}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>{c.name.trim().charAt(0).toUpperCase()}</Text>
          </View>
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

        {/* Balance */}
        <View style={s.card} testID="profile-balance">
          <Text style={s.balLabel}>
            {Math.abs(net) < 0.005 ? "All settled" : net > 0 ? (isSupplier ? "You'll pay" : "You'll get") : "Advance"}
          </Text>
          <Text style={[s.balValue, { color: Math.abs(net) < 0.005 ? colors.onSurface : net > 0 ? colors.error : colors.success }]}>
            {formatCurrency(Math.abs(net))}
          </Text>
          {lastPay ? (
            <Text style={s.muted}>
              Last received {formatCurrency(lastPay.amount)} · {new Date(lastPay.date).toLocaleDateString("en-IN")}
            </Text>
          ) : null}
          <Pressable testID="profile-open-ledger" onPress={() => router.push(ledgerHref)} style={({ pressed }) => [s.ledgerBtn, pressed && { opacity: 0.85 }]}>
            <Ionicons name="reader-outline" size={18} color={colors.brand} />
            <Text style={s.ledgerText}>View Ledger</Text>
          </Pressable>
        </View>

        <Section title="Contact">
          <Row icon="call-outline" label="Phone" value={phone || "—"} onCopy={phone ? () => copy(phone, "Phone") : undefined} />
          <Row icon="mail-outline" label="Email" value={c.email || "—"} onCopy={c.email ? () => copy(c.email!, "Email") : undefined} />
        </Section>

        <Section title="Billing Address">
          <Row
            icon="location-outline"
            label="Address"
            value={address || "—"}
            onCopy={address ? () => copy(address, "Address") : undefined}
            onMap={address ? () => openMap(address) : undefined}
          />
        </Section>

        {!isSupplier ? (
          <Section
            title={`${tr("Delivery Sites")}${sites.length ? ` (${sites.length})` : ""}`}
            action={canEdit ? { label: "Add Site", onPress: () => router.push({ pathname: "/site-form", params: { customerId: c.id } } as any) } : undefined}
          >
            {sites.length ? (
              sites.map((st) => (
                <Row
                  key={st.id}
                  icon="flag-outline"
                  label={st.name}
                  value={[st.location, st.pincode].filter(Boolean).join(" - ") || "—"}
                  onPress={() => router.push({ pathname: "/site-form", params: { id: st.id } } as any)}
                  onMap={
                    st.lat != null && st.lng != null
                      ? () => openMap(`${st.lat},${st.lng}`)
                      : st.location
                        ? () => openMap(st.location!)
                        : undefined
                  }
                />
              ))
            ) : (
              <Text style={s.muted}>No delivery sites yet</Text>
            )}
          </Section>
        ) : null}

        <Section title="GST Details">
          {isGst || gstin ? (
            <>
              <Row icon="document-text-outline" label="GSTIN" value={gstin || "—"} mono onCopy={gstin ? () => copy(gstin, "GSTIN") : undefined} />
              {c.ledgerName ? <Row icon="business-outline" label="Legal / Ledger Name" value={c.ledgerName} /> : null}
              <Row icon="map-outline" label="State" value={stateName(stateLabelFromGstin(gstin) || c.state) || "—"} />
            </>
          ) : (
            <Row icon="receipt-outline" label="Type" value="Non-GST · Bill of Supply" />
          )}
        </Section>

        <Section title="Business Terms">
          {!isSupplier ? <Row icon="time-outline" label="Credit Days" value={`${c.creditDays ?? 30} days`} /> : null}
          <Row icon="wallet-outline" label="Opening Balance" value={formatCurrency(Number(c.openingBalance) || 0)} />
          <Row icon="cash-outline" label="Advance" value={formatCurrency(Number(c.advancePayment) || 0)} />
          {!isSupplier && rates.length ? (
            <>
              <Row
                icon="pricetags-outline"
                label="Customer Rates"
                value={`${rates.length} material${rates.length === 1 ? "" : "s"}`}
                onPress={() => setRatesOpen((o) => !o)}
                chevron={ratesOpen ? "chevron-up" : "chevron-down"}
              />
              {ratesOpen
                ? rates.map(([mid, v]) => (
                    <View key={mid} style={s.rateRow}>
                      <Text style={s.rateName} numberOfLines={1}>{mats.find((m) => m.id === mid)?.name || "Material"}</Text>
                      <Text style={s.rateVal}>{formatCurrency(Number(v))}</Text>
                    </View>
                  ))
                : null}
            </>
          ) : null}
        </Section>

        {c.followUp ? (
          <Section title="Follow-up">
            <Row
              icon="flag"
              label={c.followUpAt ? new Date(c.followUpAt).toLocaleDateString("en-IN") : "Flagged"}
              value={c.followUpNote || "—"}
            />
          </Section>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: React.ReactNode }) {
  return (
    <View>
      <View style={s.secHead}>
        <Text style={s.secTitle}>{title}</Text>
        {action ? (
          <Pressable testID={`profile-sec-${action.label.replace(/\s/g, "-").toLowerCase()}`} onPress={action.onPress} hitSlop={6} style={s.secAction}>
            <Ionicons name="add" size={16} color={colors.brand} />
            <Text style={s.secActionText}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={s.card}>{children}</View>
    </View>
  );
}

function Row({
  icon,
  label,
  value,
  mono,
  onCopy,
  onMap,
  onPress,
  chevron,
}: {
  icon: string;
  label: string;
  value: string;
  mono?: boolean;
  onCopy?: () => void;
  onMap?: () => void;
  onPress?: () => void;
  chevron?: string;
}) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon as any} size={18} color={colors.muted} style={{ marginTop: 2 }} />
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
  ledgerBtn: { marginTop: spacing.md, minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brandSecondary, backgroundColor: colors.brandTertiary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ledgerText: { fontSize: 14, fontWeight: "800", color: colors.brand },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6, minHeight: 32 },
  secTitle: { fontSize: 13, fontWeight: "800", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  secAction: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, paddingHorizontal: 4 },
  secActionText: { fontSize: 13, fontWeight: "800", color: colors.brand },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingVertical: 8, minHeight: 48 },
  rowLabel: { fontSize: 12, color: colors.muted },
  rowValue: { fontSize: 15, fontWeight: "600", color: colors.onSurface, marginTop: 1 },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  rateRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, paddingLeft: 26 },
  rateName: { flex: 1, fontSize: 14, color: colors.onSurface },
  rateVal: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
});
