import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { footerBar, footerPadBottom } from "../src/footerBar";
import { getCurrentCoordsDetailed, reverseGeocodeCoords, coordsLabel } from "../src/geo";
import { deleteSite, getCustomer, listSites, saveSite } from "../src/store";
import { fullAddress } from "../src/address";
import type { Customer } from "../src/types";
import { colors, radius, spacing } from "../src/theme";
import { FormSection } from "../src/FormSection";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { Button, Field } from "../src/ui";
import { PickDateField } from "../src/PickDateField";

const startOfToday = () => {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return t;
};

/** Add / edit a Site (Notes → Sites). */
export default function SiteForm() {
  const params = useLocalSearchParams<{ id?: string; customerId?: string }>();
  const id = params.id;
  const [customerId, setCustomerId] = useState<string | null>(params.customerId || null);
  const [cust, setCust] = useState<Customer | undefined>();
  const [pincode, setPincode] = useState("");
  const [sameAsBilling, setSameAsBilling] = useState(false);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  const [name, setName] = useState("");
  const [builderName, setBuilderName] = useState("");
  const [builderPhone, setBuilderPhone] = useState("");
  const [location, setLocation] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [notes, setNotes] = useState("");
  // Follow-up reminder: date only (saved at 9 AM) + short note.
  const [remOpen, setRemOpen] = useState(false);
  const [remDate, setRemDate] = useState<Date | null>(null);
  const [remNote, setRemNote] = useState("");
  // Saved reminder (ISO) — only a CHANGED reminder must be in the future.
  const [origRem, setOrigRem] = useState<string | null>(null);
  const [err, setErr] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [locBusy, setLocBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    listSites().then((all) => {
      const s = all.find((x) => x.id === id);
      if (!s) return;
      setName(s.name);
      setBuilderName(s.builderName || "");
      setBuilderPhone(s.builderPhone || "");
      setLocation(s.location || "");
      setPincode(s.pincode || "");
      setCustomerId(s.customerId || null);
      setCoords(s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : null);
      setNotes(s.notes || "");
      if (s.reminderAt) {
        const d = new Date(s.reminderAt);
        setRemOpen(true);
        setRemDate(d);
        setRemNote(s.reminderNote || "");
        setOrigRem(d.toISOString());
      }
    });
  }, [id]);

  useEffect(() => {
    if (customerId) getCustomer(customerId).then(setCust);
  }, [customerId]);

  const toggleBilling = (on: boolean) => {
    setSameAsBilling(on);
    if (on && cust) {
      setLocation(fullAddress(cust));
      setPincode(cust.pincode || "");
    }
  };

  const useCurrentLocation = async () => {
    setLocBusy(true);
    const r = await getCurrentCoordsDetailed();
    setLocBusy(false);
    if (!r.coords) {
      if (r.error === "denied") {
        Alert.alert(
          "Location is off",
          "Allow location to save this site's exact spot. You can still type the address.",
          Platform.OS === "web"
            ? [{ text: "OK" }]
            : [{ text: "Not now", style: "cancel" }, { text: "Open Settings", onPress: () => Linking.openSettings() }],
        );
      } else toast.error("Couldn't get your location. Type the address instead.");
      return;
    }
    setCoords(r.coords);
    const addr = await reverseGeocodeCoords(r.coords.lat, r.coords.lng);
    if (!location.trim()) setLocation(addr || coordsLabel(r.coords.lat, r.coords.lng));
    toast.success("Location saved");
  };

  const onSave = async () => {
    if (!name.trim()) {
      setErr("Enter the site name");
      return;
    }
    const digits = builderPhone.replace(/\D/g, "");
    if (digits && digits.length < 10) {
      toast.error("Enter a 10-digit mobile number");
      return;
    }
    let reminderAt: string | null = null;
    if (remOpen && !remDate) {
      toast.error("Select a reminder date");
      return;
    }
    if (remOpen && remDate) {
      const d = new Date(remDate);
      if (d.toISOString() !== origRem) d.setHours(9, 0, 0, 0);
      if (d.toISOString() !== origRem && d < startOfToday()) {
        toast.error("Reminder date is in the past");
        return;
      }
      reminderAt = d.toISOString();
    }
    setBusy(true);
    try {
      await saveSite({
        reminderAt,
        reminderNote: reminderAt ? remNote.trim() : "",
        id: id || undefined,
        name: name.trim(),
        builderName: builderName.trim(),
        builderPhone: digits.slice(-10),
        location: location.trim(),
        pincode,
        customerId: customerId || null,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        notes: notes.trim(),
        ...(id ? {} : { createdBy: me?.id || null }),
      });
      toast.success(id ? "Site updated" : "Site saved");
      router.back();
    } catch (e: any) {
      toast.error(e?.message || "Could not save site");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = () => {
    if (!id) return;
    const go = async () => {
      await deleteSite(id);
      toast.success("Site deleted");
      router.back();
    };
    if (Platform.OS === "web") {
      if (window.confirm("Delete this site?")) go();
    } else {
      Alert.alert("Delete site?", "This removes the saved site details.", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: go },
      ]);
    }
  };

  return (
    <View style={styles.root} testID="site-form">
      <ScreenHeader
        title={id ? "Edit Site" : "Add Site"}
        subtitle={cust ? cust.name : undefined}
        fallbackHref="/sites"
        right={
          id ? (
            <Pressable testID="site-delete" onPress={onDelete} hitSlop={8} style={styles.delBtn} accessibilityLabel="Delete site">
              <Ionicons name="trash-outline" size={20} color={colors.error} />
            </Pressable>
          ) : undefined
        }
      />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <FormSection title="Site Details" testID="site-sec-details">
        <Field
          testID="site-name"
          label="Site Name *"
          icon="business-outline"
          placeholder="e.g. Green Valley Villas"
          value={name}
          onChangeText={(v) => {
            setName(v);
            setErr(undefined);
          }}
          error={err}
        />
        <Field testID="site-builder-name" label="Builder Name" icon="person-outline" placeholder="Builder name" value={builderName} onChangeText={setBuilderName} />
        <Field
          testID="site-builder-phone"
          label="Builder Contact"
          icon="call-outline"
          mono
          placeholder="Mobile number"
          keyboardType="phone-pad"
          maxLength={14}
          value={builderPhone}
          onChangeText={setBuilderPhone}
        />
        </FormSection>
        <FormSection title="Location" testID="site-sec-location">
        {cust ? (
          <View style={styles.sameRow}>
            <Text style={styles.sameText}>Use billing address</Text>
            <Switch testID="site-same-billing" value={sameAsBilling} onValueChange={toggleBilling} trackColor={{ true: colors.brand }} />
          </View>
        ) : null}
        <Field testID="site-location" label="Site Location" icon="location-outline" placeholder="Address or landmark" value={location} onChangeText={(v) => { setLocation(v); setSameAsBilling(false); }} multiline />
        <Field testID="site-pincode" label="PIN Code" icon="mail-outline" mono keyboardType="number-pad" maxLength={6} value={pincode} onChangeText={(v) => setPincode(v.replace(/\D/g, "").slice(0, 6))} />
        <Pressable testID="site-use-location" onPress={useCurrentLocation} disabled={locBusy} style={({ pressed }) => [styles.locBtn, coords && styles.locBtnOk, pressed && { opacity: 0.85 }]}>
          <Ionicons name={coords ? "checkmark-circle" : "locate-outline"} size={18} color={coords ? colors.success : colors.brand} />
          <Text style={[styles.locText, coords && { color: colors.success }]}>{locBusy ? "Getting location…" : coords ? "Exact location saved · Update" : "Use current location"}</Text>
        </Pressable>
        </FormSection>
        <FormSection title="Notes & Reminder" testID="site-sec-notes" style={{ paddingBottom: spacing.md }}>
        <Field testID="site-notes" label="Additional Details" icon="document-text-outline" placeholder="Material needs, gate timings, etc." value={notes} onChangeText={setNotes} multiline />
        {!remOpen ? (
          <Pressable
            testID="site-add-reminder"
            onPress={() => {
              setRemOpen(true);
              setRemDate(null);
              setRemNote("");
            }}
            style={({ pressed }) => [styles.locBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="alarm-outline" size={18} color={colors.brand} />
            <Text style={styles.locText}>Add Reminder</Text>
          </Pressable>
        ) : (
          <View style={styles.remBox} testID="site-reminder">
            <View style={styles.remHead}>
              <Ionicons name="alarm-outline" size={18} color={colors.brand} />
              <Text style={styles.remTitle}>Reminder</Text>
              <Pressable testID="site-reminder-remove" hitSlop={8} onPress={() => setRemOpen(false)} style={{ marginLeft: "auto", width: 44, height: 44, alignItems: "center", justifyContent: "center" }} accessibilityLabel="Remove reminder">
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
            <PickDateField testID="site-rem-date" label="Reminder Date" value={remDate} onChange={setRemDate} minDate={startOfToday()} />
            <Field testID="site-rem-note" label="Reminder Note" placeholder="e.g. Call builder for next order" value={remNote} onChangeText={setRemNote} />
          </View>
        )}
        </FormSection>
      </KeyboardAwareScrollView>
      <View style={[footerBar, { paddingBottom: footerPadBottom(insets.bottom) }]}>
        <Button testID="site-save" label={busy ? "Saving…" : id ? "Save Changes" : "Save Site"} onPress={onSave} disabled={busy} fullWidth />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  body: { padding: spacing.lg, paddingBottom: spacing.xl },
  sameRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, marginBottom: spacing.sm },
  sameText: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  remBox: { borderWidth: 1, borderColor: colors.brandSecondary, backgroundColor: colors.brandTertiary, borderRadius: 14, padding: spacing.md, paddingTop: 4, paddingBottom: 0 },
  remHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  remTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  locBtnOk: { backgroundColor: colors.successBg },
  locBtn: {
    marginBottom: spacing.md,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
  },
  locText: { fontSize: 13, fontWeight: "600", color: colors.brand },
  delBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
