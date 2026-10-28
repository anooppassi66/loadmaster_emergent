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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addVehicle, deleteVehicle, listVehicles } from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Vehicle } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { ListSkeleton } from "../src/ListSkeleton";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { appAlert } from "../src/ActionPopup";

export default function AddVehicleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ pickerReturn?: string }>();
  const pickerReturn = params.pickerReturn === "1";
  const [num, setNum] = useState("");
  const [items, setItems] = useState<Vehicle[]>([]);
  const [error, setError] = useState<string | null>(null);

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const list = await listVehicles();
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
    if (!num.trim()) {
      setError("Vehicle number is required");
      return;
    }
    setError(null);
    const created = await addVehicle(num);
    toast.success("Vehicle added successfully");
    if (pickerReturn) {
      setLastAdded("vehicle", created.id);
      router.back();
      return;
    }
    setNum("");
    load();
  };

  const onDelete = (id: string) => {
    appAlert("Delete vehicle?", "This vehicle will be removed from your list.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteVehicle(id);
            toast.success("Vehicle deleted.");
            load();
          } catch (e: any) {
            toast.error(e?.message || "Could not delete vehicle.");
          }
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Vehicles" subtitle="Manage vehicle numbers" />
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
            testID="add-vehicle-number"
            label="Vehicle Number"
            placeholder="Vehicle registration number"
            value={num}
            onChangeText={(t) => {
              setNum(t.toUpperCase());
              if (error) setError(null);
            }}
            autoFocus
            autoCapitalize="characters"
            mono
            style={{ fontWeight: "700" }}
            error={error}
          />
          <Button
            testID="add-vehicle-save"
            label="+ Add Vehicle"
            onPress={onSave}
            variant="secondary"
            fullWidth
          />
          {null}

          <Text style={styles.section}>SAVED VEHICLES ({items.length})</Text>
          {!firstLoadDone && items.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : items.length === 0 ? (
            <Text style={styles.emptyText}>No vehicles yet</Text>
          ) : (
            items.map((v) => (
              <View key={v.id} style={styles.row} testID={`vehicle-row-${v.id}`}>
                <View style={styles.plate}>
                  <Text style={styles.plateText}>{v.number}</Text>
                </View>
                <Pressable
                  testID={`vehicle-delete-${v.id}`}
                  onPress={() => onDelete(v.id)}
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
            testID="add-vehicle-done"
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
  plate: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
    alignSelf: "flex-start",
  },
  plateText: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: "#78350F",
    letterSpacing: 1,
  },
  delBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.errorBg,
  },
  delBtnText: { color: colors.error, fontWeight: "700", fontSize: 12 },
});
