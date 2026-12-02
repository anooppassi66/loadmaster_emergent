import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from "react-native";
import { Modal } from "./AppModal";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { Button, Field, SelectRow } from "./ui";
import { PickerModal } from "./Picker";
import { ShippingAddressFields } from "./ShippingAddressFields";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";
import { GST_STATES, gstStateLabel } from "./gstStates";
import { apiPincode, fullAddress, stateLabelFromGstin, stateLabelFromName, stateName } from "./address";
import { isValidGstin } from "./gstin";
import type { Customer, ShippingAddress } from "./types";

export type ProfileSection = "basic" | "contact" | "billing" | "shipping" | "gst" | "notes";
const TITLES: Record<ProfileSection, string> = {
  basic: "Customer Details",
  contact: "Contact",
  billing: "Billing Address",
  shipping: "Shipping Address",
  gst: "GST Status",
  notes: "Notes",
};
const STATE_OPTIONS = GST_STATES.map((s) => ({ id: gstStateLabel(s), label: s.name }));
const newShip = (): ShippingAddress => ({ id: Math.random().toString(36).slice(2, 10) });

/** Zoho-style in-place edit: only the tapped section's fields. */
export function ProfileEditSheet({
  section,
  customer,
  onClose,
  onSave,
}: {
  section: ProfileSection | null;
  customer: Customer;
  onClose: () => void;
  onSave: (patch: Partial<Customer>) => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  // Initial values set synchronously (sheet is keyed per section by the
  // parent) so inputs are controlled from the first render.
  const [f, setF] = useState<Record<string, any>>(() => ({
    name: customer.name || "",
    customerType: customer.customerType ?? (customer.gstin ? "gst" : "non_gst"),
    phone: customer.phone || "",
    email: customer.email || "",
    contactPerson: customer.contactPerson || "",
    altPhone: customer.altPhone || "",
    address: customer.address || "",
    pincode: customer.pincode || "",
    city: customer.city || "",
    state: customer.state || "",
    shipSame: customer.shippingSameAsBilling !== false,
    ships: customer.shippingAddresses?.length ? customer.shippingAddresses : [newShip()],
    gstin: customer.gstin || "",
    ledgerName: customer.ledgerName || "",
    notes: customer.notes || "",
  }));
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [stateOpen, setStateOpen] = useState(false);

  const set = (p: Record<string, any>) => setF((x) => ({ ...x, ...p }));
  const lookupPin = async (pin: string) => {
    setPinBusy(true);
    try {
      const r = await apiPincode(pin);
      const st = stateLabelFromName(r.state);
      setF((x) => ({ ...x, ...(r.city ? { city: r.city } : {}), ...(st ? { state: st } : {}) }));
    } catch {
      /* offline / unknown PIN */
    } finally {
      setPinBusy(false);
    }
  };

  const save = async () => {
    const e: Record<string, string> = {};
    let patch: Partial<Customer> = {};
    if (section === "basic") {
      if (!f.name.trim()) e.name = "Customer name is required";
      patch = { name: f.name.trim(), customerType: (customer.gstin || "").trim() ? "gst" : f.customerType };
    } else if (section === "contact") {
      if (f.phone && !/^\d{10}$/.test(f.phone)) e.phone = "Phone must be exactly 10 digits";
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = "Enter a valid email";
      if (f.altPhone && !/^\d{10}$/.test(f.altPhone)) e.altPhone = "Phone must be exactly 10 digits";
      patch = { phone: f.phone, email: f.email.trim(), contactPerson: f.contactPerson.trim(), altPhone: f.altPhone };
    } else if (section === "billing") {
      patch = { address: f.address.trim(), pincode: f.pincode, city: f.city.trim(), state: f.state };
    } else if (section === "shipping") {
      patch = {
        shippingSameAsBilling: f.shipSame,
        shippingAddresses: (f.ships as ShippingAddress[]).filter((a) => fullAddress(a)),
      };
    } else if (section === "gst") {
      const g = f.gstin.trim().toUpperCase();
      if (g && !isValidGstin(g)) e.gstin = "Enter a valid 15-character GSTIN";
      patch = { gstin: g, ledgerName: f.ledgerName.trim(), ...(g ? { customerType: "gst" as const } : {}) };
      if (g && !customer.state) {
        const st = stateLabelFromGstin(g);
        if (st) patch.state = st;
      }
    } else if (section === "notes") {
      patch = { notes: f.notes.trim() };
    }
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await onSave(patch);
    } finally {
      setBusy(false);
    }
  };

  if (!section) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: insets.bottom + spacing.md }]} testID={`profile-sheet-${section}`}>
        <View style={s.grab} />
        <View style={s.head}>
          <Text style={s.title}>{TITLES[section]}</Text>
          <Pressable testID="profile-edit-close" onPress={onClose} hitSlop={8} style={s.close} accessibilityLabel="Close">
            <Ionicons name="close" size={22} color={colors.onSurface} />
          </Pressable>
        </View>
        <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {section === "basic" ? (
            <>
              <Field testID="pe-name" label="Customer Name" value={f.name} onChangeText={(v) => set({ name: v })} error={err.name} />
              <View style={s.segRow}>
                {(["gst", "non_gst"] as const).map((t) => (
                  <Pressable
                    key={t}
                    testID={`pe-type-${t}`}
                    // A saved GSTIN means GST — remove it in GST Status first.
                    disabled={t === "non_gst" && !!(customer.gstin || "").trim()}
                    onPress={() => set({ customerType: t })}
                    style={[s.seg, f.customerType === t && s.segOn, t === "non_gst" && !!(customer.gstin || "").trim() && { opacity: 0.4 }]}
                  >
                    <Text style={[s.segText, f.customerType === t && { color: colors.onBrand }]}>{t === "gst" ? "GST" : "Non-GST"}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          {section === "contact" ? (
            <>
              <Field testID="pe-phone" label="Phone" icon="call-outline" keyboardType="phone-pad" maxLength={10} value={f.phone} onChangeText={(v) => set({ phone: v.replace(/\D/g, "") })} error={err.phone} />
              <Field testID="pe-email" label="Email" icon="mail-outline" keyboardType="email-address" autoCapitalize="none" value={f.email} onChangeText={(v) => set({ email: v.trim() })} error={err.email} />
              <Field testID="pe-contact-person" label="Contact Person" icon="person-outline" value={f.contactPerson} onChangeText={(v) => set({ contactPerson: v })} />
              <Field testID="pe-alt-phone" label="Alternate Mobile" icon="call-outline" keyboardType="phone-pad" maxLength={10} value={f.altPhone} onChangeText={(v) => set({ altPhone: v.replace(/\D/g, "") })} error={err.altPhone} />
            </>
          ) : null}
          {section === "billing" ? (
            <>
              <Field testID="pe-address" label="Address Line" icon="location-outline" value={f.address} onChangeText={(v) => set({ address: v })} multiline />
              <Field
                testID="pe-pincode"
                label="PIN Code"
                icon="mail-outline"
                mono
                keyboardType="number-pad"
                maxLength={6}
                value={f.pincode}
                onChangeText={(v) => {
                  const pin = v.replace(/\D/g, "").slice(0, 6);
                  set({ pincode: pin });
                  if (pin.length === 6) lookupPin(pin);
                }}
                right={pinBusy ? <ActivityIndicator size="small" color={colors.brand} /> : undefined}
              />
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Field testID="pe-city" label="City" value={f.city} onChangeText={(v) => set({ city: v })} />
                </View>
                <View style={{ flex: 1 }}>
                  <SelectRow testID="pe-state" label="State" value={stateName(f.state)} placeholder="State" onPress={() => setStateOpen(true)} />
                </View>
              </View>
            </>
          ) : null}
          {section === "shipping" ? (
            <>
              <View style={s.switchRow}>
                <Text style={s.switchText}>Same as Billing Address</Text>
                <Switch testID="pe-ship-same" value={f.shipSame} onValueChange={(v) => set({ shipSame: v })} trackColor={{ true: colors.brand, false: colors.borderStrong }} />
              </View>
              {!f.shipSame
                ? (f.ships as ShippingAddress[]).map((a, i) => (
                    <ShippingAddressFields
                      key={a.id}
                      index={i}
                      value={a}
                      onChange={(patch) => setF((x) => ({ ...x, ships: x.ships.map((y: ShippingAddress) => (y.id === a.id ? { ...y, ...patch } : y)) }))}
                      onRemove={f.ships.length > 1 ? () => setF((x) => ({ ...x, ships: x.ships.filter((y: ShippingAddress) => y.id !== a.id) })) : undefined}
                    />
                  ))
                : null}
              {!f.shipSame ? (
                <Pressable testID="pe-ship-add" onPress={() => setF((x) => ({ ...x, ships: [...x.ships, newShip()] }))} style={s.addRow}>
                  <Ionicons name="add" size={18} color={colors.brand} />
                  <Text style={s.addText}>Add another shipping address</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          {section === "gst" ? (
            <>
              <Field testID="pe-gstin" label="GSTIN" icon="document-text-outline" mono autoCapitalize="characters" maxLength={15} value={f.gstin} onChangeText={(v) => set({ gstin: v.toUpperCase() })} error={err.gstin} />
              <Field testID="pe-ledger" label="Legal / Ledger Name" icon="business-outline" value={f.ledgerName} onChangeText={(v) => set({ ledgerName: v })} />
            </>
          ) : null}
          {section === "notes" ? (
            <Field testID="pe-notes" label="Notes" icon="document-text-outline" value={f.notes} onChangeText={(v) => set({ notes: v })} multiline numberOfLines={4} maxLength={500} />
          ) : null}
        </KeyboardAwareScrollView>
        <View style={s.footer}>
          <Button testID="profile-edit-save" label={busy ? "Saving…" : "Save"} onPress={save} disabled={busy} fullWidth />
        </View>
      </View>
      <PickerModal
        visible={stateOpen}
        onClose={() => setStateOpen(false)}
        title="State"
        options={STATE_OPTIONS}
        selectedId={f.state || ""}
        onSelect={(id) => {
          set({ state: id });
          setStateOpen(false);
        }}
      />
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "88%", backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  grab: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginTop: 8 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  title: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -spacing.sm },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  row2: { flexDirection: "row", gap: spacing.sm },
  segRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md },
  seg: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  segText: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
  switchText: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
  addRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, marginTop: spacing.sm },
  addText: { fontSize: 14, fontWeight: "800", color: colors.brand },
});
