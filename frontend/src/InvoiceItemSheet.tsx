import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import Animated, { SlideInDown, SlideOutDown } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, monoFont, radius, spacing } from "./theme";
import { Field } from "./ui";
import { PickerModal } from "./Picker";
import type { Material } from "./types";

export type ItemDraft = {
  name: string;
  /** true when the user typed a free-text name (not from the list) */
  custom?: boolean;
  description: string;
  hsn: string;
  qty: string;
  rate: string;
  /** Total GST % (auto-split into CGST/SGST on the PDF). */
  gstPct: string;
  /** Source trip of a convert-from-trips line. */
  tripId?: string;
};

function checkItem(d: ItemDraft, noGst: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  const g = parseFloat(d.gstPct);
  if (!d.name.trim()) e.name = "Select or type the material";
  if ((parseFloat(d.qty) || 0) <= 0) e.qty = "Quantity must be more than 0";
  if ((parseFloat(d.rate) || 0) <= 0) e.rate = "Rate must be more than 0";
  if (!noGst && !d.hsn.trim()) e.hsn = "HSN is required on a Tax Invoice";
  if (!noGst && (isNaN(g) || g < 0 || g > 40)) e.gstPct = "GST % must be 0–40";
  return e;
}

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Add / Edit Item bottom sheet for Create Invoice / Quote. All item
 *  fields in one place, live amount, Add & New for fast entry. */
export function InvoiceItemSheet({
  visible,
  initial,
  isEdit,
  showErrors,
  itemNo,
  noGst,
  materials,
  materialPatch,
  onClose,
  onSave,
  onDelete,
  onAddMaterial,
}: {
  visible: boolean;
  initial: ItemDraft | null;
  isEdit: boolean;
  /** Opened by Save validation → mark the bad fields right away. */
  showErrors?: boolean;
  itemNo: number;
  noGst: boolean;
  materials: Material[];
  /** Fields to fill when a material is picked (name, HSN, rate…). */
  materialPatch: (m: Material, cur: ItemDraft) => Partial<ItemDraft>;
  onClose: () => void;
  onSave: (d: ItemDraft, addNew: boolean) => void;
  onDelete?: () => void;
  /** "+ Add New Material" → parent navigates and reopens with the draft. */
  onAddMaterial: (d: ItemDraft) => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [d, setD] = useState<ItemDraft | null>(initial);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pickOpen, setPickOpen] = useState(false);
  useEffect(() => {
    if (visible) {
      setD(initial);
      setErrs(showErrors && initial ? checkItem(initial, noGst) : {});
    }
  }, [visible, initial, showErrors, noGst]);
  if (!d) return null;

  const set = (p: Partial<ItemDraft>) => {
    setD((x) => (x ? { ...x, ...p } : x));
    setErrs((e) => {
      const n = { ...e };
      Object.keys(p).forEach((k) => delete n[k === "custom" ? "name" : k]);
      return n;
    });
  };
  const qty = parseFloat(d.qty) || 0;
  const rate = parseFloat(d.rate) || 0;
  const amt = qty * rate;
  const gst = noGst ? 0 : (amt * (parseFloat(d.gstPct) || 0)) / 100;

  const submit = (addNew: boolean) => {
    const e = checkItem(d, noGst);
    const g = parseFloat(d.gstPct);
    if (Object.keys(e).length) {
      setErrs(e);
      return;
    }
    onSave({ ...d, name: d.name.trim(), hsn: d.hsn.trim(), gstPct: noGst ? d.gstPct : String(g) }, addNew);
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} testID="item-sheet-backdrop" />
      <KeyboardAvoidingView behavior="padding" style={s.kav} pointerEvents="box-none">
        <Animated.View
          entering={SlideInDown.duration(250)}
          exiting={SlideOutDown.duration(200)}
          testID="item-sheet"
          style={[s.sheet, { paddingBottom: insets.bottom + spacing.md, maxHeight: winH * 0.9 }]}
        >
          <View style={s.grabber} />
          <View style={s.head}>
            <Text style={s.title}>{isEdit ? `Edit Item #${itemNo}` : "Add Item"}</Text>
            <Pressable testID="item-sheet-close" onPress={onClose} hitSlop={10} style={s.close} accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
            <Field
              testID="item-sheet-mat"
              label="Material *"
              placeholder="Select or type material"
              value={d.name}
              error={errs.name}
              onChangeText={(t) => set({ name: t, custom: true })}
              right={
                <Pressable
                  testID="item-sheet-mat-pick"
                  onPress={() => setPickOpen(true)}
                  hitSlop={10}
                  accessibilityLabel="Select material"
                  style={s.pickBtn}
                >
                  <Ionicons name="chevron-down" size={20} color={colors.muted} />
                </Pressable>
              }
            />
            <Field
              testID="item-sheet-desc"
              label="Description"
              optional
              placeholder="e.g. 20mm, washed"
              value={d.description}
              onChangeText={(t) => set({ description: t.slice(0, 120) })}
            />
            <View style={s.row2}>
              <View style={{ flex: 1 }}>
                <Field testID="item-sheet-qty" label="Qty *" placeholder="1" value={d.qty} error={errs.qty} onChangeText={(t) => set({ qty: t })} keyboardType="decimal-pad" mono />
              </View>
              <View style={{ flex: 1 }}>
                <Field testID="item-sheet-rate" label="Rate (₹) *" placeholder="0.00" value={d.rate} error={errs.rate} onChangeText={(t) => set({ rate: t })} keyboardType="decimal-pad" mono />
              </View>
            </View>
            <View style={s.row2}>
              <View style={{ flex: 1 }}>
                <Field
                  testID="item-sheet-hsn"
                  label={noGst ? "HSN/SAC" : "HSN/SAC *"}
                  optional={noGst}
                  placeholder="HSN code"
                  value={d.hsn}
                  error={errs.hsn}
                  onChangeText={(t) => set({ hsn: t })}
                  keyboardType="numeric"
                  mono
                />
              </View>
              {noGst ? null : (
                <View style={{ flex: 1 }}>
                  <Field testID="item-sheet-gst" label="GST % *" placeholder="5" value={d.gstPct} error={errs.gstPct} onChangeText={(t) => set({ gstPct: t })} keyboardType="decimal-pad" mono />
                </View>
              )}
            </View>
            <View style={s.amtCard} testID="item-sheet-amount">
              <View style={s.amtLine}>
                <Text style={s.amtLbl}>Amount</Text>
                <Text style={s.amtVal}>{money(amt)}</Text>
              </View>
              {noGst ? null : (
                <>
                  <View style={s.amtLine}>
                    <Text style={s.amtLbl}>GST {parseFloat(d.gstPct) || 0}%</Text>
                    <Text style={s.amtVal}>{money(gst)}</Text>
                  </View>
                  <View style={[s.amtLine, s.amtTotal]}>
                    <Text style={s.totLbl}>Total</Text>
                    <Text style={s.totVal} testID="item-sheet-total">{money(amt + gst)}</Text>
                  </View>
                </>
              )}
            </View>
          </ScrollView>
          <View style={s.actions}>
            {isEdit ? (
              <Pressable testID="item-sheet-delete" onPress={onDelete} style={({ pressed }) => [s.btn, s.btnDanger, pressed && { opacity: 0.85 }]}>
                <Ionicons name="trash-outline" size={17} color={colors.error} />
                <Text style={[s.btnText, { color: colors.error }]}>Delete</Text>
              </Pressable>
            ) : (
              <Pressable testID="item-sheet-add-new" onPress={() => submit(true)} style={({ pressed }) => [s.btn, s.btnSecondary, pressed && { opacity: 0.85 }]}>
                <Text style={[s.btnText, { color: colors.brandPrimary }]}>Add & New</Text>
              </Pressable>
            )}
            <Pressable testID="item-sheet-save" onPress={() => submit(false)} style={({ pressed }) => [s.btn, s.btnPrimary, pressed && { opacity: 0.85 }]}>
              <Text style={[s.btnText, { color: colors.onBrand }]}>{isEdit ? "Update Item" : "Add Item"}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
      {/* Inside this Modal so it stacks on top (iOS). */}
      <PickerModal
        testID="quote-mat-modal"
        visible={pickOpen}
        onClose={() => setPickOpen(false)}
        title="Select Item"
        headerAction={{
          label: "+ Add New Material",
          testID: "quote-mat-add-new",
          icon: <Ionicons name="add" size={18} color={colors.success} />,
          onPress: () => {
            setPickOpen(false);
            onAddMaterial(d);
          },
        }}
        options={materials.map((m) => ({ id: m.id, label: m.name, ...(m.hsn ? { hint: `HSN ${m.hsn}` } : {}) }))}
        emptyText="No materials yet. Tap Add New Material to create one, or type the item name directly in the field."
        onSelect={(id) => {
          const m = materials.find((x) => x.id === id);
          if (m) set(materialPatch(m, d));
          setPickOpen(false);
        }}
      />
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(15,23,42,0.5)" },
  kav: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  title: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -10 },
  pickBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  row2: { flexDirection: "row", gap: spacing.md },
  amtCard: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, borderWidth: 1, borderColor: colors.divider, padding: spacing.md, gap: 6, marginTop: spacing.xs },
  amtLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  amtLbl: { fontSize: 13, color: colors.onSurfaceSecondary, fontWeight: "600" },
  amtVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface },
  amtTotal: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 6 },
  totLbl: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  totVal: { fontFamily: monoFont, fontSize: 16, fontWeight: "800", color: colors.brandPrimary },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  btn: { flex: 1, height: 44, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnPrimary: { backgroundColor: colors.brand },
  btnSecondary: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: colors.surface },
  btnDanger: { borderWidth: 1, borderColor: colors.error, backgroundColor: colors.surface },
  btnText: { fontSize: 14, fontWeight: "700" },
});
