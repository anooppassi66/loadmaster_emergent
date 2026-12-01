import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { Field, SelectRow } from "./ui";
import { PickerModal } from "./Picker";
import { colors, spacing } from "./theme";
import { GST_STATES, gstStateLabel } from "./gstStates";
import { apiPincode, stateLabelFromName, stateName } from "./address";
import type { ShippingAddress } from "./types";

const STATE_OPTIONS = GST_STATES.map((s) => ({ id: gstStateLabel(s), label: s.name }));

/** One customer Shipping Address block (Add/Edit Customer). */
export function ShippingAddressFields({
  value,
  onChange,
  onRemove,
  index,
}: {
  value: ShippingAddress;
  /** Partial update, merged by the parent onto the latest value. */
  onChange: (patch: Partial<ShippingAddress>) => void;
  onRemove?: () => void;
  index: number;
}) {
  const [busy, setBusy] = useState(false);
  const [showState, setShowState] = useState(false);
  const set = onChange;
  const t = `ship-${index}`;

  const lookup = async (pin: string) => {
    setBusy(true);
    try {
      const r = await apiPincode(pin);
      const st = stateLabelFromName(r.state);
      onChange({ ...(value.city?.trim() ? {} : { city: r.city }), ...(st ? { state: st } : {}) });
    } catch {
      /* offline / unknown PIN — user types city & state */
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={index > 0 ? s.more : undefined} testID={t}>
      {onRemove ? (
        <View style={s.head}>
          <Text style={s.headText}>Shipping Address {index + 1}</Text>
          <Pressable testID={`${t}-remove`} onPress={onRemove} hitSlop={8} style={s.remove} accessibilityLabel="Remove address">
            <Ionicons name="trash-outline" size={18} color={colors.error} />
          </Pressable>
        </View>
      ) : null}
      <Field testID={`${t}-label`} label="Label" icon="bookmark-outline" placeholder="Label" value={value.label || ""} onChangeText={(v) => set({ label: v })} />
      <Field testID={`${t}-address`} label="Address Line" icon="location-outline" placeholder="Address Line" value={value.address || ""} onChangeText={(v) => set({ address: v })} multiline />
      <Field
        testID={`${t}-pincode`}
        label="PIN Code"
        icon="mail-outline"
        placeholder="PIN Code"
        mono
        keyboardType="number-pad"
        maxLength={6}
        value={value.pincode || ""}
        onChangeText={(v) => {
          const pin = v.replace(/\D/g, "").slice(0, 6);
          set({ pincode: pin });
          if (pin.length === 6) lookup(pin);
        }}
        right={busy ? <ActivityIndicator size="small" color={colors.brand} /> : undefined}
      />
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Field testID={`${t}-city`} label="City" placeholder="City" value={value.city || ""} onChangeText={(v) => set({ city: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <SelectRow testID={`${t}-state`} label="State" value={stateName(value.state)} placeholder="State" onPress={() => setShowState(true)} />
        </View>
      </View>
      <PickerModal
        testID={`${t}-state-modal`}
        visible={showState}
        onClose={() => setShowState(false)}
        title="State"
        options={STATE_OPTIONS}
        selectedId={value.state || ""}
        onSelect={(id) => {
          set({ state: id });
          setShowState(false);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  more: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xs },
  headText: { fontSize: 13, fontWeight: "800", color: colors.muted },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", gap: spacing.sm },
});
