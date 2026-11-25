import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { footerBar, footerPadBottom } from "../src/footerBar";
import { getCurrentCoordsDetailed, reverseGeocodeCoords, coordsLabel } from "../src/geo";
import { deleteSite, listSites, saveSite } from "../src/store";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { Button, Field } from "../src/ui";
import { DateField } from "../src/DateField";

const TIMES = ["09:00", "10:00", "12:00", "15:00", "18:00"];
const timeLabel = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
const dmy = (d: Date) => `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;

/** Add / edit a Site (Notes → Sites). */
export default function SiteForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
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
  // Follow-up reminder: date (DD-MM-YYYY) + time chip + short note.
  const [remOpen, setRemOpen] = useState(false);
  const [remDate, setRemDate] = useState("");
  const [remTime, setRemTime] = useState("10:00");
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
      setCoords(s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : null);
      setNotes(s.notes || "");
      if (s.reminderAt) {
        const d = new Date(s.reminderAt);
        setRemOpen(true);
        setRemDate(dmy(d));
        setRemTime(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
        setRemNote(s.reminderNote || "");
        setOrigRem(d.toISOString());
      }
    });
  }, [id]);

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
    if (remOpen && remDate) {
      const [dd, mm, yy] = remDate.split("-").map(Number);
      const [h, m] = remTime.split(":").map(Number);
      const d = new Date(yy, (mm || 1) - 1, dd || 1, h || 0, m || 0);
      if (isNaN(d.getTime())) {
        toast.error("Pick a valid reminder date");
        return;
      }
      if (d.toISOString() !== origRem && d.getTime() < Date.now() - 60000) {
        toast.error("Reminder time is in the past");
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
        <Field
          testID="site-name"
          label="Site Name *"
          placeholder="Site name"
          value={name}
          onChangeText={(v) => {
            setName(v);
            setErr(undefined);
          }}
          error={err}
        />
        <Field testID="site-builder-name" label="Builder Name" placeholder="Builder name" value={builderName} onChangeText={setBuilderName} />
        <Field
          testID="site-builder-phone"
          label="Builder Contact"
          placeholder="Builder contact"
          keyboardType="phone-pad"
          maxLength={14}
          value={builderPhone}
          onChangeText={setBuilderPhone}
        />
        <Field testID="site-location" label="Site Location" placeholder="Site location" value={location} onChangeText={setLocation} multiline />
        <Pressable testID="site-use-location" onPress={useCurrentLocation} disabled={locBusy} style={({ pressed }) => [styles.locBtn, pressed && { opacity: 0.85 }]}>
          <Ionicons name={coords ? "checkmark-circle" : "locate-outline"} size={18} color={coords ? colors.success : colors.brand} />
          <Text style={styles.locText}>{locBusy ? "Getting location…" : coords ? "Exact location saved · Update" : "Use current location"}</Text>
        </Pressable>
        <Field testID="site-notes" label="Additional Details" placeholder="Additional details" value={notes} onChangeText={setNotes} multiline />
        {!remOpen ? (
          <Pressable
            testID="site-add-reminder"
            onPress={() => {
              setRemOpen(true);
              const t = new Date();
              t.setDate(t.getDate() + 1);
              setRemDate(dmy(t));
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
            <View style={styles.chipRow}>
              {([["Tomorrow", 1], ["In 1 week", 7]] as const).map(([l, n]) => (
                <Pressable
                  key={l}
                  testID={`site-rem-${n}`}
                  onPress={() => {
                    const t = new Date();
                    t.setDate(t.getDate() + n);
                    setRemDate(dmy(t));
                  }}
                  style={styles.chip}
                >
                  <Text style={styles.chipText}>{l}</Text>
                </Pressable>
              ))}
            </View>
            <DateField testID="site-rem-date" label="Reminder Date" value={remDate} onChange={setRemDate} height={48} />
            <Text style={styles.remLabel}>Reminder Time</Text>
            <View style={[styles.chipRow, { marginBottom: spacing.lg }]}>
              {TIMES.map((t) => (
                <Pressable key={t} testID={`site-rem-time-${t}`} onPress={() => setRemTime(t)} style={[styles.chip, remTime === t && styles.chipOn]}>
                  <Text style={[styles.chipText, remTime === t && styles.chipTextOn]}>{timeLabel(t)}</Text>
                </Pressable>
              ))}
            </View>
            <Field testID="site-rem-note" label="Reminder Note" placeholder="Reminder note" value={remNote} onChangeText={setRemNote} />
          </View>
        )}
      </KeyboardAwareScrollView>
      <View style={[footerBar, { paddingBottom: footerPadBottom(insets.bottom) }]}>
        <Button testID="site-save" label={busy ? "Saving…" : id ? "Save Changes" : "Save Site"} onPress={onSave} disabled={busy} fullWidth />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  // Same rhythm as Add Trip: Field owns its bottom margin, no extra gap.
  body: { padding: spacing.lg, paddingBottom: spacing.xl },
  remBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, paddingBottom: 0 },
  remHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: spacing.sm },
  remTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  remLabel: { fontSize: 14, fontWeight: "600", color: colors.onSurface, marginBottom: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md },
  chip: { minHeight: 44, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  chipOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurface },
  chipTextOn: { color: colors.onBrand },
  locBtn: {
    marginBottom: spacing.lg,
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
