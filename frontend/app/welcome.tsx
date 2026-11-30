import React from "react";
import { Pressable, Text as RNText, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { colors, radius, spacing } from "../src/theme";
import { setLang, useLang, type Lang } from "../src/i18n";

const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "te", label: "తెలుగు" },
];

/** First open on a new install: pick a language, then Login (anyone the
 *  Admin already added) or start a new business. Nothing else. */
export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const lang = useLang();

  return (
    <View style={[s.root, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}>
      <View style={s.langRow} testID="welcome-lang">
        {LANGS.map((l) => {
          const on = lang === l.id;
          return (
            <Pressable
              key={l.id}
              testID={`welcome-lang-${l.id}`}
              onPress={() => setLang(l.id, { preLogin: true })}
              style={[s.langBtn, on && s.langBtnOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Text style={[s.langText, on && s.langTextOn]}>{l.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={s.center}>
        <View style={s.logo}>
          <Ionicons name="bus" size={50} color={colors.onBrand} />
        </View>
        {/* Brand name is never translated. */}
        <RNText style={s.brand}>
          Load<RNText style={{ color: colors.brand }}>Master</RNText>
        </RNText>
        <Text style={s.tagline}>Trips, invoices & payments for GSM suppliers</Text>
      </View>

      <View style={s.actions}>
        <Pressable
          testID="welcome-login"
          onPress={() => router.push("/login")}
          style={({ pressed }) => [s.primary, pressed && { opacity: 0.9 }]}
        >
          <Ionicons name="log-in-outline" size={20} color={colors.onBrand} />
          <Text style={s.primaryText}>Login</Text>
        </Pressable>
        <Text style={s.hint}>Admin, Supervisor or Driver</Text>
        <Pressable
          testID="welcome-new-business"
          onPress={() => router.push("/register-admin")}
          style={({ pressed }) => [s.secondary, pressed && { opacity: 0.85 }]}
        >
          <Ionicons name="business-outline" size={20} color={colors.brand} />
          <Text style={s.secondaryText}>Start a New Business</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface, paddingHorizontal: spacing.lg },
  langRow: { flexDirection: "row", alignSelf: "flex-end", backgroundColor: colors.surfaceSecondary, borderRadius: radius.pill, padding: 4 },
  langBtn: { minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  langBtnOn: { backgroundColor: colors.brand },
  langText: { fontSize: 14, fontWeight: "700", color: colors.onSurfaceSecondary },
  langTextOn: { color: colors.onBrand },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  logo: { width: 96, height: 96, borderRadius: 24, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  brand: { fontSize: 30, fontWeight: "800", color: colors.onSurface, marginTop: spacing.md },
  tagline: { fontSize: 15, color: colors.muted, marginTop: spacing.sm, textAlign: "center" },
  actions: { gap: spacing.sm },
  primary: { height: 54, borderRadius: radius.md, backgroundColor: colors.brand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  primaryText: { fontSize: 17, fontWeight: "800", color: colors.onBrand },
  hint: { fontSize: 13, color: colors.muted, textAlign: "center", marginBottom: spacing.sm },
  secondary: { height: 54, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.brand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  secondaryText: { fontSize: 17, fontWeight: "800", color: colors.brand },
});
