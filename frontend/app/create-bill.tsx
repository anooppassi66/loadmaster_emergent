import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { WebView } from "react-native-webview";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, digitalFont, radius, spacing } from "../src/theme";
import { Field } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { listMaterials, listVehicles } from "../src/store";
import type { Material, Vehicle } from "../src/types";
import {
  Bill1Data,
  Bill2Data,
  Bill3Data,
  BillTemplateId,
  buildBill1HTML,
  buildBill2HTML,
  buildBill3HTML,
  emptyBill1,
  emptyBill2,
  emptyBill3,
  getBill,
  saveBill,
  shareBillToWhatsApp,
} from "../src/bills";
import { docFileName, printPdf } from "../src/pdf";

/**
 * Create Bill screen — manual entry + preview + print.
 *
 * Visual language matches the "Add Trip" screen so the two flows feel like
 * siblings: coloured section-pill badges, cards, big rounded inputs, and a
 * single full-width primary CTA in the footer. Preview and Print live as
 * ghost buttons above the Save action so the primary action stays clear.
 */
export default function CreateBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  // Business name for automatic PDF file naming (client request, Oct 2026).
  const bizName = (me?.businessName || me?.name || "").trim() || undefined;
  const { id: editId } = useLocalSearchParams<{ id?: string }>();

  const [template, setTemplate] = useState<BillTemplateId>("bill2");
  const [bill1, setBill1] = useState<Bill1Data>(() => emptyBill1());
  const [bill2, setBill2] = useState<Bill2Data>(() => emptyBill2());
  const [bill3, setBill3] = useState<Bill3Data>(() => emptyBill3());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  // Set when opening an existing bill via `/create-bill?id=xxx`. Save
  // then updates in place instead of creating a new record.
  const [existingId, setExistingId] = useState<string | undefined>(undefined);
  // Look-ups from the local store — used to power the Vehicle / Material
  // pickers so the operator can tap-select instead of retyping every plate.
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [showVeh, setShowVeh] = useState(false);
  const [showMat, setShowMat] = useState(false);
  // Per-field validation errors. A key exists here only while the input
  // fails validation — clearing the input value or typing a valid value
  // removes the entry so the red state disappears immediately.
  type Bill2ErrorKey =
    | "ticketNo"
    | "vehicleNo"
    | "customer"
    | "material"
    | "grossWeight"
    | "tareWeight";
  const [errors, setErrors] = useState<Partial<Record<Bill2ErrorKey, string>>>(
    {},
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [v, m] = await Promise.all([listVehicles(), listMaterials()]);
      if (cancelled) return;
      setVehicles(v);
      setMaterials(m);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate the form when opening an existing bill for reprint/edit.
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    (async () => {
      const b = await getBill(String(editId));
      if (cancelled || !b) return;
      setExistingId(b.id);
      setTemplate(b.template);
      if (b.template === "bill1" && b.bill1) setBill1(b.bill1);
      if (b.template === "bill2" && b.bill2) setBill2(b.bill2);
      if (b.template === "bill3" && b.bill3) setBill3(b.bill3);
    })();
    return () => {
      cancelled = true;
    };
  }, [editId]);

  // Net Weight is always auto-computed = Gross − Tare. Not editable.
  const autoNet = useMemo(() => {
    const g = parseFloat(bill2.grossWeight);
    const t = parseFloat(bill2.tareWeight);
    if (!isNaN(g) && !isNaN(t)) return String(Math.max(0, g - t));
    return "";
  }, [bill2.grossWeight, bill2.tareWeight]);

  const update = (patch: Partial<Bill2Data>) => {
    setBill2((prev) => {
      const next = { ...prev, ...patch };
      // Keep Net in sync with Gross/Tare on every edit — read-only field.
      const g = parseFloat(next.grossWeight);
      const t = parseFloat(next.tareWeight);
      if (!isNaN(g) && !isNaN(t)) {
        next.netWeight = String(Math.max(0, g - t));
      } else {
        next.netWeight = "";
      }
      return next;
    });
    // Optimistically clear the red-error state on any field the user
    // is currently editing so it disappears the moment they type.
    setErrors((prevErrs) => {
      let clone: typeof prevErrs = prevErrs;
      for (const k of Object.keys(patch) as (keyof Bill2Data)[]) {
        if ((k as string) in prevErrs) {
          clone = { ...clone };
          delete (clone as any)[k as string];
        }
      }
      return clone;
    });
  };

  const validate = (): boolean => {
    if (template === "bill1") {
      const req: (keyof Bill1Data)[] = [
        "rstNo",
        "vehicleNo",
        "partyName",
        "material",
        "grossWeight",
        "tareWeight",
      ];
      const next: Partial<Record<string, string>> = {};
      for (const k of req) {
        const v = (bill1[k] || "").toString().trim();
        if (!v) next[k as string] = "This field is required.";
      }
      setErrors(next as any);
      return Object.keys(next).length === 0;
    }
    if (template === "bill3") {
      const req: (keyof Bill3Data)[] = [
        "dcNo",
        "vehicleNo",
        "client",
        "material",
        "gwMT",
        "twMT",
      ];
      const next: Partial<Record<string, string>> = {};
      for (const k of req) {
        const v = (bill3[k] || "").toString().trim();
        if (!v) next[k as string] = "This field is required.";
      }
      setErrors(next as any);
      return Object.keys(next).length === 0;
    }
    const req: Bill2ErrorKey[] = [
      "ticketNo",
      "vehicleNo",
      "customer",
      "material",
      "grossWeight",
      "tareWeight",
    ];
    const next: Partial<Record<Bill2ErrorKey, string>> = {};
    for (const k of req) {
      const v = (bill2[k] || "").toString().trim();
      if (!v) next[k] = "This field is required.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  // Keep bill3 N.W in sync with G.W − T.W, three decimals.
  useEffect(() => {
    const g = parseFloat(bill3.gwMT);
    const t = parseFloat(bill3.twMT);
    if (!isNaN(g) && !isNaN(t)) {
      const nw = Math.max(0, g - t).toFixed(3);
      if (nw !== bill3.nwMT) setBill3((prev) => ({ ...prev, nwMT: nw }));
    } else if (bill3.nwMT) {
      setBill3((prev) => ({ ...prev, nwMT: "" }));
    }
  }, [bill3.gwMT, bill3.twMT, bill3.nwMT]);

  // Keep bill1 Net in sync with Gross − Tare, integer kg (no decimals).
  useEffect(() => {
    const g = parseFloat(bill1.grossWeight);
    const t = parseFloat(bill1.tareWeight);
    if (!isNaN(g) && !isNaN(t)) {
      const nw = String(Math.max(0, Math.round(g - t)));
      if (nw !== bill1.netWeight) setBill1((prev) => ({ ...prev, netWeight: nw }));
    } else if (bill1.netWeight) {
      setBill1((prev) => ({ ...prev, netWeight: "" }));
    }
  }, [bill1.grossWeight, bill1.tareWeight, bill1.netWeight]);

  const previewHtml = useMemo(() => {
    if (template === "bill1") return buildBill1HTML(bill1);
    if (template === "bill2") return buildBill2HTML(bill2);
    if (template === "bill3") return buildBill3HTML(bill3);
    return "";
  }, [template, bill1, bill2, bill3]);

  const onPreview = () => setPreviewOpen(true);

  const onPrint = async () => {
    try {
      const rst =
        template === "bill1"
          ? bill1.rstNo || "draft"
          : template === "bill3"
            ? bill3.dcNo || "draft"
            : bill2.ticketNo || "draft";
      const party =
        template === "bill1"
          ? bill1.partyName
          : template === "bill3"
            ? bill3.client
            : bill2.customer;
      await printPdf(
        previewHtml,
        docFileName(bizName, party, "Bill", rst),
      );
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };

  const onSave = async () => {
    if (!validate()) {
      toast.show("Please fill the required fields", "error");
      return;
    }
    setSaving(true);
    try {
      if (template === "bill1") {
        await saveBill({ id: existingId, template: "bill1", bill1 });
      } else if (template === "bill3") {
        await saveBill({ id: existingId, template: "bill3", bill3 });
      } else {
        await saveBill({ id: existingId, template: "bill2", bill2 });
      }
      toast.show(existingId ? "Bill updated" : "Bill saved");
      router.replace("/bills");
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setSaving(false);
    }
  };

  const onWhatsApp = async () => {
    try {
      const saved =
        template === "bill1"
          ? await saveBill({ id: existingId, template: "bill1", bill1 })
          : template === "bill3"
            ? await saveBill({ id: existingId, template: "bill3", bill3 })
            : await saveBill({ id: existingId, template: "bill2", bill2 });
      setExistingId(saved.id);
      await shareBillToWhatsApp(saved);
    } catch (e: any) {
      toast.show(e?.message || "Share failed", "error");
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={existingId ? "Edit Bill" : "Create Bill"}
        subtitle="Manual entry  Preview  Print"
        right={
          <Pressable
            testID="cb-open-bills"
            onPress={() => router.push("/bills")}
            style={({ pressed }) => [
              styles.headerIcon,
              pressed && { opacity: 0.85 },
            ]}
            accessibilityLabel="My Bills"
          >
            <Ionicons name="albums-outline" size={18} color="#FFFFFF" />
            <Text style={styles.headerIconLbl}>My Bills</Text>
          </Pressable>
        }
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + 120,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Template selector card */}
          <View style={styles.groupCard}>
            <View
              style={[
                styles.groupBadge,
                { backgroundColor: colors.brandPrimary },
              ]}
            >
              <Text style={styles.groupBadgeText}>SELECT TEMPLATE</Text>
            </View>
            <View style={styles.chipsRow}>
              <TemplateChip
                label="Bill 1"
                active={template === "bill1"}
                onPress={() => setTemplate("bill1")}
                testID="chip-bill1"
              />
              <TemplateChip
                label="Bill 2"
                active={template === "bill2"}
                onPress={() => setTemplate("bill2")}
                testID="chip-bill2"
              />
              <TemplateChip
                label="Bill 3"
                active={template === "bill3"}
                onPress={() => setTemplate("bill3")}
                testID="chip-bill3"
              />
            </View>
          </View>

          {template === "bill1" ? (
            <Bill1Form
              data={bill1}
              update={(p) => {
                setBill1((prev) => ({ ...prev, ...p }));
                setErrors((prevErrs) => {
                  let clone: typeof prevErrs = prevErrs;
                  for (const k of Object.keys(p)) {
                    if (k in prevErrs) {
                      clone = { ...clone };
                      delete (clone as any)[k];
                    }
                  }
                  return clone;
                });
              }}
              onPickVehicle={() => setShowVeh(true)}
              onPickMaterial={() => setShowMat(true)}
              errors={errors}
            />
          ) : null}

          {template === "bill2" ? (
            <Bill2Form
              data={bill2}
              update={update}
              autoNet={autoNet}
              onPickVehicle={() => setShowVeh(true)}
              onPickMaterial={() => setShowMat(true)}
              errors={errors}
            />
          ) : null}

          {template === "bill3" ? (
            <Bill3Form
              data={bill3}
              update={(p) => {
                setBill3((prev) => ({ ...prev, ...p }));
                setErrors((prevErrs) => {
                  let clone: typeof prevErrs = prevErrs;
                  for (const k of Object.keys(p)) {
                    if (k in prevErrs) {
                      clone = { ...clone };
                      delete (clone as any)[k];
                    }
                  }
                  return clone;
                });
              }}
              onPickVehicle={() => setShowVeh(true)}
              onPickMaterial={() => setShowMat(true)}
              errors={errors}
            />
          ) : null}

          {/* Secondary actions — kept in the scroll area so the footer stays
              dedicated to the primary Save action, matching Add Trip. */}
          {template === "bill1" || template === "bill2" || template === "bill3" ? (
            <View style={styles.secondaryRow}>
              <Pressable
                testID="bill-preview-btn"
                onPress={onPreview}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="eye-outline"
                  size={18}
                  color={colors.brandPrimary}
                />
                <Text style={styles.ghostBtnText}>Preview</Text>
              </Pressable>
              <Pressable
                testID="bill-print-btn"
                onPress={onPrint}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="print-outline"
                  size={18}
                  color={colors.brandPrimary}
                />
                <Text style={styles.ghostBtnText}>Print</Text>
              </Pressable>
              <Pressable
                testID="bill-whatsapp-btn"
                onPress={onWhatsApp}
                style={({ pressed }) => [
                  styles.waBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                <Text style={styles.waBtnText}>WhatsApp</Text>
              </Pressable>
            </View>
          ) : null}
        </KeyboardAwareScrollView>

        {/* Footer — dark full-width Save Bill button (mirrors Save Trip). */}
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 12) + 6 },
          ]}
        >
          <Pressable
            testID="bill-save-btn"
            disabled={saving}
            onPress={onSave}
            style={({ pressed }) => [
              styles.saveBtn,
              pressed && { opacity: 0.88 },
            ]}
          >
            <Text style={styles.saveBtnText}>
              {"Save Bill"}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <PreviewModal
        visible={previewOpen}
        html={previewHtml}
        contentWidth={template === "bill1" ? 1000 : 720}
        onClose={() => setPreviewOpen(false)}
        onPrint={onPrint}
      />

      <PickerModal
        testID="bill2-veh-picker"
        visible={showVeh}
        onClose={() => setShowVeh(false)}
        title="Select Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        emptyText="No vehicles saved yet. Add one from the Manage tab."
        onSelect={(id) => {
          const v = vehicles.find((x) => x.id === id);
          if (!v) return;
          if (template === "bill1") {
            setBill1((prev) => ({ ...prev, vehicleNo: v.number }));
          } else if (template === "bill3") {
            setBill3((prev) => ({ ...prev, vehicleNo: v.number }));
          } else {
            setBill2((prev) => ({ ...prev, vehicleNo: v.number }));
          }
        }}
      />
      <PickerModal
        testID="bill2-mat-picker"
        visible={showMat}
        onClose={() => setShowMat(false)}
        title="Select Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        emptyText="No materials saved yet. Add one from the Manage tab."
        onSelect={(id) => {
          const m = materials.find((x) => x.id === id);
          if (!m) return;
          if (template === "bill1") {
            setBill1((prev) => ({ ...prev, material: m.name }));
          } else if (template === "bill3") {
            setBill3((prev) => ({ ...prev, material: m.name }));
          } else {
            setBill2((prev) => ({ ...prev, material: m.name }));
          }
        }}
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
      {disabled && !active ? <Text style={styles.chipMeta}>Soon</Text> : null}
    </Pressable>
  );
}

// ---------------- Bill 2 form ----------------

function Bill2Form({
  data,
  update,
  autoNet,
  onPickVehicle,
  onPickMaterial,
  errors,
}: {
  data: Bill2Data;
  update: (p: Partial<Bill2Data>) => void;
  autoNet: string;
  onPickVehicle: () => void;
  onPickMaterial: () => void;
  errors: Partial<Record<string, string>>;
}) {
  return (
    <>
      <GroupCard title="HEADER" tone={colors.info}>
        <Field
          testID="bill2-header"
          label="Header text (small, top-right)"
          placeholder="invoice"
          value={data.header}
          onChangeText={(v) => update({ header: v })}
        />
      </GroupCard>

      <GroupCard title="TICKET  VEHICLE" tone={colors.brandPrimary}>
        <Row>
          <Col>
            <Field
              testID="bill2-ticket"
              label="RST No."
              placeholder="25"
              value={data.ticketNo}
              onChangeText={(v) => update({ ticketNo: v })}
              keyboardType="number-pad"
              mono
              style={{ fontFamily: digitalFont }}
              error={errors.ticketNo}
            />
          </Col>
          <Col>
            <Field
              testID="bill2-vehicle"
              label="Vehicle No."
              placeholder="TS0BT3619"
              value={data.vehicleNo}
              onChangeText={(v) => update({ vehicleNo: v })}
              autoCapitalize="characters"
              mono
              error={errors.vehicleNo}
              right={
                <Pressable
                  testID="bill2-vehicle-pick"
                  onPress={onPickVehicle}
                  hitSlop={8}
                  style={styles.selectTrigger}
                  accessibilityLabel="Select saved vehicle"
                >
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={colors.brandPrimary}
                  />
                </Pressable>
              }
            />
          </Col>
        </Row>
        <Row>
          <Col>
            <Field
              testID="bill2-customer"
              label="Customer"
              placeholder="SANDEEP"
              value={data.customer}
              onChangeText={(v) => update({ customer: v })}
              autoCapitalize="characters"
              error={errors.customer}
            />
          </Col>
          <Col>
            <Field
              testID="bill2-material"
              label="Material"
              placeholder="20MM"
              value={data.material}
              onChangeText={(v) => update({ material: v })}
              autoCapitalize="characters"
              error={errors.material}
              right={
                <Pressable
                  testID="bill2-material-pick"
                  onPress={onPickMaterial}
                  hitSlop={8}
                  style={styles.selectTrigger}
                  accessibilityLabel="Select saved material"
                >
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={colors.brandPrimary}
                  />
                </Pressable>
              }
            />
          </Col>
        </Row>
        <Row>
          <Col>
            <Field
              testID="bill2-dc"
              label="DC No."
              placeholder="—"
              value={data.dcNo}
              onChangeText={(v) => update({ dcNo: v })}
              autoCapitalize="characters"
              mono
              style={{ fontFamily: digitalFont }}
            />
          </Col>
          <Col>
            <Field
              testID="bill2-source"
              label="Source"
              placeholder="—"
              value={data.source}
              onChangeText={(v) => update({ source: v })}
              autoCapitalize="characters"
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="GROSS WEIGHT" tone={colors.warning}>
        <Field
          testID="bill2-gross-w"
          label="Gross Weight (Kg)"
          placeholder="20050"
          value={data.grossWeight}
          onChangeText={(v) => update({ grossWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          mono
          error={errors.grossWeight}
        />
        <Row>
          <Col>
            <PickerField
              testID="bill2-gross-d"
              mode="date"
              label="Date"
              value={data.grossDate}
              onChange={(v) => update({ grossDate: v })}
              digital
            />
          </Col>
          <Col>
            <PickerField
              testID="bill2-gross-t"
              mode="time"
              label="Time"
              value={data.grossTime}
              onChange={(v) => update({ grossTime: v })}
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="TARE WEIGHT" tone="#F97316">
        <Field
          testID="bill2-tare-w"
          label="Tare Weight (Kg)"
          placeholder="5290"
          value={data.tareWeight}
          onChangeText={(v) => update({ tareWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          mono
          error={errors.tareWeight}
        />
        <Row>
          <Col>
            <PickerField
              testID="bill2-tare-d"
              mode="date"
              label="Date"
              value={data.tareDate}
              onChange={(v) => update({ tareDate: v })}
              digital
            />
          </Col>
          <Col>
            <PickerField
              testID="bill2-tare-t"
              mode="time"
              label="Time"
              value={data.tareTime}
              onChange={(v) => update({ tareTime: v })}
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="NET  CHARGES" tone={colors.success}>
        {/* Net Weight is auto-computed and read-only — shown as a locked
            row so users see the value but can't type over it. */}
        <Text style={styles.readOnlyLbl}>Net Weight (Kgs)  Auto</Text>
        <View style={styles.readOnlyRow} testID="bill2-net-w-readonly">
          <Text style={styles.readOnlyVal}>{autoNet || "0"}</Text>
          <Ionicons name="lock-closed" size={14} color={colors.muted} />
        </View>
        <Text style={styles.readOnlyHint}>
          Calculated automatically from Gross − Tare.
        </Text>
        <Field
          testID="bill2-charges"
          label="Charges (Rs.)"
          placeholder="0"
          value={data.charges}
          onChangeText={(v) => update({ charges: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          mono
        />
        <View
          style={[
            styles.totalPill,
            { backgroundColor: colors.successBg, borderColor: "#86EFAC" },
          ]}
        >
          <Text style={[styles.totalPillLabel, { color: colors.success }]}>
            Net Total
          </Text>
          <Text style={[styles.totalPillValue, { color: colors.success }]}>
            {autoNet || "0"} Kgs
          </Text>
        </View>
      </GroupCard>

      <GroupCard title="SIGNATURE" tone={colors.muted}>
        <Field
          testID="bill2-sig"
          label="Signature label"
          placeholder="Operator's Signature"
          value={data.signatureLabel}
          onChangeText={(v) => update({ signatureLabel: v })}
        />
      </GroupCard>
    </>
  );
}

// ---------------- Bill 1 form ----------------

function Bill1Form({
  data,
  update,
  onPickVehicle,
  onPickMaterial,
  errors,
}: {
  data: Bill1Data;
  update: (p: Partial<Bill1Data>) => void;
  onPickVehicle: () => void;
  onPickMaterial: () => void;
  errors: Partial<Record<string, string>>;
}) {
  return (
    <>
      <GroupCard title="RST  VEHICLE" tone={colors.brandPrimary}>
        <Row>
          <Col>
            <Field
              testID="bill1-rst"
              label="RST No."
              placeholder="1436"
              value={data.rstNo}
              onChangeText={(v) => update({ rstNo: v })}
              keyboardType="number-pad"
              mono
              style={{ fontFamily: digitalFont }}
              error={errors.rstNo}
            />
          </Col>
          <Col>
            <Field
              testID="bill1-vehicle"
              label="Vehicle No."
              placeholder="TS0BUJ7417"
              value={data.vehicleNo}
              onChangeText={(v) => update({ vehicleNo: v })}
              autoCapitalize="characters"
              mono
              error={errors.vehicleNo}
              right={
                <Pressable
                  testID="bill1-vehicle-pick"
                  onPress={onPickVehicle}
                  hitSlop={8}
                  style={styles.selectTrigger}
                  accessibilityLabel="Select saved vehicle"
                >
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={colors.brandPrimary}
                  />
                </Pressable>
              }
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="CUSTOMER  MATERIAL" tone={colors.info}>
        <Field
          testID="bill1-party"
          label="Customer"
          placeholder="Customer Name"
          value={data.partyName}
          onChangeText={(v) => update({ partyName: v })}
          autoCapitalize="words"
          error={errors.partyName}
        />
        <Field
          testID="bill1-material"
          label="Material"
          placeholder="SAND"
          value={data.material}
          onChangeText={(v) => update({ material: v })}
          autoCapitalize="characters"
          error={errors.material}
          right={
            <Pressable
              testID="bill1-material-pick"
              onPress={onPickMaterial}
              hitSlop={8}
              style={styles.selectTrigger}
              accessibilityLabel="Select saved material"
            >
              <Ionicons
                name="chevron-down"
                size={16}
                color={colors.brandPrimary}
              />
            </Pressable>
          }
        />
      </GroupCard>

      <GroupCard title="GROSS WEIGHT" tone={colors.warning}>
        <Field
          testID="bill1-gross-w"
          label="Gross Weight (kg)"
          placeholder="43530"
          value={data.grossWeight}
          onChangeText={(v) => update({ grossWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          mono
          error={errors.grossWeight}
        />
        <Row>
          <Col>
            <PickerField
              testID="bill1-gross-d"
              mode="date"
              label="Gross Date"
              value={data.grossDate}
              onChange={(v) => update({ grossDate: v })}
              digital
            />
          </Col>
          <Col>
            <PickerField
              testID="bill1-gross-t"
              mode="time"
              label="Gross Time"
              value={data.grossTime}
              onChange={(v) => update({ grossTime: v })}
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="TARE WEIGHT" tone="#F97316">
        <Field
          testID="bill1-tare-w"
          label="Tare Weight (kg)"
          placeholder="11290"
          value={data.tareWeight}
          onChangeText={(v) => update({ tareWeight: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          mono
          error={errors.tareWeight}
        />
        <Row>
          <Col>
            <PickerField
              testID="bill1-tare-d"
              mode="date"
              label="Tare Date"
              value={data.tareDate}
              onChange={(v) => update({ tareDate: v })}
              digital
            />
          </Col>
          <Col>
            <PickerField
              testID="bill1-tare-t"
              mode="time"
              label="Tare Time"
              value={data.tareTime}
              onChange={(v) => update({ tareTime: v })}
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="NET  CHARGES" tone={colors.success}>
        <Text style={styles.readOnlyLbl}>Net Weight (kg)  Auto</Text>
        <View style={styles.readOnlyRow} testID="bill1-net-readonly">
          <Text style={styles.readOnlyVal}>{data.netWeight || "0"}</Text>
          <Ionicons name="lock-closed" size={14} color={colors.muted} />
        </View>
        <Text style={styles.readOnlyHint}>
          Calculated automatically from Gross − Tare.
        </Text>
        <Field
          testID="bill1-charges"
          label="Charges (Rs)"
          placeholder="0"
          value={data.charges}
          onChangeText={(v) => update({ charges: v.replace(/[^0-9.]/g, "") })}
          keyboardType="decimal-pad"
          mono
        />
      </GroupCard>

      <GroupCard title="FOOTER (optional)" tone={colors.info}>
        <Field
          testID="bill1-footer1"
          label="Footer Line 1"
          placeholder="Operator's Signature"
          value={data.footerLine1 || ""}
          onChangeText={(v) => update({ footerLine1: v })}
          autoCapitalize="words"
        />
      </GroupCard>
    </>
  );
}

// ---------------- Bill 3 form ----------------

function Bill3Form({
  data,
  update,
  onPickVehicle,
  onPickMaterial,
  errors,
}: {
  data: Bill3Data;
  update: (p: Partial<Bill3Data>) => void;
  onPickVehicle: () => void;
  onPickMaterial: () => void;
  errors: Partial<Record<string, string>>;
}) {
  return (
    <>
      <GroupCard title="DC  DATE" tone={colors.info}>
        <Row>
          <Col>
            <Field
              testID="bill3-dc"
              label="DC No."
              placeholder="10392"
              value={data.dcNo}
              onChangeText={(v) => update({ dcNo: v })}
              autoCapitalize="characters"
              mono
              error={errors.dcNo}
            />
          </Col>
          <Col>
            <PickerField
              testID="bill3-date"
              mode="date"
              label="Date"
              value={data.date}
              onChange={(v) => update({ date: v })}
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="VEHICLE  TIMES" tone={colors.brandPrimary}>
        <Field
          testID="bill3-vehicle"
          label="Vehicle No."
          placeholder="TG08V8828"
          value={data.vehicleNo}
          onChangeText={(v) => update({ vehicleNo: v })}
          autoCapitalize="characters"
          mono
          error={errors.vehicleNo}
          right={
            <Pressable
              testID="bill3-vehicle-pick"
              onPress={onPickVehicle}
              hitSlop={8}
              style={styles.selectTrigger}
              accessibilityLabel="Select saved vehicle"
            >
              <Ionicons
                name="chevron-down"
                size={16}
                color={colors.brandPrimary}
              />
            </Pressable>
          }
        />
        <Row>
          <Col>
            <PickerField
              testID="bill3-in-d"
              mode="date"
              label="In Date"
              value={data.inDate}
              onChange={(v) => update({ inDate: v })}
            />
          </Col>
          <Col>
            <PickerField
              testID="bill3-in-t"
              mode="time"
              label="In Time"
              value={data.inTime}
              onChange={(v) => update({ inTime: v })}
            />
          </Col>
        </Row>
        <Row>
          <Col>
            <PickerField
              testID="bill3-out-d"
              mode="date"
              label="Out Date"
              value={data.outDate}
              onChange={(v) => update({ outDate: v })}
            />
          </Col>
          <Col>
            <PickerField
              testID="bill3-out-t"
              mode="time"
              label="Out Time"
              value={data.outTime}
              onChange={(v) => update({ outTime: v })}
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="CLIENT  MATERIAL" tone={colors.warning}>
        <Row>
          <Col>
            <Field
              testID="bill3-client"
              label="Client"
              placeholder="Cash"
              value={data.client}
              onChangeText={(v) => update({ client: v })}
              autoCapitalize="words"
              error={errors.client}
            />
          </Col>
          <Col>
            <Field
              testID="bill3-material"
              label="Material"
              placeholder="CRF"
              value={data.material}
              onChangeText={(v) => update({ material: v })}
              autoCapitalize="characters"
              error={errors.material}
              right={
                <Pressable
                  testID="bill3-material-pick"
                  onPress={onPickMaterial}
                  hitSlop={8}
                  style={styles.selectTrigger}
                  accessibilityLabel="Select saved material"
                >
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={colors.brandPrimary}
                  />
                </Pressable>
              }
            />
          </Col>
        </Row>
      </GroupCard>

      <GroupCard title="WEIGHTS (MT)" tone={colors.success}>
        <Row>
          <Col>
            <Field
              testID="bill3-gw"
              label="G.W (MT)"
              placeholder="46.070"
              value={data.gwMT}
              onChangeText={(v) => update({ gwMT: v.replace(/[^0-9.]/g, "") })}
              keyboardType="decimal-pad"
              mono
              error={errors.gwMT}
            />
          </Col>
          <Col>
            <Field
              testID="bill3-tw"
              label="T.W (MT)"
              placeholder="13.640"
              value={data.twMT}
              onChangeText={(v) => update({ twMT: v.replace(/[^0-9.]/g, "") })}
              keyboardType="decimal-pad"
              mono
              error={errors.twMT}
            />
          </Col>
        </Row>
        <Text style={styles.readOnlyLbl}>N.W (MT)  Auto</Text>
        <View style={styles.readOnlyRow} testID="bill3-nw-readonly">
          <Text style={styles.readOnlyVal}>{data.nwMT || "0.000"}</Text>
          <Ionicons name="lock-closed" size={14} color={colors.muted} />
        </View>
        <Text style={styles.readOnlyHint}>
          Calculated automatically from G.W − T.W.
        </Text>
      </GroupCard>
    </>
  );
}

// ---------------- Preview modal ----------------

function PreviewModal({
  visible,
  html,
  contentWidth,
  onClose,
  onPrint,
}: {
  visible: boolean;
  html: string;
  contentWidth?: number;
  onClose: () => void;
  onPrint: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          paddingTop: insets.top,
        }}
      >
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
          (<PreviewWebFrame html={html} contentWidth={contentWidth || 720} />) as any
        ) : (
          <WebView
            originWhitelist={["*"]}
            source={{ html }}
            // Full-page fit view (client request, Oct 2026) — see
            // PdfPreviewModal in customer/[id].tsx for details.
            scalesPageToFit
            showsHorizontalScrollIndicator={false}
            style={{ flex: 1, backgroundColor: "#FFFFFF" }}
          />
        )}
      </View>
    </Modal>
  );
}

// ---------------- Reusable form pieces ----------------

function PreviewWebFrame({
  html,
  contentWidth = 720,
}: {
  html: string;
  contentWidth?: number;
}) {
  const [scale, setScale] = useState(1);
  const containerRef = (node: any) => {
    if (!node) return;
    const applyScale = () => {
      const w = node.clientWidth || 390;
      setScale(Math.min(1, w / contentWidth));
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
          width: contentWidth,
          height: 900,
          background: "#ffffff",
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
}

function GroupCard({
  title,
  tone,
  children,
}: {
  title: string;
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.groupCard}>
      <View style={[styles.groupBadge, { backgroundColor: tone }]}>
        <Text style={styles.groupBadgeText}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

function Col({ children }: { children: React.ReactNode }) {
  return <View style={styles.col}>{children}</View>;
}

// ---------------- Date / Time picker field ----------------

// The stored values use "DD/MM/YYYY" and "HH:mm" so the printed bill keeps
// its weighbridge-style formatting. These helpers convert to/from a real
// Date object for the native picker without changing the wire format.
function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function parseDateVal(v: string): Date {
  const m = v?.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const d = new Date(
      parseInt(m[3], 10),
      parseInt(m[2], 10) - 1,
      parseInt(m[1], 10),
    );
    if (!isNaN(d.getTime())) return d;
  }
  return new Date();
}
function formatDateVal(d: Date): string {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
function parseTimeVal(v: string): Date {
  const m = v?.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  const d = new Date();
  if (m) {
    d.setHours(parseInt(m[1], 10));
    d.setMinutes(parseInt(m[2], 10));
    d.setSeconds(0);
    d.setMilliseconds(0);
  }
  return d;
}
function formatTimeVal(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
// ISO helpers for the web `<input type="date"|"time">` fallback.
function toIsoDate(v: string): string {
  const m = v?.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${pad2(+m[2])}-${pad2(+m[1])}` : "";
}
function fromIsoDate(v: string): string {
  const m = v?.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  return m ? `${pad2(+m[3])}/${pad2(+m[2])}/${m[1]}` : v;
}

/**
 * A tap-to-open date OR time picker with the same look as the shared
 * `Field` component. On the web preview it falls back to the browser's
 * native `<input type="date">` / `<input type="time">` so the UX matches
 * every platform.
 */
function PickerField({
  mode,
  label,
  value,
  onChange,
  testID,
  digital,
}: {
  mode: "date" | "time";
  label: string;
  value: string;
  onChange: (v: string) => void;
  testID?: string;
  digital?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (Platform.OS === "web") {
    const inputValue = mode === "date" ? toIsoDate(value) : value;
    // The transparent native input overlays the whole row and opens the
    // browser picker on tap; the visible text ALWAYS shows DD/MM/YYYY
    // (date) or HH:mm (time) regardless of the browser's locale.
    return (
      <View style={pickerStyles.wrap}>
        <Text style={pickerStyles.label}>{label}</Text>
        <View style={pickerStyles.inputWrap}>
          <Text
            style={{
              flex: 1,
              fontSize: 15,
              fontWeight: 700,
              color: colors.onSurface,
              fontFamily: digital ? digitalFont : undefined,
            }}
          >
            {value || (mode === "date" ? "DD/MM/YYYY" : "HH:MM")}
          </Text>
          <Ionicons
            name={mode === "date" ? "calendar-outline" : "time-outline"}
            size={16}
            color={colors.muted}
          />
          {/* @ts-ignore -- native input on web */}
          <input
            data-testid={testID}
            type={mode}
            value={inputValue}
            onChange={(e: any) => {
              const v = e?.target?.value || "";
              onChange(mode === "date" ? fromIsoDate(v) : v);
            }}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              width: "100%",
              height: "100%",
              opacity: 0,
              cursor: "pointer",
              border: "none",
              padding: 0,
              margin: 0,
            }}
          />
        </View>
      </View>
    );
  }

  const current = mode === "date" ? parseDateVal(value) : parseTimeVal(value);

  const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === "android") setOpen(false);
    if (event.type === "dismissed") {
      if (Platform.OS === "ios") setOpen(false);
      return;
    }
    if (selected) {
      onChange(
        mode === "date" ? formatDateVal(selected) : formatTimeVal(selected),
      );
    }
  };

  return (
    <View style={pickerStyles.wrap}>
      <Text style={pickerStyles.label}>{label}</Text>
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          pickerStyles.inputWrap,
          pressed && { opacity: 0.85 },
        ]}
      >
        <Text
          style={[
            pickerStyles.valueText,
            digital ? { fontFamily: digitalFont } : null,
          ]}
        >
          {value || "—"}
        </Text>
        <Ionicons
          name={mode === "date" ? "calendar-outline" : "time-outline"}
          size={16}
          color={colors.muted}
        />
      </Pressable>
      {open ? (
        <DateTimePicker
          value={current}
          mode={mode}
          is24Hour
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={handleChange}
        />
      ) : null}
      {Platform.OS === "ios" && open ? (
        <Pressable onPress={() => setOpen(false)} style={pickerStyles.iosDone}>
          <Text style={pickerStyles.iosDoneText}>Done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const pickerStyles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  label: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: colors.background,
  },
  valueText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
  },
  iosDone: {
    alignSelf: "flex-end",
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  iosDoneText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 14,
  },
});

// ---------------- Styles ----------------

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  groupCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  groupBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginBottom: spacing.md,
  },
  groupBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  groupHint: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 4,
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
    paddingVertical: 14,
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
  row: {
    flexDirection: "row",
    gap: spacing.md,
  },
  col: { flex: 1 },
  selectTrigger: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
    marginLeft: 6,
  },
  totalPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  netResetWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    paddingVertical: 4,
    paddingHorizontal: 6,
    marginTop: -6,
    marginBottom: 4,
  },
  netResetLink: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.brandPrimary,
    letterSpacing: 0.2,
  },
  readOnlyLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  readOnlyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  readOnlyVal: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  readOnlyHint: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 4,
    marginBottom: 6,
  },
  totalPillLabel: { fontWeight: "800", fontSize: 13 },
  totalPillValue: {
    fontWeight: "800",
    fontSize: 16,
  },
  secondaryRow: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: 4,
  },
  ghostBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    backgroundColor: "#FFFFFF",
  },
  ghostBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  saveBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 16,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  headerIcon: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  headerIconLbl: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  waBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: "#25D366",
  },
  waBtnText: {
    fontSize: 14,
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
