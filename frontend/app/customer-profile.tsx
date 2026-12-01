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
import { getCustomer, updateCustomer } from "../src/store";
import { CustomerAvatar } from "../src/CustomerAvatar";
import { ProfileEditSheet, type ProfileSection } from "../src/ProfileEditSheet";
import { ActionSheet } from "../src/ActionSheet";
import { fullAddress, shippingList } from "../src/address";
import { isGstCustomer } from "../src/CustomerDetailsCard";
import type { Customer } from "../src/types";
import { tr } from "../src/i18n";

const openMap = (q: string) =>
  Linking.openURL(
    Platform.OS === "ios"
      ? `http://maps.apple.com/?q=${encodeURIComponent(q)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
  ).catch(() => {});

/** Customer Profile = personal & contact information only. All money
 *  (ledger, outstanding, payments, terms) lives on Customer Details. */
export default function CustomerProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  const [c, setC] = useState<Customer | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<ProfileSection | null>(null);
  const [menu, setMenu] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setC(await getCustomer(id));
    setLoaded(true);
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
        {loaded ? <Text style={s.empty}>Customer not found</Text> : null}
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
  const ed = (sec: ProfileSection) => (canEdit ? () => setEditing(sec) : undefined);

  const copy = async (v: string, what: string) => {
    await Clipboard.setStringAsync(v);
    toast.show(`${tr(what)} ${tr("copied")}`, "success");
  };
  const save = async (patch: Partial<Customer>) => {
    try {
      await updateCustomer(c.id, patch);
      setEditing(null);
      toast.show(tr("Saved"), "success");
      load();
    } catch {
      toast.show(tr("Couldn't save. Try again."), "error");
    }
  };
  const share = () => {
    const text = [
      c.name,
      phone ? `Phone: ${phone}` : "",
      c.contactPerson ? `Contact: ${c.contactPerson}` : "",
      c.altPhone ? `Alt. Mobile: ${c.altPhone}` : "",
      c.email ? `Email: ${c.email}` : "",
      gstin ? `GSTIN: ${gstin}` : "",
      address ? `Address: ${address}` : "",
      ...ships.map((x) => `Ship To${x.label ? ` (${x.label})` : ""}: ${fullAddress(x)}`),
    ]
      .filter(Boolean)
      .join("\n");
    if (Platform.OS === "web" && !(globalThis as any).navigator?.share) {
      Clipboard.setStringAsync(text).then(() => toast.show(tr("Details copied"), "success"));
      return;
    }
    Share.share({ message: text }).catch(() => {});
  };
  const whatsapp = () => {
    const n = digits.length === 10 ? `91${digits}` : digits;
    Linking.openURL(`https://wa.me/${n}`).catch(() => toast.show(tr("WhatsApp not available"), "error"));
  };
  const actions = [
    { key: "call", icon: "call", label: "Call", on: () => Linking.openURL(`tel:${phone}`).catch(() => toast.show(tr("Calling not available"), "error")), show: !!phone },
    { key: "wa", icon: "logo-whatsapp", label: "WhatsApp", on: whatsapp, show: !!phone },
    { key: "share", icon: "share-social", label: "Share", on: share, show: true },
  ].filter((a) => a.show);

  return (
    <View style={s.root} testID="customer-profile">
      <ScreenHeader
        title={isSupplier ? "Supplier Profile" : "Customer Profile"}
        right={
          <Pressable testID="profile-more" onPress={() => setMenu(true)} hitSlop={8} style={s.headBtn} accessibilityLabel="More">
            <Ionicons name="ellipsis-vertical" size={20} color={colors.onSurface} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: insets.bottom + spacing.xl, gap: spacing.md }}>
        {/* Header card */}
        <View style={s.card}>
          <View style={s.heroRow}>
            <CustomerAvatar name={c.name} photo={c.photo} size={64} onChange={canEdit ? (p) => save({ photo: p || "" }) : undefined} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={2} testID="profile-name">{c.name}</Text>
              <View style={[s.badge, isGst && s.badgeGst]}>
                <Text style={[s.badgeText, isGst && { color: colors.brand }]}>{isGst ? "GST" : "Non-GST"}</Text>
              </View>
            </View>
            {canEdit ? (
              <Pressable testID="profile-edit-basic" onPress={() => setEditing("basic")} hitSlop={6} style={s.iconBtn} accessibilityLabel="Edit name">
                <Ionicons name="pencil" size={16} color={colors.brand} />
              </Pressable>
            ) : null}
          </View>
          <View style={s.actRow}>
            {actions.map((a) => (
              <Pressable key={a.key} testID={`profile-${a.key}`} onPress={a.on} style={({ pressed }) => [s.act, pressed && { opacity: 0.7 }]}>
                <Ionicons name={a.icon as any} size={18} color={colors.brand} />
                <Text style={s.actLabel}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Section title="Contact" onEdit={ed("contact")}>
          {phone ? <Row label="Mobile" value={phone} onCopy={() => copy(phone, "Mobile")} /> : null}
          {c.email ? <Row label="Email" value={c.email} onCopy={() => copy(c.email!, "Email")} divider={!!phone} /> : null}
          {c.contactPerson || c.altPhone ? (
            <Row
              label="Additional Contact"
              value={[c.contactPerson, c.altPhone].filter(Boolean).join(" · ")}
              onCopy={c.altPhone ? () => copy(c.altPhone!, "Mobile") : undefined}
              divider={!!(phone || c.email)}
            />
          ) : null}
          {!phone && canEdit ? <AddLink label="Add Mobile" onPress={() => setEditing("contact")} /> : null}
          {!c.email && canEdit ? <AddLink label="Add Email" onPress={() => setEditing("contact")} divider /> : null}
          {!phone && !c.email && !canEdit ? <Text style={s.plain}>—</Text> : null}
        </Section>

        <Section title="GST Status" onEdit={ed("gst")}>
          {gstin ? (
            <>
              <Row label="GSTIN" value={gstin} mono onCopy={() => copy(gstin, "GSTIN")} />
              {c.ledgerName && c.ledgerName !== c.name ? <Row label="Legal Name" value={c.ledgerName} divider /> : null}
            </>
          ) : (
            <Text style={s.plain}>{isGst ? "GSTIN not added" : "Non-GST · Bill of Supply"}</Text>
          )}
        </Section>

        <Section title="Billing Address" onEdit={ed("billing")}>
          {address ? (
            <Row label="Address" value={address} onCopy={() => copy(address, "Address")} onMap={() => openMap(address)} />
          ) : canEdit ? (
            <AddLink label="Add Address" onPress={() => setEditing("billing")} />
          ) : (
            <Text style={s.plain}>No address added</Text>
          )}
        </Section>

        <Section title="Shipping Address" onEdit={ed("shipping")}>
          {ships.length ? (
            ships.map((a, i) => {
              const line = fullAddress(a);
              return (
                <Row
                  key={a.id}
                  label={a.label?.trim() || (ships.length > 1 ? `${tr("Shipping Address")} ${i + 1}` : "Address")}
                  value={line}
                  onCopy={() => copy(line, "Address")}
                  onMap={() => openMap(line)}
                  divider={i > 0}
                />
              );
            })
          ) : (
            <Text style={s.plain}>Same as Billing Address</Text>
          )}
        </Section>

        <Section title="Notes" onEdit={c.notes ? ed("notes") : undefined}>
          {c.notes ? (
            <Text style={s.notes} selectable>{c.notes}</Text>
          ) : canEdit ? (
            <AddLink label="Add Note" onPress={() => setEditing("notes")} />
          ) : (
            <Text style={s.plain}>—</Text>
          )}
        </Section>
      </ScrollView>

      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        title={c.name}
        actions={[
          {
            key: "details",
            label: isSupplier ? "Open Supplier Details" : "Open Customer Details",
            ionicon: "reader-outline",
            testID: "profile-open-details",
            onPress: () => {
              setMenu(false);
              router.push((isSupplier ? `/supplier/${c.id}` : `/customer/${c.id}`) as any);
            },
          },
          ...(canEdit
            ? [
                {
                  key: "full",
                  label: "Edit All Details",
                  ionicon: "create-outline",
                  testID: "profile-edit-all",
                  onPress: () => {
                    setMenu(false);
                    router.push(`/add-customer?editId=${c.id}${isSupplier ? "&party=supplier" : ""}` as any);
                  },
                },
              ]
            : []),
        ]}
      />
      {editing ? <ProfileEditSheet key={editing} section={editing} customer={c} onClose={() => setEditing(null)} onSave={save} /> : null}
    </View>
  );
}

function Section({ title, onEdit, children }: { title: string; onEdit?: () => void; children: React.ReactNode }) {
  const slug = title.replace(/[^a-z]/gi, "").toLowerCase();
  return (
    <View style={s.card} testID={`profile-sec-${slug}`}>
      <View style={s.secHead}>
        <Text style={s.secTitle}>{title}</Text>
        {onEdit ? (
          <Pressable testID={`profile-editlink-${slug}`} onPress={onEdit} hitSlop={6} style={s.secAction} accessibilityLabel={`Edit ${title}`}>
            <Ionicons name="pencil" size={13} color={colors.brand} />
            <Text style={s.secActionText}>Edit</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function AddLink({ label, onPress, divider }: { label: string; onPress: () => void; divider?: boolean }) {
  return (
    <Pressable testID={`profile-add-${label.replace(/\s/g, "-").toLowerCase()}`} onPress={onPress} style={[s.addLink, divider && s.divTop]}>
      <Ionicons name="add" size={16} color={colors.brand} />
      <Text style={s.secActionText}>{label}</Text>
    </Pressable>
  );
}

function Row({
  label,
  value,
  mono,
  onCopy,
  onMap,
  divider,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopy?: () => void;
  onMap?: () => void;
  divider?: boolean;
}) {
  return (
    <View style={[s.row, divider && s.divTop]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={[s.rowValue, mono && { letterSpacing: 0.5 }]} selectable>{value}</Text>
      </View>
      {onMap ? (
        <Pressable testID={`profile-map-${label.replace(/\s/g, "-").toLowerCase()}`} onPress={onMap} hitSlop={4} style={s.iconBtn} accessibilityLabel="Open map">
          <Ionicons name="navigate-outline" size={18} color={colors.brand} />
        </Pressable>
      ) : null}
      {onCopy ? (
        <Pressable testID={`profile-copy-${label.replace(/\s/g, "-").toLowerCase()}`} onPress={onCopy} hitSlop={4} style={s.iconBtn} accessibilityLabel={`Copy ${label}`}>
          <Ionicons name="copy-outline" size={18} color={colors.brand} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  empty: { fontSize: 14, color: colors.muted, textAlign: "center", marginTop: spacing.xl },
  headBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  heroRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.xs },
  name: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  badge: { alignSelf: "flex-start", marginTop: 4, paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.surfaceTertiary },
  badgeGst: { backgroundColor: colors.brandTertiary },
  badgeText: { fontSize: 12, fontWeight: "800", color: colors.onSurfaceSecondary },
  actRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm, marginBottom: spacing.xs },
  act: { flex: 1, minHeight: 44, borderRadius: radius.md, backgroundColor: colors.brandTertiary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  actLabel: { fontSize: 13, fontWeight: "700", color: colors.brand },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 36 },
  secTitle: { fontSize: 13, fontWeight: "800", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  secAction: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingLeft: spacing.sm },
  secActionText: { fontSize: 13, fontWeight: "800", color: colors.brand },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingVertical: 6, minHeight: 48 },
  rowLabel: { fontSize: 12, color: colors.muted },
  rowValue: { fontSize: 15, fontWeight: "600", color: colors.onSurface, marginTop: 1 },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  divTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  plain: { fontSize: 15, fontWeight: "600", color: colors.onSurface, paddingBottom: spacing.sm },
  notes: { fontSize: 15, color: colors.onSurface, lineHeight: 21, paddingBottom: spacing.sm },
  addLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
});
