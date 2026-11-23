import { SegmentTabs } from "../src/SegmentTabs";
import { appAlert } from "../src/ActionPopup";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, listCard, monoFont, radius, spacing } from "../src/theme";
import {
  formatCurrency,
  formatDate,
  listPurchaseBills,
  listVehicles,
  markPurchaseBillPending,
  markPurchaseBillReturnFiled,
  deletePurchaseBill,
} from "../src/store";
import type { PurchaseBill } from "../src/types";
import { useToast } from "../src/Toast";
import { useSyncedLoader } from "../src/sync";
import { ListSkeleton } from "../src/ListSkeleton";

type Tab = "invoice" | "pending" | "filed";
const isInvPending = (b: PurchaseBill) => b.invoiceStatus === "pending";

export default function PurchaseBillsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [vehNo, setVehNo] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>("invoice");
  const [refreshing, setRefreshing] = useState(false);

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    setBills(await listPurchaseBills());
    listVehicles().then((vs) => setVehNo(Object.fromEntries(vs.map((v) => [v.id, v.number])))).catch(() => {});
    setFirstLoadDone(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  // Invoice Pending → Received (to file) → Filed.
  const { awaiting, pending, filed } = useMemo(() => {
    const a: PurchaseBill[] = [];
    const p: PurchaseBill[] = [];
    const f: PurchaseBill[] = [];
    for (const b of bills) {
      (isInvPending(b) ? a : b.returnStatus === "filed" ? f : p).push(b);
    }
    return { awaiting: a, pending: p, filed: f };
  }, [bills]);

  const visible = tab === "invoice" ? awaiting : tab === "pending" ? pending : filed;

  const onMarkFiled = async (b: PurchaseBill) => {
    await markPurchaseBillReturnFiled(b.id);
    toast.success("Marked as filed");
    load();
  };

  const onMarkPending = async (b: PurchaseBill) => {
    await markPurchaseBillPending(b.id);
    toast.show("Moved back to pending");
    load();
  };

  const onDelete = (b: PurchaseBill) => {
    const doDelete = async () => {
      try {
        await deletePurchaseBill(b.id);
        toast.show("Deleted");
        load();
      } catch (e: any) {
        toast.error(e?.message || "Could not delete purchase bill");
      }
    };
    appAlert(
      "Delete this entry?",
      `${[b.sellerName, b.invoiceNo].filter(Boolean).join(" · ")}. This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void doDelete();
          },
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Invoice Tracker"
        subtitle="Track vendor invoices & filing"
      />
      <SegmentTabs
        testIDPrefix="tab"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "invoice", label: "Invoice Pending" },
          { key: "pending", label: "Received" },
          { key: "filed", label: "Filed" },
        ]}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 100,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {!firstLoadDone && visible.length === 0 ? (
          <ListSkeleton rows={4} />
        ) : visible.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons
              name={tab === "filed" ? "checkmark-done-circle" : "receipt-outline"}
              size={44}
              color={tab === "filed" ? colors.success : colors.muted}
            />
            <Text style={styles.emptyTitle}>
              {tab === "invoice"
                ? "No invoices pending"
                : tab === "pending"
                  ? "Nothing to file"
                  : "No filed invoices yet"}
            </Text>
            <Text style={styles.emptyHint}>
              {tab === "invoice"
                ? "Paid a vendor but no invoice yet? Add it here to track."
                : tab === "pending"
                  ? "Received invoices waiting for return filing appear here."
                  : "Invoices you mark as filed will appear here."}
            </Text>
            {tab !== "filed" ? (
              <Pressable
                testID="purchase-bills-empty-add"
                onPress={() => router.push("/add-purchase-bill")}
                style={({ pressed }) => [styles.emptyCta, pressed && { opacity: 0.9 }]}
              >
                <Ionicons name="add" size={18} color={colors.onBrand} />
                <Text style={styles.emptyCtaText}>Add Invoice Entry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          visible.map((b) => (
            <BillCard
              key={b.id}
              bill={b}
              vehicleNo={b.vehicleId ? vehNo[b.vehicleId] : undefined}
              onEdit={() =>
                router.push({
                  pathname: "/add-purchase-bill",
                  params: { editId: b.id },
                })
              }
              onMarkFiled={() => onMarkFiled(b)}
              onMarkReceived={() =>
                router.push({ pathname: "/add-purchase-bill", params: { editId: b.id, receive: "1" } })
              }
              onMarkPending={() => onMarkPending(b)}
              onDelete={() => onDelete(b)}
            />
          ))
        )}
      </ScrollView>

      <Pressable
        testID="fab-add-purchase-bill"
        onPress={() => router.push("/add-purchase-bill")}
        style={[
          styles.fab,
          { bottom: insets.bottom + spacing.md },
        ]}
      >
        <Ionicons name="add" size={22} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}


function BillCard({
  bill,
  onEdit,
  onMarkFiled,
  onMarkReceived,
  onMarkPending,
  onDelete,
  vehicleNo,
}: {
  bill: PurchaseBill;
  vehicleNo?: string;
  onEdit: () => void;
  onMarkFiled: () => void;
  onMarkReceived: () => void;
  onMarkPending: () => void;
  onDelete: () => void;
}) {
  const isFiled = bill.returnStatus === "filed";
  const awaiting = isInvPending(bill);
  const gstrLabel =
    bill.gstr2bStatus === "verified" ? "Verified" : "Pending";
  return (
    <View style={styles.card} testID={`bill-${bill.id}`}>
      <Pressable onPress={onEdit} style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {bill.sellerName}
          </Text>
          <Text style={styles.cardMeta}>
            {[bill.category || "Material", vehicleNo, awaiting ? `Paid ${formatDate(bill.paidDate || bill.createdAt)}` : `${bill.invoiceNo} · ${formatDate(bill.invoiceDate)}`].filter(Boolean).join(" · ")}
          </Text>
          {bill.sellerGstin ? (
            <Text style={styles.cardGstin}>GSTIN: {bill.sellerGstin}</Text>
          ) : null}
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={styles.cardAmount}>{formatCurrency(bill.totalAmount)}</Text>
          <Text style={styles.cardTaxable}>
            {awaiting ? "Paid" : `Taxable ${formatCurrency(bill.taxableAmount || 0)}`}
          </Text>
        </View>
      </Pressable>

      {awaiting ? (
        <>
          <View style={styles.badgeRow}>
            <View style={[styles.badge, { backgroundColor: "#FEF3C7" }]}>
              <Ionicons name="time-outline" size={12} color="#92400E" />
              <Text style={[styles.badgeText, { color: "#92400E" }]}>Invoice Pending</Text>
            </View>
          </View>
          <View style={styles.actionsRow}>
            <Pressable testID={`bill-delete-${bill.id}`} onPress={onDelete} style={[styles.actionBtn, styles.actionBtnDanger]}>
              <Ionicons name="trash-outline" size={14} color={colors.error} />
              <Text style={styles.actionBtnDangerText}>Delete</Text>
            </Pressable>
            <Pressable testID={`bill-mark-received-${bill.id}`} onPress={onMarkReceived} style={[styles.actionBtn, styles.actionBtnPrimary]}>
              <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnPrimaryText}>Mark Received</Text>
            </Pressable>
          </View>
        </>
      ) : (
      <>
      <View style={styles.badgeRow}>
        <View
          style={[
            styles.badge,
            {
              backgroundColor:
                bill.gstr2bStatus === "verified" ? "#DCFCE7" : "#FEF3C7",
            },
          ]}
        >
          <Ionicons
            name={
              bill.gstr2bStatus === "verified"
                ? "checkmark-circle"
                : "time-outline"
            }
            size={12}
            color={
              bill.gstr2bStatus === "verified" ? "#166534" : "#92400E"
            }
          />
          <Text
            style={[
              styles.badgeText,
              {
                color:
                  bill.gstr2bStatus === "verified" ? "#166534" : "#92400E",
              },
            ]}
          >
            GSTR-2B: {gstrLabel}
          </Text>
        </View>
        <View
          style={[
            styles.badge,
            {
              backgroundColor: isFiled ? "#DCFCE7" : "#FEE2E2",
            },
          ]}
        >
          <Ionicons
            name={isFiled ? "checkmark-done-circle" : "alert-circle"}
            size={12}
            color={isFiled ? "#166534" : "#B91C1C"}
          />
          <Text
            style={[
              styles.badgeText,
              { color: isFiled ? "#166534" : "#B91C1C" },
            ]}
          >
            Return: {isFiled ? "Filed" : "Not Filed"}
          </Text>
        </View>
      </View>

      {isFiled ? (
        <View style={styles.actionsRow}>
          <Pressable
            testID={`bill-mark-pending-${bill.id}`}
            onPress={onMarkPending}
            style={[styles.actionBtn, styles.actionBtnSecondary]}
          >
            <Ionicons name="return-up-back" size={14} color={colors.brandPrimary} />
            <Text style={styles.actionBtnSecondaryText}>Move to Pending</Text>
          </Pressable>
          <Pressable
            testID={`bill-delete-${bill.id}`}
            onPress={onDelete}
            style={[styles.actionBtn, styles.actionBtnDanger]}
          >
            <Ionicons name="trash-outline" size={14} color={colors.error} />
            <Text style={styles.actionBtnDangerText}>Delete</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.actionsRow}>
          <Pressable
            testID={`bill-not-filed-${bill.id}`}
            onPress={onDelete}
            style={[styles.actionBtn, styles.actionBtnDanger]}
          >
            <Ionicons name="close-circle-outline" size={16} color={colors.error} />
            <Text style={styles.actionBtnDangerText}>Not Filed</Text>
          </Pressable>
          <Pressable
            testID={`bill-return-filed-${bill.id}`}
            onPress={onMarkFiled}
            style={[styles.actionBtn, styles.actionBtnPrimary]}
          >
            <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnPrimaryText}>Return Filed – OK</Text>
          </Pressable>
        </View>
      )}
      </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tabsWrap: {
    flexDirection: "row",
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surfaceSecondary,
  },
  tabActive: { backgroundColor: colors.brandPrimary },
  tabText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  tabTextActive: { color: "#FFFFFF" },
  card: {
    ...listCard,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  cardMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  cardGstin: {
    fontFamily: monoFont,
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  cardAmount: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
  },
  cardTaxable: {
    fontFamily: monoFont,
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: spacing.sm,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.3 },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  actionBtnPrimary: { backgroundColor: colors.success },
  actionBtnPrimaryText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.3,
  },
  actionBtnDanger: {
    borderWidth: 1,
    borderColor: colors.error,
  },
  actionBtnDangerText: {
    color: colors.error,
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.3,
  },
  actionBtnSecondary: {
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  actionBtnSecondaryText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.3,
  },
  empty: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    gap: spacing.xs,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    marginTop: 4,
  },
  emptyHint: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    marginTop: 2,
    lineHeight: 17,
  },
  emptyCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.md,
    height: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: 10,
    backgroundColor: colors.brand,
  },
  emptyCtaText: { color: colors.onBrand, fontSize: 14, fontWeight: "600" },
  fab: {
    position: "absolute",
    right: spacing.lg,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
});
