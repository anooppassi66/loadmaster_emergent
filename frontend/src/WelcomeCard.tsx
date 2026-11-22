import React, { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";

const dismissKey = (uid: string) => `gsm:welcome_dismissed:${uid}`;

const STEPS: { icon: string; title: string; sub: string }[] = [
  { icon: "cube-outline", title: "Loading point", sub: "Pick the material and where it is loaded" },
  { icon: "car-outline", title: "Assign vehicle", sub: "Choose the vehicle and driver for the trip" },
  { icon: "location-outline", title: "Delivery site", sub: "Record quantity and delivery proof" },
  { icon: "wallet-outline", title: "Invoice & payment", sub: "Bill the customer and track payments" },
];

/** Home welcome card for new admins — shown until the first trip exists
 *  (or the user closes it). "How it works" opens a 4-step guide sheet. */
export function WelcomeCard({ userId }: { userId: string }) {
  const router = useRouter();
  const [hidden, setHidden] = useState(true);
  const [guide, setGuide] = useState(false);
  // Explicit 3:1 height (aspectRatio alone is unreliable on web).
  const imgH = Math.round((useWindowDimensions().width - spacing.lg * 2) / 3);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(dismissKey(userId))
      .then((v) => alive && setHidden(!!v))
      .catch(() => alive && setHidden(false));
    return () => {
      alive = false;
    };
  }, [userId]);

  if (hidden) return null;
  return (
    <View style={s.card} testID="home-welcome-card">
      <Image
        source={require("../assets/images/welcome-journey.webp")}
        style={[s.img, { height: imgH }]}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
      <Pressable
        testID="home-welcome-close"
        onPress={() => {
          setHidden(true);
          AsyncStorage.setItem(dismissKey(userId), "1").catch(() => {});
        }}
        hitSlop={8}
        style={s.close}
        accessibilityLabel="Close welcome card"
      >
        <Ionicons name="close" size={16} color={colors.onSurface} />
      </Pressable>
      <View style={s.body}>
        <Text style={s.title}>Welcome to LoadMaster</Text>
        <Text style={s.sub}>Track every load from quarry to customer, then bill and collect.</Text>
        <View style={s.btnRow}>
          <Pressable
            testID="home-welcome-first-trip"
            onPress={() => router.push("/create-new-trip")}
            style={({ pressed }) => [s.primary, pressed && { opacity: 0.85 }]}
          >
            <Text style={s.primaryText} numberOfLines={1}>Create first trip</Text>
          </Pressable>
          <Pressable
            testID="home-welcome-how"
            onPress={() => setGuide(true)}
            style={({ pressed }) => [s.secondary, pressed && { opacity: 0.85 }]}
          >
            <Text style={s.secondaryText} numberOfLines={1}>How it works</Text>
          </Pressable>
        </View>
      </View>
      <HowItWorksSheet visible={guide} onClose={() => setGuide(false)} />
    </View>
  );
}

export function HowItWorksSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="how-backdrop" />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm }]} testID="how-it-works-sheet">
          <View style={s.grabber} />
          <Text style={s.sheetTitle}>How LoadMaster works</Text>
          <ScrollView>
            {STEPS.map((st, i) => (
              <View key={st.title} style={s.step} testID={`how-step-${i + 1}`}>
                <View style={s.rail}>
                  <View style={[s.stepIcon, i === STEPS.length - 1 && { backgroundColor: colors.success }]}>
                    <Ionicons name={st.icon as any} size={18} color={colors.onBrand} />
                  </View>
                  {i < STEPS.length - 1 ? <View style={s.line} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: spacing.lg }}>
                  <Text style={s.stepNo}>STEP {i + 1}</Text>
                  <Text style={s.stepTitle}>{st.title}</Text>
                  <Text style={s.stepSub}>{st.sub}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <Pressable testID="how-close" onPress={onClose} style={({ pressed }) => [s.gotIt, pressed && { opacity: 0.85 }]}>
            <Text style={s.primaryText}>Got it</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  img: { width: "100%", backgroundColor: colors.surfaceSecondary },
  close: {
    position: "absolute",
    top: spacing.xs,
    right: spacing.xs,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { padding: spacing.md },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 4, lineHeight: 18 },
  btnRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  primary: { flex: 1, height: 44, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  primaryText: { color: colors.onBrand, fontSize: 14, fontWeight: "800" },
  secondary: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: colors.brandPrimary, fontSize: 14, fontWeight: "800" },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    maxHeight: "85%",
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.md },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.lg },
  step: { flexDirection: "row", gap: spacing.md },
  rail: { alignItems: "center", width: 36 },
  stepIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  line: { flex: 1, width: 2, backgroundColor: colors.warning, marginVertical: 4 },
  stepNo: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.6 },
  stepTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
  stepSub: { fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 2 },
  gotIt: { height: 48, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: spacing.sm },
});
