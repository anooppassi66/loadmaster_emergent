import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import React, { useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, monoFont, spacing } from "./theme";
import { formatDate } from "./dateFormat";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function fmt(d: Date): string {
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

function parse(text: string): Date | null {
  // Accept both separators so a pasted DD/MM/YYYY value still parses.
  const m = text.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!m) return null;
  const d = new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  return isNaN(d.getTime()) ? null : d;
}

export function DateField({
  label,
  value,
  onChange,
  testID,
  locked,
  error,
  icon,
  compact,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  testID?: string;
  /** Read-only captured date — light green, picker disabled. */
  locked?: boolean;
  /** Inline red error — same treatment as Field / SelectRow. */
  error?: string;
  /** Leading Ionicons name — registration-style row (matches Field.icon). */
  icon?: string;
  /** Registration-style box with NO icon and NO 📅 (tight side-by-side rows). */
  compact?: boolean;
}) {
  const pro = !!icon || !!compact;
  const [open, setOpen] = useState(false);
  const currentDate = parse(value) || new Date();

  const handleNativeChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === "android") {
      // Android auto-dismisses; close and update
      setOpen(false);
    }
    if (event.type === "dismissed") {
      if (Platform.OS === "ios") setOpen(false);
      return;
    }
    if (selected) onChange(fmt(selected));
  };

  if (Platform.OS === "web") {
    // Convert DD-MM-YYYY <-> YYYY-MM-DD for the hidden native picker.
    // The transparent <input type="date"> overlays the whole row and
    // opens the browser calendar on tap; the visible text ALWAYS shows
    // DD Mon YYYY regardless of the browser's locale.
    const toWeb = (v: string) => {
      const d = parse(v);
      if (!d) return "";
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
    const fromWeb = (v: string) => {
      const m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      if (!m) return null;
      return new Date(
        parseInt(m[1], 10),
        parseInt(m[2], 10) - 1,
        parseInt(m[3], 10),
      );
    };
    return (
      <View style={[s.wrap, pro ? s.proWrap : null]}>
        <Text style={[s.label, pro ? s.proLabel : null]}>{label}</Text>
        <View
          style={[
            s.inputWrap,
            pro ? s.proInputWrap : null,
            locked ? s.inputWrapLocked : null,
            error ? s.inputWrapError : null,
          ]}
        >
          {icon ? (
            <Ionicons name={icon as any} size={18} color={colors.onSurface} style={{ marginRight: spacing.sm }} />
          ) : null}
          <Text style={[s.value, pro ? s.proValue : null]} numberOfLines={1}>
            {value ? formatDate(value) : "Select date"}
          </Text>
          {pro ? null : (
            <Ionicons
              name={locked ? "lock-closed-outline" : "calendar-outline"}
              size={18}
              color={colors.muted}
              style={s.chev}
            />
          )}
          {!locked ? (
            /* @ts-ignore React Native Web accepts native input */
            <input
              data-testid={testID}
              type="date"
              value={toWeb(value)}
              onChange={(e: any) => {
                const d = fromWeb(e.target.value);
                if (d) onChange(fmt(d));
              }}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: "100%",
                height: "100%",
                opacity: 0,
                cursor: "pointer",
                border: "none",
                padding: 0,
                margin: 0,
              }}
            />
          ) : null}
        </View>
        {error ? (
          <Text
            style={s.errorText}
            testID={testID ? `${testID}-error` : undefined}
          >
            {error}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[s.wrap, pro ? s.proWrap : null]}>
      <Text style={[s.label, pro ? s.proLabel : null]}>{label}</Text>
      <Pressable
        testID={testID}
        onPress={() => {
          if (!locked) setOpen(true);
        }}
        style={({ pressed }) => [
          s.inputWrap,
          pro ? s.proInputWrap : null,
          locked ? s.inputWrapLocked : null,
          error ? s.inputWrapError : null,
          pressed && !locked && { opacity: 0.85 },
        ]}
      >
        {icon ? (
          <Ionicons name={icon as any} size={18} color={colors.onSurface} style={{ marginRight: spacing.sm }} />
        ) : null}
        <Text style={[s.value, pro ? s.proValue : null]} numberOfLines={1}>
          {value ? formatDate(value) : "Select date"}
        </Text>
        {pro ? null : (
          <Ionicons
            name={locked ? "lock-closed-outline" : "calendar-outline"}
            size={18}
            color={colors.muted}
            style={s.chev}
          />
        )}
      </Pressable>
      {error ? (
        <Text
          style={s.errorText}
          testID={testID ? `${testID}-error` : undefined}
        >
          {error}
        </Text>
      ) : null}
      {open ? (
        <DateTimePicker
          value={currentDate}
          mode="date"
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={handleNativeChange}
        />
      ) : null}
      {Platform.OS === "ios" && open ? (
        <Pressable onPress={() => setOpen(false)} style={s.iosDone}>
          <Text style={s.iosDoneText}>Done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: {
    // Design review (Oct 2026): same rhythm as the shared Field —
    // 13px sentence-case medium, 8px gap, no uppercase.
    fontSize: 13,
    fontWeight: "500",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.sm,
    letterSpacing: 0.2,
  },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    minHeight: 52,
  },
  inputWrapLocked: {
    backgroundColor: colors.successBg,
    borderColor: "#A7F3D0",
  },
  inputWrapError: {
    borderColor: colors.error,
    backgroundColor: colors.errorBg,
  },
  errorText: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
  },
  value: {
    flex: 1,
    fontFamily: monoFont,
    // Same as the shared Field input text (16px/500) — was heavier before.
    fontSize: 16,
    fontWeight: "500",
    color: colors.onSurface,
  },
  proWrap: { marginBottom: spacing.md },
  proLabel: { fontWeight: "800", color: colors.onSurface, letterSpacing: 0 },
  proInputWrap: { borderColor: colors.border, borderRadius: 14 },
  proValue: { fontFamily: undefined },
  chev: { marginLeft: spacing.sm },
  iosDone: {
    alignSelf: "flex-end",
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    marginTop: 4,
  },
  iosDoneText: { color: colors.brandPrimary, fontWeight: "700" },
});
