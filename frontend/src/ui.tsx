import { useActiveLoading } from "./globalLoading";
import { withRequiredStar } from "./RequiredStar";
import React, { useState } from "react";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  Pressable,
  Platform,
  StyleSheet,
  TextInputProps,
  View,
  ViewProps,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { colors, input, monoFont, radius, spacing, fieldLabelStyle } from "./theme";

type ButtonProps = {
  label: string;
  onPress?: () => void;
  testID?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  disabled?: boolean;
  fullWidth?: boolean;
  icon?: React.ReactNode;
  /** Fixed 48px height, one-line label (shrinks instead of wrapping). */
  singleLine?: boolean;
};

export function Button({
  label,
  onPress,
  testID,
  variant = "primary",
  disabled,
  fullWidth,
  icon,
  singleLine,
}: ButtonProps) {
  // While the Global Loading Popup runs, a button disabled only for the
  // busy state keeps its normal look (taps are blocked by the popup).
  const loadingNow = !!useActiveLoading();
  const palette = getButtonPalette(variant, !!disabled && !loadingNow);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        singleLine && s.btnSingle,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: pressed && !disabled ? 0.85 : 1,
          width: fullWidth ? "100%" : undefined,
        },
      ]}
    >
      {icon}
      <Text
        style={[s.btnLabel, { color: palette.fg }]}
        numberOfLines={singleLine ? 1 : undefined}
        adjustsFontSizeToFit={singleLine}
        minimumFontScale={0.8}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function getButtonPalette(variant: NonNullable<ButtonProps["variant"]>, disabled: boolean) {
  if (disabled) {
    return { bg: colors.surfaceTertiary, fg: colors.muted, border: colors.border };
  }
  switch (variant) {
    case "primary":
      return { bg: colors.brand, fg: colors.onBrand, border: colors.brand };
    case "secondary":
      // One outline standard app-wide: white fill + navy border/text.
      return { bg: colors.surface, fg: colors.brand, border: colors.brand };
    case "ghost":
      return { bg: "transparent", fg: colors.brandPrimary, border: "transparent" };
    case "danger":
      return { bg: colors.error, fg: colors.onError, border: colors.error };
    case "success":
      return { bg: colors.success, fg: colors.onSuccess, border: colors.success };
  }
}

type FieldProps = TextInputProps & {
  label: string;
  testID?: string;
  /** @deprecated Kept for call-site compatibility — ALL inputs now use
   *  one consistent typography (system font, 16px, regular weight) so
   *  placeholders like "Select driver first" match selector text like
   *  "Select driver" exactly. The prop is accepted but ignored. */
  mono?: boolean;
  right?: React.ReactNode;
  error?: string | null;
  /** Read-only captured value — light green, not editable. */
  locked?: boolean;
  /** Per-screen override for the label text style. */
  labelStyle?: object;
  /** Per-screen override for the input wrapper style. */
  inputWrapStyle?: object;
  /** Leading Ionicons name — opts into the registration-style input
   *  (icon, bold label, 14px radius). Screens without it are unchanged. */
  icon?: string;
  /** Fixed text before the input (e.g. "+91" country code). */
  prefix?: string;
  /** Dense 46px variant for bottom-sheet forms. */
  compact?: boolean;
  /** Small grey "Optional" tag beside the label. */
  optional?: boolean;
  /** Fixed input box height (e.g. 48 on long forms). */
  height?: number;
};

export function Field({ label, right, mono: _mono, style, labelStyle, inputWrapStyle, testID, error, locked, editable, icon, prefix, compact, optional, height, ...rest }: FieldProps) {
  // App standard (client request, Nov 2026): a labelled input's
  // placeholder is exactly its label — no "e.g." / sample text.
  if (label && label.trim()) rest.placeholder = label.replace(/\s*\*\s*$/, "").trim();
  // Focus ring (design review, Oct 2026): a 1.5px brand-blue border while
  // the field is active so the user can tell which box they're typing in,
  // even outdoors in glare. Error state still wins over the focus ring.
  const [focused, setFocused] = useState(false);
  // Multi-line boxes (address / notes) grow with the text, up to ~8 lines.
  const [autoH, setAutoH] = useState(0);
  const flat = rest.multiline ? StyleSheet.flatten(style as any) || {} : {};
  const multiMin = (flat.minHeight as number) || input.height - 2;
  const multiMax = (flat.maxHeight as number) || 240;
  return (
    <View style={[s.fieldWrap, icon ? s.proWrap : null, compact ? s.compactWrap : null]}>
      {/* Empty label renders nothing — an empty Text still occupied a
          full line-height and double-spaced forms that draw their own
          label row (e.g. Add Driver → Monthly Salary). */}
      {label ? (
        <Text style={[s.fieldLabel, icon ? s.proLabel : null, compact ? s.compactLabel : null, labelStyle]}>
          {withRequiredStar(label)}
          {optional ? <Text style={s.optionalTag}>  Optional</Text> : null}
        </Text>
      ) : null}
      <View
        style={[
          s.fieldInputWrap,
          icon ? s.proInputWrap : null,
          compact ? s.compactInputWrap : null,
          height && !rest.multiline ? { minHeight: height, height } : null,
          inputWrapStyle,
          focused && !error ? s.fieldInputWrapFocused : null,
          error
            ? { borderColor: colors.error, backgroundColor: colors.errorBg }
            : null,
        ]}
      >
        {icon ? (
          <Ionicons name={icon as any} size={18} color={colors.onSurface} style={[s.proIcon, rest.multiline ? s.proIconTop : null]} />
        ) : null}
        {prefix ? <Text style={[s.fieldInput, s.fieldPrefix, compact ? s.compactInput : null]}>{prefix}</Text> : null}
        <TextInput
          testID={testID}
          placeholderTextColor={colors.muted}
          editable={locked ? false : editable}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            s.fieldInput,
            // Lets the input shrink inside narrow (side-by-side) fields so
            // focusing it never widens the row and scrolls the form sideways.
            { minWidth: 0 },
            compact ? s.compactInput : null,
            style as any,
            rest.multiline && autoH ? { height: Math.min(multiMax, Math.max(multiMin, autoH)) } : null,
          ]}
          {...rest}
          onContentSizeChange={(e) => {
            rest.onContentSizeChange?.(e);
            if (rest.multiline) setAutoH(Math.ceil(e.nativeEvent.contentSize.height));
          }}
          onChange={(e) => {
            rest.onChange?.(e);
            // Web: a textarea's scrollHeight never drops below its current
            // height, so collapse it first to measure the real content.
            const el = (e as any)?.target as HTMLTextAreaElement | undefined;
            if (rest.multiline && Platform.OS === "web" && el && el.style) {
              el.style.height = "auto";
              const h = Math.ceil(el.scrollHeight);
              // Re-apply the clamped height right away: if autoH doesn't
              // change React won't re-render, leaving the box at "auto" (1 row).
              el.style.height = `${Math.min(multiMax, Math.max(multiMin, h))}px`;
              setAutoH(h);
            }
          }}
        />
        {right}
      </View>
      {error ? (
        <Text style={s.errorText} testID={testID ? `${testID}-error` : undefined}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

type SelectRowProps = {
  label: string;
  value?: string;
  placeholder?: string;
  onPress: () => void;
  testID?: string;
  error?: string | null;
  /** Read-only captured value — light green, press disabled. */
  locked?: boolean;
  /** Leading Ionicons name — registration-style row (see Field.icon). */
  icon?: string;
  /** Dense 46px variant for bottom-sheet forms. */
  compact?: boolean;
  /** Show a lock icon on locked rows (opt-in; default shows none). */
  showLock?: boolean;
  /** Small grey "Optional" tag beside the label. */
  optional?: boolean;
  /** Fixed row height (e.g. 48 on long forms). */
  height?: number;
};

export function SelectRow({ label, value, placeholder, onPress, testID, error, locked, icon, compact, showLock, optional, height }: SelectRowProps) {
  return (
    <View style={[s.fieldWrap, icon ? s.proWrap : null, compact ? s.compactWrap : null]}>
      <Text style={[s.fieldLabel, icon ? s.proLabel : null, compact ? s.compactLabel : null]}>
        {withRequiredStar(label)}
        {optional ? <Text style={s.optionalTag}>  Optional</Text> : null}
      </Text>
      <Pressable
        testID={testID}
        onPress={locked ? undefined : onPress}
        style={({ pressed }) => [
          s.fieldInputWrap,
          icon ? s.proInputWrap : null,
          compact ? s.compactInputWrap : null,
          height ? { minHeight: height, height } : null,
          locked && showLock ? { backgroundColor: colors.surfaceSecondary } : null,
          {
            opacity: pressed && !locked ? 0.85 : 1,
          },
          error
            ? { borderColor: colors.error, backgroundColor: colors.errorBg }
            : null,
        ]}
      >
        {icon ? (
          <Ionicons name={icon as any} size={18} color={colors.onSurface} style={s.proIcon} />
        ) : null}
        <Text
          numberOfLines={icon || compact ? 1 : undefined}
          style={[
            s.fieldInput,
            compact ? s.compactInput : null,
            { paddingVertical: 0, color: value ? colors.onSurface : colors.muted },
            compact && value ? { fontWeight: "600" } : null,
          ]}
        >
          {value || placeholder || "Select"}
        </Text>
        {/* Locked rows show NO trailing icon at all — just the plain
            non-editable value (client rule, Oct 2026: no lock icon, no
            green background). */}
        {locked && showLock ? (
          <Ionicons name="lock-closed-outline" size={15} color={colors.muted} style={{ marginLeft: spacing.xs }} />
        ) : !locked && icon ? (
          <Ionicons name="chevron-down" size={18} color={colors.muted} style={{ marginLeft: spacing.sm }} />
        ) : !locked ? (
          <Text style={{ color: colors.muted, fontSize: 18, marginRight: spacing.sm }}>
            ›
          </Text>
        ) : null}
      </Pressable>
      {error ? (
        <Text style={s.errorText} testID={testID ? `${testID}-error` : undefined}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function Card({ style, children, ...rest }: ViewProps) {
  return (
    <View {...rest} style={[s.card, style]}>
      {children}
    </View>
  );
}

export function Chip({
  label,
  tone = "neutral",
  testID,
}: {
  label: string;
  tone?: "neutral" | "success" | "danger" | "info" | "brand";
  testID?: string;
}) {
  const palette = getChipPalette(tone);
  return (
    <View
      testID={testID}
      style={[s.chip, { backgroundColor: palette.bg, borderColor: palette.border }]}
    >
      <Text style={[s.chipText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

function getChipPalette(tone: "neutral" | "success" | "danger" | "info" | "brand") {
  switch (tone) {
    case "success":
      return { bg: colors.successBg, fg: colors.success, border: colors.successBg };
    case "danger":
      return { bg: colors.errorBg, fg: colors.error, border: colors.errorBg };
    case "info":
      return { bg: colors.brandTertiary, fg: colors.info, border: colors.brandSecondary };
    case "brand":
      return { bg: colors.brandSecondary, fg: colors.onBrandSecondary, border: colors.brandSecondary };
    default:
      return { bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary, border: colors.border };
  }
}

/** Centered empty-list placeholder: icon + title + subtitle. */
export function EmptyState({
  icon,
  title,
  subtitle,
  testID,
}: {
  icon?: string;
  title: string;
  subtitle?: string;
  testID?: string;
}) {
  return (
    <View style={emptyStyles.wrap} testID={testID}>
      {icon ? (
        <View style={emptyStyles.iconWrap}>
          <Ionicons name={icon as any} size={28} color={colors.muted} />
        </View>
      ) : null}
      <Text style={emptyStyles.title}>{title}</Text>
      {subtitle ? <Text style={emptyStyles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

const emptyStyles = StyleSheet.create({
  wrap: { alignItems: "center", paddingVertical: spacing.xl * 1.5, paddingHorizontal: spacing.lg },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  title: { fontSize: 15, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  subtitle: { fontSize: 12, color: colors.muted, textAlign: "center", marginTop: 4, lineHeight: 18 },
});

const s = StyleSheet.create({
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 8,
    paddingHorizontal: spacing.lg,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 40,
  },
  // Footer action buttons: fixed 44px, label never wraps.
  btnSingle: { height: 44, minHeight: 44, paddingVertical: 0, paddingHorizontal: spacing.sm, borderRadius: 12 },
  btnLabel: {
    fontSize: 14,
    fontWeight: "500",
    letterSpacing: 0.2,
  },
  fieldWrap: {
    marginBottom: spacing.lg,
  },
  fieldLabel: { ...fieldLabelStyle },
  fieldInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    // One app-wide input standard (theme `input`): 48px, 14px radius, 1px border.
    borderWidth: input.borderWidth,
    borderColor: input.borderColor,
    backgroundColor: colors.surface,
    borderRadius: input.radius,
    paddingHorizontal: spacing.md,
    minHeight: input.height,
  },
  // Registration-style variant (opt-in via the `icon` prop).
  proWrap: { marginBottom: spacing.md },
  // Dense bottom-sheet variant (opt-in via `compact`).
  compactWrap: { marginBottom: spacing.md },
  // Labels: one standard (theme fieldLabelStyle) for every variant.
  compactLabel: {},
  compactInputWrap: { minHeight: input.height, height: input.height, paddingHorizontal: spacing.md - 2 },
  compactInput: { fontSize: 15 },
  fieldPrefix: { flex: 0, flexGrow: 0, marginRight: spacing.sm, fontWeight: "700" },
  proLabel: {},
  proInputWrap: {
    // Icon sits a little in from the edge and close to the text start.
    paddingLeft: spacing.lg,
  },
  proIcon: { marginRight: spacing.sm },
  optionalTag: { fontSize: 12, fontWeight: "500", color: colors.muted, letterSpacing: 0 },
  // Multiline inputs: icon lines up with the FIRST text line, not the middle.
  proIconTop: { alignSelf: "flex-start", marginTop: 15 },
  fieldInputWrapFocused: {
    borderColor: colors.brandPrimary,
    borderWidth: 1.5,
  },
  fieldInput: {
    flex: 1,
    // 16px/500 input text: prevents iOS auto-zoom, and user-entered text
    // (medium) stands apart from 400-weight placeholders.
    fontSize: 16,
    fontWeight: "500",
    // On RN Web (Emergent preview) TextInput renders as an <input>
    // which shows the browser's default black focus outline. Set
    // outlineWidth to 0 so the field's own rounded border is the
    // only focus indicator. `outline*` keys are ignored on native.
    // @ts-expect-error - web-only style
    outlineWidth: 0,
    // @ts-expect-error - web-only style
    outlineStyle: "none",
    color: colors.onSurface,
    // 13 + 20 line + 13 = 46, plus 1px borders = 48 (theme input.height).
    paddingVertical: 13,
  },
  errorText: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignSelf: "flex-start",
  },
  chipText: {
    fontFamily: monoFont,
    fontSize: 11,
    fontWeight: "700",
  },
});
