import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  listAttendance,
  listDrivers,
} from "../src/store";
import type { Attendance, Driver } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { useAuth } from "../src/auth";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { pickAvatarColor } from "../src/CustomerCard";
import { useSyncedLoader } from "../src/sync";

/** Driver picker → tap opens /attendance/[id]. Accessible to admins, super-admins,
 *  and supervisors with the `canMarkAttendance` permission. */
export default function AttendanceListScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const [d, a] = await Promise.all([listDrivers(), listAttendance()]);
    setDrivers(d);
    setAttendance(a);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const todayIso = now.toISOString().slice(0, 10);

  const perDriverStats = useMemo(() => {
    const m = new Map<
      string,
      {
        present: number;
        half: number;
        absent: number;
        markedToday: boolean;
      }
    >();
    for (const d of drivers) {
      m.set(d.id, { present: 0, half: 0, absent: 0, markedToday: false });
    }
    for (const a of attendance) {
      const rec = m.get(a.driverId);
      if (!rec) continue;
      if (a.date === todayIso) rec.markedToday = true;
      if (!a.date.startsWith(thisMonth)) continue;
      if (a.status === "present") rec.present++;
      else if (a.status === "half") rec.half++;
      else if (a.status === "absent") rec.absent++;
    }
    return m;
  }, [drivers, attendance, thisMonth, todayIso]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    // Disabled drivers are never offered for marking — their past
    // attendance records still show in history views.
    const active = drivers.filter((d) => !d.disabled);
    if (!query) return active;
    return active.filter(
      (d) =>
        d.name.toLowerCase().includes(query) ||
        (d.phone || "").includes(query),
    );
  }, [drivers, q]);

  // Guard: block supervisors without permission
  if (
    user?.role === "supervisor" &&
    user?.permissions?.canMarkAttendance === false
  ) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
        <ScreenHeader
          title="Attendance"
          subtitle="Access restricted"
        />
        <View style={styles.forbid}>
          <Ionicons name="lock-closed" size={40} color={colors.muted} />
          <Text style={styles.forbidTitle}>
            Ask your admin to enable “Mark driver attendance”.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Attendance"
        subtitle="Pick a driver to mark or view"
      />
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={16} color={colors.muted} />
        <TextInput
          testID="attendance-search"
          value={q}
          onChangeText={setQ}
          placeholder="Search driver name or phone"
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
        />
      </View>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xl,
        }}
      >
        {filtered.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={40} color={colors.muted} />
            <Text style={styles.emptyText}>
              {drivers.length === 0
                ? "No drivers yet. Ask your admin to add drivers."
                : "No drivers match your search."}
            </Text>
          </View>
        ) : (
          filtered.map((d) => {
            const av = pickAvatarColor(d.name);
            const s = perDriverStats.get(d.id);
            return (
              <Pressable
                key={d.id}
                testID={`att-driver-${d.id}`}
                onPress={() => router.push(`/attendance/${d.id}`)}
                style={({ pressed }) => [
                  styles.row,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <View style={[styles.avatar, { backgroundColor: av.bg }]}>
                  <Text style={[styles.avatarText, { color: av.fg }]}>
                    {d.name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name}>{d.name}</Text>
                    {s?.markedToday ? (
                      <View style={styles.doneChip}>
                        <Ionicons
                          name="checkmark"
                          size={10}
                          color={colors.success}
                        />
                        <Text style={styles.doneChipText}>Today</Text>
                      </View>
                    ) : (
                      <View style={styles.dueChip}>
                        <Text style={styles.dueChipText}>Due today</Text>
                      </View>
                    )}
                  </View>
                  {d.phone ? (
                    <Text style={styles.phone}>📞 {d.phone}</Text>
                  ) : null}
                  <View style={styles.mini}>
                    <Text style={[styles.miniPill, { color: colors.success }]}>
                      P {s?.present || 0}
                    </Text>
                    <Text style={[styles.miniPill, { color: "#B45309" }]}>
                      H {s?.half || 0}
                    </Text>
                    <Text style={[styles.miniPill, { color: colors.error }]}>
                      A {s?.absent || 0}
                    </Text>
                  </View>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.muted}
                />
              </Pressable>
            );
          })
        )}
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
  searchWrap: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    color: colors.onSurface,
    fontSize: 16,
    padding: 0,
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    gap: spacing.sm,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 18,
    fontWeight: "900",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  name: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
  },
  phone: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  mini: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 6,
  },
  miniPill: {
    fontFamily: monoFont,
    fontSize: 11,
    fontWeight: "800",
  },
  doneChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: colors.successBg,
  },
  doneChipText: {
    color: colors.success,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  dueChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: colors.errorBg,
  },
  dueChipText: {
    color: colors.error,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
});
