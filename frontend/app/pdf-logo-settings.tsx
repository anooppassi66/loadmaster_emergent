import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from "react-native";
import Slider from "@react-native-community/slider";
import { WebView } from "react-native-webview";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { DocPreviewFrame, fitHtmlToScreen } from "../src/DocPreviewFrame";
import { apiGetBusinessSettings, apiPatchBusinessSettings } from "../src/api";
import { getMyAdminScope } from "../src/store";
import { buildQuoteHTML } from "../src/pdf";
import {
  LOGO_SIZE_DEFAULT,
  LOGO_SIZE_MAX,
  LOGO_SIZE_MIN,
  normAlign,
  setPdfBrandMode,
  setPdfLogoLayout,
  withPdfBrandPreview,
  type PdfBrandMode,
  type PdfLogoAlign,
} from "../src/pdfBrand";
import { useToast } from "../src/Toast";
import { useSafeAreaInsets } from "../src/safeArea";
import { colors, radius, spacing } from "../src/theme";

const PRESETS = [
  { key: "s", label: "Small", size: 80 },
  { key: "m", label: "Medium", size: LOGO_SIZE_DEFAULT },
  { key: "l", label: "Large", size: 180 },
] as const;
const MODES: { key: PdfBrandMode; label: string }[] = [
  { key: "logo", label: "Logo Only" },
  { key: "name", label: "Name Only" },
  { key: "both", label: "Both" },
];
const ALIGNS: { key: PdfLogoAlign; label: string }[] = [
  { key: "left", label: "Left" },
  { key: "center", label: "Center" },
  { key: "right", label: "Right" },
];
const DEFAULTS = { mode: "both" as PdfBrandMode, size: LOGO_SIZE_DEFAULT, align: "left" as PdfLogoAlign };

/** My Profile → PDF Display Settings → Logo & Header (Zoho-style). Applies to
 *  every invoice-style PDF: Tax Invoice, Bill of Supply, Quotation, Credit Note. */
export default function PdfLogoSettings() {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [biz, setBiz] = useState({ name: "Your Business", address: "", gstin: "", phone: "", email: "", logo: undefined as string | undefined });
  const [mode, setMode] = useState<PdfBrandMode>(DEFAULTS.mode);
  const [size, setSize] = useState(DEFAULTS.size);
  const [align, setAlign] = useState<PdfLogoAlign>(DEFAULTS.align);

  useEffect(() => {
    (async () => {
      try {
        const s = await apiGetBusinessSettings(await getMyAdminScope());
        setBiz({
          name: s.businessName || "Your Business",
          address: s.address || "",
          gstin: s.gstin || "",
          phone: s.phone || "",
          email: s.email || "",
          logo: s.pdfLogo || s.logo || undefined,
        });
        const m = s.pdfBrandMode;
        setMode(m === "logo" || m === "both" ? m : "name");
        if (s.pdfLogoSize) setSize(Math.min(LOGO_SIZE_MAX, Math.max(LOGO_SIZE_MIN, Number(s.pdfLogoSize))));
        setAlign(normAlign(s.pdfLogoAlign));
      } catch {
        /* offline — defaults */
      }
      setLoaded(true);
    })();
  }, []);

  const showLogo = mode !== "name";
  const showName = mode !== "logo";
  const toggleLogo = (v: boolean) => setMode(v ? (showName ? "both" : "logo") : "name");
  const toggleName = (v: boolean) => setMode(v ? (showLogo ? "both" : "name") : "logo");

  const html = useMemo(
    () =>
      withPdfBrandPreview({ mode, size, align }, () =>
        buildQuoteHTML({
          documentType: "invoice",
          quoteNumber: "INV-000001",
          quoteDate: new Date().toISOString().slice(0, 10),
          business: biz,
          billTo: { name: "Sample Customer", address: "Hyderabad, Telangana" },
          items: [{ name: "Sand (1 Load)", hsn: "2505", qty: 1, rate: 10000, cgstPct: 2.5, sgstPct: 2.5 }],
        }),
      ).replace("</head>", "<style>.save-btn{display:none!important}</style></head>"),
    [mode, size, align, biz],
  );

  const reset = () => {
    setMode(DEFAULTS.mode);
    setSize(DEFAULTS.size);
    setAlign(DEFAULTS.align);
  };

  const save = async () => {
    setSaving(true);
    try {
      await apiPatchBusinessSettings({ pdfBrandMode: mode, pdfLogoSize: size, pdfLogoAlign: align } as any, await getMyAdminScope());
      setPdfBrandMode(mode);
      setPdfLogoLayout(size, align);
      toast.success("PDF logo settings saved");
    } catch (e: any) {
      toast.show(e?.message || "Couldn't save. Check internet and try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const preset = PRESETS.find((p) => p.size === size)?.key;
  const noLogo = !biz.logo;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="PDF Logo & Header"
        subtitle="Applies to all bill PDFs"
        right={
          <Pressable onPress={reset} hitSlop={8} style={styles.resetBtn} testID="pls-reset" accessibilityRole="button">
            <Ionicons name="refresh" size={15} color="#fff" />
            <Text style={styles.resetText}>Reset</Text>
          </Pressable>
        }
      />
      {/* Live preview — fixed above the options so every change is visible */}
      <View style={styles.previewCard} testID="pls-preview">
        <Text style={styles.section}>LIVE PREVIEW</Text>
        <View style={styles.previewBox}>
          {!loaded ? null : Platform.OS === "web" ? (
            ((<DocPreviewFrame html={html} docWidth={820} title="Logo Preview" hideZoom />) as any)
          ) : (
            <WebView originWhitelist={["*"]} source={{ html: fitHtmlToScreen(html, winW - spacing.lg * 2 - 2) }} scrollEnabled={false} style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md }}>
        {/* Display */}
        <View style={styles.card}>
          <Text style={styles.section}>DISPLAY</Text>
          <View style={styles.seg}>
            {MODES.map((m) => {
              const on = mode === m.key;
              return (
                <Pressable key={m.key} testID={`pls-mode-${m.key}`} onPress={() => setMode(m.key)} style={[styles.segBtn, on && styles.segOn]}>
                  <Text style={[styles.segText, on && styles.segTextOn]} numberOfLines={1}>{m.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.rowLabel}>Show Business Logo</Text>
            <Switch testID="pls-show-logo" value={showLogo} onValueChange={toggleLogo} disabled={showLogo && !showName} trackColor={{ true: colors.brandPrimary, false: colors.border }} thumbColor="#FFFFFF" />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.rowLabel}>Show Business Name</Text>
            <Switch testID="pls-show-name" value={showName} onValueChange={toggleName} disabled={showName && !showLogo} trackColor={{ true: colors.brandPrimary, false: colors.border }} thumbColor="#FFFFFF" />
          </View>
          {noLogo && showLogo ? (
            <Text style={styles.warn}>No logo uploaded yet — add one in Business Settings. Until then the name is shown.</Text>
          ) : null}
        </View>

        {/* Size */}
        <View style={[styles.card, !showLogo && styles.dim]} pointerEvents={showLogo ? "auto" : "none"}>
          <View style={styles.sizeHead}>
            <Text style={styles.section}>LOGO SIZE</Text>
            <Text style={styles.sizeVal} testID="pls-size-value">{size} px</Text>
          </View>
          <View style={styles.seg}>
            {PRESETS.map((p) => {
              const on = preset === p.key;
              return (
                <Pressable key={p.key} testID={`pls-size-${p.key}`} onPress={() => setSize(p.size)} style={[styles.segBtn, on && styles.segOn]}>
                  <Text style={[styles.segText, on && styles.segTextOn]}>{p.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.sliderRow}>
            <Ionicons name="image-outline" size={14} color={colors.muted} />
            <Slider
              testID="pls-size-slider"
              style={{ flex: 1, height: 44 }}
              minimumValue={LOGO_SIZE_MIN}
              maximumValue={LOGO_SIZE_MAX}
              step={5}
              value={size}
              onValueChange={(v: number) => setSize(Math.round(v))}
              minimumTrackTintColor={colors.brandPrimary}
              maximumTrackTintColor={colors.border}
              thumbTintColor={colors.brandPrimary}
            />
            <Ionicons name="image-outline" size={22} color={colors.muted} />
          </View>
          <Text style={styles.hint}>The logo keeps its shape — it is never stretched.</Text>
        </View>

        {/* Position */}
        <View style={styles.card}>
          <Text style={styles.section}>LOGO POSITION</Text>
          <View style={styles.seg}>
            {ALIGNS.map((a) => {
              const on = align === a.key;
              return (
                <Pressable key={a.key} testID={`pls-align-${a.key}`} onPress={() => setAlign(a.key)} style={[styles.segBtn, on && styles.segOn]}>
                  <Text style={[styles.segText, on && styles.segTextOn]}>{a.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Pressable testID="pls-save" onPress={save} disabled={saving || !loaded} style={({ pressed }) => [styles.saveBtn, (pressed || saving) && { opacity: 0.85 }]}>
          <Text style={styles.saveText}>{saving ? "Saving…" : "Save Settings"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  resetBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.16)" },
  resetText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  previewCard: { backgroundColor: colors.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  previewBox: { height: 200, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, overflow: "hidden", backgroundColor: "#FFFFFF" },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  dim: { opacity: 0.45 },
  section: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.6 },
  seg: { flexDirection: "row", borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  segBtn: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, backgroundColor: colors.surface },
  segOn: { backgroundColor: colors.brandTertiary },
  segText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  segTextOn: { color: colors.brandPrimary, fontWeight: "800" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
  rowLabel: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  warn: { fontSize: 12, color: colors.warningStrong, lineHeight: 16 },
  sizeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sizeVal: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  sliderRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  hint: { fontSize: 12, color: colors.muted },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  saveBtn: { minHeight: 44, borderRadius: radius.md, backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center" },
  saveText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
