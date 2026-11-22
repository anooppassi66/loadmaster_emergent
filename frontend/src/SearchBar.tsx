import React from "react";
import { Platform, Pressable, StyleSheet, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppTextInput as TextInput } from "./AppText";
import { colors, radius, spacing } from "./theme";

/** App standard search input: 44px, radius 12, 1px border, white,
 *  18px search icon, 14px text, ✕ clear button once something is typed. */
export function SearchBar({
  value,
  onChangeText,
  placeholder = "Search",
  testID,
  style,
  right,
  ...rest
}: Omit<TextInputProps, "style"> & {
  value: string;
  onChangeText: (t: string) => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** Extra control after the clear button (e.g. a filter icon). */
  right?: React.ReactNode;
}) {
  return (
    <View style={[s.box, style]}>
      <Ionicons name="search" size={18} color={colors.muted} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        style={s.input}
        returnKeyType="search"
        autoCorrect={false}
        {...rest}
      />
      {value ? (
        <Pressable
          testID={testID ? `${testID}-clear` : undefined}
          onPress={() => onChangeText("")}
          hitSlop={10}
          style={s.clear}
          accessibilityLabel="Clear search"
        >
          <Ionicons name="close-circle" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
      {right}
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 44,
    fontSize: 14,
    color: colors.onSurface,
    paddingVertical: 0,
    // Web: no browser focus ring inside the box.
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null),
  },
  clear: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
