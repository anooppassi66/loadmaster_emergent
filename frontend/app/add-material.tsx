import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useCallback, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { addMaterial, deleteMaterial, listMaterials, updateMaterial } from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Material } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { ListSkeleton } from "../src/ListSkeleton";
import { colors, monoFont, spacing } from "../src/theme";
import { FormSection, formSectionStyles as fs } from "../src/FormSection";
import { Button, EmptyState, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { appAlert } from "../src/ActionPopup";
import { useAuth } from "../src/auth";

export default function AddMaterialScreen() {
  const router = useRouter();
  const toast = useToast();
  // Supervisors never see sale prices (same rule as Add Trip).
  const { user: me } = useAuth();
  const canSeeSale = me?.role !== "supervisor" && me?.role !== "driver";
  const params = useLocalSearchParams<{ pickerReturn?: string }>();
  const pickerReturn = params.pickerReturn === "1";
  const [name, setName] = useState("");
  const [hsn, setHsn] = useState("");
  const [desc, setDesc] = useState("");
  const [buyRate, setBuyRate] = useState("");
  const [sellRate, setSellRate] = useState("");
  const num = (v: string) => (v.trim() && !isNaN(parseFloat(v)) ? parseFloat(v) : null);
  const clearForm = () => {
    setName("");
    setHsn("");
    setDesc("");
    setBuyRate("");
    setSellRate("");
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [items, setItems] = useState<Material[]>([]);
  const [error, setError] = useState<string | null>(null);
  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const list = await listMaterials();
    // Newest-added first.
    setItems(
      list.sort((a, b) =>
        (a.createdAt || "") < (b.createdAt || "") ? 1 : -1,
      ),
    );
    setFirstLoadDone(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onSave = async () => {
    if (!name.trim()) {
      setError("Material name is required");
      return;
    }
    setError(null);
    if (editingId) {
      // Edit mode — update name + HSN in place so existing trip links
      // (which reference the material id) stay intact.
      await updateMaterial(editingId, {
        name,
        hsn,
        description: desc,
        purchaseRate: num(buyRate),
        ...(canSeeSale ? { saleRate: num(sellRate) } : {}),
      });
      toast.success("Material updated");
      setEditingId(null);
      clearForm();
      load();
      return;
    }
    const created = await addMaterial(name, hsn, desc, {
      purchaseRate: num(buyRate),
      saleRate: num(sellRate),
    });
    toast.success("Material added successfully");
    if (pickerReturn) {
      // Called from a picker (e.g., Add Trip → "+ Add New"). Return the fresh
      // material to the parent form so its SelectRow auto-selects it.
      setLastAdded("material", created.id);
      router.back();
      return;
    }
    clearForm();
    load();
  };

  const onEdit = (m: Material) => {
    setEditingId(m.id);
    setName(m.name);
    setHsn(m.hsn || "");
    setDesc(m.description || "");
    setBuyRate(m.purchaseRate != null ? String(m.purchaseRate) : "");
    setSellRate(m.saleRate != null ? String(m.saleRate) : "");
    setError(null);
  };

  const onCancelEdit = () => {
    setEditingId(null);
    clearForm();
    setError(null);
  };

  const onDelete = (id: string) => {
    appAlert("Delete material?", "This material will be removed from your list.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteMaterial(id);
            if (editingId === id) onCancelEdit();
            toast.success("Material deleted.");
            load();
          } catch (e: any) {
            toast.error(e?.message || "Could not delete material.");
          }
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Materials" subtitle="Add or edit materials & rates" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          <FormSection
            title={editingId ? `Edit Material · ${items.find((x) => x.id === editingId)?.name || ""}` : "Add Material"}
            testID="material-form-card"
            style={editingId ? { borderColor: colors.brandPrimary } : undefined}
          >
          <Field
            testID="add-material-name"
            label="Material Name *"
            icon="cube-outline"
            placeholder="Material or product name"
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (error) setError(null);
            }}
            autoFocus
            error={error}
          />
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field
                testID="add-material-hsn"
                label="HSN Code"
                icon="barcode-outline"
                placeholder="HSN"
                value={hsn}
                onChangeText={setHsn}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flex: 1.4 }}>
              <Field
                testID="add-material-desc"
                label="Description"
                placeholder="e.g. Fine sand"
                value={desc}
                onChangeText={(t) => setDesc(t.slice(0, 120))}
              />
            </View>
          </View>
          {/* Default rates — auto-fill new trips (editable per trip). */}
          <View style={styles.subHead}>
            <View style={styles.subLine} />
            <Text style={styles.subHeadText}>DEFAULT RATES</Text>
            <View style={styles.subLine} />
          </View>
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field
                testID="add-material-buy-rate"
                label="Purchase Rate (₹)"
                icon="pricetag-outline"
                placeholder="0"
                value={buyRate}
                onChangeText={(t) => setBuyRate(t.replace(/[^0-9.]/g, ""))}
                keyboardType="decimal-pad"
              />
            </View>
            {canSeeSale ? (
            <View style={{ flex: 1 }}>
              <Field
                testID="add-material-sell-rate"
                label="Sale Rate (₹)"
                icon="pricetag-outline"
                placeholder="0"
                value={sellRate}
                onChangeText={(t) => setSellRate(t.replace(/[^0-9.]/g, ""))}
                keyboardType="decimal-pad"
              />
            </View>
            ) : <View style={{ flex: 1 }} />}
          </View>
          <View style={{ marginBottom: editingId ? 0 : spacing.md }}>
            <Button
              testID="add-material-save"
              label={editingId ? "Update Material" : "+ Add Material"}
              onPress={onSave}
              fullWidth
            />
          </View>
          {editingId ? (
            <Pressable
              testID="add-material-cancel-edit"
              onPress={onCancelEdit}
              style={styles.cancelEdit}
              hitSlop={6}
            >
              <Text style={styles.cancelEditText}>Cancel edit</Text>
            </Pressable>
          ) : null}
          </FormSection>

          {!firstLoadDone && items.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : items.length === 0 ? (
            <EmptyState
              testID="materials-empty"
              icon="cube-outline"
              title="No materials yet"
              subtitle="Add your first material above."
            />
          ) : (
            <FormSection title={`Saved Materials · ${items.length}`} flush>
            {items.map((m, i) => (
              <View
                key={m.id}
                style={[fs.listRow, i > 0 && fs.divider, editingId === m.id && styles.rowEditing]}
              >
                <Pressable
                  testID={`material-row-${m.id}`}
                  onPress={() => onEdit(m)}
                  style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${m.name}`}
                >
                <View style={fs.iconWrap}>
                  <Ionicons name="cube-outline" size={20} color={colors.brand} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowText} numberOfLines={1}>{m.name}</Text>
                  {m.hsn || m.description ? (
                    <Text style={styles.rowHsn} numberOfLines={2}>
                      {[m.hsn ? `HSN ${m.hsn}` : null, m.description || null].filter(Boolean).join(" · ")}
                    </Text>
                  ) : null}
                  {m.purchaseRate != null || (canSeeSale && m.saleRate != null) ? (
                    <Text style={styles.rowRates} testID={`material-rates-${m.id}`}>
                      {[
                        m.purchaseRate != null ? `Buy ₹${m.purchaseRate.toLocaleString("en-IN")}` : null,
                        canSeeSale && m.saleRate != null ? `Sell ₹${m.saleRate.toLocaleString("en-IN")}` : null,
                      ].filter(Boolean).join(" · ")}
                    </Text>
                  ) : null}
                </View>
                </Pressable>
                <Pressable
                  testID={`material-delete-${m.id}`}
                  onPress={() => onDelete(m.id)}
                  style={({ pressed }) => [fs.delBtn, pressed && { opacity: 0.6 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${m.name}`}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.muted} />
                </Pressable>
              </View>
            ))}
            </FormSection>
          )}
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  subHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.md },
  subLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.divider },
  subHeadText: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.8, color: colors.muted },
  rowMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowEditing: { backgroundColor: colors.brandTertiary },
  rowText: { color: colors.brand, fontSize: 15, fontWeight: "700" },
  rowHsn: { color: colors.muted, fontSize: 12.5, marginTop: 3, lineHeight: 17 },
  rowRates: { color: colors.onSurfaceSecondary, fontSize: 12.5, fontWeight: "700", fontFamily: monoFont, marginTop: 3 },
  cancelEdit: { alignSelf: "center", marginVertical: spacing.xs, minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.lg },
  cancelEditText: { color: colors.muted, fontWeight: "700", fontSize: 13 },
});
