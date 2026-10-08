import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  listAttendance,
  listDrivers,
} from "../../src/store";
import type { Attendance, Driver } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useAuth } from "../../src/auth";
import { AttendanceCard } from "../../src/AttendanceCard";
import { colors, radius, spacing } from "../../src/theme";
import { pickAvatarColor } from "../../src/CustomerCard";

export default function DriverAttendanceScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [attendance, setAttendance] = useState<Attendance[]>([]);

  const load = useCallback(async () => {
    if (!id) return;
    const [drivers, all] = await Promise.all([
      listDrivers(),
      listAttendance(),
    ]);
    setDriver(drivers.find((d) => d.id === id) || null);
    setAttendance(all.filter((a) => a.driverId === id));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Guard for supervisors without permission
  if (
    user?.role === "supervisor" &&
    user?.permissions?.canMarkAttendance === false
  ) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
        <ScreenHeader title="Attendance" subtitle="Access restricted" />
        <View style={styles.forbid}>
          <Ionicons name="lock-closed" size={40} color={colors.muted} />
          <Text style={styles.forbidTitle}>
            Ask your admin to enable &quot;Mark driver attendance&quot;.
          </Text>
        </View>
      </View>
    );
  }

  const av = pickAvatarColor(driver?.name || "?");

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={driver?.name || "Driver"}
        subtitle="Attendance"
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}
      >
        {/* Driver summary card */}
        <View style={styles.headerCard}>
          <View style={[styles.avatar, { backgroundColor: av.bg }]}>
            <Text style={[styles.avatarText, { color: av.fg }]}>
              {(driver?.name || "?").charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{driver?.name || "Driver"}</Text>
            {driver?.phone ? (
              <Text style={styles.phone}>📞 {driver.phone}</Text>
            ) : null}
          </View>
        </View>

        {id ? (
          <AttendanceCard
            driverId={id}
            attendance={attendance}
            onChange={load}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  forbid: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  forbidTitle: {
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
    paddingHorizontal: spacing.xl,
  },
  headerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 22,
    fontWeight: "900",
  },
  name: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  phone: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
});
