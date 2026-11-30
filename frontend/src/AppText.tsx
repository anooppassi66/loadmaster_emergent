import React from "react";
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";
import { tr, useLang, type Lang } from "./i18n";

/**
 * App-wide typography gate — every Text / TextInput in the product
 * renders through these wrappers so the WHOLE app uses a single font
 * family (Inter). The existing `fontWeight` styles are mapped to the
 * matching bundled Inter cut (400 → Regular, 500 → Medium,
 * 600 → SemiBold, 700+/bold → Bold), so call sites needed zero changes.
 *
 * Non-Inter families (icon glyph fonts, etc.) are preserved untouched.
 */
function resolveFamily(style: TextProps["style"]): string {
  const flat = (StyleSheet.flatten(style) || {}) as TextStyle;
  const fam = flat.fontFamily || "";
  if (fam && !fam.startsWith("Inter") && fam !== "System") return fam;
  switch (String(flat.fontWeight || "400")) {
    case "500":
      return "Inter-Medium";
    case "600":
      return "Inter-SemiBold";
    case "700":
    case "800":
    case "900":
    case "bold":
      return "Inter-Bold";
    default:
      return "Inter-Regular";
  }
}

function withFamily(style: TextProps["style"]) {
  // Sandwich: incoming style wins for every property EXCEPT fontFamily,
  // which is always the resolved Inter cut (or a preserved icon font).
  const family = resolveFamily(style);
  // fontWeight is FORCED to 400 alongside the forced family: each Inter
  // cut (Regular/Medium/SemiBold/Bold) is a separate @font-face family
  // declared at weight normal. If the original fontWeight (600/700/900…)
  // were left in place, the browser tries to match e.g. "Inter-Bold" at
  // weight 900, fails to select the face, and falls back to a generic
  // non-bold font — bold (and Inter) silently broke in the web preview.
  // On native the weight cut is already encoded in the family name, so
  // this changes nothing there.
  return [
    { fontFamily: family },
    style,
    { fontFamily: family, fontWeight: "400" as const },
  ];
}

function translateChildren(children: React.ReactNode, lang: Lang): React.ReactNode {
  if (lang === "en") return children;
  if (typeof children === "string") return tr(children, lang);
  if (Array.isArray(children))
    return children.map((c, i) =>
      // English plural "s" child: translate "payment"+"s" as one word
      // ("5 పేమెంట్లు") and drop the stray "s".
      c === "s" && i > 0 && typeof children[i - 1] === "string"
        ? ""
        : typeof c === "string" && children[i + 1] === "s"
          ? tr(c + "s", lang)
          : typeof c === "string" || Array.isArray(c)
          ? translateChildren(c, lang)
          : c,
    );
  return children;
}

export const AppText = React.forwardRef<RNText, TextProps>(
  function AppText(props, ref) {
    const lang = useLang();
    return (
      <RNText ref={ref} {...props} style={withFamily(props.style)}>
        {translateChildren(props.children, lang)}
      </RNText>
    );
  },
);

export const AppTextInput = React.forwardRef<RNTextInput, TextInputProps>(
  function AppTextInput(props, ref) {
    const lang = useLang();
    // Input font weight is a PER-FIELD design decision (client request,
    // Oct 2026): the wrapper only maps whatever fontWeight the call-site
    // style carries to the matching Inter cut — money/count entries use
    // 600, OTP codes 900, plain text fields 400. No global forcing.
    return (
      <RNTextInput
        ref={ref}
        {...props}
        placeholder={props.placeholder ? tr(props.placeholder, lang) : props.placeholder}
        style={withFamily(props.style)}
      />
    );
  },
);
