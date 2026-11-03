import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { apiGetBusinessSettings, apiPatchBusinessSettings } from "./api";
import { getMyAdminScope } from "./store";
import { setPdfBrandMode, type PdfBrandMode } from "./pdfBrand";
import { useToast } from "./Toast";

const OPTIONS: { key: PdfBrandMode; label: string; hint: string; icon: string }[] = [
  { key: "logo", label: "Logo Only", hint: "Only your business logo on the PDF", icon: "image-outline" },
  { key: "name", label: "Business Name Only", hint: "Only your business name on the PDF", icon: "text-outline" },
  { key: "both", label: "Logo + Business Name", hint: "Both logo and name on the PDF", icon: "albums-outline" },
];

/** My Profile → PDF Display Settings (saved to Business Settings). */
export function PdfDisplaySettings() {
  const toast = useToast();
  const router = useRouter();
  // null until the saved value loads → no option looks selected (and taps
  // are ignored) during that first moment.
  const [mode, setMode] = useState<PdfBrandMode | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          const s = await apiGetBusinessSettings(await getMyAdminScope());
          const m = s?.pdfBrandMode;
          if (alive) setMode(m === "logo" || m === "both" ? m : "name");
        } catch {
          /* offline — fall back to the default */
          if (alive) setMode((cur) => cur ?? "name");
        }
      })();
      return () => {
        alive = false;
      };
    }, []),
  );

  const choose = async (m: PdfBrandMode) => {
    if (mode === null || m === mode) return;
    const prev = mode;
    setMode(m);
    try {
      await apiPatchBusinessSettings({ pdfBrandMode: m } as any, await getMyAdminScope());
      setPdfBrandMode(m);
      toast.success("PDF display setting saved");
    } catch (e: any) {
      setMode(prev);
      toast.show(e?.message || "Couldn't save. Check internet and try again.", "error");
    }
  };

  return (
    <View style={styles.card} testID="pdf-display-settings">
      <Text style={styles.title}>PDF Display Settings</Text>
      <Text style={styles.hint}>Choose what appears at the top of your PDF statements and invoices.</Text>
      {OPTIONS.map((o) => {
        const on = mode === o.key;
        return (
          <Pressable
            key={o.key}
            testID={`pdf-brand-${o.key}`}
            onPress={() => choose(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, selected: on }}
            aria-checked={on}
            style={({ pressed }) => [styles.opt, on && styles.optOn, pressed && { opacity: 0.9 }]}
          >
            <Ionicons name={o.icon as any} size={18} color={on ? colors.brandPrimary : colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.optLabel, on && { color: colors.brandPrimary }]}>{o.label}</Text>
              <Text style={styles.optHint}>{o.hint}</Text>
            </View>
            <Ionicons
              name={on ? "radio-button-on" : "radio-button-off"}
              size={20}
              color={on ? colors.brandPrimary : colors.muted}
            />
          </Pressable>
        );
      })}
      <Pressable
        testID="pdf-logo-settings-link"
        onPress={() => router.push("/pdf-logo-settings" as any)}
        style={({ pressed }) => [styles.opt, pressed && { opacity: 0.9 }]}
        accessibilityRole="button"
      >
        <Ionicons name="resize-outline" size={18} color={colors.brandPrimary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.optLabel, { color: colors.brandPrimary }]}>Logo Size & Position</Text>
          <Text style={styles.optHint}>Resize the logo, align it, with live PDF preview</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  title: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  hint: { fontSize: 12, color: colors.muted, marginBottom: 2, lineHeight: 16 },
  opt: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  optLabel: { fontSize: 13.5, fontWeight: "700", color: colors.onSurface },
  optHint: { fontSize: 11, color: colors.muted, marginTop: 1 },
});
