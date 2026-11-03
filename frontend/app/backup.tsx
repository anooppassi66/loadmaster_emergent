import { useLoadingPopup } from "../src/globalLoading";
import { useCallback, useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import Ionicons from "@react-native-vector-icons/ionicons";
import { exportAllData } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";

type Counts = {
  customers: number;
  trips: number;
  payments: number;
  drivers: number;
  materials: number;
  vehicles: number;
  expenses: number;
  attendances: number;
  quotes: number;
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function nowStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

async function downloadOnWeb(filename: string, data: string) {
  // Trigger a native browser download
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function BackupScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Preparing backup...");
  const [lastFile, setLastFile] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await exportAllData();
      setCounts({
        customers: data.customers.length,
        trips: data.trips.length,
        payments: data.payments.length,
        drivers: data.drivers.length,
        materials: data.materials.length,
        vehicles: data.vehicles.length,
        expenses: data.expenses.length,
        attendances: data.attendances.length,
        quotes: data.quotes.length,
      });
    } catch (e: any) {
      toast.show(e?.message || "Failed to read data", "error");
    }
  }, [toast]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const onExport = async () => {
    setBusy(true);
    try {
      const data = await exportAllData();
      const json = JSON.stringify(data, null, 2);
      const filename = `LoadMaster-Backup-${nowStamp()}.json`;
      if (Platform.OS === "web") {
        await downloadOnWeb(filename, json);
        toast.success(`Downloaded ${filename}`);
        setLastFile(filename);
      } else {
        const uri = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, json, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(uri, {
            mimeType: "application/json",
            dialogTitle: "Save LoadMaster Backup",
            UTI: "public.json",
          });
          toast.success(`Backup created: ${filename}`);
          setLastFile(filename);
        } else {
          toast.show(
            `Backup saved to: ${uri}. Copy this file to Drive to keep it safe.`,
            "success",
          );
          setLastFile(uri);
        }
      }
    } catch (e: any) {
      toast.show(e?.message || "Failed to export backup", "error");
    } finally {
      setBusy(false);
    }
  };

  const totalRecords = counts
    ? Object.values(counts).reduce((s, n) => s + n, 0)
    : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Data Backup"
        subtitle="Export everything to a JSON file"
      />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: insets.bottom + spacing.xl,
        }}
      >
        <View style={styles.heroCard}>
          <View style={styles.heroIcon}>
            <Ionicons name="cloud-download-outline" size={26} color="#fff" />
          </View>
          <Text style={styles.heroTitle}>One-tap backup</Text>
          <Text style={styles.heroSub}>
            Save all your customers, trips, payments and more to a single JSON
            file. You can store it on Google Drive, WhatsApp Yourself, or email
            it to yourself.
          </Text>
          <Text style={styles.heroTotal} testID="backup-total">
            {totalRecords} record{totalRecords === 1 ? "" : "s"} ready to export
          </Text>
        </View>

        {counts ? (
          <View style={styles.grid}>
            <Cell label="Customers" value={counts.customers} />
            <Cell label="Trips" value={counts.trips} />
            <Cell label="Payments" value={counts.payments} />
            <Cell label="Drivers" value={counts.drivers} />
            <Cell label="Materials" value={counts.materials} />
            <Cell label="Vehicles" value={counts.vehicles} />
            <Cell label="Expenses" value={counts.expenses} />
            <Cell label="Attendance" value={counts.attendances} />
            <Cell label="Quotes/Invoices" value={counts.quotes} />
          </View>
        ) : null}

        <Pressable
          testID="backup-export"
          onPress={onExport}
          disabled={busy}
          style={({ pressed }) => [
            styles.exportBtn,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="save-outline" size={18} color="#fff" />
          <Text style={styles.exportText}>
            {"Export Backup Now"}
          </Text>
        </Pressable>

        {lastFile ? (
          <View style={styles.successRow} testID="backup-success">
            <Ionicons
              name="checkmark-circle"
              size={16}
              color={colors.success}
            />
            <Text style={styles.successText}>
              Last export: <Text style={styles.successFile}>{lastFile}</Text>
            </Text>
          </View>
        ) : null}

        <View style={styles.tipsCard}>
          <Text style={styles.tipsTitle}>Best practices</Text>
          <Tip icon="calendar-outline" text="Take a backup every week or before month-end so you never lose a day of business." />
          <Tip icon="cloud-outline" text="Save the file to Google Drive or Dropbox — sync makes it safe even if your phone is lost." />
          <Tip icon="lock-closed-outline" text="Keep the file private — it contains customer names, phone numbers and balances." />
        </View>
      </ScrollView>
    </View>
  );
}

function Cell({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.cellVal}>{value}</Text>
      <Text style={styles.cellLabel}>{label}</Text>
    </View>
  );
}

function Tip({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={styles.tipRow}>
      <Ionicons name={icon} size={16} color={colors.brandPrimary} />
      <Text style={styles.tipText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: "center",
    marginBottom: spacing.md,
  },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  heroSub: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 17,
    fontWeight: "600",
  },
  heroTotal: {
    marginTop: spacing.sm,
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: spacing.md,
  },
  cell: {
    flexBasis: "31%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  cellVal: {
    fontFamily: monoFont,
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
  },
  cellLabel: {
    fontSize: 10.5,
    color: colors.muted,
    fontWeight: "700",
    marginTop: 3,
    letterSpacing: 0.3,
    textAlign: "center",
  },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brand,
    borderRadius: radius.pill,
    paddingVertical: 10,
    minHeight: 44,
    marginTop: spacing.sm,
  },
  exportText: {
    color: colors.onBrand,
    fontWeight: "900",
    fontSize: 14,
    letterSpacing: 0.3,
  },
  successRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
    paddingHorizontal: 4,
  },
  successText: {
    fontSize: 11.5,
    color: colors.onSurface,
    fontWeight: "700",
  },
  successFile: {
    fontFamily: monoFont,
    color: colors.brandPrimary,
  },
  tipsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  tipsTitle: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
  },
  tipRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
  },
  tipText: {
    flex: 1,
    fontSize: 12,
    color: colors.muted,
    fontWeight: "600",
    lineHeight: 17,
  },
});
