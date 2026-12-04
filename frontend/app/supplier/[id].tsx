import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { PayAmountCard, PayMethodChips, standardPayOptions } from "../../src/PaymentUI";
import React, { useCallback, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../../src/AppText";
import { ScreenHeader } from "../../src/ScreenHeader";
import { BillPhotoField } from "../../src/BillPhotoField";
import { BillPhotoPreview } from "../../src/BillPhotoPreview";
import { HeaderActions } from "../../src/HeaderActions";
import { useSafeAreaInsets } from "../../src/safeArea";
import {
  addSupplierPayment,
  addSupplierPurchase,
  deleteCustomer,
  deletePayment,
  deleteSupplierPurchase,
  getCustomer,
  formatAmt,
  getPayment,
  getSupplierLedger,
  getSupplierPurchase,
  formatDcNo,
  listMaterials,
  updatePayment,
  updateSupplierPurchase,
} from "../../src/store";
import { ActionSheet } from "../../src/ActionSheet";
import type { SupplierLedgerRow } from "../../src/store";
import { fmtTime } from "../../src/dateFormat";
import type { Customer, Material } from "../../src/types";
import { PaidNowField, paidNowAmount, paidNowError, type PaidMode } from "../../src/PaidNowField";
import { colors, monoFont, radius, softCard, spacing } from "../../src/theme";
import { Button, Field } from "../../src/ui";
import { Modal } from "../../src/AppModal";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";
import { EmptyScene } from "../../src/HomeToday";
import { TxnFilterButton, TxnFilterMenu } from "../../src/TxnFilterSelect";
import { DateField } from "../../src/DateField";
import { ConfirmPopup } from "../../src/ActionPopup";
import { buildSupplierStatement } from "../../src/supplierStatement";
import { PickerModal } from "../../src/Picker";
import { docFileName, downloadPdf, shareToWhatsApp } from "../../src/pdf";
import { ownerBrandName } from "../../src/bizDetails";
import { StatementPreview } from "../../src/StatementPreview";

const rs = (n: number) => formatAmt(Math.abs(n));
const pad = (n: number) => String(n).padStart(2, "0");
/** Any stored date (ISO / YYYY-MM-DD) → local YYYY-MM-DD. */
const ymd = (iso: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso.slice(0, 10) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const ymdToDmy = (s: string) => s.split("-").reverse().join("-");
const dmyToYmd = (s: string) => s.split("-").reverse().join("-");
const todayDmy = () => ymdToDmy(ymd(new Date().toISOString()));
const fmtGroup = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

type Filter = "all" | "purchases" | "payments";
type Row = SupplierLedgerRow & { day: string; balance: number };

/** Khata Book → Supplier ledger: Opening + Purchases − Payments = You'll Pay. */
export default function SupplierDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [sup, setSup] = useState<Customer | undefined>();
  const [led, setLed] = useState<Awaited<ReturnType<typeof getSupplierLedger>> | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const winW = useWindowDimensions().width;
  const [menuOpen, setMenuOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  // Pay sheet (new or editing an existing payment).
  const [payOpen, setPayOpen] = useState(false);
  const [editPayId, setEditPayId] = useState<string | null>(null);
  // Same sheet records a manual credit purchase (balance ↑) or a payment (balance ↓).
  const [sheetKind, setSheetKind] = useState<"pay" | "purchase">("pay");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [origDate, setOrigDate] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | undefined>();
  const [viewPhoto, setViewPhoto] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [payDate, setPayDate] = useState(todayDmy());
  const [method, setMethod] = useState<string>("Cash");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [delPayOpen, setDelPayOpen] = useState(false);
  // New purchase: paid-now part saved as a linked supplier payment.
  const [paidMode, setPaidMode] = useState<PaidMode>("none");
  const [paidPart, setPaidPart] = useState("");
  const [paidErr, setPaidErr] = useState<string | undefined>();
  // Material bought (optional) — becomes the ledger card heading.
  const [materials, setMaterials] = useState<Material[]>([]);
  const [matId, setMatId] = useState<string | null>(null);
  // Saved name kept so a material later deleted in Settings isn't wiped on edit.
  const [savedMatName, setSavedMatName] = useState<string | null>(null);
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const matName = matId ? materials.find((m) => m.id === matId)?.name || savedMatName : null;
  // Same supplier + same day + same amount already in the ledger → confirm first.
  const [dupRow, setDupRow] = useState<Row | null>(null);
  // Statement sheet.
  const [stmtOpen, setStmtOpen] = useState(false);
  const [from, setFrom] = useState(todayDmy());
  const [to, setTo] = useState(todayDmy());
  const [busy, setBusy] = useState<"pdf" | "wa" | null>(null);
  const [previewHtml, setPreviewHtml] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    setSup(await getCustomer(id));
    setLed(await getSupplierLedger(id));
    setMaterials(await listMaterials());
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useSyncedLoader(load);

  // Running balance oldest → newest, then shown newest first.
  const allRows = useMemo<Row[]>(() => {
    if (!led) return [];
    let bal = led.opening;
    // Same day: by saved time (trip rows carry the DC date at midnight, so
    // createdAt is the real moment), latest on top. A purchase always
    // precedes the payment saved with it, keeping running balances right.
    const at = (r: SupplierLedgerRow) => r.createdAt || r.date;
    const asc = [...led.rows]
      .map((r) => ({ ...r, day: ymd(r.date) }))
      .sort((a, b) =>
        a.day !== b.day ? (a.day < b.day ? -1 : 1) : at(a) !== at(b) ? (at(a) < at(b) ? -1 : 1) : (b.amount > 0 ? 1 : 0) - (a.amount > 0 ? 1 : 0),
      );
    return asc.map((r) => ({ ...r, balance: (bal += r.amount) })).reverse();
  }, [led]);
  const shown = allRows.filter((r) => (filter === "all" ? true : filter === "purchases" ? r.amount > 0 : r.amount < 0));
  const groups = useMemo(() => {
    const g: { day: string; rows: Row[] }[] = [];
    for (const r of shown) {
      const last = g[g.length - 1];
      if (last && last.day === r.day) last.rows.push(r);
      else g.push({ day: r.day, rows: [r] });
    }
    return g;
  }, [shown]);
  const lastPaid = allRows.find((r) => r.amount < 0);

  const openPurchase = async (purchaseId?: string) => {
    setErr(undefined);
    setSheetKind("purchase");
    const p = purchaseId ? await getSupplierPurchase(purchaseId) : undefined;
    setEditPayId(p ? p.id : null);
    setAmount(p ? String(p.amount) : "");
    setPayDate(p ? ymdToDmy(ymd(p.date)) : todayDmy());
    setNote(p?.note || "");
    setQty(p?.qty ? String(p.qty) : "");
    setRate(p?.rate ? String(p.rate) : "");
    setOrigDate(p?.date || null);
    setPhoto(p?.photo || undefined);
    setMatId(p?.materialId ?? null);
    setSavedMatName(p?.materialName ?? null);
    setPaidMode("none");
    setPaidPart("");
    setMethod("Cash");
    setPayOpen(true);
  };

  const openPay = async (payId?: string) => {
    setErr(undefined);
    setSheetKind("pay");
    if (payId) {
      const p = await getPayment(payId);
      if (!p) return;
      setEditPayId(payId);
      setAmount(String(p.amount));
      setPayDate(ymdToDmy(ymd(p.date)));
      setMethod(p.method || "Cash");
      setNote(p.note || "");
    } else {
      setEditPayId(null);
      setAmount("");
      setPayDate(todayDmy());
      setMethod("Cash");
      setNote("");
    }
    setPayOpen(true);
  };

  // Purchase: Qty × Rate fills Amount automatically; else type Amount directly.
  const q = parseFloat(qty);
  const rt = parseFloat(rate);
  const autoAmt = sheetKind === "purchase" && q > 0 && rt > 0 ? Math.round(q * rt * 100) / 100 : null;

  const onPay = async (skipDupCheck = false) => {
    const amt = autoAmt ?? parseFloat(amount);
    if (!(amt > 0)) {
      setErr("Enter an amount");
      return;
    }
    const newPurchase = sheetKind === "purchase" && !editPayId;
    if (newPurchase && paidNowError(paidMode, paidPart, amt)) {
      setPaidErr(paidNowError(paidMode, paidPart, amt));
      return;
    }
    const [d, m, y] = payDate.split("-").map(Number);
    const now = new Date();
    // Editing on the same day keeps the original time (list order stays put).
    const date =
      editPayId && origDate && ymd(origDate) === `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
        ? origDate
        : new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).toISOString();
    if (newPurchase && !skipDupCheck) {
      const day = ymd(date);
      const dup = allRows.find(
        (r) => (r.kind === "purchase" || r.kind === "purchase_trip") && r.day === day && Math.abs(r.amount - amt) < 0.01,
      );
      if (dup) {
        setDupRow(dup);
        return;
      }
    }
    setSaving(true);
    try {
      if (sheetKind === "purchase") {
        const fields = {
          amount: amt,
          date,
          note: note.trim(),
          qty: autoAmt ? q : null,
          rate: autoAmt ? rt : null,
          unit: null,
          photo: photo || null,
          materialId: matId,
          materialName: matName,
        };
        if (editPayId) await updateSupplierPurchase(editPayId, fields);
        else {
          const row = await addSupplierPurchase({ supplierId: id!, ...fields });
          const paid = paidNowAmount(paidMode, paidPart, amt);
          if (paid > 0)
            await addSupplierPayment({ supplierId: id!, amount: paid, date, method, note: "Paid with purchase", supplierPurchaseId: row.id });
        }
        toast.success(editPayId ? "Purchase updated" : "Purchase added");
      } else if (editPayId) {
        await updatePayment(editPayId, { amount: amt, date, method: method as any, note: note.trim() });
        toast.success("Payment updated");
      } else {
        await addSupplierPayment({ supplierId: id!, amount: amt, date, method, note: note.trim() });
        toast.success("Payment recorded");
      }
      setPayOpen(false);
      load();
    } catch (e: any) {
      toast.error(e?.message || "Could not save payment");
    } finally {
      setSaving(false);
    }
  };

  const onRowPress = (r: Row) => {
    if (r.kind === "payment") openPay(r.refId);
    else if (r.kind === "purchase") openPurchase(r.refId);
    else router.push(`/add-trip?editId=${r.refId}`);
  };

  const openStatement = () => {
    setMenuOpen(false);
    const first = allRows[allRows.length - 1]?.day;
    setFrom(first ? ymdToDmy(first) : todayDmy());
    setTo(todayDmy());
    setStmtOpen(true);
  };

  const makeStatement = async () => {
    const f = dmyToYmd(from);
    const t = dmyToYmd(to);
    const asc = [...allRows].reverse();
    const before = asc.filter((r) => r.day < f).reduce((s, r) => s + r.amount, 0);
    const inRange = asc.filter((r) => r.day >= f && r.day <= t);
    return buildSupplierStatement({
      business: await ownerBrandName(),
      supplier: { name: sup?.name || "Supplier", phone: sup?.phone, gstin: sup?.gstin, address: sup?.address },
      from: f,
      to: t,
      opening: (led?.opening || 0) + before,
      rows: inRange.map((r) => ({ ...r, date: r.day })),
    });
  };

  const onStatement = async (kind: "pdf" | "wa") => {
    if (dmyToYmd(from) > dmyToYmd(to)) {
      toast.error("From date must be before To date");
      return;
    }
    setBusy(kind);
    try {
      const { html, summary } = await makeStatement();
      const filename = docFileName(sup?.name, "Supplier_Statement", from, to);
      if (kind === "pdf") await downloadPdf(html, filename);
      else await shareToWhatsApp({ html, summary, phone: sup?.phone, filename });
      setStmtOpen(false);
      setPreviewHtml("");
    } catch (e: any) {
      toast.error(e?.message || "Could not create statement");
    } finally {
      setBusy(null);
    }
  };

  const onPreview = async () => {
    if (dmyToYmd(from) > dmyToYmd(to)) {
      toast.error("From date must be before To date");
      return;
    }
    try {
      setPreviewHtml((await makeStatement()).html);
    } catch (e: any) {
      toast.error(e?.message || "Could not create statement");
    }
  };

  const toPay = led?.toPay ?? 0;
  const phoneDigits = (sup?.phone || "").replace(/\D/g, "");
  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceHome }}>
      <ScreenHeader
        title={sup?.name || "Supplier"}
        subtitle={sup?.phone || "Supplier ledger"}
        fallbackHref="/customers"
        right={
          <HeaderActions
            phone={phoneDigits ? sup?.phone : undefined}
            name={sup?.name}
            onMore={() => setMenuOpen(true)}
            callTestID="supplier-call"
            moreTestID="supplier-menu"
          />
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120 }}>
        <View style={styles.summary} testID="supplier-summary">
          <Text style={styles.sumLbl}>{toPay >= 0 ? "You'll Pay" : "Advance with supplier"}</Text>
          <Text testID="supplier-to-pay" style={[styles.sumAmt, toPay <= 0 && { color: colors.success }]}>{rs(toPay)}</Text>
          <View style={styles.sumRow}>
            {(
              [
                ["Opening", led?.opening ?? 0],
                ["Purchases", led?.purchases ?? 0],
                ["Paid", led?.paid ?? 0],
              ] as const
            ).map(([l, v]) => (
              <View key={l} style={styles.sumCell}>
                <Text style={styles.cellLbl} numberOfLines={1}>{l}</Text>
                {/* Always one line — font shrinks instead of wrapping. */}
                <Text style={[styles.cellVal, { fontSize: Math.max(9, (rs(v).length > 11 ? 11 : rs(v).length > 10 ? 12 : rs(v).length > 8 ? 13 : 14) - (winW < 360 ? 2 : 0)) }]} numberOfLines={1} ellipsizeMode="clip" adjustsFontSizeToFit minimumFontScale={0.6}>{rs(v)}</Text>
              </View>
            ))}
          </View>
          <View style={styles.lastPaid}>
            <Ionicons name="time-outline" size={14} color={colors.muted} />
            <Text style={styles.lastPaidText} testID="supplier-last-paid">
              {lastPaid ? `Last paid ${rs(lastPaid.amount)} on ${fmtGroup(lastPaid.day)}` : "No payments yet"}
            </Text>
          </View>
        </View>

        {/* Same row as the Customer ledger: transaction select 50/50
            beside View Statements (Dec 2026 consistency). */}
        <View style={styles.tabsWrap}>
          <View style={styles.ctaRow}>
            <TxnFilterButton value={filter} open={filterOpen} onToggle={() => setFilterOpen((v) => !v)} />
            <Pressable
              testID="supplier-statement-btn"
              onPress={openStatement}
              style={({ pressed }) => [styles.stmtCta, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="document-text" size={16} color={colors.brand} />
              <Text style={styles.stmtCtaText} numberOfLines={1}>View Statements</Text>
            </Pressable>
          </View>
          {filterOpen ? (
            <TxnFilterMenu<Filter>
              options={["all", "purchases", "payments"]}
              value={filter}
              onSelect={(v) => {
                setFilter(v);
                setFilterOpen(false);
              }}
            />
          ) : null}
        </View>

        {led && shown.length === 0 ? (
          <View>
            <EmptyScene
              testID="supplier-empty-scene"
              title={filter === "payments" ? "No payments yet" : filter === "purchases" ? "No purchases yet" : "No transactions yet"}
              hint="Add a purchase, link a Loading Point, or record a payment"
            />
          </View>
        ) : (
          groups.map((g) => (
            <View key={g.day}>
              {/* Centered date with side lines — same as Customer ledger. */}
              <View style={styles.dayDivider}>
                <View style={styles.dayDividerLine} />
                <Text style={styles.groupHdr}>{fmtGroup(g.day)}</Text>
                <View style={styles.dayDividerLine} />
              </View>
              <View style={styles.list}>
                {g.rows.map((r, i) => {
                  const out = r.amount < 0;
                  const ct = r.createdAt ? new Date(r.createdAt) : null;
                  const time = ct && !isNaN(ct.getTime()) ? fmtTime(ct) : "";
                  return (
                    <Pressable
                      key={r.id}
                      onPress={() => onRowPress(r)}
                      style={({ pressed }) => [styles.row, i > 0 && styles.rowDivider, pressed && { backgroundColor: colors.surfaceSecondary }]}
                      testID={`supplier-txn-${r.kind}`}
                    >
                      <View style={[styles.dot, { backgroundColor: out ? colors.successBg : colors.warningBg }]}>
                        <Ionicons
                          name={out ? "arrow-up" : "cube-outline"}
                          size={16}
                          color={out ? colors.success : colors.warningStrong}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowTitle} numberOfLines={2}>{r.title}</Text>
                        {r.qtyText ? <Text style={styles.rowQty} numberOfLines={1}>{r.qtyText}</Text> : null}
                        {r.kind === "purchase_trip" ? (
                          r.place || r.vehicle ? (
                            <View style={styles.metaRow}>
                              {r.place ? <Ionicons name="location-outline" size={13} color={colors.muted} /> : null}
                              <Text style={styles.metaText} numberOfLines={1}>
                                {[r.place, r.vehicle].filter(Boolean).join(" · ")}
                              </Text>
                            </View>
                          ) : null
                        ) : r.sub || (r.kind === "paid_at_loading" && r.vehicle) ? (
                          <Text style={styles.metaText} numberOfLines={2}>
                            {[r.sub, r.kind === "paid_at_loading" ? r.vehicle : null].filter(Boolean).join(" · ")}
                          </Text>
                        ) : null}
                        {r.kind === "purchase_trip" || r.kind === "purchase" || time ? (
                          <View style={styles.footRow}>
                            {r.kind === "purchase_trip" && r.dcNo ? (
                              <View style={styles.tagPill}>
                                <Text style={styles.tagText}>{`DC ${formatDcNo(r.dcNo)}`}</Text>
                              </View>
                            ) : r.kind === "purchase" ? (
                              <View style={styles.tagPill}>
                                <Text style={styles.tagText}>Direct</Text>
                              </View>
                            ) : null}
                            {time ? <Text style={styles.footTime} numberOfLines={1}>{time}</Text> : null}
                          </View>
                        ) : null}
                      </View>
                      {r.photo ? (
                        <Pressable
                          testID="supplier-txn-photo"
                          onPress={() => setViewPhoto(r.photo!)}
                          hitSlop={8}
                          style={styles.attachBtn}
                          accessibilityLabel="Open photo"
                        >
                          <Ionicons name="attach" size={18} color={colors.brandPrimary} />
                        </Pressable>
                      ) : null}
                      <View style={styles.rowRight}>
                        <Text style={[styles.rowAmt, { color: out ? colors.success : colors.onSurface }]} numberOfLines={1}>
                          {out ? "− " : "+ "}{rs(r.amount)}
                        </Text>
                        <Text style={styles.rowBal} numberOfLines={1}>Bal {rs(r.balance)}{r.balance < 0 ? " Adv" : ""}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
        {/* Same footer buttons as the Customer ledger. */}
        <Pressable
          testID="supplier-add-bill-btn"
          onPress={() => openPurchase()}
          style={({ pressed }) => [styles.footerBtn, { backgroundColor: colors.surface }, pressed && { opacity: 0.88 }]}
        >
          <Ionicons name="add-circle-outline" size={18} color={colors.brand} />
          <Text style={[styles.footerBtnText, { color: colors.brand }]} numberOfLines={1}>Add Purchase</Text>
        </Pressable>
        <Pressable
          testID="supplier-pay-btn"
          onPress={() => openPay()}
          style={({ pressed }) => [styles.footerBtn, { backgroundColor: colors.brand }, pressed && { opacity: 0.88 }]}
        >
          <Ionicons name="cash-outline" size={18} color="#fff" />
          <Text style={styles.footerBtnText} numberOfLines={1}>Pay Supplier</Text>
        </Pressable>
      </View>

      <ActionSheet
        testID="supplier-menu-sheet"
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={sup?.name || "Supplier"}
        subtitle="Supplier actions"
        actions={[
          ...(phoneDigits
            ? [
                {
                  key: "wa",
                  label: "WhatsApp Chat",
                  ionicon: "logo-whatsapp",
                  tone: "success" as const,
                  testID: "supplier-menu-whatsapp",
                  onPress: () => {
                    setMenuOpen(false);
                    Linking.openURL(`https://wa.me/${phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits}`).catch(() => {});
                  },
                },
              ]
            : []),
          {
            key: "edit",
            label: "Edit Supplier",
            ionicon: "create-outline",
            testID: "supplier-edit",
            onPress: () => {
              setMenuOpen(false);
              router.push(`/add-customer?editId=${id}&party=supplier`);
            },
          },
          {
            key: "del",
            label: "Delete Supplier",
            ionicon: "trash-outline",
            tone: "danger",
            testID: "supplier-delete",
            onPress: () => {
              setMenuOpen(false);
              setDelOpen(true);
            },
          },
        ]}
      />

      <ActionSheet
        testID="supplier-delete-sheet"
        visible={delOpen}
        onClose={() => setDelOpen(false)}
        title={`Delete ${sup?.name || "supplier"}?`}
        subtitle="Its payments and purchase bills are removed too. Loading points are only unlinked."
        actions={[
          {
            key: "del",
            label: "Delete Supplier",
            ionicon: "trash-outline",
            tone: "danger",
            testID: "supplier-delete-confirm",
            onPress: async () => {
              setDelOpen(false);
              try {
                await deleteCustomer(id!);
                toast.success("Supplier deleted");
                if (router.canGoBack()) router.back();
                else router.replace("/customers");
              } catch (e: any) {
                toast.error(e?.message || "Could not delete supplier");
              }
            },
          },
        ]}
      />

      <BillPhotoPreview visible={!!viewPhoto} uri={viewPhoto || undefined} title="Purchase Photo" onClose={() => setViewPhoto(null)} />

      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)} avoidKeyboard>
        <Pressable style={styles.backdrop} onPress={() => setPayOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="supplier-pay-sheet">
          <View style={styles.sheetHdr}>
            <Text style={[styles.sheetTitle, { marginBottom: 0 }]}>
              {sheetKind === "purchase" ? (editPayId ? "Edit Purchase" : "Add Purchase") : editPayId ? "Edit Payment" : `Pay ${sup?.name || "Supplier"}`}
            </Text>
            <View style={{ flexDirection: "row" }}>
              {editPayId ? (
                <Pressable testID="supplier-pay-delete" onPress={() => setDelPayOpen(true)} hitSlop={8} style={styles.sheetIcon} accessibilityLabel="Delete">
                  <Ionicons name="trash-outline" size={20} color={colors.error} />
                </Pressable>
              ) : null}
              <Pressable testID="supplier-pay-close" onPress={() => setPayOpen(false)} hitSlop={8} style={styles.sheetIcon} accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
          </View>
          {/* Fields scroll; Save stays pinned below so it is always visible. */}
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {sheetKind === "purchase" ? (
            <>
              <Pressable
                testID="supplier-purchase-material"
                onPress={() => setMatPickerOpen(true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.matRow, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name="cube-outline" size={16} color={colors.brand} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.matLabel}>Material (optional)</Text>
                  <Text style={[styles.matValue, !matName && { color: colors.muted, fontWeight: "500" }]} numberOfLines={1}>
                    {matName || "Select material"}
                  </Text>
                </View>
                {matId ? (
                  <Pressable testID="supplier-purchase-material-clear" onPress={() => setMatId(null)} hitSlop={14} accessibilityLabel="Clear material">
                    <Ionicons name="close-circle" size={18} color={colors.muted} />
                  </Pressable>
                ) : (
                  <Ionicons name="chevron-down" size={16} color={colors.muted} />
                )}
              </Pressable>
              <View style={styles.qtyRow}>
                <View style={{ flex: 1 }}>
                  <Field testID="supplier-purchase-qty" label="Quantity" value={qty} onChangeText={(t) => setQty(t.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
                </View>
                <Text style={styles.times}>×</Text>
                <View style={{ flex: 1 }}>
                  <Field testID="supplier-purchase-rate" label="Rate" prefix="₹" value={rate} onChangeText={(t) => setRate(t.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
                </View>
              </View>
            </>
          ) : null}
          {autoAmt !== null ? (
            <View style={styles.autoAmt} testID="supplier-purchase-auto-amount">
              <Text style={styles.autoAmtLbl}>Amount</Text>
              <Text style={styles.autoAmtVal}>{rs(autoAmt)}</Text>
            </View>
          ) : (
          <PayAmountCard
            testID="supplier-pay-amount"
            label={sheetKind === "purchase" ? "Amount" : "Amount paid"}
            value={amount}
            onChangeText={(t) => { setAmount(t); setErr(undefined); }}
            error={err}
          />
          )}
          <DateField testID="supplier-pay-date" label={sheetKind === "purchase" ? "Purchase Date" : "Payment Date"} value={payDate} onChange={setPayDate} compact />
          <View style={{ height: spacing.md }} />
          {sheetKind === "purchase" && !editPayId ? (
            <PaidNowField
              testID="supplier-purchase-paid"
              total={autoAmt ?? (parseFloat(amount) || 0)}
              mode={paidMode}
              onMode={(m) => { setPaidMode(m); setPaidErr(undefined); }}
              partial={paidPart}
              onPartial={(v) => { setPaidPart(v); setPaidErr(undefined); }}
              method={method}
              onMethod={setMethod}
              error={paidErr}
            />
          ) : null}
          {sheetKind === "pay" ? (
          <>
          <PayMethodChips
            options={standardPayOptions("Account Transfer")}
            value={method}
            onChange={(m) => setMethod(m as any)}
            testIDFor={(m) => `supplier-pay-method-${m.replace(/\s+/g, "-").toLowerCase()}`}
          />
          </>
          ) : null}
          <Field
            testID="supplier-pay-note"
            label={sheetKind === "purchase" ? "Description" : "Reference / Note"}
            value={note}
            onChangeText={setNote}
            placeholder={sheetKind === "purchase" ? "" : "UTR, cheque no, remarks"}
          />
          {sheetKind === "purchase" ? (
            <BillPhotoField testID="supplier-purchase-photo" label="Photo / Invoice" value={photo} onChange={setPhoto} compact emptyText="Add Photo" />
          ) : null}
          </ScrollView>
          <View style={{ height: spacing.md }} />
          <Button testID="supplier-pay-save" label={saving ? "Saving…" : sheetKind === "purchase" ? (editPayId ? "Update Purchase" : "Save Purchase") : editPayId ? "Update Payment" : "Save Payment"} onPress={() => onPay()} disabled={saving} fullWidth />
        </View>
        <PickerModal
          testID="supplier-material-picker"
          visible={matPickerOpen}
          selectedId={matId}
          onClose={() => setMatPickerOpen(false)}
          title="Select Material"
          options={materials.map((m) => ({ id: m.id, label: m.name }))}
          onSelect={(mid) => setMatId(mid)}
          emptyText="No materials yet — add them in Settings → Materials"
        />
        <ConfirmPopup
          testID="supplier-purchase-dup-confirm"
          visible={!!dupRow}
          onClose={() => setDupRow(null)}
          title="Possible duplicate"
          subtitle={dupRow ? `${dupRow.kind === "purchase_trip" ? "A trip purchase" : "A purchase"} of ${rs(dupRow.amount)} is already recorded for this supplier on this date. Save again?` : ""}
          actions={[
            {
              key: "save",
              label: "Save anyway",
              icon: "checkmark-outline",
              instant: true,
              testID: "supplier-purchase-dup-yes",
              onPress: () => {
                setDupRow(null);
                onPay(true);
              },
            },
          ]}
        />
        <ConfirmPopup
          testID="supplier-pay-delete-confirm"
          visible={delPayOpen}
          onClose={() => setDelPayOpen(false)}
          title={sheetKind === "purchase" ? "Delete this purchase?" : "Delete this payment?"}
          subtitle={sheetKind === "purchase" ? "The supplier balance will go down by this amount. A payment saved with this purchase is removed too." : "The supplier balance will go up by this amount."}
          actions={[
            {
              key: "del",
              label: "Delete",
              tone: "danger",
              icon: "trash-outline",
              instant: true,
              testID: "supplier-pay-delete-yes",
              onPress: async () => {
                setDelPayOpen(false);
                if (!editPayId) return;
                try {
                  if (sheetKind === "purchase") await deleteSupplierPurchase(editPayId);
                  else await deletePayment(editPayId);
                  toast.success("Deleted");
                  setPayOpen(false);
                  load();
                } catch (e: any) {
                  toast.error(e?.message || "Could not delete payment");
                }
              },
            },
          ]}
        />
      </Modal>

      <Modal visible={stmtOpen} transparent animationType="slide" onRequestClose={() => setStmtOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setStmtOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="supplier-statement-sheet">
          <Text style={styles.sheetTitle}>Supplier Statement</Text>
          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <DateField testID="supplier-stmt-from" label="From" value={from} onChange={setFrom} compact />
            </View>
            <View style={{ flex: 1 }}>
              <DateField testID="supplier-stmt-to" label="To" value={to} onChange={setTo} compact />
            </View>
          </View>
          <View style={{ marginTop: spacing.lg }}>
            <Button
              testID="supplier-stmt-preview"
              label="Preview Statement"
              icon={<Ionicons name="eye-outline" size={18} color={colors.onBrand} />}
              onPress={onPreview}
              disabled={!!busy}
              fullWidth
            />
          </View>
          <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button testID="supplier-stmt-download" variant="secondary" label={busy === "pdf" ? "Preparing…" : "Download PDF"} onPress={() => onStatement("pdf")} disabled={!!busy} fullWidth />
            </View>
            <View style={{ flex: 1 }}>
              <Button testID="supplier-stmt-whatsapp" variant="secondary" label={busy === "wa" ? "Preparing…" : "WhatsApp"} onPress={() => onStatement("wa")} disabled={!!busy} fullWidth />
            </View>
          </View>
        </View>
        <StatementPreview
          visible={!!previewHtml}
          html={previewHtml}
          title={`${sup?.name || "Supplier"} · ${from} – ${to}`}
          busy={busy}
          onClose={() => setPreviewHtml("")}
          onDownload={() => onStatement("pdf")}
          onWhatsApp={() => onStatement("wa")}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  qtyRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  attachBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary },
  times: { fontSize: 18, fontWeight: "700", color: colors.muted, marginTop: 38 },
  autoAmt: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: spacing.md, marginBottom: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  autoAmtLbl: { fontSize: 13, fontWeight: "600", color: colors.muted },
  autoAmtVal: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  // Same as Customer ledger shareCtaRow / View Statements half button.
  ctaRow: { flexDirection: "row", alignItems: "stretch", gap: spacing.sm },
  stmtCta: {
    flex: 1,
    flexBasis: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  stmtCtaText: { color: colors.brand, fontWeight: "800", fontSize: 12.5 },
  footerBtn: { flex: 1, height: 44, paddingHorizontal: spacing.sm, borderRadius: 12, borderWidth: 1, borderColor: colors.brand, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing.sm },
  footerBtnText: { color: "#fff", fontWeight: "500", fontSize: 14, letterSpacing: 0.2 },
  summary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    borderLeftColor: colors.warningStrong,
    borderRadius: 16,
    padding: spacing.lg,
  },
  sumLbl: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  sumAmt: { fontFamily: monoFont, fontSize: 26, fontWeight: "800", color: colors.warningStrong, marginTop: 4 },
  sumRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  sumCell: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  cellLbl: { fontSize: 11.5, color: colors.muted },
  cellVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  lastPaid: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.md },
  lastPaidText: { fontSize: 12, color: colors.muted },
  tabsWrap: { marginTop: spacing.md, marginBottom: spacing.xs },
  dayDivider: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 20, marginBottom: 10 },
  dayDividerLine: { flex: 1, height: 1, backgroundColor: colors.divider },
  groupHdr: { fontSize: 12, fontWeight: "700", letterSpacing: 1, color: colors.muted, textTransform: "uppercase" },
  // Home soft-card language (same as Customer ledger day cards).
  list: { backgroundColor: colors.surface, borderRadius: 16, ...softCard },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  rowRight: { alignItems: "flex-end", flexShrink: 0, minWidth: 104 },
  rowTime: { fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 3 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700", color: colors.onSurface },
  rowSub: { fontSize: 13, lineHeight: 18, fontWeight: "500", color: colors.muted, marginTop: 2 },
  // Purchase card lines — same hierarchy as the Customer transaction card.
  rowQty: { fontSize: 13, lineHeight: 18, fontWeight: "500", color: colors.muted, marginTop: 2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  metaText: { flexShrink: 1, fontSize: 12.5, lineHeight: 17, color: colors.muted, marginTop: 2 },
  footRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  tagPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.surfaceSecondary, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  tagText: { fontSize: 11, fontWeight: "600", color: colors.muted, letterSpacing: 0.2 },
  footTime: { fontSize: 12, lineHeight: 16, color: colors.muted },
  matRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 52, paddingHorizontal: spacing.md, marginBottom: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  matLabel: { fontSize: 11.5, fontWeight: "600", color: colors.muted },
  matValue: { fontSize: 14.5, fontWeight: "700", color: colors.onSurface, marginTop: 1 },
  rowAmt: { fontFamily: monoFont, fontSize: 15, lineHeight: 20, fontWeight: "800" },
  rowBal: { fontFamily: monoFont, fontSize: 12, color: colors.muted, marginTop: 2 },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: spacing.lg,
    maxHeight: "90%",
  },
  sheetHdr: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  sheetIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.md },
  methodLbl: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary, marginBottom: spacing.sm },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center", backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.brand, fontWeight: "700" },
});
