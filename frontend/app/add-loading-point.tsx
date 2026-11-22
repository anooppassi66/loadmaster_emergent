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
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addLoadingPoint,
  deleteLoadingPoint,
  listLoadingPoints,
  listSuppliers,
  updateLoadingPoint,
} from "../src/store";
import { ActionSheet } from "../src/ActionSheet";
import { setLastAdded } from "../src/pickerHints";
import type { Customer, LoadingPoint } from "../src/types";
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
  // Khata Book: link a Supplier so this point's trip purchases land in
  // that supplier's ledger. pickFor = "new" (form) or an existing point id.
  const [suppliers, setSuppliers] = useState<Customer[]>([]);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const supName = (sid?: string | null) => suppliers.find((x) => x.id === sid)?.name;

  const load = useCallback(async () => {
    const list = await listLoadingPoints();
    setSuppliers(await listSuppliers());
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
      supplierId,
    });
    toast.success("Loading point added");
    if (pickerReturn) {
      setLastAdded("loadingPoint", created.id);
      router.back();
      return;
    }
    setName("");
    setCoords(null);
    setSupplierId(null);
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
            <Text style={styles.supLbl}>Supplier</Text>
            <Pressable
              testID="lp-supplier"
              onPress={() => setPickFor("new")}
              style={styles.supPick}
            >
              <Ionicons name="storefront-outline" size={18} color={colors.onSurface} />
              <Text style={[styles.supText, !supplierId && { color: colors.muted }]} numberOfLines={1}>
                {supName(supplierId) || "Select supplier (Khata Book)"}
              </Text>
              <Ionicons name="chevron-down" size={16} color={colors.muted} />
            </Pressable>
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
                  <Pressable testID={`lp-link-supplier-${lp.id}`} onPress={() => setPickFor(lp.id)} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} style={{ minHeight: 32, justifyContent: "center" }}>
                    <Text style={styles.linkSup}>
                      {supName(lp.supplierId) ? `Supplier: ${supName(lp.supplierId)}` : "+ Link supplier"}
                    </Text>
                  </Pressable>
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
      <ActionSheet
        testID="lp-supplier-sheet"
        visible={!!pickFor}
        onClose={() => setPickFor(null)}
        title="Select Supplier"
        subtitle={suppliers.length ? undefined : "No suppliers yet — add one in Khata Book → Suppliers"}
        actions={[
          ...suppliers.map((sp) => ({
            key: sp.id,
            label: sp.name,
            ionicon: "storefront-outline",
            testID: `lp-supplier-opt-${sp.id}`,
            onPress: async () => {
              const target = pickFor;
              setPickFor(null);
              if (target === "new") setSupplierId(sp.id);
              else if (target) {
                await updateLoadingPoint(target, { supplierId: sp.id });
                load();
              }
            },
          })),
          ...((pickFor && pickFor !== "new"
            ? items.find((x) => x.id === pickFor)?.supplierId
            : supplierId)
            ? [
                {
                  key: "none",
                  label: "Remove supplier link",
                  ionicon: "close-circle-outline",
                  testID: "lp-supplier-unlink",
                  onPress: async () => {
                    const target = pickFor;
                    setPickFor(null);
                    if (target === "new") setSupplierId(null);
                    else if (target) {
                      await updateLoadingPoint(target, { supplierId: null });
                      load();
                    }
                  },
                },
              ]
            : []),
          {
            key: "add",
            label: "Add New Supplier",
            ionicon: "add-circle-outline",
            testID: "lp-supplier-add",
            onPress: () => {
              setPickFor(null);
              router.push("/add-customer?party=supplier");
            },
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  supLbl: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary, marginBottom: 6 },
  supPick: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  supText: { flex: 1, fontSize: 15, color: colors.onSurface },
  linkSup: { fontSize: 12, fontWeight: "700", color: colors.brandPrimary, marginTop: 4 },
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
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: colors.muted,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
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
