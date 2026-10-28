import { useLoadingPopup } from "./globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import React, { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import { useAuth } from "./auth";
import { updateUser } from "./store";
import { SECURITY_QUESTIONS } from "./types";
import { ActionSheet } from "./ActionSheet";
import { useToast } from "./Toast";

/**
 * RecoveryGate — one-time blocking overlay that forces users without a
 * recovery question to set one before entering the app.
 *
 * Why: without a recovery question the self-serve Forgot-PIN flow can't
 * work for that user; they'd have to bother their admin every time.
 * Prompting once at first login solves that permanently.
 *
 * Rules:
 *  - Only shown for admins & supervisors (super_admin gets one during
 *    onboarding).
 *  - Cannot be dismissed by tapping outside or a back button — the user
 *    must finish saving OR sign out.
 *  - Runs inside AuthGate so it never appears on the Login / Register
 *    / Forgot-PIN screens.
 */
export function RecoveryGate({ children }: { children: React.ReactNode }) {
  const { user, refresh } = useAuth();
  const toast = useToast();

  const [q, setQ] = useState<string>(SECURITY_QUESTIONS[0]);
  const [a, setA] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Saving...");
  const [err, setErr] = useState<string | undefined>(undefined);

  const needsSetup =
    !!user &&
    (user.role === "admin" || user.role === "supervisor") &&
    !user.securityQuestion;

  // Reset the picker whenever a fresh user comes in.
  useEffect(() => {
    if (needsSetup) {
      setQ(SECURITY_QUESTIONS[0]);
      setA("");
      setErr(undefined);
    }
  }, [needsSetup, user?.id]);

  const onSave = async () => {
    if (!user) return;
    const answer = a.trim();
    if (!answer) {
      setErr("Answer is required so you can recover your PIN later");
      return;
    }
    setBusy(true);
    try {
      await updateUser(user.id, {
        securityQuestion: q,
        securityAnswer: answer,
      } as any);
      await refresh();
      toast.show("Recovery question saved");
    } catch (e: any) {
      setErr(e?.message || "Could not save recovery question");
    } finally {
      setBusy(false);
    }
  };

  if (!needsSetup) return <>{children}</>;

  return (
    <View style={{ flex: 1 }}>
      {children}
      <View style={styles.root}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <KeyboardAwareScrollView
            bottomOffset={24}
            contentContainerStyle={styles.center}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.card}>
              <View style={styles.iconWrap}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={22}
                  color={colors.brandPrimary}
                />
              </View>
              <Text style={styles.title}>Set a recovery question</Text>
              <Text style={styles.subtitle}>
                Hi {user?.name?.split(" ")[0] || "there"} — please set a
                recovery question so you can reset your own PIN later
                without asking anyone.
              </Text>

              <Text style={styles.fieldLabel}>Question</Text>
              <Pressable
                testID="recovery-gate-question"
                onPress={() => setPickerOpen(true)}
                style={styles.select}
              >
                <Text style={styles.selectText} numberOfLines={2}>
                  {q}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>

              <Text style={styles.fieldLabel}>Answer</Text>
              <TextInput
                testID="recovery-gate-answer"
                value={a}
                onChangeText={(t) => {
                  setA(t);
                  if (err) setErr(undefined);
                }}
                placeholder="Something only you would know"
                placeholderTextColor={colors.muted}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {err ? <Text style={styles.errText}>{err}</Text> : null}

              <Pressable
                testID="recovery-gate-save"
                onPress={onSave}
                disabled={busy}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.primaryBtnText}>
                  {"Save & Continue"}
                </Text>
              </Pressable>

              <Text style={styles.foot}>
                We use this only to verify you if you ever forget your PIN.
                Nobody else can see the answer.
              </Text>
            </View>
          </KeyboardAwareScrollView>
        </KeyboardAvoidingView>
      </View>

      <ActionSheet
        testID="recovery-gate-q-sheet"
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Pick a recovery question"
        actions={SECURITY_QUESTIONS.map((opt) => ({
          key: opt,
          label: opt,
          onPress: () => {
            setQ(opt);
            setPickerOpen(false);
          },
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
  },
  center: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  iconWrap: {
    alignSelf: "center",
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 20,
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  subtitle: {
    marginTop: 6,
    marginBottom: spacing.lg,
    fontSize: 13,
    color: colors.onSurfaceSecondary,
    textAlign: "center",
    lineHeight: 18,
    fontWeight: "600",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 8,
    marginTop: spacing.sm,
  },
  select: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  selectText: {
    flex: 1,
    color: colors.onSurface,
    fontSize: 14,
    fontWeight: "700",
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontSize: 15,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  errText: {
    marginTop: 6,
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
  },
  primaryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.brand,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.2,
  },
  foot: {
    marginTop: spacing.md,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 15,
  },
});
