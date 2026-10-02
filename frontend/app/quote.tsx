import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { getQuote, getMyAdminScope, listCustomers, listMaterials, saveQuote } from "../src/store";
import type { Customer, Material, QuoteRecord } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";
import {
  apiGetBusinessSettings,
  apiNextInvoiceNumber,
  apiNextQuoteNumber,
} from "../src/api";
import type { QuoteItem } from "../src/pdf";
import { buildQuoteHTML, buildQuoteSummary, sharePdf, shareToWhatsApp } from "../src/pdf";

type LineDraft = {
  name: string;
  description: string;
  hsn: string;
  qty: string;
  rate: string;
  cgstPct: string;
  sgstPct: string;
};

const DEFAULT_HSN = "25051011"; // Sand HSN — matches the reference

function newLine(): LineDraft {
  return {
    name: "",
    description: "",
    hsn: DEFAULT_HSN,
    qty: "1",
    rate: "",
    cgstPct: "2.5",
    sgstPct: "2.5",
  };
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function QuoteScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ editId?: string; copyId?: string; type?: string }>();
  const startAsInvoice = params.type === "invoice";
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [billToName, setBillToName] = useState("");
  const [billToGstin, setBillToGstin] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("Telangana (36)");
  const [notes, setNotes] = useState("Looking forward for your business.");
  const [lines, setLines] = useState<LineDraft[]>([newLine()]);
  const [showCust, setShowCust] = useState(false);
  const [pickerLineIdx, setPickerLineIdx] = useState<number | null>(null);
  // If editing, keep the existing record id + number so we can persist updates
  const [editingId, setEditingId] = useState<string | null>(null);
  const [existingNumber, setExistingNumber] = useState<string | null>(null);
  const [existingDocType, setExistingDocType] = useState<
    "quote" | "invoice" | null
  >(null);
  const [existingDate, setExistingDate] = useState<string | null>(null);
  const [biz, setBiz] = useState({
    name: "GSM Suppliers",
    address:
      "KPHB Colony Kukatpally Hyderabad Telangana 500072\nIndia",
    gstin: "36CBWPA2030B1Z6",
    phone: "9666888937",
    email: "gsmsuppliers18@gmail.com",
    logo: undefined as string | undefined,
    bankName: "",
    bankAccountHolder: "",
    bankAccountNumber: "",
    bankIfsc: "",
    bankBranch: "",
  });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [cs, ms] = await Promise.all([listCustomers(), listMaterials()]);
    setCustomers(cs);
    setMaterials(ms);
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      setBiz((b) => ({
        name: s.businessName || b.name,
        address: s.address || b.address,
        gstin: s.gstin || b.gstin,
        phone: s.phone || b.phone,
        email: s.email || b.email,
        logo: s.logo || undefined,
        bankName: s.bankName || "",
        bankAccountHolder: s.bankAccountHolder || "",
        bankAccountNumber: s.bankAccountNumber || "",
        bankIfsc: s.bankIfsc || "",
        bankBranch: s.bankBranch || "",
      }));
    } catch {
      /* offline — keep defaults */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Load an existing quote for edit or copy
  useEffect(() => {
    const id = params.editId || params.copyId;
    if (!id) return;
    (async () => {
      const q = await getQuote(id);
      if (!q) return;
      const isEdit = !!params.editId;
      if (isEdit) {
        setEditingId(q.id);
        setExistingNumber(q.number);
        setExistingDocType(q.documentType);
        setExistingDate(q.date);
      }
      setCustomerId(q.customerId || null);
      setBillToName(q.billToName || "");
      setBillToGstin(q.billToGstin || "");
      setPlaceOfSupply(q.placeOfSupply || "Telangana (36)");
      setNotes(q.notes || "");
      setLines(
        (q.items || []).map((it) => ({
          name: it.name || "",
          description: it.description || "",
          hsn: it.hsn || DEFAULT_HSN,
          qty: String(it.qty ?? ""),
          rate: String(it.rate ?? ""),
          cgstPct: String(it.cgstPct ?? "2.5"),
          sgstPct: String(it.sgstPct ?? "2.5"),
        })),
      );
    })();
  }, [params.editId, params.copyId]);

  const totals = useMemo(() => {
    let sub = 0;
    let cgst = 0;
    let sgst = 0;
    for (const l of lines) {
      const amt = (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0);
      sub += amt;
      cgst += (amt * (parseFloat(l.cgstPct) || 0)) / 100;
      sgst += (amt * (parseFloat(l.sgstPct) || 0)) / 100;
    }
    return { sub, cgst, sgst, total: sub + cgst + sgst };
  }, [lines]);

  const updateLine = (idx: number, patch: Partial<LineDraft>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const removeLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const addLine = () => setLines((prev) => [...prev, newLine()]);

  const validate = (): string | null => {
    if (!billToName.trim()) return "Please add a Bill To (customer)";
    if (lines.length === 0) return "Add at least one line item";
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l.name.trim()) return `Item #${i + 1}: name is required`;
      if ((parseFloat(l.qty) || 0) <= 0)
        return `Item #${i + 1}: quantity must be > 0`;
      if ((parseFloat(l.rate) || 0) <= 0)
        return `Item #${i + 1}: rate must be > 0`;
    }
    return null;
  };

  const buildPayload = async (
    docType: "quote" | "invoice" = "quote",
  ): Promise<
    | { number: string; html: string; summary: string; record: QuoteRecord }
    | null
  > => {
    const err = validate();
    if (err) {
      toast.show(err, "error");
      return null;
    }
    const items: QuoteItem[] = lines.map((l) => ({
      name: l.name.trim(),
      description: l.description.trim() || undefined,
      hsn: l.hsn.trim() || DEFAULT_HSN,
      qty: parseFloat(l.qty),
      rate: parseFloat(l.rate),
      cgstPct: parseFloat(l.cgstPct) || 0,
      sgstPct: parseFloat(l.sgstPct) || 0,
    }));

    let number: string;
    let date: string;
    const isReissuingSameDoc =
      editingId && existingDocType === docType && existingNumber;
    if (isReissuingSameDoc) {
      // Keep same number when re-saving an existing quote/invoice as the same doc type
      number = existingNumber!;
      date = existingDate || todayIso();
    } else {
      // New number required (fresh doc OR converting quote → invoice)
      try {
        const scope = await getMyAdminScope();
        if (docType === "invoice") {
          const r = await apiNextInvoiceNumber(scope);
          number = `INV-${String(r.invoiceCounter || 1).padStart(6, "0")}`;
        } else {
          const r = await apiNextQuoteNumber(scope);
          number = `QT-${String(r.quoteCounter || 1).padStart(6, "0")}`;
        }
      } catch {
        const prefix = docType === "invoice" ? "INV" : "QT";
        number = `${prefix}-${String(Date.now()).slice(-6)}`;
      }
      date = todayIso();
    }

    // Sums
    let subTotal = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    for (const it of items) {
      const amt = it.qty * it.rate;
      subTotal += amt;
      cgstAmount += (amt * it.cgstPct) / 100;
      sgstAmount += (amt * it.sgstPct) / 100;
    }
    const total = +(subTotal + cgstAmount + sgstAmount).toFixed(2);

    // Persist to store
    const record = await saveQuote({
      id: isReissuingSameDoc ? editingId! : undefined,
      number,
      documentType: docType,
      status: "sent", // generating & sharing = sent
      date,
      customerId,
      billToName: billToName.trim(),
      billToGstin: billToGstin.trim() || "",
      billToAddress: "",
      placeOfSupply,
      items: items.map((it) => ({
        name: it.name,
        description: it.description,
        hsn: it.hsn,
        qty: it.qty,
        rate: it.rate,
        cgstPct: it.cgstPct,
        sgstPct: it.sgstPct,
      })),
      subTotal: +subTotal.toFixed(2),
      cgstAmount: +cgstAmount.toFixed(2),
      sgstAmount: +sgstAmount.toFixed(2),
      total,
      notes: notes.trim() || undefined,
    });

    // Sync in-memory edit state with newly saved record
    if (!isReissuingSameDoc) {
      setEditingId(record.id);
      setExistingNumber(number);
      setExistingDocType(docType);
      setExistingDate(date);
    }

    const input = {
      documentType: docType,
      quoteNumber: number,
      quoteDate: date,
      business: biz,
      billTo: { name: billToName.trim(), gstin: billToGstin.trim() || undefined },
      placeOfSupply,
      items,
      notes: notes.trim() || undefined,
    };
    return {
      number,
      html: buildQuoteHTML(input),
      summary: buildQuoteSummary(input),
      record,
    };
  };

  const onSharePdf = async () => {
    setBusy(true);
    try {
      const p = await buildPayload("quote");
      if (!p) return;
      await sharePdf(p.html, `${p.number}.pdf`);
    } catch (e: any) {
      toast.show(e?.message || "Failed to generate quote", "error");
    } finally {
      setBusy(false);
    }
  };

  const onSaveOnly = async () => {
    setBusy(true);
    try {
      // Save updates against whichever doc type this record already is
      // (defaults to quote for brand-new drafts, but existing invoices stay as invoices).
      const p = await buildPayload(existingDocType || "quote");
      if (!p) return;
      toast.show("Saved", "success");
      router.back();
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setBusy(false);
    }
  };

  const onShareWa = async () => {
    setBusy(true);
    try {
      const p = await buildPayload("quote");
      if (!p) return;
      const cust = customers.find((c) => c.id === customerId);
      await shareToWhatsApp({
        html: p.html,
        summary: p.summary,
        phone: cust?.phone,
        filename: `${p.number}.pdf`,
      });
    } catch (e: any) {
      toast.show(e?.message || "Failed to share quote", "error");
    } finally {
      setBusy(false);
    }
  };

  const onConvertToInvoice = async () => {
    setBusy(true);
    try {
      const p = await buildPayload("invoice");
      if (!p) return;
      await sharePdf(p.html, `${p.number}.pdf`);
      toast.success(`Tax Invoice ${p.number} generated`);
    } catch (e: any) {
      toast.show(e?.message || "Failed to generate invoice", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={
          editingId
            ? existingDocType === "invoice"
              ? `Edit Invoice ${existingNumber || ""}`
              : `Edit Quote ${existingNumber || ""}`
            : startAsInvoice
              ? "Create Invoice"
              : "Get Quote"
        }
        subtitle={
          editingId
            ? "Update details and re-save"
            : startAsInvoice
              ? "Create a GST tax invoice PDF"
              : "Create a GST quote PDF"
        }
        right={
          <Pressable
            testID="quote-open-history"
            onPress={() => router.push("/quotes-history")}
            hitSlop={8}
            style={{ paddingHorizontal: 4, paddingVertical: 6 }}
          >
            <Ionicons name="time-outline" size={22} color="#fff" />
          </Pressable>
        }
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 140 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Bill To */}
          <SelectRow
            testID="quote-cust-picker"
            label="Bill To (Customer)"
            value={billToName || undefined}
            placeholder="Select or type customer"
            onPress={() => setShowCust(true)}
          />
          <Field
            testID="quote-billto-name"
            label="Bill To Name"
            placeholder="Customer / Company name"
            value={billToName}
            onChangeText={setBillToName}
          />
          <Field
            testID="quote-billto-gstin"
            label="Customer GSTIN"
            placeholder="Auto-filled from the selected customer"
            value={billToGstin}
            onChangeText={setBillToGstin}
            autoCapitalize="characters"
            locked
          />
          <Field
            testID="quote-place"
            label="Place of Supply"
            placeholder="Enter Place of Supply"
            value={placeOfSupply}
            onChangeText={setPlaceOfSupply}
          />

          <Text style={styles.sectionHead}>LINE ITEMS ({lines.length})</Text>
          {lines.map((l, idx) => {
            const amt =
              (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0);
            return (
              <View key={idx} style={styles.lineCard}>
                <View style={styles.lineHeader}>
                  <Text style={styles.lineIdx}>#{idx + 1}</Text>
                  {lines.length > 1 ? (
                    <Pressable
                      testID={`quote-remove-line-${idx}`}
                      onPress={() => removeLine(idx)}
                      hitSlop={8}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.error} />
                    </Pressable>
                  ) : null}
                </View>
                <SelectRow
                  testID={`quote-line-${idx}-mat`}
                  label="Item / Material"
                  value={l.name || undefined}
                  placeholder="Pick material or type name below"
                  onPress={() => setPickerLineIdx(idx)}
                />
                <Field
                  testID={`quote-line-${idx}-name`}
                  label="Item Name"
                  placeholder="Enter Item Name"
                  value={l.name}
                  onChangeText={(t) => updateLine(idx, { name: t })}
                />
                <Field
                  testID={`quote-line-${idx}-desc`}
                  label="Description (optional)"
                  placeholder="Enter Description"
                  value={l.description}
                  onChangeText={(t) => updateLine(idx, { description: t })}
                />
                <View style={styles.row2}>
                  <View style={{ flex: 1 }}>
                    <Field
                      testID={`quote-line-${idx}-hsn`}
                      label="HSN/SAC"
                      placeholder="25051011"
                      value={l.hsn}
                      onChangeText={(t) => updateLine(idx, { hsn: t })}
                      keyboardType="numeric"
                      mono
                    />
                  </View>
                  <View style={{ width: spacing.md }} />
                  <View style={{ flex: 1 }}>
                    <Field
                      testID={`quote-line-${idx}-qty`}
                      label="Qty"
                      placeholder="1"
                      value={l.qty}
                      onChangeText={(t) => updateLine(idx, { qty: t })}
                      keyboardType="decimal-pad"
                      mono
                    />
                  </View>
                </View>
                <View style={styles.row2}>
                  <View style={{ flex: 1 }}>
                    <Field
                      testID={`quote-line-${idx}-rate`}
                      label="Rate (₹)"
                      placeholder="0.00"
                      value={l.rate}
                      onChangeText={(t) => updateLine(idx, { rate: t })}
                      keyboardType="decimal-pad"
                      mono
                    />
                  </View>
                  <View style={{ width: spacing.md }} />
                  <View style={{ flex: 1 }}>
                    <Field
                      testID={`quote-line-${idx}-cgst`}
                      label="CGST %"
                      placeholder="2.5"
                      value={l.cgstPct}
                      onChangeText={(t) => updateLine(idx, { cgstPct: t })}
                      keyboardType="decimal-pad"
                      mono
                    />
                  </View>
                  <View style={{ width: spacing.md }} />
                  <View style={{ flex: 1 }}>
                    <Field
                      testID={`quote-line-${idx}-sgst`}
                      label="SGST %"
                      placeholder="2.5"
                      value={l.sgstPct}
                      onChangeText={(t) => updateLine(idx, { sgstPct: t })}
                      keyboardType="decimal-pad"
                      mono
                    />
                  </View>
                </View>
                <View style={styles.lineAmount}>
                  <Text style={styles.lineAmountLabel}>Line Amount</Text>
                  <Text style={styles.lineAmountVal}>
                    ₹{amt.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                </View>
              </View>
            );
          })}

          <Pressable
            testID="quote-add-line"
            onPress={addLine}
            style={({ pressed }) => [styles.addLineBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.brandPrimary} />
            <Text style={styles.addLineText}>Add another item</Text>
          </Pressable>

          {/* Totals preview */}
          <View style={styles.totalsCard}>
            <Row label="Sub Total" value={totals.sub} />
            <Row label={`CGST (${lines[0]?.cgstPct || "0"}%)`} value={totals.cgst} />
            <Row label={`SGST (${lines[0]?.sgstPct || "0"}%)`} value={totals.sgst} />
            <View style={styles.grandRow}>
              <Text style={styles.grandLabel}>Total</Text>
              <Text style={styles.grandVal} testID="quote-total">
                ₹{totals.total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
            </View>
          </View>

          <Field
            testID="quote-notes"
            label="Notes"
            placeholder="Looking forward for your business."
            value={notes}
            onChangeText={setNotes}
          />
        </ScrollView>

        <View
          style={[
            styles.footer,
            { paddingBottom: insets.bottom + spacing.sm },
          ]}
        >
          {editingId ? (
            // Editing an existing quote/invoice — offer a single Save & Update button.
            <Button
              testID="quote-save-update"
              label={busy ? "Saving…" : "Save & Update"}
              onPress={onSaveOnly}
              fullWidth
            />
          ) : startAsInvoice ? (
            <>
              <View style={styles.footerRow}>
                <Button
                  testID="quote-share-wa"
                  label={busy ? "…" : "Share Invoice on WhatsApp"}
                  onPress={async () => {
                    setBusy(true);
                    try {
                      const p = await buildPayload("invoice");
                      if (!p) return;
                      const cust = customers.find((c) => c.id === customerId);
                      await shareToWhatsApp({
                        html: p.html,
                        summary: p.summary,
                        phone: cust?.phone,
                        filename: `${p.number}.pdf`,
                      });
                    } catch (e: any) {
                      toast.show(e?.message || "Failed", "error");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  variant="secondary"
                  fullWidth
                />
              </View>
              <View style={{ height: spacing.sm }} />
              <Button
                testID="quote-save-invoice-pdf"
                label={busy ? "…" : "Save Invoice PDF"}
                onPress={async () => {
                  setBusy(true);
                  try {
                    const p = await buildPayload("invoice");
                    if (!p) return;
                    await sharePdf(p.html, `${p.number}.pdf`);
                  } catch (e: any) {
                    toast.show(e?.message || "Failed", "error");
                  } finally {
                    setBusy(false);
                  }
                }}
                fullWidth
              />
            </>
          ) : (
            <>
              <View style={styles.footerRow}>
                <Button
                  testID="quote-share-wa"
                  label={busy ? "…" : "Share on WhatsApp"}
                  onPress={onShareWa}
                  variant="secondary"
                  fullWidth
                />
              </View>
              <View style={{ height: spacing.sm }} />
              <View style={styles.twoBtnRow}>
                <View style={{ flex: 1 }}>
                  <Button
                    testID="quote-share-pdf"
                    label={busy ? "…" : "Save Quote PDF"}
                    onPress={onSharePdf}
                    fullWidth
                  />
                </View>
                <View style={{ width: spacing.sm }} />
                <Pressable
                  testID="quote-convert-invoice"
                  onPress={onConvertToInvoice}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.invoiceBtn,
                    pressed && { opacity: 0.85 },
                    busy && { opacity: 0.6 },
                  ]}
                >
                  <Ionicons name="receipt-outline" size={16} color="#fff" />
                  <Text style={styles.invoiceBtnText}>Convert to Invoice</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      <PickerModal
        testID="quote-cust-modal"
        visible={showCust}
        onClose={() => setShowCust(false)}
        title="Select Customer"
        // Only GST-registered customers can be billed on a GST quote/invoice —
        // their GSTIN auto-fills (locked) once picked.
        options={customers
          .filter((c) => (c.gstin || "").trim().length > 0)
          .map((c) => ({
            id: c.id,
            label: c.name,
            hint: c.gstin ? `${c.phone} · ${c.gstin}` : c.phone,
          }))}
        emptyText="No GST customers yet. Add a GSTIN to the customer first (Customers → Edit)."
        onSelect={(id) => {
          const c = customers.find((cx) => cx.id === id);
          if (c) {
            setCustomerId(c.id);
            setBillToName(c.name);
            // Auto-fill the customer's saved GSTIN onto the invoice —
            // the field stays editable if this bill needs a different one.
            setBillToGstin(c.gstin || "");
            // Load address into place of supply/notes if available
            if (c.address) {
              // Some address contains state — but keep as-is
            }
          }
          setShowCust(false);
        }}
      />

      <PickerModal
        testID="quote-mat-modal"
        visible={pickerLineIdx !== null}
        onClose={() => setPickerLineIdx(null)}
        title="Select Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={(id) => {
          const m = materials.find((mx) => mx.id === id);
          if (m && pickerLineIdx !== null) {
            updateLine(pickerLineIdx, { name: m.name });
          }
          setPickerLineIdx(null);
        }}
      />
    </View>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.totalRow}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={styles.totalVal}>
        {value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHead: {
    color: colors.muted,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  lineCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  lineHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  lineIdx: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.brandPrimary,
    letterSpacing: 0.4,
  },
  row2: { flexDirection: "row" },
  lineAmount: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  lineAmountLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  lineAmountVal: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    color: colors.brandPrimary,
  },
  addLineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderStyle: "dashed",
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    marginBottom: spacing.md,
  },
  addLineText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
  },
  totalsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  totalLabel: {
    fontSize: 12,
    color: colors.onSurface,
    fontWeight: "600",
  },
  totalVal: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
  },
  grandRow: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  grandLabel: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
  },
  grandVal: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "900",
    color: colors.brandPrimary,
  },
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  footerRow: {},
  twoBtnRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  invoiceBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#059669",
    borderRadius: radius.pill,
    paddingVertical: 12,
  },
  invoiceBtnText: {
    color: "#fff",
    fontWeight: "900",
    fontSize: 12.5,
    letterSpacing: 0.3,
  },
});
