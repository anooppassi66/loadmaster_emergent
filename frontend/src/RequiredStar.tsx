import React from "react";
import { AppText as Text } from "./AppText";
import { colors } from "./theme";

/** App-wide required marker: one red "*" after the label text. */
export function RequiredStar() {
  return <Text style={{ color: colors.error, fontWeight: "600" }}> *</Text>;
}

/** Renders a label string, turning a trailing "*" into the red RequiredStar. */
export function withRequiredStar(label: React.ReactNode): React.ReactNode {
  if (typeof label !== "string") return label;
  const m = label.match(/^(.*?)\s*\*\s*$/);
  if (!m) return label;
  return (
    <>
      {m[1]}
      <RequiredStar />
    </>
  );
}
