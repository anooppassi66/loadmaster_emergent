import { footerBar, footerPadBottom, FOOTER_GAP } from "../src/footerBar";
// E-Way Bill for an issued GST invoice (Phase 1).
// Prefills Part A + Part B, exports the portal JSON, then records the
// EWB number the user gets from ewaybillgst.gov.in and tracks validity.
import { fullAddress, shippingList } from "../src/address";
import Ionicons from "@react-native-vector-icons/ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { appAlert } from "../src/ActionPopup";
import { apiGetBusinessSettings } from "../src/api";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { DateField } from "../src/DateField";
import {
  buildEwbJson,
  ewbApplies,
  ewbCanCancel,
  ewbDocTooOld,
  ewbRequired,
  ewbStatus,
  ewbValidityDays,
  ewbValidUntil,
  formatEwbNo,
  pinFromAddress,
  shareEwbJson,
  ewbInterState,
  ewbLimit,
  setEwbRules,
  apiEwbAction,
  apiEwbConfig,
  apiEwbGenerate,
  type EwbConfig,
} from "../src/ewayBill";
import { useSafeAreaInsets } from "../src/safeArea";
import { ScreenHeader } from "../src/ScreenHeader";
import { formatCurrency, formatDate, formatInvNo, getMyAdminScope, getQuote, listCustomers, listQuotes, listTrips, listVehicles, saveQuote } from "../src/store";
import { emitSync } from "../src/sync";
import { colors, radius, spacing, input, fieldLabelStyle } from "../src/theme";
import { useToast } from "../src/Toast";
import type { EwayBill, QuoteRecord, Vehicle } from "../src/types";
import { Button } from "../src/ui";

const CANCEL_REASONS = ["Duplicate", "Order Cancelled", "Data Entry Mistake", "Others"];
const PARTB_REASONS = ["Due to Break Down", "Due to Transshipment", "Others"];
const EXTEND_REASONS = ["Natural Calamity", "Law and Order Situation", "Transshipment", "Accident", "Others"];
const pad = (n: number) => String(n).padStart(2, "0");
const toDmy = (d: Date) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
const fromDmy = (v: string): Date | null => {
  const m = v.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], new Date().getHours(), new Date().getMinutes()) : null;
};
const fmtDateTime = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  const h = d.getHours() % 12 || 12;
  return `${formatDate(iso)}, ${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;
};
const digits = (s: string, n: number) => s.replace(/\D/g, "").slice(0, n);

export default function EwayBillScreen() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [inv, setInv] = useState<QuoteRecord | null>(null);
  const [biz, setBiz] = useState({ name: "", gstin: "", address: "" });
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [f, setF] = useState<EwayBill>({ status: "draft" });
  // Saved transporters = ones used on earlier E-Way Bills (tap to fill).
  const [recentTr, setRecentTr] = useState<{ name: string; id: string }[]>([]);
  useEffect(() => {
    listQuotes()
      .then((qs) => {
        const seen = new Map<string, { name: string; id: string }>();
        for (const q of qs) {
          const n = (q.ewb?.transporterName || "").trim();
          if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), { name: n, id: q.ewb?.transporterId || "" });
        }
        setRecentTr([...seen.values()].slice(0, 5));
      })
      .catch(() => {});
  }, []);
  const [ewbNo, setEwbNo] = useState("");
  const [genDate, setGenDate] = useState(toDmy(new Date()));
  const [validText, setValidText] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<EwbConfig | null>(null);
  const [pbVehicle, setPbVehicle] = useState("");
  const [pbReason, setPbReason] = useState("");
  const [extKm, setExtKm] = useState("");
  const [extReason, setExtReason] = useState("");

  useEffect(() => {
    apiEwbConfig().then(setCfg).catch(() => setCfg(null));
  }, []);

  useEffect(() => {
    (async () => {
      if (!invoiceId) return;
      const [q, custs, trips, vs] = await Promise.all([getQuote(invoiceId), listCustomers(), listTrips(), listVehicles()]);
      setInv(q);
      setVehicles(vs);
      let b = { name: "", gstin: "", address: "" };
      try {
        const s = await apiGetBusinessSettings(await getMyAdminScope());
        setEwbRules(s as any);
        b = { name: s.businessName || "", gstin: (s.gstin || "").toUpperCase(), address: s.address || "" };
      } catch {
        /* offline — fields stay editable */
      }
      setBiz(b);
      if (!q) return;
      const cust = custs.find((c) => c.id === q.customerId);
      const tripVehicle = trips.find((t) => t.invoicedInInvoiceId === q.id && t.vehicleNumber)?.vehicleNumber || "";
      // Goods go to the customer's shipping address when it differs.
      const ship = shippingList(cust)[0];
      const toAddress = fullAddress(ship) || q.billToAddress || fullAddress(cust);
      setF({
        status: "draft",
        fromPin: pinFromAddress(b.address),
        // Saved PIN / City on the customer beat guessing from the text.
        toPin: (ship ? ship.pincode : cust?.pincode) || pinFromAddress(toAddress),
        ...((ship ? ship.city : cust?.city) ? { toPlace: (ship ? ship.city : cust?.city) as string } : {}),
        toAddress,
        vehicleNo: tripVehicle,
        ...(q.ewb || {}),
      });
      if (q.ewb?.number) setEwbNo(q.ewb.number);
      if (q.ewb?.generatedAt) setGenDate(toDmy(new Date(q.ewb.generatedAt)));
      if (q.ewb?.validUntil) setValidText(toDmy(new Date(q.ewb.validUntil)));
    })();
  }, [invoiceId]);

  const st = inv ? ewbStatus({ ...inv, ewb: inv.ewb }) : null;
  const generated = inv?.ewb?.status === "generated";
  const cancelled = inv?.ewb?.status === "cancelled";
  const excluded = inv?.ewb?.status === "excluded";
  const direct = !!cfg?.direct;
  const isDirectEwb = generated && !!inv?.ewb?.direct;
  const km = Number(f.distanceKm) || 0;
  const days = ewbValidityDays(km);
  const previewUntil = useMemo(() => ewbValidUntil(fromDmy(genDate) || new Date(), km), [genDate, km]);
  const set = (patch: Partial<EwayBill>) => setF((p) => ({ ...p, ...patch }));

  /** Part A/B checks before export / marking generated. */
  const problems = (): string | null => {
    if (!inv) return "Invoice not found";
    if (!biz.gstin) return "Add your business GSTIN in Business Settings first";
    if (!/^\d{2}[A-Z0-9]{13}$/.test(biz.gstin)) return `Business GSTIN "${biz.gstin}" is invalid (needs 15 characters) — fix it in Business Settings`;
    if ((inv.items || []).some((it) => !/^\d{4,8}$/.test(String(it.hsn || "").replace(/\s/g, ""))))
      return "Every item needs a 4–8 digit HSN code — edit the invoice first";
    if (ewbDocTooOld(inv.date)) return "Invoice is older than 180 days — the portal won't accept it";
    if (!/^\d{6}$/.test(f.fromPin || "")) return "Enter a 6-digit From PIN";
    if (!/^\d{6}$/.test(f.toPin || "")) return "Enter a 6-digit To PIN";
    if (km <= 0 || km > 4000) return "Enter the distance in km (1 – 4000)";
    if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test((f.vehicleNo || "").replace(/[\s-]/g, "").toUpperCase()))
      return "Enter a valid vehicle number (e.g. TS09AB1234)";
    return null;
  };

  const persist = async (ewb: EwayBill, msg: string) => {
    if (!inv) return;
    setSaving(true);
    try {
      const rec = await saveQuote({ ...inv, ewb: { ...ewb, updatedAt: new Date().toISOString() } });
      setInv(rec);
      emitSync();
      toast.show(msg, "success");
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setSaving(false);
    }
  };

  const onSaveDraft = () => persist({ ...f, status: generated ? "generated" : "draft" }, generated ? "E-Way Bill updated" : "E-Way Bill draft saved");

  /** Run a GSP call on the backend, then keep the local copy in step. */
  const runDirect = async (call: () => Promise<EwayBill>, msg: string): Promise<boolean> => {
    if (!inv) return false;
    setSaving(true);
    try {
      const ewb = await call();
      const rec = await saveQuote({ ...inv, ewb });
      setInv(rec);
      setF((p) => ({ ...p, ...ewb }));
      if (ewb.number) setEwbNo(ewb.number);
      if (ewb.validUntil) setValidText(toDmy(new Date(ewb.validUntil)));
      emitSync();
      toast.show(msg.replace("{no}", formatEwbNo(ewb.number)), "success");
      return true;
    } catch (e: any) {
      toast.show(e?.message || "E-Way Bill request failed", "error");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const onGenerateDirect = () => {
    const err = problems();
    if (err || !inv) return toast.show(err || "", "error");
    runDirect(() => apiEwbGenerate(inv.id, f), "E-Way Bill {no} generated");
  };

  const onPartB = () => {
    if (!inv) return;
    const v = pbVehicle.replace(/[\s-]/g, "").toUpperCase();
    if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(v)) return toast.show("Enter a valid new vehicle number", "error");
    if (!pbReason) return toast.show("Pick a reason for the vehicle change", "error");
    runDirect(() => apiEwbAction("part-b", inv.id, { vehicleNo: v, reason: pbReason, place: f.fromPlace }), "Vehicle updated on E-Way Bill").then(
      (ok) => ok && setPbVehicle(""),
    );
  };

  const onExtendDirect = () => {
    if (!inv) return;
    const km = Number(extKm) || 0;
    if (km <= 0) return toast.show("Enter the remaining distance in km", "error");
    if (!extReason) return toast.show("Pick a reason to extend", "error");
    runDirect(() => apiEwbAction("extend", inv.id, { remainingKm: km, reason: extReason, vehicleNo: f.vehicleNo, place: f.fromPlace, fromPin: f.fromPin }), "Validity extended");
  };

  const onExclude = () =>
    appAlert("Exclude this invoice?", "Use this when the goods don't need an E-Way Bill (e.g. exempt goods or no movement). You can restore it anytime.", [
      { text: "Keep", style: "cancel" },
      { text: "Exclude", onPress: () => persist({ ...f, status: "excluded" }, "Excluded from E-Way Bills") },
    ]);
  const onRestore = () => persist({ ...f, status: "draft" }, "Restored — E-Way Bill can be created");

  const onPrint = async () => {
    const url = inv?.ewb?.printUrl;
    if (!url) return toast.show("Print copy not available for this E-Way Bill", "error");
    if (Platform.OS === "web") window.open(url, "_blank");
    else await Linking.openURL(url);
  };

  const onDownloadJson = async () => {
    const err = problems();
    if (err || !inv) return toast.show(err || "", "error");
    try {
      await shareEwbJson(buildEwbJson(inv, f, biz), `EWB-${inv.number.replace(/[^\w-]/g, "")}.json`);
      if (!generated) await persist({ ...f, status: "draft" }, "JSON ready — upload it on ewaybillgst.gov.in");
    } catch (e: any) {
      toast.show(e?.message || "Could not create JSON", "error");
    }
  };

  const onMarkGenerated = async () => {
    const err = problems();
    if (err) return toast.show(err, "error");
    if (!/^\d{12}$/.test(ewbNo)) return toast.show("Enter the 12-digit E-Way Bill number from the portal", "error");
    // One EWB number → one invoice only.
    const all = await listQuotes({ includeVoid: true, includeDraft: true });
    const dup = all.find((q) => q.id !== inv?.id && q.ewb?.number === ewbNo && q.ewb?.status !== "cancelled");
    if (dup) return toast.show(`EWB ${formatEwbNo(ewbNo)} is already linked to ${formatInvNo(dup.number)}`, "error");
    const gen = fromDmy(genDate);
    if (!gen) return toast.show("Enter the generated date", "error");
    const until = ewbValidUntil(gen, km);
    setValidText(toDmy(until));
    persist(
      { ...f, status: "generated", number: ewbNo, generatedAt: gen.toISOString(), validUntil: until.toISOString() },
      `EWB ${formatEwbNo(ewbNo)} saved`,
    );
  };

  /** After a cancel, start a fresh EWB for the same invoice (route & vehicle kept). */
  const onRegenerate = () => {
    const next: EwayBill = { ...f, status: "draft", number: undefined, generatedAt: undefined, validUntil: undefined, cancelledAt: undefined, cancelReason: undefined };
    setEwbNo("");
    setValidText("");
    setCancelReason("");
    setGenDate(toDmy(new Date()));
    setF(next);
    persist(next, "Ready — create a new E-Way Bill");
  };

  const onExtend = () => {
    const d = fromDmy(validText);
    if (!d || !inv?.ewb) return toast.show("Enter the new valid-till date from the portal", "error");
    d.setHours(23, 59, 59, 0);
    persist({ ...inv.ewb, ...f, status: "generated", validUntil: d.toISOString() }, "Validity updated");
  };

  const onCancel = () => {
    if (!inv?.ewb) return;
    if (!cancelReason) return toast.show("Pick a cancel reason", "error");
    appAlert(
      "Cancel E-Way Bill?",
      `${inv.ewb?.direct ? "This cancels" : "Cancel"} EWB ${formatEwbNo(inv.ewb.number)} on ewaybillgst.gov.in${inv.ewb?.direct ? "." : " too — this only updates LoadMaster."}`,
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Cancel EWB",
          style: "destructive",
          onPress: () =>
            inv.ewb?.direct
              ? runDirect(() => apiEwbAction("cancel", inv.id, { reason: cancelReason }), "E-Way Bill cancelled on the portal")
              : persist({ ...inv.ewb!, status: "cancelled", cancelledAt: new Date().toISOString(), cancelReason }, "E-Way Bill marked cancelled"),
        },
      ],
    );
  };

  if (inv && !ewbApplies(inv))
    return (
      <View style={styles.screen}>
        <ScreenHeader title="E-Way Bill" />
        <Text style={styles.blocked}>E-Way Bills are only for issued GST tax invoices.</Text>
      </View>
    );
  if (inv && !st)
    return (
      <View style={styles.screen}>
        <ScreenHeader title="E-Way Bill" subtitle={formatInvNo(inv.number)} />
        <Text style={styles.blocked} testID="ewb-not-required">
          E-Way Bill is not required — consignment value is not above {formatCurrency(ewbLimit(inv))}.
        </Text>
      </View>
    );

  const locked = cancelled || excluded || isDirectEwb;
  if (!invoiceId)
    return (
      <View style={styles.screen}>
        <ScreenHeader title="E-Way Bill" />
        <View style={{ padding: spacing.lg, alignItems: "center", gap: spacing.md, marginTop: spacing.xl }} testID="ewb-no-invoice">
          <Text style={{ fontSize: 15, fontWeight: "700", color: colors.onSurface, textAlign: "center" }}>Open an invoice to create its E-Way Bill</Text>
          <Button label="View E-Way Bills" onPress={() => router.replace("/eway-bills" as any)} testID="ewb-go-list" />
        </View>
      </View>
    );
  return (
    <View style={styles.screen}>
      <ScreenHeader title="E-Way Bill" subtitle={inv ? formatInvNo(inv.number) : undefined} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <KeyboardAwareScrollView bottomOffset={120} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {inv && st ? (
            <>
              {/* Status strip */}
              <View style={[styles.strip, { backgroundColor: st.bg }]} testID="ewb-status-strip">
                <Ionicons name={st.icon as any} size={20} color={st.color} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.stripTitle, { color: st.color }]} testID="ewb-status-label">{st.label}</Text>
                  <Text style={styles.stripSub} numberOfLines={2}>
                    {excluded
                      ? "Excluded — marked as not needing an E-Way Bill"
                      : generated || cancelled
                      ? `EWB ${formatEwbNo(inv.ewb?.number)}${cancelled ? ` · ${inv.ewb?.cancelReason || "Cancelled"}` : ` · Valid till ${fmtDateTime(inv.ewb?.validUntil)}`}`
                      : ewbRequired(inv)
                        ? `Value above ${formatCurrency(ewbLimit(inv))} (${ewbInterState(inv) ? "inter-state" : "intra-state"}) — required before the load moves`
                        : `Below ${formatCurrency(ewbLimit(inv))} (${ewbInterState(inv) ? "inter-state" : "intra-state"}) — optional`}
                  </Text>
                </View>
              </View>

              {/* 1 · Invoice (read-only) */}
              <Text style={styles.section}>INVOICE DETAILS</Text>
              <View style={styles.card} testID="ewb-invoice-summary">
                <View style={styles.rowBetween}>
                  <Text style={styles.invNo}>{formatInvNo(inv.number)}</Text>
                  <Text style={styles.muted}>{formatDate(inv.date + "T00:00:00")}</Text>
                </View>
                <Text style={styles.cust} numberOfLines={1}>{inv.billToLegalName || inv.billToName}</Text>
                <Text style={styles.muted}>{inv.billToGstin ? `GSTIN ${inv.billToGstin}` : "Unregistered (URP)"}</Text>
                <View style={styles.statRow}>
                  <Stat label="Invoice Value" value={formatCurrency(inv.total)} />
                  <Stat label="HSN" value={inv.items?.[0]?.hsn || "—"} />
                  <Stat label="Place of Supply" value={inv.placeOfSupply || "—"} />
                </View>
              </View>

              {/* 2 · Route */}
              <Text style={styles.section}>FROM → TO</Text>
              <View style={styles.card}>
                <View style={styles.twoCol}>
                  <Input label="From PIN" testID="ewb-from-pin" value={f.fromPin || ""} onChange={(t) => set({ fromPin: digits(t, 6) })} keyboard="number-pad" editable={!locked} />
                  <Input label="From Place" testID="ewb-from-place" value={f.fromPlace || ""} onChange={(t) => set({ fromPlace: t })} editable={!locked} />
                </View>
                <View style={styles.twoCol}>
                  <Input label="To PIN" testID="ewb-to-pin" value={f.toPin || ""} onChange={(t) => set({ toPin: digits(t, 6) })} keyboard="number-pad" editable={!locked} />
                  <Input label="To Place" testID="ewb-to-place" value={f.toPlace || ""} onChange={(t) => set({ toPlace: t })} editable={!locked} />
                </View>
                <Input label="Delivery Address" testID="ewb-to-address" value={f.toAddress || ""} onChange={(t) => set({ toAddress: t })} editable={!locked} />
                <Input
                  label="Distance (km)"
                  testID="ewb-distance"
                  value={f.distanceKm ? String(f.distanceKm) : ""}
                  onChange={(t) => set({ distanceKm: Number(digits(t, 4)) || undefined })}
                  keyboard="number-pad"
                  editable={!locked}
                />
                <Text style={styles.hint}>Supply type: Outward · Supply · Tax Invoice · Distance not sure? Enter 0 — the portal calculates it</Text>
              </View>

              {/* 3 · Vehicle (Part B) */}
              <Text style={styles.section}>VEHICLE (PART B)</Text>
              <View style={styles.card}>
                <Input
                  label="Vehicle Number"
                  testID="ewb-vehicle"
                  value={f.vehicleNo || ""}
                  onChange={(t) => set({ vehicleNo: t.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) })}
                  editable={!locked}
                  caps
                />
                {vehicles.length && !locked ? (
                  <View style={styles.chips}>
                    {vehicles.slice(0, 8).map((v) => {
                      const on = (f.vehicleNo || "") === v.number.replace(/[^A-Z0-9]/gi, "").toUpperCase();
                      return (
                        <Pressable
                          key={v.id}
                          testID={`ewb-vehicle-chip-${v.id}`}
                          onPress={() => set({ vehicleNo: v.number.replace(/[^A-Z0-9]/gi, "").toUpperCase() })}
                          style={[styles.chip, on && styles.chipOn]}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextOn]}>{v.number}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
                <Text style={styles.hint}>Transport mode: Road</Text>
                <View style={styles.twoCol}>
                  <Input label="Transporter Name" testID="ewb-transporter-name" value={f.transporterName || ""} onChange={(t) => set({ transporterName: t })} editable={!locked} />
                  <Input
                    label="Transporter ID"
                    testID="ewb-transporter-id"
                    value={f.transporterId || ""}
                    onChange={(t) => set({ transporterId: t.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15) })}
                    editable={!locked}
                    caps
                  />
                </View>
                {!locked && recentTr.length ? (
                  <View style={styles.trRow} testID="ewb-recent-transporters">
                    {recentTr.map((t) => (
                      <Pressable
                        key={t.id + t.name}
                        testID={`ewb-tr-${t.id || t.name}`}
                        onPress={() => set({ transporterName: t.name, transporterId: t.id })}
                        style={styles.trChip}
                        hitSlop={4}
                      >
                        <Ionicons name="time-outline" size={13} color={colors.brandPrimary} />
                        <Text style={styles.trChipText} numberOfLines={1}>{t.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>

              {!generated && !cancelled && !excluded ? (
                <>
                  <View style={styles.validity} testID="ewb-validity-preview">
                    <Ionicons name="hourglass-outline" size={16} color={colors.brandPrimary} />
                    <Text style={styles.validityText}>
                      {km > 0 ? `Valid for ${days} day${days > 1 ? "s" : ""} — till ${formatDate(previewUntil.toISOString())}, 11:59 PM` : "Enter distance to see validity"}
                    </Text>
                  </View>

                  {/* Record the number the portal gave back */}
                  <Text style={styles.section}>{direct ? "ALREADY GENERATED ON THE PORTAL?" : "GENERATED ON THE PORTAL?"}</Text>
                  <View style={styles.card}>
                    <Text style={styles.hint}>
                      {direct
                        ? "Made it on ewaybillgst.gov.in yourself? Save its number here to link it."
                        : "1. Tap “Download JSON”  2. Upload it on ewaybillgst.gov.in  3. Save the EWB number here"}
                    </Text>
                    <Input label="E-Way Bill Number" testID="ewb-number" value={ewbNo} onChange={(t) => setEwbNo(digits(t, 12))} keyboard="number-pad" />
                    <DateField testID="ewb-gen-date" label="Generated On" value={genDate} onChange={setGenDate} />
                    <Button testID="ewb-mark-generated" label="Save EWB Number" onPress={onMarkGenerated} disabled={saving} variant="success" fullWidth />
                  </View>
                  <Pressable testID="ewb-exclude" onPress={onExclude} style={styles.linkBtn} hitSlop={6}>
                    <Ionicons name="eye-off-outline" size={15} color={colors.muted} />
                    <Text style={styles.linkText}>Not needed for this invoice? Exclude</Text>
                  </Pressable>
                </>
              ) : null}

              {excluded ? (
                <View style={{ marginTop: spacing.lg }}>
                  <Button testID="ewb-restore" label="Restore — Create E-Way Bill" onPress={onRestore} disabled={saving} variant="primary" fullWidth />
                </View>
              ) : null}

              {isDirectEwb ? (
                <>
                  <Text style={styles.section}>UPDATE VEHICLE (PART B)</Text>
                  <View style={styles.card}>
                    <Input label="New Vehicle Number" testID="ewb-pb-vehicle" value={pbVehicle} onChange={(t) => setPbVehicle(t.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))} caps />
                    <View style={styles.chips}>
                      {PARTB_REASONS.map((r) => (
                        <Pressable key={r} testID={`ewb-pb-reason-${r}`} onPress={() => setPbReason(r)} style={[styles.chip, pbReason === r && styles.chipOn]}>
                          <Text style={[styles.chipText, pbReason === r && styles.chipTextOn]}>{r}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <Button testID="ewb-pb-submit" label="Update Vehicle" onPress={onPartB} disabled={saving} variant="secondary" fullWidth />
                    {inv.ewb?.vehicles?.length ? (
                      <View style={styles.history} testID="ewb-vehicle-history">
                        <Text style={styles.statLabel}>VEHICLE HISTORY</Text>
                        {inv.ewb.vehicles.map((v, i) => (
                          <View key={i} style={styles.rowBetween}>
                            <Text style={styles.cust}>{v.vehicleNo}</Text>
                            <Text style={styles.muted}>{fmtDateTime(v.at)}{v.reason ? ` · ${v.reason}` : ""}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>

                  <Text style={styles.section}>EXTEND VALIDITY</Text>
                  <View style={styles.card}>
                    <Text style={styles.hint}>Allowed from 8 hours before to 8 hours after expiry.</Text>
                    <Input label="Remaining Distance (km)" testID="ewb-ext-km" value={extKm} onChange={(t) => setExtKm(digits(t, 4))} keyboard="number-pad" />
                    <View style={styles.chips}>
                      {EXTEND_REASONS.map((r) => (
                        <Pressable key={r} testID={`ewb-ext-reason-${r}`} onPress={() => setExtReason(r)} style={[styles.chip, extReason === r && styles.chipOn]}>
                          <Text style={[styles.chipText, extReason === r && styles.chipTextOn]}>{r}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <Button testID="ewb-ext-submit" label="Extend Validity" onPress={onExtendDirect} disabled={saving} variant="secondary" fullWidth />
                  </View>
                </>
              ) : null}

              {cancelled && inv && ewbRequired(inv) ? (
                <View style={{ marginTop: spacing.lg }}>
                  <Button testID="ewb-regenerate" label="Create New E-Way Bill" onPress={onRegenerate} disabled={saving} variant="primary" fullWidth />
                </View>
              ) : null}

              {generated && !isDirectEwb ? (
                <>
                  <Text style={styles.section}>EXTEND VALIDITY</Text>
                  <View style={styles.card}>
                    <Text style={styles.hint}>Extended on the portal? Enter the new valid-till date.</Text>
                    <DateField testID="ewb-valid-till" label="Valid Till" value={validText} onChange={setValidText} />
                    <Button testID="ewb-extend" label="Update Validity" onPress={onExtend} disabled={saving} variant="secondary" fullWidth />
                  </View>
                </>
              ) : null}
              {generated && ewbCanCancel(inv.ewb) ? (
                <>
                  <Text style={styles.section}>CANCEL (WITHIN 24 HOURS)</Text>
                  <View style={styles.card}>
                    <View style={styles.chips}>
                      {CANCEL_REASONS.map((r) => (
                        <Pressable key={r} testID={`ewb-cancel-reason-${r}`} onPress={() => setCancelReason(r)} style={[styles.chip, cancelReason === r && styles.chipDanger]}>
                          <Text style={[styles.chipText, cancelReason === r && styles.chipTextOn]}>{r}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <Button testID="ewb-cancel" label="Cancel E-Way Bill" onPress={onCancel} disabled={saving} variant="danger" fullWidth />
                  </View>
                </>
              ) : null}
            </>
          ) : null}
        </KeyboardAwareScrollView>
        {inv && !cancelled && !excluded ? (
          <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
            {isDirectEwb ? (
              <View style={{ flex: 1 }}>
                <Button singleLine testID="ewb-print" label="Print / Share E-Way Bill" onPress={onPrint} disabled={saving} variant="primary" fullWidth />
              </View>
            ) : (
              <>
                <View style={{ flex: 1 }}>
                  {direct && !generated ? (
                    <Button singleLine testID="ewb-download-json" label="Download JSON" onPress={onDownloadJson} disabled={saving} variant="secondary" fullWidth />
                  ) : (
                    <Button singleLine testID="ewb-save-draft" label={generated ? "Save Changes" : "Save Draft"} onPress={onSaveDraft} disabled={saving} variant="secondary" fullWidth />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  {direct && !generated ? (
                    <Button singleLine testID="ewb-generate" label="Generate E-Way Bill" onPress={onGenerateDirect} disabled={saving} variant="primary" fullWidth />
                  ) : (
                    <Button singleLine testID="ewb-download-json" label="Download JSON" onPress={onDownloadJson} disabled={saving} variant="primary" fullWidth />
                  )}
                </View>
              </>
            )}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

function Input({
  label,
  value,
  onChange,
  testID,
  keyboard,
  editable = true,
  caps,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  testID: string;
  keyboard?: "number-pad";
  editable?: boolean;
  caps?: boolean;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0, marginBottom: spacing.sm }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        keyboardType={keyboard || "default"}
        autoCapitalize={caps ? "characters" : "sentences"}
        editable={editable}
        placeholderTextColor={colors.muted}
        style={[styles.input, !editable && { backgroundColor: colors.surfaceTertiary, color: colors.muted, borderColor: colors.surfaceTertiary }]}
      />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statVal} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSecondary },
  content: { padding: spacing.lg, paddingBottom: 160 },
  blocked: { padding: spacing.lg, color: colors.muted, fontWeight: "700", textAlign: "center" },
  strip: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, padding: spacing.md },
  stripTitle: { fontSize: 14, fontWeight: "900" },
  stripSub: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary, marginTop: 2 },
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 4 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  twoCol: { flexDirection: "row", gap: spacing.sm },
  invNo: { fontSize: 15, fontWeight: "800", color: colors.brandPrimary },
  cust: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  muted: { fontSize: 12, color: colors.muted, fontWeight: "600" },
  hint: { fontSize: 12, color: colors.muted, fontWeight: "600", marginBottom: spacing.sm },
  trRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: -4 },
  trChip: { flexDirection: "row", alignItems: "center", gap: 4, height: 32, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.surface, maxWidth: 180 },
  trChipText: { fontSize: 12, fontWeight: "700", color: colors.brandPrimary, flexShrink: 1 },
  statRow: { flexDirection: "row", gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.divider },
  statLabel: { fontSize: 11.5, color: colors.muted, fontWeight: "700" },
  statVal: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
  section: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.6, marginTop: spacing.lg, marginBottom: spacing.sm },
  label: { ...fieldLabelStyle },
  input: { minHeight: input.height, borderRadius: input.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, fontSize: 14, color: colors.onSurface, backgroundColor: colors.surface },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.sm },
  chip: { paddingHorizontal: 14, minHeight: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: "center" },
  chipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipDanger: { backgroundColor: colors.error, borderColor: colors.error },
  chipText: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  chipTextOn: { color: colors.onSurfaceInverse },
  validity: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: spacing.lg, padding: spacing.md, borderRadius: 14, backgroundColor: colors.brandTertiary },
  validityText: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  linkBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, marginTop: spacing.sm },
  linkText: { fontSize: 13, fontWeight: "700", color: colors.muted, textDecorationLine: "underline" },
  history: { marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider, gap: 6 },
  footer: { ...footerBar, flexDirection: "row", gap: FOOTER_GAP, },
});
