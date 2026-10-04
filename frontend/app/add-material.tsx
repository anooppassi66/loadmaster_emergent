import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addMaterial, deleteMaterial, listMaterials } from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Material } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { ListSkeleton } from "../src/ListSkeleton";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";

export default function AddMaterialScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ pickerReturn?: string }>();
  const pickerReturn = params.pickerReturn === "1";
  const [name, setName] = useState("");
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
    const created = await addMaterial(name);
    toast.success("Material added successfully");
    if (pickerReturn) {
      // Called from a picker (e.g., Add Trip → "+ Add New"). Return the fresh
      // material to the parent form so its SelectRow auto-selects it.
      setLastAdded("material", created.id);
      router.back();
      return;
    }
    setName("");
    load();
  };

  const onDelete = async (id: string) => {
    await deleteMaterial(id);
    load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Materials" subtitle="Manage material types" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="add-material-name"
            label="Material Name"
            placeholder="Material or product name"
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (error) setError(null);
            }}
            autoFocus
            error={error}
          />
          <Button
            testID="add-material-save"
            label="+ Add Material"
            onPress={onSave}
            variant="secondary"
            fullWidth
          />
          {null}

          <Text style={styles.section}>SAVED MATERIALS ({items.length})</Text>
          {!firstLoadDone && items.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : items.length === 0 ? (
            <Text style={styles.emptyText}>No materials yet</Text>
          ) : (
            items.map((m) => (
              <View key={m.id} style={styles.row} testID={`material-row-${m.id}`}>
                <View style={styles.dot} />
                <Text style={styles.rowText}>{m.name}</Text>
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
        </ScrollView>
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
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.brandPrimary,
  },
  rowText: { flex: 1, color: colors.onSurface, fontSize: 15, fontWeight: "600" },
  delBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.errorBg,
  },
  delBtnText: { color: colors.error, fontWeight: "700", fontSize: 12 },
});
