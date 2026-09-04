import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  formatCurrency,
  formatDate,
  getCustomer,
  listMaterials,
  listPaymentsForCustomer,
  listTripsForCustomer,
  listVehicles,
} from "../../src/store";
import type {
  Customer,
  Material,
  Payment,
  Trip,
  Vehicle,
} from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { Chip } from "../../src/ui";

type Row =
  | ({ kind: "trip" } & Trip)
  | ({ kind: "payment" } & Payment);

export default function CustomerLedgerScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);

  const load = useCallback(async () => {
    if (!id) return;
    const [c, t, p, m, v] = await Promise.all([
      getCustomer(id),
      listTripsForCustomer(id),
      listPaymentsForCustomer(id),
      listMaterials(),
      listVehicles(),
    ]);
    setCustomer(c ?? null);
    setTrips(t);
    setPayments(p);
    setMaterials(m);
    setVehicles(v);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const rows: Row[] = useMemo(() => {
    const combined: Row[] = [
      ...trips.map((t) => ({ kind: "trip" as const, ...t })),
      ...payments.map((p) => ({ kind: "payment" as const, ...p })),
    ];
    return combined.sort((a, b) => (a.date < b.date ? -1 : 1));
  }, [trips, payments]);

  const totals = useMemo(() => {
    const totalDebit = trips.reduce((s, t) => s + t.amount, 0);
    const totalCredit = payments.reduce((s, p) => s + p.amount, 0);
    return {
      totalDebit,
      totalCredit,
      net: totalDebit - totalCredit,
      tripCount: trips.length,
    };
  }, [trips, payments]);

  const dateRange = useMemo(() => {
    if (rows.length === 0) return "—";
    const first = rows[0].date;
    const last = rows[rows.length - 1].date;
    return `${formatDate(first)} → ${formatDate(last)}`;
  }, [rows]);

  const materialName = (mid: string) =>
    materials.find((m) => m.id === mid)?.name || "—";
  const vehicleNum = (vid?: string | null) =>
    vid ? vehicles.find((v) => v.id === vid)?.number || "" : "";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={customer?.name || "Customer"}
        subtitle={customer?.phone ? `📞 ${customer.phone}` : "Statement"}
      />

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
      >
        {/* Summary Card */}
        <View style={styles.summary}>
          <Text style={styles.summaryTitle}>
            {customer?.name || "Customer"} Statement
          </Text>
          <Text style={styles.summarySub}>({dateRange})</Text>

          <View style={styles.metricsRow}>
            <Metric
              label="Total Debit(-)"
              value={formatCurrency(totals.totalDebit)}
              testID="ledger-total-debit"
            />
            <View style={styles.vDiv} />
            <Metric
              label="Total Credit(+)"
              value={formatCurrency(totals.totalCredit)}
              testID="ledger-total-credit"
            />
          </View>

          <View style={styles.metricsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.metricLabel}>Net Balance</Text>
              <Text
                testID="ledger-net"
                style={[
                  styles.netValue,
                  { color: totals.net >= 0 ? colors.error : colors.success },
                ]}
              >
                {formatCurrency(Math.abs(totals.net))}
              </Text>
              <Text style={styles.netHint}>
                ({customer?.name || "Customer"}{" "}
                {totals.net >= 0 ? "will give" : "gets refund"})
              </Text>
            </View>
            <View style={styles.vDiv} />
            <View style={{ flex: 1 }}>
              <Text style={styles.metricLabel}>No. of trips</Text>
              <Text testID="ledger-trip-count" style={styles.tripCount}>
                {totals.tripCount}
              </Text>
            </View>
          </View>
        </View>

        {/* Table */}
        <View style={styles.tableWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              {/* Header */}
              <View style={styles.tHeader}>
                <TH label="Date" w={92} />
                <TH label="DC No" w={64} />
                <TH label="Item" w={130} />
                <TH label="Qty" w={62} align="right" />
                <TH label="Rate" w={80} align="right" />
                <TH label="Debit(-)" w={100} align="right" />
                <TH label="Credit(+)" w={100} align="right" />
                <TH label="Vehicle" w={110} />
              </View>

              {rows.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    No transactions yet. Add a trip or payment to begin.
                  </Text>
                </View>
              ) : (
                rows.map((row, idx) => (
                  <View
                    key={`${row.kind}-${row.id}`}
                    style={[
                      styles.tRow,
                      row.kind === "payment" && { backgroundColor: colors.successBg },
                      idx === rows.length - 1 && { borderBottomWidth: 0 },
                    ]}
                    testID={`ledger-row-${row.id}`}
                  >
                    <TD w={92} text={formatDate(row.date)} mono />
                    {row.kind === "trip" ? (
                      <>
                        <TD w={64} text={row.dcNo || "—"} mono />
                        <TD w={130} text={materialName(row.materialId)} />
                        <TD w={62} align="right" mono text={String(row.quantity)} />
                        <TD w={80} align="right" mono text={formatCurrency(row.rate)} />
                        <TD
                          w={100}
                          align="right"
                          mono
                          color={colors.error}
                          text={formatCurrency(row.amount)}
                        />
                        <TD w={100} text="" />
                        <TD w={110} mono text={vehicleNum(row.vehicleId) || "—"} />
                      </>
                    ) : (
                      <>
                        <TD w={64} text="—" />
                        <TD
                          w={130}
                          text={row.note || "Payment received"}
                          color={colors.success}
                          weight="700"
                        />
                        <TD w={62} text="" />
                        <TD w={80} text="" />
                        <TD w={100} text="" />
                        <TD
                          w={100}
                          align="right"
                          mono
                          color={colors.success}
                          text={formatCurrency(row.amount)}
                        />
                        <TD w={110} text="" />
                      </>
                    )}
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        </View>
      </ScrollView>

      {/* Sticky footer actions */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <Pressable
          testID="ledger-add-trip"
          onPress={() => router.push(`/add-trip?customerId=${id}`)}
          style={[styles.footerBtn, { backgroundColor: colors.error }]}
        >
          <Text style={styles.footerBtnText}>+ Trip</Text>
        </Pressable>
        <View style={{ width: spacing.sm }} />
        <Pressable
          testID="ledger-add-payment"
          onPress={() => router.push(`/add-payment?customerId=${id}`)}
          style={[styles.footerBtn, { backgroundColor: colors.success }]}
        >
          <Text style={styles.footerBtnText}>+ Payment</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Metric({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID?: string;
}) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text testID={testID} style={styles.metricValue}>
        {value}
      </Text>
    </View>
  );
}

function TH({
  label,
  w,
  align = "left",
}: {
  label: string;
  w: number;
  align?: "left" | "right";
}) {
  return (
    <View style={[styles.th, { width: w }]}>
      <Text style={[styles.thText, { textAlign: align }]}>{label}</Text>
    </View>
  );
}

function TD({
  text,
  w,
  align = "left",
  mono,
  color,
  weight,
}: {
  text: string;
  w: number;
  align?: "left" | "right";
  mono?: boolean;
  color?: string;
  weight?: "400" | "500" | "600" | "700" | "800";
}) {
  return (
    <View style={[styles.td, { width: w }]}>
      <Text
        numberOfLines={1}
        style={[
          styles.tdText,
          {
            textAlign: align,
            fontFamily: mono ? monoFont : undefined,
            color: color || colors.onSurface,
            fontWeight: weight || "500",
          },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    backgroundColor: colors.surface,
    margin: spacing.lg,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
  },
  summarySub: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    marginTop: 2,
    marginBottom: spacing.md,
  },
  metricsRow: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.md,
    marginTop: spacing.sm,
  },
  vDiv: {
    width: 1,
    height: 46,
    backgroundColor: colors.divider,
    marginHorizontal: spacing.sm,
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    textAlign: "center",
  },
  metricValue: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    marginTop: 4,
    textAlign: "center",
  },
  netValue: {
    fontFamily: monoFont,
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
    marginTop: 4,
  },
  netHint: {
    fontSize: 11,
    color: colors.muted,
    textAlign: "center",
    marginTop: 2,
  },
  tripCount: {
    fontFamily: monoFont,
    fontSize: 24,
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
    marginTop: 4,
  },
  tableWrap: {
    marginHorizontal: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  tHeader: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  th: {
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRightColor: colors.border,
    borderRightWidth: 1,
  },
  thText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  tRow: {
    flexDirection: "row",
    borderBottomColor: colors.divider,
    borderBottomWidth: 1,
  },
  td: {
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRightColor: colors.divider,
    borderRightWidth: 1,
  },
  tdText: { fontSize: 13 },
  emptyBox: {
    padding: spacing.xl,
    minWidth: 300,
  },
  emptyText: { color: colors.muted, textAlign: "center" },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    padding: spacing.md,
    flexDirection: "row",
  },
  footerBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  footerBtnText: { color: "#fff", fontWeight: "800", fontSize: 15 },
});
