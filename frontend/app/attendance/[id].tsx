import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  listAttendance,
  listDrivers,
} from "../../src/store";
import type { Attendance, Driver } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useAuth } from "../../src/auth";
import { AttendanceCard } from "../../src/AttendanceCard";
import { colors, spacing } from "../../src/theme";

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

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={driver?.name || "Driver"}
        subtitle={driver?.phone ? `Attendance · ${driver.phone}` : "Attendance"}
      />
      <ScrollView
        contentContainerStyle={{ paddingTop: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
      >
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
});
