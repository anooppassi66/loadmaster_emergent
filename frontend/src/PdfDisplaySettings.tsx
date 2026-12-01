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

export const PDF_MODE_OPTIONS: { key: PdfBrandMode; label: string; icon: string }[] = [
  { key: "logo", label: "Logo Only", icon: "image-outline" },
  { key: "name", label: "Business Name Only", icon: "text-outline" },
  { key: "both", label: "Logo + Business Name", icon: "albums-outline" },
];
const OPTIONS = PDF_MODE_OPTIONS;

/** My Profile → PDF Display (saved to Business Settings). Rendered inside
 *  the Profile settings accordion, so it has no card / title of its own. */
export function PdfDisplaySettings({ onModeChange, framed }: { onModeChange?: (m: PdfBrandMode) => void; framed?: boolean }) {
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
          const v: PdfBrandMode = m === "logo" || m === "both" ? m : "name";
          if (alive) {
            setMode(v);
            onModeChange?.(v);
          }
        } catch {
          /* offline — fall back to the default */
          if (alive) setMode((cur) => cur ?? "name");
        }
      })();
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const choose = async (m: PdfBrandMode) => {
    if (mode === null || m === mode) return;
    const prev = mode;
    setMode(m);
    try {
      await apiPatchBusinessSettings({ pdfBrandMode: m } as any, await getMyAdminScope());
      setPdfBrandMode(m);
      onModeChange?.(m);
      toast.success("PDF display setting saved");
    } catch (e: any) {
      setMode(prev);
      toast.show(e?.message || "Couldn't save. Check internet and try again.", "error");
    }
  };

  return (
    <View style={[styles.card, framed && styles.framed]} testID="pdf-display-settings">
      {framed ? <Text style={styles.title}>PDF Display Settings</Text> : null}
      <Text style={styles.hint}>What to show at the top of PDFs</Text>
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
            <Text style={[styles.optLabel, { flex: 1 }, on && { color: colors.brandPrimary }]}>{o.label}</Text>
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
        <Text style={[styles.optLabel, { flex: 1, color: colors.brandPrimary }]}>Logo Size & Position</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  framed: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.md },
  title: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  opt: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  optLabel: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
});
