import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { colors, spacing } from "./theme";

/** Shown while the app restores the session — continues the native
 *  splash (same white + logo) so there is never a blank screen. A small
 *  spinner appears only if loading takes longer than 1.5 s. */
export function BootLoader() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <View style={s.root} testID="boot-loader">
      <View style={s.logo}>
        {/* Text mark, not an icon glyph: this shows before icon fonts load. */}
        <Text style={s.mark}>LM</Text>
      </View>
      <View style={s.spinner}>{slow ? <ActivityIndicator color={colors.brand} /> : null}</View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  logo: { width: 96, height: 96, borderRadius: 24, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  mark: { fontSize: 36, fontWeight: "900", color: colors.onBrand, letterSpacing: 1 },
  spinner: { height: 24, marginTop: spacing.lg },
});
