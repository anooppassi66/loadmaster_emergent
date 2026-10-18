import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import {
  Bill,
  billPartyName,
  billSerialNo,
  buildBillHTML,
  deleteBill,
  listBills,
  shareBillToWhatsApp,
} from "../src/bills";
import { formatDcNo } from "../src/store";
import { docFileName, printPdf } from "../src/pdf";
import { useAuth } from "../src/auth";
import { useSyncedLoader } from "../src/sync";

/**
 * My Bills — history of every saved bill. Each row shows the ticket,
 * customer, vehicle, net weight, template badge and time. Tapping a row
 * opens a compact action sheet with Reopen  Print  WhatsApp  Delete
 * (the design keeps the list itself glanceable while still exposing every
 * secondary action one tap away).
 */
export default function BillsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  // Business name for automatic PDF file naming (client request, Oct 2026).
  const bizName = (me?.businessName || me?.name || "").trim() || undefined;

  const [bills, setBills] = useState<Bill[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<Bill | null>(null);
  const [query, setQuery] = useState("");
  type RangeId = "all" | "today" | "week" | "month";
  const [range, setRange] = useState<RangeId>("all");

  // Case-insensitive substring match over ticket / vehicle / customer /
  // material, further narrowed by the selected date range on `createdAt`.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = new Date();
    let rangeStart: Date | null = null;
    if (range === "today") {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (range === "week") {
      // Rolling last 7 days — simpler + matches the "This Week" label users
      // expect on daily-book apps.
      rangeStart = new Date(now);
      rangeStart.setDate(rangeStart.getDate() - 6);
      rangeStart.setHours(0, 0, 0, 0);
    } else if (range === "month") {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), 1);
    }
    return bills.filter((b) => {
      if (rangeStart) {
        const created = new Date(b.createdAt);
        if (isNaN(created.getTime()) || created < rangeStart) return false;
      }
      if (!q) return true;
      // Search across whichever template's fields exist on this record.
      const d = b.bill2;
      const b3 = b.bill3;
      const b1 = b.bill1;
      const haystack = [
        d?.ticketNo,
        d?.vehicleNo,
        d?.customer,
        d?.material,
        d?.dcNo,
        b3?.dcNo,
        b3?.vehicleNo,
        b3?.client,
        b3?.material,
        b1?.rstNo,
        b1?.vehicleNo,
        b1?.partyName,
        b1?.material,
        b1?.dcNo,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [bills, query, range]);

  const load = useCallback(async () => {
    const all = await listBills();
    setBills(all);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const onReopen = (b: Bill) => {
    setSelected(null);
    router.push({ pathname: "/create-bill", params: { id: b.id } });
  };

  const onPrint = async (b: Bill) => {
    setSelected(null);
    try {
      const filename = docFileName(
        bizName,
        billPartyName(b),
        "Bill",
        billSerialNo(b),
      );
      await printPdf(buildBillHTML(b), filename);
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };

  const onWhatsApp = async (b: Bill) => {
    setSelected(null);
    try {
      await shareBillToWhatsApp(b, bizName);
    } catch (e: any) {
      toast.show(e?.message || "Share failed", "error");
    }
  };

  const onDelete = (b: Bill) => {
    // Web's Alert.alert doesn't render buttons — fall back to a native
    // confirm so the destructive path still gates behind a user tap.
    const doDelete = async () => {
      setSelected(null);
      try {
        await deleteBill(b.id);
        toast.show("Bill deleted");
        load();
      } catch (e: any) {
        toast.show(e?.message || "Delete failed", "error");
      }
    };
    if (Platform.OS === "web") {
      if (window.confirm("Delete this bill? This can't be undone.")) doDelete();
      return;
    }
    Alert.alert("Delete bill", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: doDelete },
    ]);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="My Bills"
        subtitle={
          query.trim() || range !== "all"
            ? `${filtered.length} of ${bills.length} match`
            : `${bills.length} saved`
        }
        onBack={() => router.back()}
      />

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 120,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {bills.length > 0 ? (
          <>
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={16} color={colors.muted} />
              <TextInput
                testID="bills-search"
                value={query}
                onChangeText={setQuery}
                placeholder="Search ticket, vehicle or customer"
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
              />
              {query.length > 0 ? (
                <Pressable
                  testID="bills-search-clear"
                  onPress={() => setQuery("")}
                  hitSlop={8}
                >
                  <Ionicons name="close-circle" size={16} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rangeRow}
            >
              {(
                [
                  { id: "all", label: "All" },
                  { id: "today", label: "Today" },
                  { id: "week", label: "This Week" },
                  { id: "month", label: "This Month" },
                ] as { id: RangeId; label: string }[]
              ).map((r) => {
                const active = range === r.id;
                return (
                  <Pressable
                    key={r.id}
                    testID={`range-${r.id}`}
                    onPress={() => setRange(r.id)}
                    style={({ pressed }) => [
                      styles.rangePill,
                      active && styles.rangePillActive,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.rangePillText,
                        active && styles.rangePillTextActive,
                      ]}
                    >
                      {r.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}

        {bills.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="receipt-outline" size={28} color={colors.brandPrimary} />
            </View>
            <Text style={styles.emptyTitle}>No bills yet</Text>
            <Text style={styles.emptyText}>
              Create your first bill from the Create Bill tab. It&apos;ll show
              up here for reprint and WhatsApp share.
            </Text>
            <Pressable
              testID="bills-empty-cta"
              onPress={() => router.push("/create-bill")}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>+ Create Bill</Text>
            </Pressable>
          </View>
        ) : filtered.length === 0 ? (
          <View style={styles.noMatch}>
            <Ionicons name="search-outline" size={22} color={colors.muted} />
            <Text style={styles.noMatchTitle}>No matches</Text>
            <Text style={styles.noMatchText}>
              {query.trim()
                ? `No bills match "${query.trim()}" in this range. Try a shorter query or a wider range.`
                : "No bills in this range. Pick a wider one to see older records."}
            </Text>
          </View>
        ) : (
          filtered.map((b) => (
            <BillRow key={b.id} bill={b} onOpen={setSelected} />
          ))
        )}
      </ScrollView>

      <Pressable
        testID="bills-fab"
        onPress={() => router.push("/create-bill")}
        style={[styles.fab, { bottom: Math.max(insets.bottom, 12) + 20 }]}
      >
        <Ionicons name="add" size={26} color="#FFFFFF" />
      </Pressable>

      <ActionSheet
        bill={selected}
        onClose={() => setSelected(null)}
        onReopen={onReopen}
        onPrint={onPrint}
        onWhatsApp={onWhatsApp}
        onDelete={onDelete}
      />
    </View>
  );
}

// ---------------- Row ----------------

function BillRow({
  bill,
  onOpen,
}: {
  bill: Bill;
  onOpen: (b: Bill) => void;
}) {
  const created = new Date(bill.createdAt);
  const dateLbl = `${String(created.getDate()).padStart(2, "0")}/${String(created.getMonth() + 1).padStart(2, "0")}/${created.getFullYear()}`;
  const timeLbl = created.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  // Normalize the display shape across templates so the list row stays
  // consistent no matter which bill template the record was saved with.
  const isB3 = bill.template === "bill3";
  const isB1 = bill.template === "bill1";
  const d = bill.bill2;
  const b3 = bill.bill3;
  const b1 = bill.bill1;
  const primary = isB3
    ? `DC ${formatDcNo(b3?.dcNo) || "—"}`
    : isB1
      ? `RST No. ${b1?.rstNo || "—"}`
      : `RST No. ${d?.ticketNo || "—"}`;
  const customer = isB3
    ? b3?.client || "—"
    : isB1
      ? b1?.partyName || "—"
      : d?.customer || "—";
  const vehicle = isB3
    ? b3?.vehicleNo || "—"
    : isB1
      ? b1?.vehicleNo || "—"
      : d?.vehicleNo || "—";
  const material = isB3
    ? b3?.material || "—"
    : isB1
      ? b1?.material || "—"
      : d?.material || "—";
  const netLbl = isB3
    ? `${b3?.nwMT || "0"} MT`
    : isB1
      ? `${b1?.netWeight || "0"} kg`
      : `${d?.netWeight || "0"} Kgs`;
  return (
    <Pressable
      testID={`bill-row-${bill.id}`}
      onPress={() => onOpen(bill)}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.88 }]}
    >
      <View style={styles.rowHeadRow}>
        <View style={styles.templateBadge}>
          <Text style={styles.templateBadgeTxt}>{bill.template.toUpperCase()}</Text>
        </View>
        <Text style={styles.rowTicket} numberOfLines={1}>
          {primary}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={colors.muted} />
      </View>
      <Text style={styles.rowCustomer} numberOfLines={1}>
        {customer}
      </Text>
      <View style={styles.rowMetaRow}>
        <MetaChip icon="car-outline" text={vehicle} />
        <MetaChip icon="cube-outline" text={material} />
      </View>
      <View style={styles.rowFootRow}>
        <Text style={styles.rowNet}>{netLbl}</Text>
        <Text style={styles.rowWhen}>
          {dateLbl}  {timeLbl}
        </Text>
      </View>
    </Pressable>
  );
}

function MetaChip({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={styles.metaChip}>
      <Ionicons name={icon} size={12} color={colors.muted} />
      <Text style={styles.metaChipTxt} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

// ---------------- Action sheet ----------------

function ActionSheet({
  bill,
  onClose,
  onReopen,
  onPrint,
  onWhatsApp,
  onDelete,
}: {
  bill: Bill | null;
  onClose: () => void;
  onReopen: (b: Bill) => void;
  onPrint: (b: Bill) => void;
  onWhatsApp: (b: Bill) => void;
  onDelete: (b: Bill) => void;
}) {
  const insets = useSafeAreaInsets();
  if (!bill) return null;
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      transparent
      visible={!!bill}
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 12) + 8 },
          ]}
          onPress={() => {}}
        >
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle} numberOfLines={1}>
            {bill.template === "bill3"
              ? `DC ${formatDcNo(bill.bill3?.dcNo) || "—"}  ${bill.bill3?.client || "—"}`
              : bill.template === "bill1"
                ? `RST No. ${bill.bill1?.rstNo || "—"}  ${bill.bill1?.partyName || "—"}`
                : `RST No. ${bill.bill2?.ticketNo || "—"}  ${bill.bill2?.customer || "—"}`}
          </Text>
          <SheetAction
            icon="create-outline"
            label="Reopen / edit"
            onPress={() => onReopen(bill)}
            testID="sheet-reopen"
          />
          <SheetAction
            icon="print-outline"
            label="Print / share PDF"
            onPress={() => onPrint(bill)}
            testID="sheet-print"
          />
          <SheetAction
            icon="logo-whatsapp"
            label="Send on WhatsApp"
            onPress={() => onWhatsApp(bill)}
            tint="#25D366"
            testID="sheet-whatsapp"
          />
          <SheetAction
            icon="trash-outline"
            label="Delete bill"
            onPress={() => onDelete(bill)}
            tint={colors.error}
            testID="sheet-delete"
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SheetAction({
  icon,
  label,
  onPress,
  tint,
  testID,
}: {
  icon: any;
  label: string;
  onPress: () => void;
  tint?: string;
  testID?: string;
}) {
  const color = tint || colors.brandPrimary;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.sheetAction,
        pressed && { backgroundColor: colors.surfaceSecondary },
      ]}
    >
      <View style={[styles.sheetActionIcon, { backgroundColor: color + "1A" }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={[styles.sheetActionLbl, { color }]}>{label}</Text>
    </Pressable>
  );
}

// ---------------- Styles ----------------

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 12 : 6,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: colors.onSurface,
    // Zeroing the outline avoids the harsh RNW focus ring inside the pill.
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : {}),
  },
  noMatch: {
    marginTop: 20,
    alignItems: "center",
    padding: spacing.lg,
    gap: 6,
  },
  noMatchTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
  },
  noMatchText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    lineHeight: 18,
  },
  rangeRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
    paddingRight: 8,
    marginBottom: spacing.md,
  },
  rangePill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rangePillActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  rangePillText: {
    fontSize: 12.5,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  rangePillTextActive: {
    color: "#FFFFFF",
  },
  empty: {
    marginTop: 40,
    alignItems: "center",
    padding: spacing.lg,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    marginBottom: 14,
    lineHeight: 18,
  },
  emptyCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  emptyCtaText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
    letterSpacing: 0.3,
  },
  row: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  rowHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  templateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  templateBadgeTxt: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.5,
  },
  rowTicket: {
    flex: 1,
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  rowCustomer: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 8,
  },
  rowMetaRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 8,
    flexWrap: "wrap",
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.surfaceSecondary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    maxWidth: "48%",
  },
  metaChipTxt: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.2,
  },
  rowFootRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 6,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  rowNet: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.success,
  },
  rowWhen: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
  },
  fab: {
    position: "absolute",
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.lg,
    paddingTop: 8,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginVertical: 8,
  },
  sheetTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  sheetAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderRadius: radius.md,
    paddingHorizontal: 8,
  },
  sheetActionIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetActionLbl: {
    flex: 1,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});
