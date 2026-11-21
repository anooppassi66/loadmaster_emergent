import DateTimePicker from "@react-native-community/datetimepicker";
import React, { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { colors, spacing } from "./theme";
import { formatDate } from "./dateFormat";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function fmt(d: Date): string {
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

function parse(text: string): Date | null {
  // Accept both separators so a pasted DD/MM/YYYY value still parses.
  const m = (text || "").trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!m) return null;
  const d = new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  return isNaN(d.getTime()) ? null : d;
}

/** DD-MM-YYYY (stored) → DD/MM/YYYY (typed). */
function toSlash(v: string): string {
  const d = parse(v);
  return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : "";
}

function mask(t: string): string {
  const digits = t.replace(/\D/g, "").slice(0, 8);
  if (digits.length > 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

/** Full 8-digit DD/MM/YYYY that is a real calendar day, else null. */
function parseTyped(masked: string): Date | null {
  const digits = masked.replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const d = parse(masked);
  return d && pad(d.getDate()) === digits.slice(0, 2) && pad(d.getMonth() + 1) === digits.slice(2, 4) ? d : null;
}

/**
 * Bare typeable date box: type DD/MM/YYYY (slashes added automatically,
 * number keypad) or tap the calendar icon to pick. Value in/out is
 * DD-MM-YYYY. Display everywhere else (lists, PDFs) stays "20 Nov 2026".
 */
export function DateTextInput({
  value,
  onChange,
  testID,
  icon,
  hasError,
  style,
  fontSize = 16,
}: {
  value: string;
  onChange: (v: string) => void;
  testID?: string;
  /** Leading Ionicons name. */
  icon?: string;
  hasError?: boolean;
  style?: StyleProp<ViewStyle>;
  fontSize?: number;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(toSlash(value));
  const [bad, setBad] = useState(false);
  // Half-width rows (two dates side by side): tighter font, no leading icon.
  const [narrow, setNarrow] = useState(false);
  const current = parse(value) || new Date();

  useEffect(() => {
    // Sync when the value changes from outside (picker / auto-suggest).
    setText((cur) => (parse(cur)?.getTime() === parse(value)?.getTime() ? cur : toSlash(value)));
  }, [value]);

  const pick = (d: Date) => {
    setBad(false);
    setText(toSlash(fmt(d)));
    onChange(fmt(d));
  };

  const onType = (t: string) => {
    const m = mask(t);
    setText(m);
    const full = m.replace(/\D/g, "").length === 8;
    const d = parseTyped(m);
    setBad(full && !d);
    if (d) onChange(fmt(d));
  };

  return (
    <View>
      <View
        onLayout={(e) => setNarrow(e.nativeEvent.layout.width < 190)}
        style={[s.box, style, narrow ? s.boxNarrow : null, hasError || bad ? s.boxError : null]}
      >
        {icon && !narrow && !icon.startsWith("calendar") ? <Ionicons name={icon as any} size={18} color={colors.onSurface} style={{ marginRight: spacing.sm }} /> : null}
        <TextInput
          testID={testID}
          value={text}
          onChangeText={onType}
          onBlur={() => {
            // Half-typed or impossible date → back to the last valid value.
            if (!parseTyped(text)) {
              setText(toSlash(value));
              setBad(false);
            }
          }}
          placeholder="DD/MM/YYYY"
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          maxLength={10}
          style={[s.input, { fontSize }, narrow ? s.inputNarrow : null, Platform.OS === "web" ? ({ outlineWidth: 0 } as any) : null]}
        />
        <Pressable
          testID={testID ? `${testID}-cal` : undefined}
          onPress={() => setOpen(true)}
          hitSlop={narrow ? { top: 6, bottom: 6, left: 4, right: 8 } : 6}
          style={[s.calBtn, narrow ? s.calBtnNarrow : null]}
          accessibilityLabel="Open calendar"
        >
          <Ionicons name="calendar-outline" size={20} color={colors.muted} />
          {Platform.OS === "web" ? (
            /* @ts-ignore React Native Web accepts native input */
            <input
              data-testid={testID ? `${testID}-cal-input` : undefined}
              type="date"
              value={parse(value) ? `${current.getFullYear()}-${pad(current.getMonth() + 1)}-${pad(current.getDate())}` : ""}
              onChange={(e: any) => {
                const m = String(e.target.value).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
                if (m) pick(new Date(+m[1], +m[2] - 1, +m[3]));
              }}
              style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: "none", padding: 0, margin: 0 }}
            />
          ) : null}
        </Pressable>
      </View>
      {bad ? <Text style={s.errorText}>Enter a valid date (DD/MM/YYYY)</Text> : null}
      {open && Platform.OS !== "web" ? (
        <DateTimePicker
          value={current}
          mode="date"
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={(ev, sel) => {
            if (Platform.OS === "android") setOpen(false);
            if (ev.type === "dismissed") {
              if (Platform.OS === "ios") setOpen(false);
              return;
            }
            if (sel) pick(sel);
          }}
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

export function DateField({
  label,
  value,
  onChange,
  testID,
  locked,
  error,
  icon,
  compact,
  height,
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
  /** Registration-style box (tight side-by-side rows). */
  compact?: boolean;
  /** Fixed box height (e.g. 48 on long forms). */
  height?: number;
}) {
  const pro = !!icon || !!compact;
  return (
    <View style={[s.wrap, pro ? s.proWrap : null]}>
      <Text style={[s.label, pro ? s.proLabel : null]}>{label}</Text>
      {locked ? (
        <View testID={testID} style={[s.box, pro ? s.proBox : null, s.boxLocked]}>
          {icon ? <Ionicons name={icon as any} size={18} color={colors.onSurface} style={{ marginRight: spacing.sm }} /> : null}
          <Text style={s.lockedText} numberOfLines={1}>
            {value ? formatDate(value) : "—"}
          </Text>
          <Ionicons name="lock-closed-outline" size={18} color={colors.muted} />
        </View>
      ) : (
        <DateTextInput
          value={value}
          onChange={onChange}
          testID={testID}
          icon={icon}
          hasError={!!error}
          style={[pro ? s.proBox : null, height ? { minHeight: height, height } : null]}
        />
      )}
      {error ? (
        <Text style={s.errorText} testID={testID ? `${testID}-error` : undefined}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.sm,
    letterSpacing: 0.2,
  },
  box: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
    borderRadius: 8,
    paddingLeft: spacing.md,
    paddingRight: 4,
    minHeight: 52,
  },
  proBox: { borderColor: colors.border, borderRadius: 14, paddingLeft: spacing.lg },
  boxLocked: { backgroundColor: colors.successBg, borderColor: "#A7F3D0", paddingRight: spacing.md },
  boxError: { borderColor: colors.error, backgroundColor: colors.errorBg },
  input: {
    flex: 1,
    minWidth: 0,
    width: "100%",
    paddingVertical: 0,
    alignSelf: "stretch",
    // Same as the shared Field input: 16px / 500 (Inter-Medium).
    fontWeight: "500",
    color: colors.onSurface,
    letterSpacing: 0,
  },
  lockedText: { flex: 1, fontSize: 16, fontWeight: "500", color: colors.onSurface },
  boxNarrow: { paddingLeft: spacing.md, paddingRight: 0 },
  inputNarrow: { letterSpacing: 0 },
  calBtnNarrow: { width: 32 },
  calBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  errorText: { color: colors.error, fontSize: 12, fontWeight: "600", marginTop: 6 },
  proWrap: { marginBottom: spacing.md },
  proLabel: { fontWeight: "800", color: colors.onSurface, letterSpacing: 0 },
  iosDone: { alignSelf: "flex-end", paddingHorizontal: spacing.md, paddingVertical: 8, marginTop: 4 },
  iosDoneText: { color: colors.brandPrimary, fontWeight: "700" },
});
