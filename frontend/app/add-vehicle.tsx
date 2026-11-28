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
import { addVehicle, deleteVehicle, listTrips, listVehicles } from "../src/store";
import Ionicons from "@react-native-vector-icons/ionicons";
import { setLastAdded } from "../src/pickerHints";
import type { Vehicle } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { ListSkeleton } from "../src/ListSkeleton";
import { colors, monoFont, spacing } from "../src/theme";
import { FormSection, formSectionStyles as fs } from "../src/FormSection";
import { Button, EmptyState, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { appAlert } from "../src/ActionPopup";

export default function AddVehicleScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ pickerReturn?: string }>();
  const pickerReturn = params.pickerReturn === "1";
  const [num, setNum] = useState("");
  const [items, setItems] = useState<Vehicle[]>([]);
  // Trips this calendar month per vehicle (small grey line on each row).
  const [monthTrips, setMonthTrips] = useState<Record<string, number>>({});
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
    const now = new Date();
    const counts: Record<string, number> = {};
    for (const t of await listTrips()) {
      if (!t.vehicleId) continue;
      const d = new Date(t.date);
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
        counts[t.vehicleId] = (counts[t.vehicleId] || 0) + 1;
      }
    }
    setMonthTrips(counts);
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
      <ScreenHeader title="Vehicles" subtitle="Add or edit your truck numbers" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          <FormSection title="Add Vehicle" testID="vehicle-form-card">
          <Field
            testID="add-vehicle-number"
            label="Vehicle Number *"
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
          <View style={{ marginBottom: spacing.md }}>
            <Button testID="add-vehicle-save" label="+ Add Vehicle" onPress={onSave} fullWidth />
          </View>
          </FormSection>

          {!firstLoadDone && items.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : items.length === 0 ? (
            <EmptyState
              testID="vehicles-empty"
              icon="bus-outline"
              title="No vehicles yet"
              subtitle="Add your first vehicle above."
            />
          ) : (
            <FormSection title={`Saved Vehicles · ${items.length}`} flush>
            {items.map((v, i) => {
              const n = monthTrips[v.id] || 0;
              return (
                <View key={v.id} style={[fs.listRow, i > 0 && fs.divider]} testID={`vehicle-row-${v.id}`}>
                  <View style={fs.iconWrap}>
                    <Ionicons name="bus-outline" size={20} color={colors.brand} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.plateText} numberOfLines={1}>{v.number}</Text>
                    <Text style={styles.subText} testID={`vehicle-trips-${v.id}`}>
                      {n === 1 ? "1 trip this month" : `${n} trips this month`}
                    </Text>
                  </View>
                  <Pressable
                    testID={`vehicle-delete-${v.id}`}
                    onPress={() => onDelete(v.id)}
                    style={({ pressed }) => [fs.delBtn, pressed && { opacity: 0.6 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${v.number}`}
                  >
                    <Ionicons name="trash-outline" size={20} color={colors.muted} />
                  </Pressable>
                </View>
              );
            })}
            </FormSection>
          )}
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  plateText: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 1,
  },
  subText: { fontSize: 12.5, color: colors.muted, marginTop: 3 },
});
