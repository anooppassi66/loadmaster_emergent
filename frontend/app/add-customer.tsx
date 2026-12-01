import { footerBar, footerPadBottom } from "../src/footerBar";
import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { appAlert } from "../src/ActionPopup";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Switch,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import {
  addCustomer,
  getCustomer,
  listAdmins,
  updateCustomer,
  listMaterials,
} from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, spacing } from "../src/theme";
import { FormSection } from "../src/FormSection";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import { useAuth } from "../src/auth";
import type { Material, ShippingAddress, User } from "../src/types";
import {
  openAppSettings,
  PermissionSettingsError,
  pickPhoneContact,
} from "../src/pickPhoneContact";
import Ionicons from "@react-native-vector-icons/ionicons";
import { apiGstLookup, type GstLookup } from "../src/api";
import { isValidGstin } from "../src/gstin";
import { GST_STATES, gstStateLabel } from "../src/gstStates";
import { apiPincode, fullAddress, pinIn, stateLabelFromGstin, stateLabelFromName } from "../src/address";
import { ShippingAddressFields } from "../src/ShippingAddressFields";

const newShip = (): ShippingAddress => ({ id: Math.random().toString(36).slice(2, 10) });

const STATE_OPTIONS = GST_STATES.map((s) => ({ id: gstStateLabel(s), label: s.name }));

type Errors = Partial<Record<"name" | "phone" | "email", string>>;

export default function AddCustomerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ editId?: string; type?: string; pickerReturn?: string; party?: string }>();
  const editing = !!params.editId;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateLbl, setStateLbl] = useState("");
  const [pincode, setPincode] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [shipSame, setShipSame] = useState(true);
  const [shipList, setShipList] = useState<ShippingAddress[]>([newShip()]);
  const [showState, setShowState] = useState(false);
  const [gstin, setGstin] = useState("");
  const [ledgerName, setLedgerName] = useState("");
  const [ledgerEditing, setLedgerEditing] = useState(false);
  const [opening, setOpening] = useState("");
  const [advance, setAdvance] = useState("");
  // Customer Type — GST / Non-GST. Trips inherit this as their Bill Type.
  // `?type=gst` (from Create Invoice → Add New) pre-selects GST.
  // Khata Book → Suppliers reuse this form (?party=supplier).
  const isSupplier = params.party === "supplier";
  const [customerType, setCustomerType] = useState<"gst" | "non_gst">(
    params.type === "gst" ? "gst" : "non_gst",
  );
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  const [gstBusy, setGstBusy] = useState(false);
  useLoadingPopup(gstBusy, "Fetching GST details...");
  const [gstError, setGstError] = useState("");
  const [gstInfo, setGstInfo] = useState<GstLookup | null>(null);
  const gstActive = (gstInfo?.status || "").toLowerCase() === "active";

  const onFetchGst = async () => {
    const g = gstin.trim().toUpperCase();
    setGstInfo(null);
    if (!isValidGstin(g)) {
      setGstError("Invalid GSTIN. Please check the 15-character number.");
      return;
    }
    setGstError("");
    setGstBusy(true);
    try {
      const r = await apiGstLookup(g);
      setGstInfo(r);
      // Fetch never touches the Display Name (only fills it when empty);
      // the GST Legal Name goes into the separate Business / Ledger Name.
      const legal = (r.legalName || r.tradeName || "").trim();
      if (legal) {
        setLedgerName(legal);
        setLedgerEditing(false);
      }
      const nm = (r.tradeName || r.legalName || "").trim();
      if (nm && !name.trim()) {
        setName(nm);
        setErrors((p) => ({ ...p, name: undefined }));
      }
      if (r.address) {
        setAddress(r.address);
        const pin = pinIn(r.address);
        if (pin) setPincode(pin);
      }
      const st = stateLabelFromGstin(g);
      if (st) setStateLbl(st);
      if (r.status && r.status.toLowerCase() !== "active") {
        toast.show(`This GSTIN is ${r.status}. Please check before saving.`, "error");
      } else {
        toast.success("GST details filled. Please review.");
      }
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (/invalid gstin|no business found/i.test(msg)) setGstError(msg);
      else
        toast.show(
          /network|fetch|failed to fetch/i.test(msg) || !msg
            ? "No internet. Enter customer details manually."
            : msg,
          "error",
        );
    } finally {
      setGstBusy(false);
    }
  };
  // Preserve the in-progress customer across App Lock / process death
  // (client request, Oct 2026). Create mode only.
  const customerDraft = useFormDraft(
    isSupplier ? "add-supplier" : "add-customer",
    { name, phone, email, address, city, stateLbl, pincode, shipSame, shipList, gstin, ledgerName, opening, advance, customerType },
    (d) => {
      if (d.name !== undefined) setName(String(d.name));
      if (d.ledgerName !== undefined) setLedgerName(String(d.ledgerName));
      if (d.phone !== undefined) setPhone(String(d.phone));
      if (d.address !== undefined) setAddress(String(d.address));
      if (d.city !== undefined) setCity(String(d.city));
      if (d.email !== undefined) setEmail(String(d.email));
      if (typeof d.shipSame === "boolean") setShipSame(d.shipSame);
      if (Array.isArray(d.shipList) && d.shipList.length) setShipList(d.shipList as ShippingAddress[]);
      if (d.stateLbl !== undefined) setStateLbl(String(d.stateLbl));
      if (d.pincode !== undefined) setPincode(String(d.pincode));
      if (d.gstin !== undefined) setGstin(String(d.gstin));
      if (d.opening !== undefined) setOpening(String(d.opening));
      if (d.advance !== undefined) setAdvance(String(d.advance));
      if (d.customerType !== undefined)
        setCustomerType(d.customerType as "gst" | "non_gst");
    },
    { enabled: !editing },
  );
  const { user: me } = useAuth();
  const isSuperAdmin = me?.role === "super_admin";
  const [admins, setAdmins] = useState<User[]>([]);
  const [ownerAdminId, setOwnerAdminId] = useState<string | null>(null);
  const [creditDays, setCreditDays] = useState("");
  // Customer-specific sale rate per material (beats the material's own rate).
  const [mats, setMats] = useState<Material[]>([]);
  const [matRates, setMatRates] = useState<Record<string, string>>({});
  useEffect(() => {
    listMaterials().then(setMats);
  }, []);
  const [showOwnerPicker, setShowOwnerPicker] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return;
    (async () => {
      setAdmins(await listAdmins());
    })();
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!params.editId) return;
    (async () => {
      const c = await getCustomer(params.editId!);
      if (!c) return;
      setName(c.name);
      setPhone(c.phone || "");
      setEmail(c.email || "");
      setAddress(c.address || "");
      setCity(c.city || "");
      setStateLbl(c.state || "");
      setPincode(c.pincode || "");
      setShipSame(c.shippingSameAsBilling !== false);
      setShipList(c.shippingAddresses?.length ? c.shippingAddresses : [newShip()]);
      setGstin(c.gstin || "");
      setLedgerName(c.ledgerName || "");
      setOpening(c.openingBalance != null ? String(c.openingBalance) : "");
      setAdvance(c.advancePayment != null ? String(c.advancePayment) : "");
      setCreditDays(c.creditDays != null ? String(c.creditDays) : "");
      setMatRates(
        Object.fromEntries(
          Object.entries(c.materialRates || {}).map(([k, v]) => [k, String(v)]),
        ),
      );
      setCustomerType(c.customerType === "gst" ? "gst" : "non_gst");
      setOwnerAdminId(c.adminId || null);
    })();
  }, [params.editId]);

  const onPickContact = async () => {
    try {
      const c = await pickPhoneContact();
      setPhone(c.phone);
      // Auto-fill the customer name only when the user hasn't typed
      // anything yet — never overwrite what they've already entered.
      if (!name.trim() && c.name) setName(c.name);
      if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
      toast.success(`Imported ${c.name || "contact"}`);
    } catch (err: any) {
      if (err instanceof PermissionSettingsError) {
        appAlert(
          "Contacts blocked",
          err.message,
          [
            { text: "Not now", style: "cancel" },
            { text: "Open Settings", onPress: () => openAppSettings() },
          ],
          { cancelable: true },
        );
        return;
      }
      toast.show(err?.message || "Couldn't pick a contact.", "info");
    }
  };

  const lookupPin = async (pin: string) => {
    setPinBusy(true);
    try {
      const r = await apiPincode(pin);
      if (r.city) setCity((c) => c.trim() || r.city);
      const st = stateLabelFromName(r.state);
      if (st) setStateLbl(st);
    } catch {
      /* offline / unknown PIN — user types city & state */
    } finally {
      setPinBusy(false);
    }
  };

  const onSave = async () => {
    const e: Errors = {};
    if (!name.trim()) e.name = isSupplier ? "Supplier name is required" : "Customer name is required";
    if (phone && !/^\d{10}$/.test(phone))
      e.phone = "Phone must be exactly 10 digits";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = "Enter a valid email";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    // Opened from Create Invoice → Add New: a GST invoice needs a GSTIN.
    if (params.type === "gst" && customerType === "gst" && !gstin.trim()) {
      setGstError("GSTIN is required to bill this customer on a GST invoice.");
      return;
    }
    setSaving(true);
    try {
      const openingBalance = opening ? parseFloat(opening) : undefined;
      const advancePayment = advance ? parseFloat(advance) : undefined;
      const payload = {
        name,
        phone,
        address,
        email: email || (editing ? "" : undefined),
        city: city.trim() || (editing ? "" : undefined),
        state: stateLbl || (editing ? "" : undefined),
        pincode: pincode || (editing ? "" : undefined),
        shippingSameAsBilling: shipSame,
        // Kept even when "Same as Billing" is ON, so switching back restores them.
        shippingAddresses: shipList.filter((a) => fullAddress(a)),
        // When editing, a cleared value must reach the server ("" / 0),
        // otherwise the old GSTIN / balances stay saved.
        gstin: gstin.trim().toUpperCase() || (editing ? "" : undefined),
        ledgerName:
          (customerType === "gst" ? ledgerName.trim() : "") || (editing ? "" : undefined),
        customerType,
        openingBalance:
          openingBalance != null && !isNaN(openingBalance) && openingBalance !== 0
            ? openingBalance
            : editing ? 0 : undefined,
        advancePayment:
          advancePayment != null && !isNaN(advancePayment) && advancePayment !== 0
            ? advancePayment
            : editing ? 0 : undefined,
        creditDays: /^\d+$/.test(creditDays.trim()) ? parseInt(creditDays.trim(), 10) : null,
        materialRates: Object.fromEntries(
          Object.entries(matRates)
            .filter(([, v]) => v.trim() && !isNaN(parseFloat(v)))
            .map(([k, v]) => [k, parseFloat(v)]),
        ),
      };
      if (editing && params.editId) {
        await updateCustomer(params.editId, {
          ...payload,
          // Only super admin may reassign a customer to a different tenant.
          ...(isSuperAdmin ? { adminId: ownerAdminId || undefined } : {}),
        });
        toast.success(isSupplier ? "Supplier updated successfully" : "Customer updated successfully");
      } else {
        // Super admin may explicitly choose the owner Admin. Otherwise the
        // caller's current tenant scope is used automatically.
        const created = await addCustomer({
          ...(isSuperAdmin && ownerAdminId ? { ...payload, adminIdOverride: ownerAdminId } : payload),
          ...(isSupplier ? { partyType: "supplier" as const } : {}),
        });
        // Auto-select only when opened from a form's picker "+ Add New".
        if (params.pickerReturn === "1") setLastAdded("customer", created.id);
        toast.success(isSupplier ? "Supplier added successfully" : "Customer added successfully");
      }
      customerDraft.clear();
      if (router.canGoBack()) router.back();
      // Supervisors can't open the Customers list — send them Home instead.
      else router.replace(me?.role === "supervisor" ? "/" : "/customers");
    } catch (err: any) {
      toast.show(err?.message || `Couldn't save ${isSupplier ? "supplier" : "customer"}. Please try again.`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={isSupplier ? (editing ? "Edit Supplier" : "New Supplier") : editing ? "Edit Customer" : "New Customer"}
        subtitle={editing ? "Update customer details" : undefined}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <FormSection title="Basic Details" testID="customer-sec-basic">
          {isSuperAdmin ? (
            <SelectRow
              testID="add-customer-owner"
              label="Owner Admin"
              icon="business-outline"
              placeholder="All Tenants (unassigned)"
              value={
                ownerAdminId
                  ? admins.find((a) => a.id === ownerAdminId)?.name ||
                    "Unknown admin"
                  : ""
              }
              onPress={() => setShowOwnerPicker(true)}
            />
          ) : null}
          <Field
            testID="add-customer-name"
            label={isSupplier ? "Supplier Name *" : customerType === "gst" ? "Customer Display Name *" : "Customer Name *"}
            icon="person-outline"
            placeholder={isSupplier ? "Supplier name" : "Customer name"}
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (errors.name) setErrors((p) => ({ ...p, name: undefined }));
            }}
            autoFocus={!editing}
            error={errors.name}
          />
          {customerType === "gst" ? (
            <Text style={styles.nameHint}>Shown in Customers list, Trips & Invoices.</Text>
          ) : null}
          <Field
            testID="add-customer-phone"
            label="Phone Number"
            icon="call-outline"
            placeholder="Mobile number"
            value={phone}
            onChangeText={(t) => {
              setPhone(t.replace(/\D/g, "").slice(0, 10));
              if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
            }}
            keyboardType="phone-pad"
            maxLength={10}
            mono
            error={errors.phone}
            right={
              <Pressable
                testID="add-customer-pick-contact"
                onPress={onPickContact}
                style={({ pressed }) => [
                  styles.contactBtn,
                  pressed && { opacity: 0.85 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Pick from Contacts"
                hitSlop={8}
              >
                <Ionicons name="person-add-outline" size={15} color={colors.brand} />
              </Pressable>
            }
          />
          <Field
            testID="add-customer-email"
            label="Email"
            icon="mail-outline"
            value={email}
            onChangeText={(t) => {
              setEmail(t.trim());
              if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            error={errors.email}
          />
</FormSection>
          <FormSection title="Billing Address" testID="customer-sec-address">
          <Field
            testID="add-customer-address"
            label="Address Line"
            icon="location-outline"
            placeholder="Address Line"
            value={address}
            onChangeText={setAddress}
            multiline
            numberOfLines={1}
            style={{ textAlignVertical: "top" }}
          />
          <Field
            testID="add-customer-pincode"
            label="PIN Code"
            icon="mail-outline"
            placeholder="PIN Code"
            mono
            keyboardType="number-pad"
            maxLength={6}
            value={pincode}
            onChangeText={(v) => {
              const pin = v.replace(/\D/g, "").slice(0, 6);
              setPincode(pin);
              if (pin.length === 6) lookupPin(pin);
            }}
            right={pinBusy ? <ActivityIndicator size="small" color={colors.brand} /> : undefined}
          />
          <View style={styles.cityRow}>
            <View style={{ flex: 1 }}>
              <Field testID="add-customer-city" label="City" placeholder="City" value={city} onChangeText={setCity} />
            </View>
            <View style={{ flex: 1 }}>
              <SelectRow
                testID="add-customer-state"
                label="State"
                value={stateLbl ? stateLbl.replace(/\s*\(\d{2}\)$/, "") : ""}
                placeholder="State"
                onPress={() => setShowState(true)}
              />
            </View>
          </View>
          </FormSection>
          <FormSection title="Shipping Address" testID="customer-sec-shipping">
            <View style={styles.sameRow}>
              <Text style={styles.sameText}>Same as Billing Address</Text>
              <Switch
                testID="add-customer-ship-same"
                value={shipSame}
                onValueChange={setShipSame}
                trackColor={{ true: colors.brand, false: colors.borderStrong }}
              />
            </View>
            {!shipSame ? (
              <>
                {shipList.map((a, i) => (
                  <ShippingAddressFields
                    key={a.id}
                    index={i}
                    value={a}
                    onChange={(patch) => setShipList((l) => l.map((x) => (x.id === a.id ? { ...x, ...patch } : x)))}
                    onRemove={shipList.length > 1 ? () => setShipList((l) => l.filter((x) => x.id !== a.id)) : undefined}
                  />
                ))}
                <Pressable
                  testID="add-customer-ship-add"
                  onPress={() => setShipList((l) => [...l, newShip()])}
                  style={({ pressed }) => [styles.shipAdd, pressed && { opacity: 0.7 }]}
                >
                  <Ionicons name="add" size={18} color={colors.brand} />
                  <Text style={styles.shipAddText}>Add another shipping address</Text>
                </Pressable>
              </>
            ) : null}
          </FormSection>
          {!isSupplier ? (
          <FormSection title="Customer Type" testID="customer-sec-type">
          <View style={styles.typeWrap} testID="customer-type">
            <View style={styles.typeRow}>
              <Pressable
                testID="customer-type-non-gst"
                onPress={() => {
                  setCustomerType("non_gst");
                  // GSTIN is only meaningful for GST customers — clear any
                  // in-flight value so it isn't saved while hidden.
                  setGstin("");
                  setLedgerName("");
                  setGstError("");
                  setGstInfo(null);
                }}
                style={[
                  styles.typeBtn,
                  customerType === "non_gst" && styles.typeBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.typeText,
                    customerType === "non_gst" && styles.typeTextActive,
                  ]}
                >
                  Non-GST
                </Text>
              </Pressable>
              <Pressable
                testID="customer-type-gst"
                onPress={() => setCustomerType("gst")}
                style={[
                  styles.typeBtn,
                  customerType === "gst" && styles.typeBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.typeText,
                    customerType === "gst" && styles.typeTextActive,
                  ]}
                >
                  GST
                </Text>
              </Pressable>
            </View>
            <Text style={styles.typeHint}>
              {customerType === "gst"
                ? "Trips & invoices for this customer will be treated as GST."
                : "Trips for this customer will be treated as Non-GST."}
            </Text>
          </View>
          {customerType === "gst" ? (
            <View>
              <Field
                testID="add-customer-gstin"
                label="GSTIN"
                icon="document-text-outline"
                placeholder="GSTIN"
                value={gstin}
                onChangeText={(t) => {
                  setGstin(t.toUpperCase().replace(/\s/g, ""));
                  setGstInfo(null);
                  setGstError("");
                }}
                autoCapitalize="characters"
                maxLength={15}
                mono
                error={gstError || undefined}
                right={
                  <Pressable
                    testID="add-customer-gst-fetch"
                    onPress={onFetchGst}
                    disabled={gstBusy}
                    style={({ pressed }) => [styles.fetchBtn, pressed && { opacity: 0.85 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Fetch GST details"
                    hitSlop={8}
                  >
                    <Text style={styles.fetchText}>Fetch</Text>
                  </Pressable>
                }
              />
              {gstInfo || ledgerName ? (
                <View style={styles.gstCard} testID="add-customer-gst-info">
                  {gstInfo ? (
                    <View style={styles.gstHead}>
                      <Ionicons
                        name={gstActive ? "checkmark-circle" : "alert-circle"}
                        size={16}
                        color={gstActive ? colors.success : colors.error}
                      />
                      <Text style={[styles.gstHeadText, { color: gstActive ? colors.success : colors.error }]}>
                        Verified from GST{gstInfo.status ? ` · ${gstInfo.status}` : ""}
                      </Text>
                    </View>
                  ) : null}
                  <Text style={styles.gstLabel}>Business / Ledger Name</Text>
                  {ledgerEditing ? (
                    <Field
                      testID="add-customer-ledger-name"
                      label=""
                      placeholder="Business / Ledger Name"
                      value={ledgerName}
                      onChangeText={setLedgerName}
                      autoFocus
                      onBlur={() => setLedgerEditing(false)}
                    />
                  ) : (
                    <View style={styles.ledgerRow}>
                      <Text style={styles.ledgerVal} testID="add-customer-ledger-value">
                        {ledgerName || "—"}
                      </Text>
                      <Pressable
                        testID="add-customer-ledger-edit"
                        onPress={() => setLedgerEditing(true)}
                        style={styles.editChip}
                        hitSlop={8}
                        accessibilityLabel="Edit ledger name"
                      >
                        <Ionicons name="create-outline" size={14} color={colors.brandPrimary} />
                        <Text style={styles.editText}>Edit</Text>
                      </Pressable>
                    </View>
                  )}
                  <Text style={styles.gstSub}>
                    {gstInfo?.tradeName && gstInfo.tradeName !== gstInfo.legalName
                      ? `Trade Name: ${gstInfo.tradeName} · `
                      : ""}
                    Printed as Bill To on GST invoices. Display Name is not changed.
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          </FormSection>
          ) : null}
          <FormSection title="Balances" testID="customer-sec-balances">
          <View style={styles.moneyRow}>
          <View style={{ flex: 1 }}>
          <Field
            testID="add-customer-opening"
            label="Opening Balance"
            icon="cash-outline"
            placeholder="₹0"
            value={opening}
            onChangeText={setOpening}
            keyboardType="decimal-pad"
            mono
          />
          </View>
          <View style={{ flex: 1, display: isSupplier ? "none" : "flex" }}>
          <Field
            testID="add-customer-advance"
            label="Advance"
            icon="wallet-outline"
            placeholder="₹0"
            value={advance}
            onChangeText={setAdvance}
            keyboardType="decimal-pad"
            mono
          />
          </View>
          </View>
          <View style={[styles.moneyRow, isSupplier && { display: "none" }]}>
          <View style={{ flex: 1 }}>
          <Field
            testID="add-customer-credit-days"
            label="Credit Days"
            icon="calendar-outline"
            placeholder="e.g. 30"
            value={creditDays}
            onChangeText={(v) => setCreditDays(v.replace(/[^0-9]/g, "").slice(0, 3))}
            keyboardType="number-pad"
            mono
          />
          </View>
          <View style={styles.creditHintWrap}>
            <Text style={styles.creditHint}>Due date = invoice date + credit days</Text>
          </View>
          </View>
          </FormSection>
          {/* Sale prices are hidden from supervisors / drivers. */}
          {!isSupplier && mats.length && me?.role !== "supervisor" && me?.role !== "driver" ? (
            <FormSection title="Material Rates" testID="customer-material-rates">
              <Text style={styles.ratesHint}>
                Leave blank to use the material&rsquo;s own sale rate.
              </Text>
              {mats.map((m, i) => (
                <View key={m.id} style={[styles.rateRow, i > 0 && styles.rateDivider]}>
                  <Text style={styles.rateName} numberOfLines={1}>{m.name}</Text>
                  <View style={{ width: 140 }}>
                    <Field
                      testID={`customer-rate-${m.id}`}
                      label=""
                      placeholder={m.saleRate != null ? `₹${m.saleRate}` : "₹0"}
                      value={matRates[m.id] || ""}
                      onChangeText={(v) =>
                        setMatRates((p) => ({ ...p, [m.id]: v.replace(/[^0-9.]/g, "") }))
                      }
                      keyboardType="decimal-pad"
                    />
                  </View>
                </View>
              ))}
            </FormSection>
          ) : null}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
          <Button singleLine
            testID="add-customer-save"
            label={isSupplier ? (editing ? "Update Supplier" : "Save Supplier") : editing ? "Update Customer" : "Save Customer"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>
      <PickerModal
        testID="add-customer-state-modal"
        visible={showState}
        onClose={() => setShowState(false)}
        title="State"
        options={STATE_OPTIONS}
        selectedId={stateLbl}
        onSelect={(id) => {
          setStateLbl(id);
          setShowState(false);
        }}
      />
      {isSuperAdmin ? (
        <PickerModal
          visible={showOwnerPicker}
          onClose={() => setShowOwnerPicker(false)}
          title="Assign to Admin"
          emptyText="No Admin users yet. Create one from Manage → Users."
          options={[
            { id: "__none__", label: "All Tenants (unassigned)" },
            ...admins.map((a) => ({ id: a.id, label: a.name, hint: a.phone })),
          ]}
          onSelect={(id) => setOwnerAdminId(id === "__none__" ? null : id)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cityRow: { flexDirection: "row", gap: spacing.sm },
  sameRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
  sameText: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
  shipAdd: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, marginTop: spacing.sm },
  shipAddText: { fontSize: 14, fontWeight: "800", color: colors.brand },
  typeWrap: {
    marginBottom: spacing.md,
    gap: 8,
  },
  typeRow: { flexDirection: "row", gap: 8 },
  typeBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  typeBtnActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  typeText: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.muted,
  },
  typeTextActive: {
    color: colors.brandPrimary,
  },
  typeHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 15,
  },
  moneyRow: { flexDirection: "row", gap: spacing.sm },
  creditHintWrap: { flex: 1, justifyContent: "center", paddingTop: 18 },
  creditHint: { fontSize: 12, lineHeight: 16, color: colors.muted, fontWeight: "600" },
  ratesHint: { fontSize: 12.5, color: colors.muted, marginBottom: spacing.sm },
  rateRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingTop: spacing.sm },
  rateDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  rateName: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: "600", color: colors.onSurface, marginBottom: spacing.md },
  footer: { ...footerBar, },
  phoneRow: {
    // (legacy) previously used to sit the Contacts button beside
    // the input; the button now lives INSIDE the field via the
    // Field's `right` slot, so this row style is unused. Kept as a
    // no-op to avoid re-plumbing the JSX.
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  contactBtn: {
    // Icon-only circular button that sits inside the phone Field's
    // right slot. Matching the eye-toggle style used elsewhere.
    alignItems: "center",
    justifyContent: "center",
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.brandTertiary,
    marginLeft: spacing.xs,
  },
  fetchBtn: {
    minWidth: 64,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandPrimary,
    marginLeft: spacing.xs,
  },
  fetchText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  gstCard: {
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    borderRadius: 14,
    padding: spacing.md,
    backgroundColor: colors.brandTertiary,
    gap: 4,
    marginTop: -4,
    marginBottom: spacing.md,
  },
  gstHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  gstHeadText: { fontSize: 12, fontWeight: "800" },
  gstLabel: { fontSize: 12, fontWeight: "700", color: colors.muted },
  ledgerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  ledgerVal: { flex: 1, fontSize: 14, fontWeight: "800", color: colors.onSurface },
  editChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 18,
    backgroundColor: colors.brandTertiary,
  },
  editText: { fontSize: 12, fontWeight: "800", color: colors.brandPrimary },
  gstSub: { fontSize: 12, color: colors.muted, fontWeight: "600", marginTop: 2, lineHeight: 15 },
  nameHint: { fontSize: 12, color: colors.muted, fontWeight: "600", marginTop: -8, marginBottom: spacing.md },
  contactBtnText: {
    // No longer rendered — kept so any old imports don't break.
    display: "none",
  },
});
