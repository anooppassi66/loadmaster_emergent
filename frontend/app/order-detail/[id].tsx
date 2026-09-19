import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";
import {
  cancelOrder,
  completeOrderLoading,
  convertOrderToTrip,
  getOrder,
  isOrderReadyForTrip,
  markOrderLoading,
  updateOrderDelivery,
} from "../../src/store";
import type { Order, OrderStatus } from "../../src/types";
import { BillPhotoField } from "../../src/BillPhotoField";
import { Field } from "../../src/ui";
import { useSyncedLoader } from "../../src/sync";

/**
 * Order detail — shows a single order and offers the lifecycle actions
 * available at each stage:
 *   • new / pending → "Loading Order" (opens a sheet for qty + photo)
 *   • new / pending → "Cancel Order"
 *   • loading       → same as new (user re-opens the loading sheet)
 *   • draft         → read-only (already loaded)
 *   • cancelled     → read-only (kept in history)
 */

const STATUS_META: Record<
  OrderStatus,
  { color: string; label: string; hint: string }
> = {
  new: { color: "#2563EB", label: "NEW", hint: "Awaiting action" },
  pending: {
    color: "#F59E0B",
    label: "PENDING",
    hint: "Moved to pending — take action or cancel",
  },
  loading: {
    color: "#7C3AED",
    label: "LOADING",
    hint: "Fill purchase details to move to Draft",
  },
  draft: {
    color: "#64748B",
    label: "DRAFT",
    hint: "Add delivery details, then complete to Trip",
  },
  completed: {
    color: "#16A34A",
    label: "COMPLETED",
    hint: "Converted to a full Trip",
  },
  cancelled: {
    color: "#B91C1C",
    label: "CANCELLED",
    hint: "Order cancelled",
  },
};

export default function OrderDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);

  // Loading sheet state — purchase qty + bill photo captured together.
  const [loadingOpen, setLoadingOpen] = useState(false);
  const [purchaseQty, setPurchaseQty] = useState("");
  const [purchasePhoto, setPurchasePhoto] = useState<string>("");

  // Cancel sheet state — optional reason.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Draft → Trip delivery form (inline on the detail page).
  const [dcNo, setDcNo] = useState("");
  const [saleQty, setSaleQty] = useState("");
  const [saleRate, setSaleRate] = useState("");
  const [deliveryLoc, setDeliveryLoc] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");

  const load = useCallback(async () => {
    if (!params.id) return;
    const o = await getOrder(params.id as string);
    setOrder(o || null);
    if (o) {
      setPurchaseQty(o.purchaseQuantity ? String(o.purchaseQuantity) : "");
      setPurchasePhoto(o.purchaseBillPhoto || "");
      setDcNo(o.dcNo || "");
      setSaleQty(o.saleQuantity ? String(o.saleQuantity) : "");
      setSaleRate(o.saleRate ? String(o.saleRate) : "");
      setDeliveryLoc(o.deliveryLocation || "");
      setPurchaseRate(o.purchaseRate ? String(o.purchaseRate) : "");
    }
  }, [params.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const status = (order?.status || "new") as OrderStatus;
  const meta = STATUS_META[status];

  const canAct = status === "new" || status === "pending" || status === "loading";

  const onStartLoading = async () => {
    if (!order) return;
    try {
      setBusy(true);
      // Flip to "loading" first so the tab count updates on every device.
      if (order.status !== "loading") await markOrderLoading(order.id);
      setLoadingOpen(true);
    } catch (e: any) {
      toast.show(e?.message || "Could not open loading step.", "error");
    } finally {
      setBusy(false);
    }
  };

  const onDoneLoading = async () => {
    if (!order) return;
    const qty = parseFloat(purchaseQty);
    if (!(qty > 0)) {
      toast.show("Enter a valid Purchase Quantity.", "error");
      return;
    }
    if (!purchasePhoto) {
      toast.show("Attach the Purchase Bill Photo.", "error");
      return;
    }
    try {
      setBusy(true);
      await completeOrderLoading(order.id, {
        purchaseQuantity: qty,
        purchaseBillPhoto: purchasePhoto,
      });
      toast.show("Saved. Order moved to Draft.", "success");
      setLoadingOpen(false);
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not save loading details.", "error");
    } finally {
      setBusy(false);
    }
  };

  const onCancelConfirm = async () => {
    if (!order) return;
    try {
      setBusy(true);
      await cancelOrder(order.id, cancelReason);
      toast.show("Order cancelled.", "info");
      setCancelOpen(false);
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not cancel.", "error");
    } finally {
      setBusy(false);
    }
  };

  /** Save the delivery-side fields onto a Draft order without moving
   *  it to Trip. Lets the user save partial info and come back later. */
  const onSaveDelivery = async () => {
    if (!order) return;
    try {
      setBusy(true);
      await updateOrderDelivery(order.id, {
        dcNo: dcNo.trim(),
        saleQuantity: saleQty ? Number(saleQty) : undefined,
        saleRate: saleRate ? Number(saleRate) : undefined,
        deliveryLocation: deliveryLoc.trim(),
        purchaseRate: purchaseRate ? Number(purchaseRate) : undefined,
      });
      toast.show("Delivery details saved.", "success");
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not save.", "error");
    } finally {
      setBusy(false);
    }
  };

  /** Convert this Draft order into a full Trip in one tap. Saves the
   *  latest delivery form values first so the conversion never uses
   *  stale data even if the user forgot to hit Save. */
  const onCompleteToTrip = async () => {
    if (!order) return;
    if (!dcNo.trim()) {
      toast.show("Enter DC No.", "error");
      return;
    }
    const sQ = Number(saleQty);
    const sR = Number(saleRate);
    if (!(sQ > 0) || !(sR > 0)) {
      toast.show("Enter Sale Quantity and Sale Rate.", "error");
      return;
    }
    try {
      setBusy(true);
      // Persist the current form state before conversion so
      // convertOrderToTrip reads the freshest values.
      await updateOrderDelivery(order.id, {
        dcNo: dcNo.trim(),
        saleQuantity: sQ,
        saleRate: sR,
        deliveryLocation: deliveryLoc.trim(),
        purchaseRate: purchaseRate ? Number(purchaseRate) : undefined,
      });
      await convertOrderToTrip(order.id);
      toast.show("Order completed. Trip created.", "success");
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not complete order.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!order) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <ScreenHeader
          title="Order"
          subtitle=""
          onBack={() => router.back()}
        />
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>Order not found.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Order"
        subtitle={order.customerName || ""}
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.md,
          paddingBottom: insets.bottom + 32,
        }}
      >
        {/* Status pill + hint */}
        <View style={[styles.statusCard, { borderColor: meta.color }]}>
          <View style={[styles.pill, { backgroundColor: meta.color }]}>
            <Text style={styles.pillText}>{meta.label}</Text>
          </View>
          <Text style={styles.statusHint}>{meta.hint}</Text>
        </View>

        {/* Core details */}
        <View style={styles.detailCard}>
          <Row icon="person" label="Customer" value={order.customerName || "-"} />
          <Row icon="cube" label="Material" value={order.materialName || "-"} />
          <Row icon="location" label="Site" value={order.siteLocation || "-"} />
          <Row icon="calendar" label="Order Date" value={order.orderDate} />
          {order.pendingSince ? (
            <Row
              icon="time"
              label="Pending Since"
              value={order.pendingSince}
              valueColor="#B45309"
            />
          ) : null}
          {order.loadedAt ? (
            <Row
              icon="cloud-done"
              label="Loaded At"
              value={new Date(order.loadedAt).toLocaleString("en-IN")}
            />
          ) : null}
          {order.cancelledAt ? (
            <Row
              icon="close-circle"
              label="Cancelled At"
              value={new Date(order.cancelledAt).toLocaleString("en-IN")}
              valueColor="#B91C1C"
            />
          ) : null}
          {order.cancelReason ? (
            <Row icon="information-circle" label="Reason" value={order.cancelReason} />
          ) : null}
        </View>

        {/* Purchase panel — only shown once loading step ran */}
        {(order.purchaseQuantity || order.purchaseBillPhoto) && (
          <View style={styles.purchaseCard}>
            <Text style={styles.sectionTitle}>Purchase (Loading)</Text>
            {order.purchaseQuantity ? (
              <Row
                icon="scale"
                label="Purchase Quantity"
                value={`${order.purchaseQuantity}`}
              />
            ) : null}
            {order.purchaseBillPhoto ? (
              <View style={{ marginTop: 8 }}>
                <Text style={styles.rowLabel}>Purchase Bill Photo</Text>
                <Image
                  source={{ uri: order.purchaseBillPhoto }}
                  style={styles.billPhoto}
                  resizeMode="contain"
                />
              </View>
            ) : null}
          </View>
        )}

        {/* Delivery details form — shown only when the order is in
            Draft. Filling these fields is what makes the order
            eligible for one-tap conversion to a Trip. */}
        {status === "draft" ? (
          <View style={styles.purchaseCard}>
            <Text style={styles.sectionTitle}>Delivery Details</Text>
            <Field
              testID="draft-dc-no"
              label="DC No"
              value={dcNo}
              onChangeText={setDcNo}
              placeholder="e.g. DC-1024"
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Field
                  testID="draft-sale-qty"
                  label="Sale Qty (MT)"
                  value={saleQty}
                  onChangeText={setSaleQty}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  testID="draft-sale-rate"
                  label="Sale Rate (₹)"
                  value={saleRate}
                  onChangeText={setSaleRate}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <Field
              testID="draft-purchase-rate"
              label="Purchase Rate (₹)"
              value={purchaseRate}
              onChangeText={setPurchaseRate}
              keyboardType="numeric"
              placeholder="Optional — for P&L"
            />
            <Field
              testID="draft-delivery-loc"
              label="Delivery Location"
              value={deliveryLoc}
              onChangeText={setDeliveryLoc}
              placeholder={order.siteLocation || "e.g. Site 3, Kondapur"}
            />
            <View style={styles.actionsRow}>
              <Pressable
                testID="draft-save"
                onPress={onSaveDelivery}
                disabled={busy}
                style={({ pressed }) => [
                  styles.actionBtn,
                  { backgroundColor: "#64748B" },
                  (pressed || busy) && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="save" size={18} color="#FFFFFF" />
                <Text style={styles.actionText}>Save</Text>
              </Pressable>
              <Pressable
                testID="draft-complete-to-trip"
                onPress={onCompleteToTrip}
                disabled={busy}
                style={({ pressed }) => [
                  styles.actionBtn,
                  { backgroundColor: "#16A34A" },
                  (pressed || busy) && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="rocket" size={18} color="#FFFFFF" />
                <Text style={styles.actionText}>Complete → Trip</Text>
              </Pressable>
            </View>
            {!isOrderReadyForTrip({
              ...order,
              dcNo: dcNo.trim() || null,
              saleQuantity: saleQty ? Number(saleQty) : null,
              saleRate: saleRate ? Number(saleRate) : null,
            }) ? (
              <Text style={styles.readyHint}>
                Fill DC No, Sale Qty and Sale Rate to enable Complete → Trip.
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Actions */}
        {canAct ? (
          <View style={styles.actionsRow}>
            <Pressable
              testID="order-action-loading"
              onPress={onStartLoading}
              disabled={busy}
              style={({ pressed }) => [
                styles.actionBtn,
                { backgroundColor: "#7C3AED" },
                (pressed || busy) && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="download" size={18} color="#FFFFFF" />
              <Text style={styles.actionText}>Loading Order</Text>
            </Pressable>
            <Pressable
              testID="order-action-cancel"
              onPress={() => setCancelOpen(true)}
              disabled={busy}
              style={({ pressed }) => [
                styles.actionBtn,
                { backgroundColor: "#B91C1C" },
                (pressed || busy) && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="close-circle" size={18} color="#FFFFFF" />
              <Text style={styles.actionText}>Cancel Order</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      {/* Loading step sheet — Purchase Quantity + Bill Photo */}
      <Modal
        visible={loadingOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setLoadingOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            if (!busy) setLoadingOpen(false);
          }}
        >
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Loading Order</Text>
              <Pressable
                onPress={() => (busy ? null : setLoadingOpen(false))}
                testID="loading-close"
              >
                <Ionicons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>
            <Text style={styles.sheetHint}>
              Enter Purchase Quantity and attach the Purchase Bill Photo,
              then tap Done to move this order to Draft.
            </Text>
            <Field
              testID="loading-qty"
              label="Purchase Quantity (MT)"
              placeholder="e.g. 21.5"
              value={purchaseQty}
              onChangeText={setPurchaseQty}
              keyboardType="numeric"
            />
            <View style={{ marginTop: spacing.sm }}>
              <BillPhotoField
                label="Purchase Bill Photo"
                value={purchasePhoto}
                onChange={(v) => setPurchasePhoto(v || "")}
              />
            </View>
            <Pressable
              testID="loading-done"
              onPress={onDoneLoading}
              disabled={busy}
              style={({ pressed }) => [
                styles.sheetCta,
                (pressed || busy) && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
              <Text style={styles.sheetCtaText}>
                {busy ? "Saving…" : "Done"}
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Cancel sheet with optional reason */}
      <Modal
        visible={cancelOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            if (!busy) setCancelOpen(false);
          }}
        >
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Cancel this order?</Text>
              <Pressable
                onPress={() => (busy ? null : setCancelOpen(false))}
                testID="cancel-close"
              >
                <Ionicons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>
            <Text style={styles.sheetHint}>
              This will move the order to the Cancelled tab. You can still
              see it in Order History.
            </Text>
            <Field
              testID="cancel-reason"
              label="Reason (optional)"
              placeholder="e.g. Customer postponed"
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <Pressable
              testID="cancel-confirm"
              onPress={() => {
                if (typeof (globalThis as any).confirm === "function") {
                  const ok = (globalThis as any).confirm(
                    "Are you sure you want to cancel this order?",
                  );
                  if (!ok) return;
                  onCancelConfirm();
                } else {
                  Alert.alert(
                    "Cancel order?",
                    "Are you sure? The order will move to Cancelled.",
                    [
                      { text: "Keep", style: "cancel" },
                      { text: "Cancel Order", style: "destructive", onPress: onCancelConfirm },
                    ],
                  );
                }
              }}
              disabled={busy}
              style={({ pressed }) => [
                styles.sheetCta,
                { backgroundColor: "#B91C1C" },
                (pressed || busy) && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="trash" size={20} color="#FFFFFF" />
              <Text style={styles.sheetCtaText}>Confirm Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

// --- Small helper row ---
function Row({
  icon,
  label,
  value,
  valueColor,
}: {
  icon: any;
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.rowIconWrap}>
        <Ionicons name={icon} size={16} color={colors.muted} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text
          style={[
            styles.rowValue,
            valueColor ? { color: valueColor } : null,
          ]}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  emptyWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 15, color: colors.muted },
  statusCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pillText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.6,
  },
  statusHint: {
    color: colors.muted,
    fontSize: 13,
    flex: 1,
  },
  detailCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.sm,
    gap: 10,
  },
  purchaseCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.sm,
    gap: 6,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  row: { flexDirection: "row", gap: 10 },
  rowIconWrap: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  rowLabel: {
    fontSize: 11,
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    fontWeight: "700",
  },
  rowValue: {
    fontSize: 14,
    color: colors.onSurface,
    fontWeight: "600",
    marginTop: 2,
  },
  billPhoto: {
    width: "100%",
    height: 240,
    borderRadius: 8,
    marginTop: 6,
    backgroundColor: colors.surfaceSecondary,
  },
  actionsRow: {
    marginTop: spacing.md,
    flexDirection: "row",
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  actionText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  readyHint: {
    marginTop: 6,
    fontSize: 12,
    color: colors.muted,
    fontStyle: "italic",
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: spacing.md,
    gap: 8,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
  },
  sheetHint: {
    fontSize: 13,
    color: colors.muted,
    marginBottom: 4,
  },
  sheetCta: {
    marginTop: spacing.md,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  sheetCtaText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
  },
});
