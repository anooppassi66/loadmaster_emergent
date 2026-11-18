import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import { AppText as Text } from "./AppText";
import { apiGetBusinessSettings } from "./api";
import { colors, radius, spacing } from "./theme";

type Item = { key: string; label: string; hint: string; done: boolean; route: "/profile" | "/business-settings" };

const dismissKey = (uid: string) => `gsm:biz_setup_dismissed:${uid}`;

/** Home-page checklist that walks a new Admin through their business
 *  profile (name, address, GSTIN, logo, bank, signature). Hides itself
 *  once everything is filled in, or when the Admin dismisses it. */
export function BizSetupChecklist({ userId }: { userId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [hidden, setHidden] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        if (await AsyncStorage.getItem(dismissKey(userId))) return;
        try {
          const s: any = await apiGetBusinessSettings(userId);
          const gst = s.gstRegistered !== false;
          const has = (v?: string) => !!(v || "").trim();
          const list: Item[] = [
            { key: "name", label: "Business Name", hint: "Shown on every invoice", done: has(s.businessName), route: "/profile" },
            { key: "address", label: "Business Address", hint: "Printed in the invoice header", done: has(s.address), route: "/business-settings" },
            ...(gst
              ? [{ key: "gstin", label: "GSTIN", hint: "Needed for GST invoices", done: has(s.gstin), route: "/business-settings" as const }]
              : []),
            { key: "phone", label: "Phone Number", hint: "So customers can reach you", done: has(s.phone), route: "/business-settings" },
            { key: "logo", label: "Business Logo", hint: "Your brand on PDFs", done: has(s.logo), route: "/business-settings" },
            { key: "bank", label: "Bank Details", hint: "Customers pay you directly", done: has(s.bankAccountNumber) && has(s.bankIfsc), route: "/business-settings" },
            { key: "sign", label: "Signature", hint: "Authorised signature on invoices", done: has(s.signature), route: "/business-settings" },
          ];
          if (!alive) return;
          setItems(list);
          setHidden(list.every((i) => i.done));
        } catch {
          /* offline — skip the checklist */
        }
      })();
      return () => {
        alive = false;
      };
    }, [userId]),
  );

  if (hidden || !items) return null;
  const doneCount = items.filter((i) => i.done).length;
  const pct = Math.round((doneCount / items.length) * 100);
  const next = items.find((i) => !i.done);

  // Compact: one line with progress + the next pending step.
  return (
    <View style={styles.card} testID="biz-setup-checklist">
      <Pressable
        testID={next ? `biz-setup-${next.key}` : undefined}
        onPress={() => next && router.push(next.route)}
        style={({ pressed }) => [styles.head, pressed && { opacity: 0.7 }]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>
            Setup {doneCount}/{items.length}
            {next ? <Text style={styles.sub}>{`  ·  Add ${next.label}`}</Text> : null}
          </Text>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%` }]} />
          </View>
        </View>
        {next ? <Ionicons name="chevron-forward" size={16} color={colors.muted} /> : null}
        <Pressable
          testID="biz-setup-dismiss"
          hitSlop={8}
          onPress={async () => {
            await AsyncStorage.setItem(dismissKey(userId), "1");
            setHidden(true);
          }}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={18} color={colors.muted} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  title: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 12.5, color: colors.muted, fontWeight: "600" },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  track: {
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceSecondary,
    marginTop: 6,
    overflow: "hidden",
  },
  fill: { height: 5, borderRadius: 3, backgroundColor: colors.success },
});
