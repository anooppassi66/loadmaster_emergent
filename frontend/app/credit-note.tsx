import { footerBar, footerPadBottom } from "../src/footerBar";
// Create Credit Note against an issued invoice (Admin only).
// The original invoice is never modified — the CN is its own record.
import Ionicons from "@react-native-vector-icons/ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useAuth } from "../src/auth";
import { DateField } from "../src/DateField";
import { useSafeAreaInsets } from "../src/safeArea";
import { ScreenHeader } from "../src/ScreenHeader";
import { CREDIT_REASONS, creditNotesAsPayments, formatCurrency, formatDate, formatInvNo, getQuote, gstLockedMessage, isDraftInvoice, listCreditNotes, listCustomers, listPayments, listQuotes, listTrips, saveCreditNote } from "../src/store";
import { computeDebitStatus, type DebitStatus } from "../src/ledgerStatus";
import { PickerModal } from "../src/Picker";
import { colors, radius, spacing, input } from "../src/theme";
import { useToast } from "../src/Toast";
import type { CreditNote, QuoteItemDTO, QuoteRecord } from "../src/types";
import { Button } from "../src/ui";

type Reason = CreditNote["reason"];
const REASONS: Reason[] = ["material_return", "rate_difference", "discount", "other"];
const pad = (n: number) => String(n).padStart(2, "0");
const todayDmy = () => {
  const d = new Date();
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
};
const dmyToIso = (v: string) => {
  const m = v.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  return m ? `${m[3]}-${pad(+m[2])}-${pad(+m[1])}` : "";
};
const num = (s: string) => {
  const n = parseFloat((s || "").replace(/,/g, ""));
  return isNaN(n) ? 0 : n;
};
const r2 = (n: number) => +n.toFixed(2);

export default function CreateCreditNote() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { user: me } = useAuth();
  const [inv, setInv] = useState<QuoteRecord | null>(null);
  const [existing, setExisting] = useState<CreditNote[]>([]);
  const [ledger, setLedger] = useState({ legal: "", address: "" });
  const [reason, setReason] = useState<Reason>("material_return");
  const [dateText, setDateText] = useState(todayDmy());
  const [lineText, setLineText] = useState<Record<number, string>>({});
  const [amountText, setAmountText] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // Opened from "New Bill → Create Credit Note" → pick the reference invoice first.
  const [pickList, setPickList] = useState<QuoteRecord[]>([]);
  // Paid / due state per invoice (same rules as the Invoices page).
  const [pickStatus, setPickStatus] = useState<Map<string, DebitStatus>>(new Map());
  // PickerModal calls onClose() right after onSelect() → skip that close.
  const pickedRef = useRef(false);
  useEffect(() => {
    if (invoiceId) return;
    (async () => {
      const l = await listQuotes({ includeVoid: false, includeDraft: false });
      const issued = l.filter((q) => q.documentType === "invoice" && !q.voided && !isDraftInvoice(q));
      setPickList(issued);
      try {
        const [custs, trips, rawPays, cns] = await Promise.all([listCustomers(), listTrips(), listPayments(), listCreditNotes()]);
        const pays = [...rawPays, ...creditNotesAsPayments(cns, issued)];
        const d = new Date();
        const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const all = new Map<string, DebitStatus>();
        for (const c of custs) {
          const inv = issued.filter((q) => q.customerId === c.id);
          if (!inv.length) continue;
          computeDebitStatus(
            c,
            trips.filter((t) => t.customerId === c.id),
            pays.filter((p) => p.customerId === c.id),
            inv,
            day,
          ).forEach((v, k) => all.set(k, v));
        }
        setPickStatus(all);
      } catch {
        /* status is a hint only */
      }
    })();
  }, [invoiceId]);

  useEffect(() => {
    (async () => {
      if (!invoiceId) return;
      const [q, cns, custs] = await Promise.all([getQuote(invoiceId), listCreditNotes(), listCustomers()]);
      setInv(q);
      setExisting(cns.filter((c) => c.invoiceId === invoiceId));
      const c = custs.find((x) => x.id === q?.customerId);
      setLedger({ legal: c?.ledgerName || q?.billToLegalName || "", address: q?.billToAddress || c?.address || "" });
    })();
  }, [invoiceId]);

  const isAdmin = me?.role === "admin" || me?.role === "super_admin";
  const bos = !!inv?.billOfSupply;
  const credited = existing.reduce((s, c) => s + (Number(c.total) || 0), 0);
  const remaining = Math.max(0, r2((Number(inv?.total) || 0) - credited));
  /** Already returned qty per invoice line (earlier Material Return CNs). */
  const returned = useMemo(() => {
    const m: Record<number, number> = {};
    for (const c of existing)
      if (c.reason === "material_return")
        for (const it of c.items) if (it.sourceIndex !== undefined) m[it.sourceIndex] = (m[it.sourceIndex] || 0) + (Number(it.qty) || 0);
    return m;
  }, [existing]);

  const tax = (it: QuoteItemDTO) =>
    bos
      ? { cgstPct: 0, sgstPct: 0 }
      : { cgstPct: Number(it.cgstPct) || 0, sgstPct: Number(it.sgstPct) || 0, ...(Number(it.igstPct) ? { igstPct: Number(it.igstPct) } : {}) };

  const { items, error } = useMemo(() => {
    const out: (QuoteItemDTO & { sourceIndex?: number })[] = [];
    let err = "";
    if (!inv) return { items: out, error: err };
    if (reason === "material_return" || reason === "rate_difference") {
      inv.items.forEach((it, i) => {
        const v = num(lineText[i] || "");
        if (v <= 0) return;
        if (reason === "material_return") {
          const left = r2((Number(it.qty) || 0) - (returned[i] || 0));
          if (v > left + 0.0001) err = `${it.name}: only ${left} left to return`;
          out.push({ name: it.name, description: "Material returned", hsn: it.hsn, qty: v, rate: Number(it.rate) || 0, ...tax(it), sourceIndex: i });
        } else {
          if (v > (Number(it.rate) || 0)) err = `${it.name}: rate cut can't exceed the rate`;
          out.push({ name: it.name, description: `Rate difference ₹${v}/unit`, hsn: it.hsn, qty: Number(it.qty) || 0, rate: v, ...tax(it), sourceIndex: i });
        }
      });
    } else {
      const a = num(amountText);
      const first = inv.items[0];
      if (a > 0 && first)
        out.push({ name: reason === "discount" ? "Discount" : note.trim() || "Credit", hsn: first.hsn, qty: 1, rate: a, ...tax(first) });
    }
    return { items: out, error: err };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inv, reason, lineText, amountText, note, returned, bos]);

  const sums = useMemo(() => {
    let sub = 0, cg = 0, sg = 0, ig = 0;
    for (const it of items) {
      const amt = r2(it.qty * it.rate);
      sub += amt;
      cg += r2((amt * it.cgstPct) / 100);
      sg += r2((amt * it.sgstPct) / 100);
      ig += r2((amt * (it.igstPct || 0)) / 100);
    }
    return { sub: r2(sub), cg: r2(cg), sg: r2(sg), ig: r2(ig), total: r2(sub + cg + sg + ig) };
  }, [items]);

  const onSave = async () => {
    if (!inv || saving) return;
    const iso = dmyToIso(dateText);
    if (!iso) return toast.show("Pick a valid date", "error");
    const lockMsg = await gstLockedMessage(iso);
    if (lockMsg) return toast.show(lockMsg, "error");
    if (iso < inv.date) return toast.show("Credit note date can't be before the invoice date", "error");
    if (error) return toast.show(error, "error");
    if (sums.total <= 0) return toast.show("Enter what to credit", "error");
    if (sums.total > remaining + 0.01) return toast.show(`Only ${formatCurrency(remaining)} left to credit on this invoice`, "error");
    if (reason === "other" && !note.trim()) return toast.show("Write the reason", "error");
    setSaving(true);
    try {
      const cn = await saveCreditNote({
        date: iso,
        invoiceId: inv.id,
        invoiceNumber: inv.number,
        invoiceDate: inv.date,
        customerId: inv.customerId || null,
        billOfSupply: bos,
        billToName: inv.billToName,
        billToLegalName: ledger.legal,
        billToGstin: inv.billToGstin || "",
        billToAddress: ledger.address,
        placeOfSupply: inv.placeOfSupply || "",
        reason,
        reasonNote: note.trim(),
        items,
        subTotal: sums.sub,
        cgstAmount: sums.cg,
        sgstAmount: sums.sg,
        igstAmount: sums.ig,
        total: sums.total,
        createdBy: me?.id || null,
      });
      toast.success(`${cn.number} created · ${formatCurrency(cn.total)} credited`);
      if (router.canGoBack()) router.back();
      else router.replace("/invoices");
    } catch (e: any) {
      toast.show(e?.message || "Couldn't save the credit note", "error");
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin)
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Create Credit Note" subtitle="Reduce amount on an issued invoice" />
        <Text style={styles.blocked}>Only the business owner can issue credit notes.</Text>
      </View>
    );

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Create Credit Note" subtitle={inv ? `Against ${formatInvNo(inv.number)}` : invoiceId ? "Loading…" : "Reduce amount on an issued invoice"} />
      {!invoiceId ? (
        <PickerModal
          testID="cn-pick-invoice"
          visible
          onClose={() => {
            if (pickedRef.current) return;
            if (router.canGoBack()) router.back();
            else router.replace("/invoices" as any);
          }}
          title="Reference Invoice"
          emptyText="No issued invoices yet."
          options={pickList.map((q) => ({
            id: q.id,
            label: `${formatInvNo(q.number)} · ${q.billToName || ""}`,
            hint: (() => {
              const ps = pickStatus.get(q.id);
              const st = !ps ? "" : ps.tone === "paid" ? " · Paid" : ` · Due ${formatCurrency(ps.due)}`;
              return `${formatDate(q.date + "T00:00:00")} · ${formatCurrency(Number(q.total) || 0)}${q.billOfSupply ? " · BOS" : ""}${st}`;
            })(),
          }))}
          onSelect={(id) => {
            pickedRef.current = true;
            router.setParams({ invoiceId: id });
          }}
        />
      ) : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <KeyboardAwareScrollView bottomOffset={120} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {inv ? (
            <>
              {/* 1 · Invoice summary (read-only) */}
              <View style={styles.card} testID="cn-invoice-summary">
                <View style={styles.rowBetween}>
                  <Text style={styles.invNo}>{formatInvNo(inv.number)}</Text>
                  <Text style={styles.muted}>{formatDate(inv.date + "T00:00:00")}</Text>
                </View>
                <Text style={styles.cust} numberOfLines={1}>{inv.billToName}</Text>
                <View style={styles.statRow}>
                  <Stat label="Invoice Total" value={formatCurrency(inv.total)} />
                  <Stat label="Credited" value={formatCurrency(credited)} tone={colors.error} />
                  <Stat label="Left to Credit" value={formatCurrency(remaining)} tone={colors.success} />
                </View>
              </View>

              {/* 2 · Reason */}
              <Text style={styles.section}>REASON</Text>
              <View style={styles.chips}>
                {REASONS.map((r) => (
                  <Pressable
                    key={r}
                    testID={`cn-reason-${r}`}
                    onPress={() => {
                      setReason(r);
                      setLineText({});
                      setAmountText("");
                    }}
                    style={[styles.chip, reason === r && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, reason === r && styles.chipTextOn]}>{CREDIT_REASONS[r]}</Text>
                  </Pressable>
                ))}
              </View>

              <DateField testID="cn-date" label="Credit Note Date" value={dateText} onChange={setDateText} />

              {/* 3 · Lines / amount */}
              {reason === "material_return" || reason === "rate_difference" ? (
                <>
                  <Text style={styles.section}>{reason === "material_return" ? "RETURNED QUANTITY" : "RATE REDUCTION PER UNIT"}</Text>
                  {inv.items.map((it, i) => {
                    const left = r2((Number(it.qty) || 0) - (returned[i] || 0));
                    return (
                      <View key={i} style={styles.line} testID={`cn-line-${i}`}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.lineName} numberOfLines={1}>{`#${i + 1}  ${it.name}`}</Text>
                          <Text style={styles.muted}>
                            {`${it.qty} × ${formatCurrency(it.rate)}`}
                            {reason === "material_return" && returned[i] ? `  ·  ${left} left` : ""}
                          </Text>
                        </View>
                        <TextInput
                          testID={`cn-line-input-${i}`}
                          value={lineText[i] || ""}
                          onChangeText={(t) => setLineText((p) => ({ ...p, [i]: t.replace(/[^0-9.]/g, "") }))}
                          keyboardType="decimal-pad"
                          placeholder={reason === "material_return" ? "Qty" : "₹ / unit"}
                          placeholderTextColor={colors.muted}
                          style={styles.lineInput}
                          editable={reason !== "material_return" || left > 0}
                        />
                      </View>
                    );
                  })}
                </>
              ) : (
                <>
                  <Text style={styles.section}>{bos ? "CREDIT AMOUNT" : "AMOUNT BEFORE GST"}</Text>
                  <TextInput
                    testID="cn-amount"
                    value={amountText}
                    onChangeText={(t) => setAmountText(t.replace(/[^0-9.]/g, ""))}
                    keyboardType="decimal-pad"
                    placeholder="₹ 0.00"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                </>
              )}

              <Text style={styles.section}>{reason === "other" ? "REASON DETAILS (REQUIRED)" : "NOTE (OPTIONAL)"}</Text>
              <TextInput
                testID="cn-note"
                value={note}
                onChangeText={setNote}
                placeholder="e.g. 2 tons returned — wet sand"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />

              {/* 4 · Live total */}
              <View style={styles.totalCard} testID="cn-total-card">
                <TotalRow label="Sub Total" value={sums.sub} />
                {bos || sums.ig ? null : <TotalRow label="CGST" value={sums.cg} />}
                {bos || sums.ig ? null : <TotalRow label="SGST" value={sums.sg} />}
                {!bos && sums.ig ? <TotalRow label="IGST" value={sums.ig} /> : null}
                <View style={styles.totalDivider} />
                <View style={styles.rowBetween}>
                  <Text style={styles.totalLabel}>Credit Amount</Text>
                  <Text style={styles.totalVal} testID="cn-total">{formatCurrency(sums.total)}</Text>
                </View>
                {error || sums.total > remaining + 0.01 ? (
                  <View style={styles.warn}>
                    <Ionicons name="alert-circle" size={14} color={colors.error} />
                    <Text style={styles.warnText}>{error || `More than ${formatCurrency(remaining)} left to credit`}</Text>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
          <Button singleLine testID="cn-save" label="Save Credit Note" onPress={onSave} disabled={saving || !inv || remaining <= 0} variant="primary" fullWidth />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statVal, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

function TotalRow({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.rowBetween}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.totalSmall}>{formatCurrency(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSecondary },
  content: { padding: spacing.lg, paddingBottom: 160 },
  blocked: { padding: spacing.lg, color: colors.muted, fontWeight: "700", textAlign: "center" },
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 4 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  invNo: { fontSize: 15, fontWeight: "800", color: colors.brandPrimary },
  cust: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  muted: { fontSize: 12, color: colors.muted, fontWeight: "600" },
  statRow: { flexDirection: "row", gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.divider },
  statLabel: { fontSize: 10.5, color: colors.muted, fontWeight: "700" },
  statVal: { fontSize: 13.5, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
  section: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.6, marginTop: spacing.lg, marginBottom: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md },
  chip: { paddingHorizontal: 14, minHeight: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: "center" },
  chipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  chipTextOn: { color: "#FFFFFF" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.sm },
  lineName: { fontSize: 13.5, fontWeight: "800", color: colors.onSurface },
  lineInput: { width: 96, minHeight: input.height, borderRadius: input.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, textAlign: "right", fontSize: 14, fontWeight: "700", color: colors.onSurface, backgroundColor: colors.surfaceSecondary },
  input: { minHeight: input.height, borderRadius: input.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, fontSize: 14, color: colors.onSurface, backgroundColor: colors.surface },
  totalCard: { marginTop: spacing.lg, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 6 },
  totalSmall: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  totalDivider: { height: 1, backgroundColor: colors.divider, marginVertical: 4 },
  totalLabel: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  totalVal: { fontSize: 18, fontWeight: "900", color: colors.error },
  warn: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  warnText: { flex: 1, fontSize: 12, fontWeight: "700", color: colors.error },
  footer: { ...footerBar, },
});
