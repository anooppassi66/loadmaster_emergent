import { useLoadingPopup } from "../src/globalLoading";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { colors, radius, spacing } from "../src/theme";
import { Button } from "../src/ui";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { signOut } from "../src/store";
import {
  apiBillingConfig,
  apiBillingCreateLink,
  apiBillingOrderStatus,
  apiGetSubscriptionPlans,
  plansForBiz,
  type SubPlanInfo,
} from "../src/api";
import { fmtRupees, planValidity } from "../src/PlanPickerSheet";
import { summarizeSubscription } from "../src/SubscriptionManager";
import {
  clearSubscriptionStatus,
  refreshSubscriptionStatus,
  useSubscriptionStatus,
} from "../src/subscriptionStatus";

const PENDING_KEY = "gsm:pending_order";
const fmtDate = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

/** Shown when the plan has ended — the only screen available until a
 *  paid plan is active (backend blocks business APIs too). */
export default function SubscribeScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { user, refresh } = useAuth();
  const sub = useSubscriptionStatus();
  const [plans, setPlans] = useState<SubPlanInfo[]>([]);
  const [payEnabled, setPayEnabled] = useState<boolean | null>(null);
  const [sel, setSel] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  // One popup for the whole payment (create link → checkout → confirm).
  useLoadingPopup(busy, busy === "check" ? "Checking payment..." : "Processing payment...");
  const [pendingOrder, setPendingOrder] = useState<string | null>(null);
  const isAdmin = user?.role === "admin";

  useEffect(() => {
    apiGetSubscriptionPlans()
      .then((r) => {
        // Only plans of this Admin's Business Type.
        const paid = plansForBiz(r.plans || [], user?.businessType).filter((p) => p.price > 0);
        setPlans(paid);
        setSel((cur) => cur || paid.find((p) => p.recommended)?.key || paid[0]?.key || "");
      })
      .catch(() => {});
    apiBillingConfig()
      .then((c) => setPayEnabled(c.enabled))
      .catch(() => setPayEnabled(false));
    AsyncStorage.getItem(PENDING_KEY).then((v) => setPendingOrder(v));
  }, [user?.businessType]);

  // Back to the app the moment the plan is active again.
  useEffect(() => {
    if (user && !sub.blocked) router.replace("/(tabs)");
  }, [sub.blocked, user, router]);

  const checkOrder = useCallback(
    async (orderId: string, quiet = false) => {
      const r = await apiBillingOrderStatus(orderId);
      if (r.status === "activated") {
        await AsyncStorage.removeItem(PENDING_KEY);
        setPendingOrder(null);
        toast.success(`${r.planName || "Plan"} activated — welcome back!`);
        await refreshSubscriptionStatus(user);
        return true;
      }
      if (!quiet) {
        toast.show(
          r.status === "created"
            ? "Payment not received yet. If you paid, wait a minute and check again."
            : `Payment ${r.status}. Please try again.`,
          "error",
        );
      }
      return false;
    },
    [toast, user],
  );

  const pay = async () => {
    if (!sel) return;
    setBusy("pay");
    try {
      const { orderId, url } = await apiBillingCreateLink(sel);
      await AsyncStorage.setItem(PENDING_KEY, orderId);
      setPendingOrder(orderId);
      // Popup only while opening checkout — confirmation polls quietly
      // so the screen (and "Check payment status") stays usable.
      setBusy(null);
      await WebBrowser.openBrowserAsync(url);
      // Poll — the browser may close before Razorpay confirms.
      for (let i = 0; i < 8; i++) {
        if (await checkOrder(orderId, true)) return;
        await new Promise((r) => setTimeout(r, 2500));
      }
      toast.show("Payment is still pending. Tap 'Check payment status' after paying.", "error");
    } catch (e: any) {
      toast.show(e?.message || "Could not start payment", "error");
    } finally {
      setBusy(null);
    }
  };

  const logout = async () => {
    await clearSubscriptionStatus();
    await signOut();
    await refresh();
    router.replace("/login");
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}>
        <View style={styles.hero} testID="subscribe-hero">
          <Ionicons name="lock-closed" size={28} color={colors.error} />
          <Text style={styles.title}>
            {isAdmin ? "Your plan has ended" : "Business subscription expired"}
          </Text>
          <Text style={styles.sub}>
            {isAdmin
              ? `${sub.planName || summarizeSubscription(user).planLabel || "Your plan"}${sub.expiresAt ? ` ended on ${fmtDate(sub.expiresAt)}` : " has ended"}. Choose a plan to continue. All your business data is safe and comes back as soon as the plan is active.`
              : "Your Admin's plan has ended. Please ask your Admin to renew the subscription to continue."}
          </Text>
        </View>

        {isAdmin ? (
          <>
            <Text style={styles.section}>Choose a plan</Text>
            {plans.length === 0 ? (
              <ActivityIndicator color={colors.brandPrimary} style={{ marginVertical: spacing.lg }} />
            ) : (
              plans.map((p) => {
                const active = p.key === sel;
                return (
                  <Pressable
                    key={p.key}
                    testID={`subscribe-plan-${p.key}`}
                    onPress={() => setSel(p.key)}
                    style={[styles.card, active && styles.cardActive]}
                  >
                    <Ionicons
                      name={active ? "radio-button-on" : "radio-button-off"}
                      size={22}
                      color={active ? colors.brandPrimary : colors.muted}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{p.displayName}</Text>
                      <Text style={styles.meta}>
                        Valid for {planValidity(p)}
                        {p.description ? ` · ${p.description}` : ""}
                      </Text>
                    </View>
                    <Text style={styles.price}>{fmtRupees(p.price)}</Text>
                  </Pressable>
                );
              })
            )}
            {payEnabled === false ? (
              <Text style={styles.note} testID="subscribe-pay-off">
                Online payment is not set up yet. Please contact the Super Admin to renew your plan.
              </Text>
            ) : null}
            <Button
              testID="subscribe-pay"
              label={"Pay & Activate"}
              onPress={pay}
              disabled={!sel || !payEnabled || !!busy}
              fullWidth
            />
            {pendingOrder ? (
              <Pressable
                testID="subscribe-check"
                onPress={async () => {
                  setBusy("check");
                  try {
                    await checkOrder(pendingOrder);
                  } catch (e: any) {
                    toast.show(e?.message || "Could not check payment", "error");
                  } finally {
                    setBusy(null);
                  }
                }}
                style={styles.linkBtn}
              >
                <Text style={styles.linkText}>
                  {"Check payment status"}
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : null}

        <Pressable testID="subscribe-logout" onPress={logout} style={styles.linkBtn}>
          <Text style={[styles.linkText, { color: colors.muted }]}>Log out</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  hero: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  title: { fontSize: 20, fontWeight: "900", color: colors.onSurface, textAlign: "center" },
  sub: { fontSize: 13.5, color: colors.onSurfaceSecondary, textAlign: "center", lineHeight: 19 },
  section: { fontSize: 13, fontWeight: "800", color: colors.muted, marginBottom: spacing.sm },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  cardActive: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  name: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  price: { fontSize: 18, fontWeight: "900", color: colors.onSurface },
  note: { fontSize: 12.5, color: colors.error, marginVertical: spacing.sm, textAlign: "center" },
  linkBtn: { alignItems: "center", paddingVertical: spacing.md, minHeight: 44 },
  linkText: { fontSize: 14, fontWeight: "800", color: colors.brandPrimary },
});
