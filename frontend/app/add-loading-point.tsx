import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addLoadingPoint,
  deleteLoadingPoint,
  listLoadingPoints,
} from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { LoadingPoint } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { getCurrentCoords } from "../src/geo";

export default function AddLoadingPointScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ pickerReturn?: string }>();
  const pickerReturn = params.pickerReturn === "1";
  const [name, setName] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [items, setItems] = useState<LoadingPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Reading GPS...");

  const load = useCallback(async () => {
    const list = await listLoadingPoints();
    setItems(
      list.sort((a, b) =>
        (a.createdAt || "") < (b.createdAt || "") ? 1 : -1,
      ),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onCaptureLocation = async () => {
    setBusy(true);
    try {
      const c = await getCurrentCoords();
      if (!c) {
        toast.error("Couldn't read GPS. Enable Location and try again.");
        return;
      }
      setCoords(c);
      toast.success("Location captured");
    } finally {
      setBusy(false);
    }
  };

  const onSave = async () => {
    if (!name.trim()) {
      setError("Loading point name is required");
      return;
    }
    if (!coords) {
      setError("Tap 'Use current location' to capture GPS");
      return;
    }
    setError(null);
    const created = await addLoadingPoint({
      name: name.trim(),
      lat: coords.lat,
      lng: coords.lng,
    });
    toast.success("Loading point added");
    if (pickerReturn) {
      setLastAdded("loadingPoint", created.id);
      router.back();
      return;
    }
    setName("");
    setCoords(null);
    load();
  };

  const onDelete = async (id: string) => {
    await deleteLoadingPoint(id);
    load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Loading Points"
        subtitle="Save your quarries & plants with GPS pin"
        fallbackHref="/manage"
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
          }}
        >
          <View style={styles.formCard}>
            <Field
              testID="lp-name"
              icon="location-outline"
              label="Loading Point Name *"
              value={name}
              onChangeText={setName}
              placeholder="Enter Loading Point Name"
              autoCapitalize="words"
              error={error && !name.trim() ? error : undefined}
            />
            <Pressable
              testID="lp-capture"
              onPress={onCaptureLocation}
              disabled={busy}
              style={({ pressed }) => [
                styles.captureBtn,
                coords && styles.captureBtnActive,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name={coords ? "location" : "location-outline"}
                size={18}
                color={coords ? colors.success : colors.brand}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.captureLabel,
                    coords && { color: colors.success },
                  ]}
                >
                  {coords
                      ? "Location captured"
                      : "Use current location"}
                </Text>
                {coords ? (
                  <Text style={styles.captureCoords}>
                    {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                  </Text>
                ) : (
                  <Text style={styles.captureHint}>
                    Tap here while standing at the loading point
                  </Text>
                )}
              </View>
              {coords ? (
                <Pressable
                  testID="lp-recapture"
                  onPress={onCaptureLocation}
                  hitSlop={8}
                >
                  <Ionicons
                    name="refresh"
                    size={16}
                    color={colors.onSurfaceSecondary}
                  />
                </Pressable>
              ) : null}
            </Pressable>
            {error && !!name.trim() && !coords ? (
              <Text style={styles.errorText}>{error}</Text>
            ) : null}
            <Button testID="lp-save" label="Save Loading Point" onPress={onSave} />
          </View>

          <Text style={styles.groupTitle}>SAVED LOADING POINTS</Text>
          {items.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="location-outline" size={26} color={colors.muted} />
              <Text style={styles.emptyText}>
                No loading points saved yet. Add your first one above.
              </Text>
            </View>
          ) : (
            items.map((lp) => (
              <View key={lp.id} style={styles.row}>
                <View style={styles.rowIcon}>
                  <Ionicons name="location" size={16} color={colors.brand} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowLabel}>{lp.name}</Text>
                  <Text style={styles.rowSub}>
                    {lp.lat != null && lp.lng != null
                      ? `${lp.lat.toFixed(5)}, ${lp.lng.toFixed(5)}`
                      : "No GPS pin"}
                  </Text>
                </View>
                <Pressable
                  testID={`lp-delete-${lp.id}`}
                  onPress={() => onDelete(lp.id)}
                  hitSlop={8}
                  style={styles.rowDelete}
                >
                  <Ionicons name="trash" size={16} color={colors.error} />
                </Pressable>
              </View>
            ))
          )}
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  captureBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
  },
  captureBtnActive: {
    borderStyle: "solid",
    borderColor: "#86EFAC",
    backgroundColor: "#F0FDF4",
  },
  captureLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.brand,
  },
  captureHint: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  captureCoords: {
    fontSize: 11.5,
    color: colors.onSurfaceSecondary,
    fontFamily: monoFont,
    marginTop: 2,
  },
  errorText: {
    fontSize: 12,
    color: colors.error,
    marginBottom: spacing.sm,
    fontWeight: "700",
  },
  groupTitle: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  empty: {
    alignItems: "center",
    padding: spacing.xl,
    gap: 6,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 12.5,
    textAlign: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  rowSub: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
    fontFamily: monoFont,
  },
  rowDelete: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.errorBg,
    alignItems: "center",
    justifyContent: "center",
  },
});
