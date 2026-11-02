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
import { useSafeAreaInsets } from "../src/safeArea";
import { addMaterial, deleteMaterial, listMaterials, updateMaterial } from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Material } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { ListSkeleton } from "../src/ListSkeleton";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { appAlert } from "../src/ActionPopup";

export default function AddMaterialScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ pickerReturn?: string }>();
  const pickerReturn = params.pickerReturn === "1";
  const [name, setName] = useState("");
  const [hsn, setHsn] = useState("");
  const [desc, setDesc] = useState("");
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
      await updateMaterial(editingId, { name, hsn, description: desc });
      toast.success("Material updated");
      setEditingId(null);
      setName("");
      setHsn("");
      setDesc("");
      load();
      return;
    }
    const created = await addMaterial(name, hsn, desc);
    toast.success("Material added successfully");
    if (pickerReturn) {
      // Called from a picker (e.g., Add Trip → "+ Add New"). Return the fresh
      // material to the parent form so its SelectRow auto-selects it.
      setLastAdded("material", created.id);
      router.back();
      return;
    }
    setName("");
    setHsn("");
    setDesc("");
    load();
  };

  const onEdit = (m: Material) => {
    setEditingId(m.id);
    setName(m.name);
    setHsn(m.hsn || "");
    setDesc(m.description || "");
    setError(null);
  };

  const onCancelEdit = () => {
    setEditingId(null);
    setName("");
    setHsn("");
    setDesc("");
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
      <ScreenHeader title="Materials" subtitle="Manage material types" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="add-material-name"
            label="Material Name"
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
          <Field
            testID="add-material-hsn"
            label="HSN Code (Optional)"
            icon="barcode-outline"
            placeholder="Enter HSN Code"
            value={hsn}
            onChangeText={setHsn}
            keyboardType="numeric"
          />
          <Field
            testID="add-material-desc"
            label="Description (Optional)"
            icon="document-text-outline"
            placeholder="Enter material description"
            value={desc}
            onChangeText={(t) => setDesc(t.slice(0, 120))}
          />
          <Button
            testID="add-material-save"
            label={editingId ? "Update Material" : "+ Add Material"}
            onPress={onSave}
            variant="secondary"
            fullWidth
          />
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
          {null}

          <Text style={styles.section}>SAVED MATERIALS ({items.length})</Text>
          {!firstLoadDone && items.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : items.length === 0 ? (
            <Text style={styles.emptyText}>No materials yet</Text>
          ) : (
            items.map((m) => (
              <View key={m.id} style={styles.row} testID={`material-row-${m.id}`}>
                <View style={styles.iconWrap}>
                  <Ionicons name="cube-outline" size={18} color={colors.brandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowText}>{m.name}</Text>
                  {m.hsn ? (
                    <Text style={styles.rowHsn}>HSN {m.hsn}</Text>
                  ) : null}
                  {m.description ? (
                    <Text style={styles.rowHsn} numberOfLines={2}>{m.description}</Text>
                  ) : null}
                </View>
                <Pressable
                  testID={`material-edit-${m.id}`}
                  onPress={() => onEdit(m)}
                  style={styles.editBtn}
                >
                  <Text style={styles.editBtnText}>Edit</Text>
                </Pressable>
                <Pressable
                  testID={`material-delete-${m.id}`}
                  onPress={() => onDelete(m.id)}
                  style={styles.delBtn}
                >
                  <Text style={styles.delBtnText}>Remove</Text>
                </Pressable>
              </View>
            ))
          )}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-material-done"
            label="Done"
            onPress={() => router.back()}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  error: { color: colors.error, marginTop: spacing.sm },
  section: {
    color: colors.muted,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  emptyText: {
    color: colors.muted,
    textAlign: "center",
    padding: spacing.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { color: colors.onSurface, fontSize: 15, fontWeight: "600" },
  rowHsn: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  editBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.brandTertiary,
  },
  editBtnText: { color: colors.brand, fontWeight: "700", fontSize: 12 },
  cancelEdit: { alignSelf: "center", marginTop: spacing.sm },
  cancelEditText: { color: colors.muted, fontWeight: "700", fontSize: 12 },
  delBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.errorBg,
  },
  delBtnText: { color: colors.error, fontWeight: "700", fontSize: 12 },
});
