import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { formatMonthYear } from "./dateFormat";
import { getGstLock } from "./store";
import { colors, radius, spacing } from "./theme";

const KEY = "gstr1:reminder:dismissed:";

/** Previous month as YYYY-MM — the month whose GSTR-1 is due by the 11th. */
function filingMonth(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Small Home card shown from the 1st to the 11th of every month:
 * "File GSTR-1 for <last month>". Hidden once that month is GST-locked
 * (filed) or the admin dismisses it for the month.
 */
export function Gstr1Reminder() {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const now = new Date();
  const month = filingMonth(now);
  const daysLeft = 11 - now.getDate();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        if (new Date().getDate() > 11) return alive && setShow(false);
        const m = filingMonth();
        const dismissed = (await AsyncStorage.getItem(KEY + m)) === "1";
        const lock = dismissed ? "" : await getGstLock();
        if (alive) setShow(!dismissed && !(lock && lock >= m));
      })();
      return () => {
        alive = false;
      };
    }, []),
  );

  if (!show) return null;
  const label = formatMonthYear(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1));
  return (
    <Pressable
      testID="home-gstr1-reminder"
      onPress={() => router.push(`/gst-statement?month=${month}`)}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
    >
      <View style={styles.icon}>
        <Ionicons name="document-text-outline" size={18} color={colors.warningStrong} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={1}>
          File GSTR-1 for {label}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {daysLeft > 0 ? `Due by 11th · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : "Due today"}
        </Text>
      </View>
      <Pressable
        testID="home-gstr1-reminder-dismiss"
        onPress={async () => {
          await AsyncStorage.setItem(KEY + month, "1");
          setShow(false);
        }}
        hitSlop={10}
        style={styles.close}
        accessibilityLabel="Dismiss reminder"
      >
        <Ionicons name="close" size={18} color={colors.muted} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    paddingLeft: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warningBg,
    backgroundColor: colors.surface,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.warningBg,
  },
  title: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
