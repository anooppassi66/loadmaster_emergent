import React, { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { TextInput as RNTextInput } from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { colors } from "./theme";

/** Six visual OTP boxes driven by one invisible input (paste + autofill work). */
export function OtpBoxes({
  value,
  onChange,
  error,
  testID,
  autoFocus = true,
}: {
  value: string;
  onChange: (code: string) => void;
  error?: boolean;
  testID?: string;
  autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const ref = useRef<RNTextInput>(null);
  return (
    <Pressable onPress={() => ref.current?.focus()} style={s.row} focusable={false}>
      {Array.from({ length: 6 }).map((_, i) => (
        <View
          key={i}
          style={[
            s.box,
            focused && i === Math.min(value.length, 5) ? s.boxActive : null,
            error ? { borderColor: colors.error } : null,
          ]}
        >
          <Text style={s.digit}>{value[i] || ""}</Text>
        </View>
      ))}
      <TextInput
        ref={ref}
        testID={testID}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, "").slice(0, 6))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        autoFocus={autoFocus}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        caretHidden
        style={s.hidden}
      />
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 8,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null),
  },
  box: {
    flex: 1,
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  boxActive: { borderColor: colors.brand, borderWidth: 1.5 },
  digit: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  hidden: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: "transparent",
    fontSize: 1,
  },
});
