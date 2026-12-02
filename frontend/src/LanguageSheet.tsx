import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { PickerModal } from "./Picker";
import { useToast } from "./Toast";
import { LANGS, setLang, useLang, useNeedsLangChoice, type Lang } from "./i18n";
import { useAuth } from "./auth";
import { colors, spacing } from "./theme";

/** English / తెలుగు bottom sheet — saves for the signed-in user only. */
export function LanguageSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const lang = useLang();
  const toast = useToast();
  return (
    <PickerModal
      testID="language-sheet"
      visible={visible}
      onClose={onClose}
      title="Language / భాష"
      selectedId={lang}
      options={LANGS.map((l) => ({ id: l.id, label: l.label, ...(l.id !== "en" ? { hint: l.hint } : {}) }))}
      onSelect={(id) => {
        if (id === lang) return;
        setLang(id as Lang);
        toast.success("Language changed");
      }}
    />
  );
}

/** One-time "Choose your language" for a Driver/Supervisor's first sign-in. */
export function FirstLanguagePrompt() {
  const { user } = useAuth();
  const needs = useNeedsLangChoice();
  if (!user || !needs) return null;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={s.backdrop}>
        <View style={s.card} testID="first-lang-prompt">
          <Text style={s.title}>మీ భాష ఎంచుకోండి</Text>
          <Text style={s.sub}>Choose your language</Text>
          <View style={s.row}>
            {LANGS.map((l) => (
              <Pressable
                key={l.id}
                testID={`first-lang-${l.id}`}
                onPress={() => setLang(l.id)}
                style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
              >
                <Text style={s.btnText}>{l.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.hint}>You can change it anytime from your profile.</Text>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", alignItems: "center", justifyContent: "center", padding: spacing.lg },
  card: { width: "100%", maxWidth: 380, backgroundColor: colors.surface, borderRadius: 20, padding: spacing.lg, alignItems: "center" },
  title: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 14, color: colors.muted, marginTop: 2 },
  row: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg, alignSelf: "stretch" },
  btn: { flex: 1, height: 52, borderRadius: 14, borderWidth: 1, borderColor: colors.brand, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  btnText: { fontSize: 16, fontWeight: "800", color: colors.brand },
  hint: { fontSize: 12, color: colors.muted, marginTop: spacing.md, textAlign: "center" },
});
