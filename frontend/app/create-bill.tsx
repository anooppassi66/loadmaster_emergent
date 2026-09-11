import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { WebView } from "react-native-webview";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import {
  Bill2Data,
  BillTemplateId,
  buildBill2HTML,
  emptyBill2,
  saveBill,
} from "../src/bills";
import { sharePdf } from "../src/pdf";

/**
 * Create Bill screen — manual entry + preview + print.
 *
 * A single template chip is active at a time. Preview and Print always
 * render the currently-selected template's HTML, so the WYSIWYG promise
 * ("Bill 2 selected → Preview + Print only Bill 2") holds end-to-end.
 * Only Bill 2 (weighbridge slip) is wired up in this pass; Bill 1 and
 * Bill 3 are surfaced as chips with a "Coming soon" note so the layout is
 * final and the user can hand off references when ready.
 */
export default function CreateBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const [template, setTemplate] = useState<BillTemplateId>("bill2");
  const [bill2, setBill2] = useState<Bill2Data>(() => emptyBill2());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Auto-compute Net = Gross - Tare when both are numeric AND the user
  // hasn't manually typed something into netWeight. We detect "user typed"
  // by comparing to the auto value on the previous render.
  const autoNet = useMemo(() => {
    const g = parseFloat(bill2.grossWeight);
    const t = parseFloat(bill2.tareWeight);
    if (!isNaN(g) && !isNaN(t)) return String(Math.max(0, g - t));
    return "";
  }, [bill2.grossWeight, bill2.tareWeight]);

  const update = (patch: Partial<Bill2Data>) => {
    setBill2((prev) => {
      const next = { ...prev, ...patch };
      // Keep net in sync unless the user is directly editing the net field.
      if (!("netWeight" in patch)) {
        const g = parseFloat(next.grossWeight);
        const t = parseFloat(next.tareWeight);
        if (!isNaN(g) && !isNaN(t)) next.netWeight = String(Math.max(0, g - t));
      }
      return next;
    });
  };

  const previewHtml = useMemo(() => {
    if (template === "bill2") return buildBill2HTML(bill2);
    // Placeholder for other templates until they are built out.
    return `<html><body style="font-family:monospace;padding:24px">
      <h3>${template.toUpperCase()} coming soon</h3>
      <p>Share the reference and I'll build it next.</p>
    </body></html>`;
  }, [template, bill2]);

  const onPreview = () => setPreviewOpen(true);

  const onPrint = async () => {
    try {
      await sharePdf(
        previewHtml,
        `bill-${template}-${bill2.ticketNo || "draft"}.pdf`,
      );
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };

  const onSave = async () => {
    if (template !== "bill2") {
      toast.show("Only Bill 2 is available right now");
      return;
    }
    if (!bill2.ticketNo.trim() && !bill2.customer.trim() && !bill2.vehicleNo.trim()) {
      toast.show("Enter at least Ticket No / Customer / Vehicle No");
      return;
    }
    setSaving(true);
    try {
      await saveBill({ template: "bill2", bill2 });
      toast.show("Bill saved");
      router.back();
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Create Bill"
        subtitle="Manual entry · Preview · Print"
        onBack={() => router.back()}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + 140,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Template selector */}
          <Text style={styles.sectionLbl}>Select template</Text>
          <View style={styles.chipsRow}>
            <TemplateChip
              id="bill1"
              label="Bill 1"
              active={template === "bill1"}
              disabled
              onPress={() => toast.show("Bill 1 template coming next")}
            />
            <TemplateChip
              id="bill2"
              label="Bill 2"
              active={template === "bill2"}
              onPress={() => setTemplate("bill2")}
              testID="chip-bill2"
            />
            <TemplateChip
              id="bill3"
              label="Bill 3"
              active={template === "bill3"}
              disabled
              onPress={() => toast.show("Bill 3 template coming next")}
            />
          </View>
          {template !== "bill2" ? (
            <View style={styles.hintBox}>
              <Ionicons name="information-circle" size={14} color={colors.muted} />
              <Text style={styles.hintTxt}>
                Only Bill 2 is available right now. Share the reference for
                Bill 1 / Bill 3 when ready.
              </Text>
            </View>
          ) : null}

          {template === "bill2" ? (
            <Bill2Form data={bill2} update={update} autoNet={autoNet} />
          ) : null}
        </ScrollView>

        {/* Bottom action bar */}
        <View
          style={[
            styles.footerBar,
            { paddingBottom: Math.max(insets.bottom, 12) },
          ]}
        >
          <Pressable
            testID="bill-preview-btn"
            onPress={onPreview}
            style={({ pressed }) => [
              styles.btn,
              styles.btnGhost,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="eye-outline" size={16} color={colors.brandPrimary} />
            <Text style={[styles.btnTxt, { color: colors.brandPrimary }]}>
              Preview
            </Text>
          </Pressable>
          <Pressable
            testID="bill-print-btn"
            onPress={onPrint}
            style={({ pressed }) => [
              styles.btn,
              styles.btnGhost,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="print-outline" size={16} color={colors.brandPrimary} />
            <Text style={[styles.btnTxt, { color: colors.brandPrimary }]}>
              Print
            </Text>
          </Pressable>
          <Pressable
            testID="bill-save-btn"
            disabled={saving}
            onPress={onSave}
            style={({ pressed }) => [
              styles.btn,
              styles.btnPrimary,
              (pressed || saving) && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="save-outline" size={16} color="#FFFFFF" />
            <Text style={styles.btnTxt}>{saving ? "Saving…" : "Save"}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <PreviewModal
        visible={previewOpen}
        html={previewHtml}
        onClose={() => setPreviewOpen(false)}
        onPrint={onPrint}
      />
    </View>
  );
}

// ---------------- Template chip ----------------

function TemplateChip({
  label,
  active,
  disabled,
  onPress,
  testID,
}: {
  id: string;
  label: string;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active && styles.chipActive,
        disabled && !active && styles.chipDisabled,
        pressed && { opacity: 0.85 },
      ]}
    >
      <Text
        style={[
          styles.chipTxt,
          active && styles.chipTxtActive,
          disabled && !active && styles.chipTxtDisabled,
        ]}
      >
        {label}
      </Text>
      {disabled && !active ? (
        <Text style={styles.chipMeta}>Soon</Text>
      ) : null}
    </Pressable>
  );
}

// ---------------- Bill 2 form ----------------

function Bill2Form({
  data,
  update,
  autoNet,
}: {
  data: Bill2Data;
  update: (p: Partial<Bill2Data>) => void;
  autoNet: string;
}) {
  return (
    <View style={{ marginTop: spacing.md }}>
      <SectionCard title="Header">
        <Field
          label="Top line (centered)"
          value={data.header}
          onChange={(v) => update({ header: v })}
          placeholder="HYDERABAD"
          testID="bill2-header"
        />
      </SectionCard>

      <SectionCard title="Ticket · Vehicle">
        <TwoCol>
          <Field
            label="Ticket No."
            value={data.ticketNo}
            onChange={(v) => update({ ticketNo: v })}
            placeholder="31"
            testID="bill2-ticket"
          />
          <Field
            label="Vehicle No."
            value={data.vehicleNo}
            onChange={(v) => update({ vehicleNo: v })}
            placeholder="TG08V8828"
            autoCapitalize="characters"
            testID="bill2-vehicle"
          />
        </TwoCol>
        <TwoCol>
          <Field
            label="Customer"
            value={data.customer}
            onChange={(v) => update({ customer: v })}
            placeholder="SANDEEP"
            autoCapitalize="characters"
            testID="bill2-customer"
          />
          <Field
            label="Material (METREAL)"
            value={data.material}
            onChange={(v) => update({ material: v })}
            placeholder="SAND"
            autoCapitalize="characters"
            testID="bill2-material"
          />
        </TwoCol>
      </SectionCard>

      <SectionCard title="Gross weight">
        <Field
          label="Gross Weight (Kgs)"
          value={data.grossWeight}
          onChange={(v) => update({ grossWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          placeholder="48900"
          testID="bill2-gross-w"
        />
        <TwoCol>
          <Field
            label="Gross Date"
            value={data.grossDate}
            onChange={(v) => update({ grossDate: v })}
            placeholder="DD/MM/YYYY"
            testID="bill2-gross-d"
          />
          <Field
            label="Gross Time"
            value={data.grossTime}
            onChange={(v) => update({ grossTime: v })}
            placeholder="HH:mm"
            testID="bill2-gross-t"
          />
        </TwoCol>
      </SectionCard>

      <SectionCard title="Tare weight">
        <Field
          label="Tare Weight (Kgs)"
          value={data.tareWeight}
          onChange={(v) => update({ tareWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          placeholder="13570"
          testID="bill2-tare-w"
        />
        <TwoCol>
          <Field
            label="Tare Date"
            value={data.tareDate}
            onChange={(v) => update({ tareDate: v })}
            placeholder="DD/MM/YYYY"
            testID="bill2-tare-d"
          />
          <Field
            label="Tare Time"
            value={data.tareTime}
            onChange={(v) => update({ tareTime: v })}
            placeholder="HH:mm"
            testID="bill2-tare-t"
          />
        </TwoCol>
      </SectionCard>

      <SectionCard title="Net & Charges">
        <Field
          label={`Net Weight (Kgs)${autoNet ? "  · auto = " + autoNet : ""}`}
          value={data.netWeight}
          onChange={(v) => update({ netWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          placeholder="35330"
          testID="bill2-net-w"
        />
        <Field
          label="Charges (Rs.)"
          value={data.charges}
          onChange={(v) => update({ charges: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          placeholder="0"
          testID="bill2-charges"
        />
      </SectionCard>

      <SectionCard title="Footer">
        <Field
          label="Signature label"
          value={data.signatureLabel}
          onChange={(v) => update({ signatureLabel: v })}
          placeholder="Signature"
          testID="bill2-sig"
        />
        <Field
          label="Footer note"
          value={data.footerNote}
          onChange={(v) => update({ footerNote: v })}
          placeholder="Weighted on XYZ electronic weighbridge"
          multiline
          testID="bill2-footer"
        />
      </SectionCard>
    </View>
  );
}

// ---------------- Preview modal ----------------

function PreviewModal({
  visible,
  html,
  onClose,
  onPrint,
}: {
  visible: boolean;
  html: string;
  onClose: () => void;
  onPrint: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
        <View style={styles.previewHead}>
          <Pressable
            testID="bill-preview-close"
            onPress={onClose}
            style={styles.previewClose}
          >
            <Ionicons name="close" size={22} color={colors.onSurface} />
          </Pressable>
          <Text style={styles.previewTitle}>Bill Preview</Text>
          <Pressable
            testID="bill-preview-print"
            onPress={onPrint}
            style={styles.previewPrint}
          >
            <Ionicons name="print" size={18} color="#FFFFFF" />
            <Text style={styles.previewPrintTxt}>Print</Text>
          </Pressable>
        </View>
        {Platform.OS === "web" ? (
          // React Native Web: iframe render mirrors the HTML exactly.
          // We downscale the 720px design so the whole slip fits the phone
          // width — the underlying HTML is untouched so the print PDF stays
          // at full weighbridge-slip size.
          (<PreviewWebFrame html={html} />) as any
        ) : (
          <WebView
            originWhitelist={["*"]}
            source={{ html }}
            style={{ flex: 1, backgroundColor: "#FFFFFF" }}
          />
        )}
      </View>
    </Modal>
  );
}

// ---------------- Reusable form pieces ----------------

// Fit-to-screen iframe wrapper — web preview only. Measures the container
// width via ResizeObserver, then applies a CSS scale so the 720px design
// preview always fills the phone width without character-level wrapping.
function PreviewWebFrame({ html }: { html: string }) {
  const [scale, setScale] = useState(1);
  const containerRef = (node: any) => {
    if (!node) return;
    const applyScale = () => {
      const w = node.clientWidth || 390;
      setScale(Math.min(1, w / 720));
    };
    applyScale();
    const RO: any = (globalThis as any).ResizeObserver;
    if (RO) {
      const ro = new RO(applyScale);
      ro.observe(node);
    }
  };
  return (
    // @ts-ignore -- web div
    <div
      ref={containerRef}
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        overflow: "auto",
        background: "#ffffff",
      }}
    >
      {/* @ts-ignore -- native <iframe> on web */}
      <iframe
        srcDoc={html}
        title="Bill Preview"
        style={{
          border: "none",
          width: 720,
          height: 900,
          background: "#ffffff",
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
}
function SectionCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function TwoCol({ children }: { children: React.ReactNode }) {
  return <View style={styles.twoCol}>{children}</View>;
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  autoCapitalize,
  multiline,
  testID,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "decimal-pad" | "number-pad" | "email-address";
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  multiline?: boolean;
  testID?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLbl}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        multiline={multiline}
        style={[
          styles.input,
          multiline && { minHeight: 60, textAlignVertical: "top" },
        ]}
      />
    </View>
  );
}

// ---------------- Styles ----------------

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  sectionLbl: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  chipsRow: {
    flexDirection: "row",
    gap: 8,
  },
  chip: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  chipActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  chipDisabled: {
    backgroundColor: colors.surfaceSecondary,
    borderStyle: "dashed",
  },
  chipTxt: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.4,
  },
  chipTxtActive: {
    color: colors.brandPrimary,
  },
  chipTxtDisabled: {
    color: colors.muted,
  },
  chipMeta: {
    fontSize: 9,
    fontWeight: "700",
    color: colors.muted,
    marginTop: 2,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  hintBox: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  hintTxt: {
    flex: 1,
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
  },
  section: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  twoCol: {
    flexDirection: "row",
    gap: 10,
  },
  field: {
    flex: 1,
    marginBottom: 8,
  },
  fieldLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: "600",
    color: colors.onSurface,
    backgroundColor: colors.background,
  },
  footerBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  btn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  btnGhost: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  btnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  btnTxt: {
    fontSize: 13,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 0.3,
  },
  previewHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  previewClose: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.4,
  },
  previewPrint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimary,
  },
  previewPrintTxt: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
});
