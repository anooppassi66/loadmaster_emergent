import DateTimePicker from "@react-native-community/datetimepicker";
import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, input, spacing, fieldLabelStyle } from "./theme";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
/** "26 Nov 2026" — same on every platform/browser. */
export const fmtDayMonYear = (d: Date) => `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

/**
 * Tap-only date box: tap anywhere → calendar opens; the picked day shows
 * as "26 Nov 2026". `value` is a Date or null; `minDate` blocks past days.
 */
export function PickDateField({
  label,
  value,
  onChange,
  minDate,
  testID,
}: {
  label: string;
  value: Date | null;
  onChange: (d: Date) => void;
  minDate?: Date;
  testID?: string;
}) {
  const [open, setOpen] = useState(false);
  // Narrow phones: smaller text so "26 Nov 2026" fits a half-width box.
  const narrow = useWindowDimensions().width < 360;
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return (
    <View style={s.wrap}>
      <Text style={s.label}>{label}</Text>
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        accessibilityLabel={`${label}, ${value ? "change date" : "select date"}`}
        style={({ pressed }) => [s.box, pressed && { opacity: 0.85 }]}
      >
        <Text style={[s.text, narrow && { fontSize: 13.5 }, !value && { color: colors.muted }]} numberOfLines={1} testID={testID ? `${testID}-value` : undefined}>
          {value ? fmtDayMonYear(value) : "Select date"}
        </Text>
        <Ionicons name="calendar-outline" size={narrow ? 17 : 20} color={colors.brand} />
        {Platform.OS === "web" ? (
          /* @ts-ignore React Native Web accepts native input */
          <input
            data-testid={testID ? `${testID}-input` : undefined}
            type="date"
            min={minDate ? iso(minDate) : undefined}
            value={value ? iso(value) : ""}
            onClick={(e: any) => e.currentTarget.showPicker?.()}
            onChange={(e: any) => {
              const m = String(e.target.value).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
              if (m) onChange(new Date(+m[1], +m[2] - 1, +m[3]));
            }}
            style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: "none", padding: 0, margin: 0 }}
          />
        ) : null}
      </Pressable>
      {open && Platform.OS !== "web" ? (
        <DateTimePicker
          value={value || minDate || new Date()}
          mode="date"
          minimumDate={minDate}
          display={Platform.OS === "ios" ? "inline" : "default"}
          onChange={(ev, sel) => {
            if (Platform.OS === "android" || ev.type === "dismissed") setOpen(false);
            if (ev.type !== "dismissed" && sel) {
              onChange(sel);
              if (Platform.OS === "ios") setOpen(false);
            }
          }}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: { ...fieldLabelStyle },
  box: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 48,
    paddingHorizontal: spacing.md,
    borderWidth: input.borderWidth,
    borderColor: input.borderColor,
    borderRadius: input.radius,
    backgroundColor: colors.surface,
  },
  text: { flexShrink: 1, fontSize: 16, fontWeight: "500", color: colors.onSurface },
});
