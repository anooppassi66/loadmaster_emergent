import React from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius } from "./theme";

/** Standard Details-page header actions (Customer / Supplier / Supervisor /
 *  Driver): green Call box (only when a phone exists) + ⋯ More box. */
export function HeaderActions({
  phone,
  name,
  onMore,
  callTestID,
  moreTestID,
}: {
  phone?: string;
  name?: string;
  onMore: () => void;
  callTestID?: string;
  moreTestID?: string;
}) {
  return (
    <View style={s.row}>
      {phone ? (
        <Pressable
          testID={callTestID}
          onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})}
          style={({ pressed }) => [s.btn, s.call, pressed && s.pressed]}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={name ? `Call ${name}` : "Call"}
        >
          <Ionicons name="call" size={18} color="#FFFFFF" />
        </Pressable>
      ) : null}
      <Pressable
        testID={moreTestID}
        onPress={onMore}
        style={({ pressed }) => [s.btn, pressed && s.pressed]}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="More actions"
      >
        <Ionicons name="ellipsis-horizontal" size={20} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  btn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  call: { backgroundColor: colors.success },
  pressed: { opacity: 0.85 },
});
