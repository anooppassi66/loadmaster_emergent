import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { appAlert } from "../src/ActionPopup";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addDriver,
  addUser,
  deleteDriver,
  getDriver,
  getCurrentUser,
  listDrivers,
  updateDriver,
  updateUser,
} from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Driver } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import {
  openAppSettings,
  PermissionSettingsError,
  pickPhoneContact,
} from "../src/pickPhoneContact";
import Ionicons from "@react-native-vector-icons/ionicons";
import * as Clipboard from "expo-clipboard";

type DType = "salaried" | "rent";
type DutyType = "24h" | "day" | "night";

export default function AddDriverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ editId?: string; pickerReturn?: string }>();
  const editing = !!params.editId;
  // Tracks the driver row created by THIS form session. If the save
  // fails AFTER the driver was written (e.g. the login phone clashed
  // with an existing user), a retry must UPDATE that same row —
  // otherwise every retry adds a duplicate "normal" driver.
  const createdDriverIdRef = useRef<string | null>(null);
  // Double-tap guard — the + Add Driver button can be tapped twice
  // before the first save finishes writing.
  const savingRef = useRef(false);
  const pickerReturn = params.pickerReturn === "1";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // Driver's UPI ID (VPA) — the Give Advance sheet fires a pre-filled
  // PhonePe / GPay intent with it (client feature, Oct 2026).
  const [upiId, setUpiId] = useState("");
  const [driverType, setDriverType] = useState<DType>("salaried");
  const [dutyType, setDutyType] = useState<DutyType>("day");
  // Monthly Salary info popup — opened from the ⓘ icon beside the label.
  const [salaryInfoOpen, setSalaryInfoOpen] = useState(false);
  const [salary, setSalary] = useState("");
  const [rent, setRent] = useState("");
  const [items, setItems] = useState<Driver[]>([]);
  // "Enable Driver Login" toggle — when ON, a User row with role="driver"
  // is created (or refreshed) alongside the Driver record so the driver
  // can sign in with phone + PIN and see their own dashboard.
  const [loginEnabled, setLoginEnabled] = useState(false);
  const [loginPin, setLoginPin] = useState("");
  // Preserve the in-progress driver across App Lock / process death
  // (client request, Oct 2026). Create mode only; PIN is NEVER drafted.
  const driverDraft = useFormDraft(
    "add-driver",
    { name, phone, upiId, driverType, dutyType, salary, rent, loginEnabled },
    (d) => {
      if (d.name !== undefined) setName(String(d.name));
      if (d.phone !== undefined) setPhone(String(d.phone));
      if (d.upiId !== undefined) setUpiId(String(d.upiId));
      if (d.driverType !== undefined) setDriverType(d.driverType as DType);
      if (d.dutyType !== undefined) setDutyType(d.dutyType as DutyType);
      if (d.salary !== undefined) setSalary(String(d.salary));
      if (d.rent !== undefined) setRent(String(d.rent));
      if (d.loginEnabled !== undefined) setLoginEnabled(!!d.loginEnabled);
    },
    { enabled: !editing },
  );
  const [linkedUserId, setLinkedUserId] = useState<string | null>(null);
  // "Enable Login" quick sheet — turns an EXISTING normal driver into a
  // login-enabled one straight from the Saved Drivers list (no full edit
  // form, no re-adding the driver).
  const [enableLoginFor, setEnableLoginFor] = useState<Driver | null>(null);
  const [elPin, setElPin] = useState("");
  const [elPhone, setElPhone] = useState("");
  const [elError, setElError] = useState<string | null>(null);
  const [elBusy, setElBusy] = useState(false);
  useLoadingPopup(elBusy, "Enabling login...");
  // PIN reveal popup — shown ONCE after enabling so the admin can note
  // or copy the PIN and share it with the driver.
  const [pinReveal, setPinReveal] = useState<{
    name: string;
    phone: string;
    pin: string;
  } | null>(null);
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    upiId?: string;
    salary?: string;
    rent?: string;
    pin?: string;
    login?: string;
  }>({});

  const load = useCallback(async () => {
    const list = await listDrivers();
    setItems(
      list.sort((a, b) =>
        (a.createdAt || "") < (b.createdAt || "") ? 1 : -1,
      ),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Preload driver data in edit mode
  useEffect(() => {
    (async () => {
      if (!params.editId) return;
      const d = await getDriver(params.editId);
      if (d) {
        setName(d.name || "");
        setPhone(d.phone || "");
        setUpiId(d.upiId || "");
        const dt = (d.driverType as DType) || "salaried";
        setDriverType(dt);
        setDutyType((d.dutyType as DutyType) || "day");
        setSalary(
          typeof d.monthlySalary === "number" && d.monthlySalary > 0
            ? String(d.monthlySalary)
            : "",
        );
        setRent(
          typeof d.dailyRent === "number" && d.dailyRent > 0
            ? String(d.dailyRent)
            : "",
        );
        // Reflect login state — the toggle stays ON when a linked User
        // row exists, so the admin can toggle it OFF (which disables
        // the user account) or rotate the PIN in-line.
        setLoginEnabled(d.loginEnabled === true && !!d.userId);
        setLinkedUserId(d.userId || null);
        // Never prefill the PIN — it's stored hashed. Blank means
        // "keep the existing PIN" unless the admin types a new one.
        setLoginPin("");
      }
    })();
  }, [params.editId]);

  const onPickContact = async () => {
    try {
      const c = await pickPhoneContact();
      setPhone(c.phone);
      // Auto-fill the driver name only if the field is still empty —
      // never overwrite whatever the user has already typed.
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

  const onSave = async () => {
    if (savingRef.current) return;
    const e: {
      name?: string;
      phone?: string;
      upiId?: string;
      salary?: string;
      rent?: string;
      pin?: string;
      login?: string;
    } = {};
    if (!name.trim()) e.name = "Driver name is required";
    if (phone && !/^\d{10}$/.test(phone))
      e.phone = "Phone must be exactly 10 digits";
    // UPI ID (optional) — standard VPA format, e.g. name@okhdfc. Used by
    // the Give Advance sheet to pay the driver directly via UPI.
    if (upiId.trim() && !/^[\w.\-]{2,}@[a-zA-Z][a-zA-Z0-9]*$/.test(upiId.trim()))
      e.upiId = "Enter a valid UPI ID (e.g. name@okhdfc)";
    // No duplicate drivers by phone — one person = one driver row.
    if (!e.phone && phone) {
      const selfId = params.editId || createdDriverIdRef.current;
      const digits = (v: string) => v.replace(/\D/g, "");
      const dup = items.find(
        (d) => d.id !== selfId && d.phone && digits(d.phone) === digits(phone),
      );
      if (dup) e.phone = "A driver with this phone number already exists";
    }
    if (driverType === "salaried") {
      // Monthly salary is REQUIRED for salaried drivers (used for day-wise
      // earnings; cannot leave empty).
      if (!salary.trim()) {
        e.salary = "Monthly salary is required";
      } else if (isNaN(Number(salary)) || Number(salary) <= 0) {
        e.salary = "Enter a valid monthly salary";
      }
    }
    if (driverType === "rent" && rent && isNaN(Number(rent)))
      e.rent = "Daily rent must be a number";
    // Login toggle validation — phone is REQUIRED for driver sign-in
    // (that's the username), and a fresh 4-digit PIN is required when
    // enabling for the first time.
    if (loginEnabled) {
      if (!phone || !/^\d{10}$/.test(phone)) {
        e.login =
          "Enter a 10-digit phone number above — the driver signs in with it.";
      }
      const needsPin = !linkedUserId; // first time enabling
      if (needsPin && !/^\d{4}$/.test(loginPin))
        e.pin = "Set a 4-digit PIN for the driver";
      if (!needsPin && loginPin && !/^\d{4}$/.test(loginPin))
        e.pin = "PIN must be exactly 4 digits";
    }
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    savingRef.current = true;
    const salaryNum =
      driverType === "salaried" && salary ? Number(salary) : undefined;
    const rentNum = driverType === "rent" && rent ? Number(rent) : undefined;

    // --- Save the driver row FIRST so we always have a driver.id to
    // link the login user to. This keeps the two-way link in sync even
    // when something fails halfway (worst case: driver saved without a
    // login, admin can retry the toggle). Order:
    //   1) upsert Driver
    //   2) if loginEnabled + no existing linkedUserId → addUser with
    //      driverId=driver.id, then updateDriver with userId=user.id
    //   3) if loginEnabled + linkedUserId → updateUser (name/phone/pin)
    //   4) if !loginEnabled + linkedUserId → disable the linked user
    let savedDriverId: string;
    if (editing && params.editId) {
      await updateDriver(params.editId, {
        name,
        phone,
        upiId: upiId.trim(),
        driverType,
        dutyType,
        monthlySalary: salaryNum,
        dailyRent: rentNum,
        // We do NOT flip loginEnabled/userId here yet — those depend
        // on the user-side operation succeeding below.
      });
      savedDriverId = params.editId;
    } else if (createdDriverIdRef.current) {
      // Retry after a half-failed save — update the SAME driver row
      // instead of creating a duplicate.
      await updateDriver(createdDriverIdRef.current, {
        name,
        phone,
        upiId: upiId.trim(),
        driverType,
        dutyType,
        monthlySalary: salaryNum,
        dailyRent: rentNum,
      });
      savedDriverId = createdDriverIdRef.current;
    } else {
      const created = await addDriver({
        name,
        phone,
        upiId: upiId.trim(),
        driverType,
        dutyType,
        monthlySalary: salaryNum,
        dailyRent: rentNum,
      });
      createdDriverIdRef.current = created.id;
      savedDriverId = created.id;
    }

    // ------- Handle the linked User row (create / update / disable) --
    let effectiveUserId: string | null = linkedUserId;
    let effectiveLoginEnabled = loginEnabled;
    try {
      const me = await getCurrentUser();
      const adminScopeId = me?.role === "supervisor" ? me?.createdBy : me?.id;
      if (loginEnabled && !linkedUserId) {
        const createdUser = await addUser({
          name: name.trim(),
          phone: phone.trim(),
          pin: loginPin,
          role: "driver",
          createdBy: adminScopeId || null,
          driverId: savedDriverId,
        });
        effectiveUserId = createdUser.id;
      } else if (loginEnabled && linkedUserId) {
        const patch: any = {
          disabled: false,
          name: name.trim(),
          phone: phone.trim(),
          driverId: savedDriverId,
        };
        if (loginPin) patch.pin = loginPin;
        await updateUser(linkedUserId, patch);
      } else if (!loginEnabled && linkedUserId) {
        await updateUser(linkedUserId, { disabled: true } as any);
      }
    } catch (err: any) {
      const msg = String(err?.message || "Could not save driver login");
      if (/phone/i.test(msg))
        setErrors((p) => ({ ...p, login: msg }));
      else setErrors((p) => ({ ...p, pin: msg }));
      // The driver row is already saved above — surface the error but
      // stay on the form so the admin can adjust the PIN and retry.
      savingRef.current = false;
      return;
    }

    // --- Finalise the driver row with the login bookkeeping ---------
    await updateDriver(savedDriverId, {
      userId: effectiveUserId || null,
      loginEnabled: effectiveLoginEnabled,
    });

    if (editing && params.editId) {
      toast.success("Driver updated");
      router.back();
      return;
    }
    toast.success(
      effectiveLoginEnabled
        ? "Driver added — login enabled"
        : "Driver added successfully",
    );
    driverDraft.clear();
    if (pickerReturn) {
      setLastAdded("driver", savedDriverId);
      router.back();
      return;
    }
    setName("");
    setPhone("");
    setDriverType("salaried");
    setSalary("");
    setRent("");
    setLoginEnabled(false);
    setLoginPin("");
    setLinkedUserId(null);
    createdDriverIdRef.current = null;
    savingRef.current = false;
    load();
  };

  const onDelete = (id: string) => {
    appAlert("Remove driver?", "Trips remain, but this driver will no longer be linked.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteDriver(id);
            toast.success("Driver deleted.");
            load();
          } catch (e: any) {
            toast.error(e?.message || "Could not delete driver.");
          }
        },
      },
    ]);
  };

  // --- Enable Login quick sheet -------------------------------------
  const openEnableLogin = (d: Driver) => {
    setEnableLoginFor(d);
    setElPhone(d.phone || "");
    setElPin("");
    setElError(null);
  };

  const onEnableLoginConfirm = async () => {
    const d = enableLoginFor;
    if (!d || elBusy) return;
    const ph = elPhone.trim();
    if (!/^\d{10}$/.test(ph)) {
      setElError("Enter a 10-digit phone — the driver signs in with it");
      return;
    }
    if (!/^\d{4}$/.test(elPin)) {
      setElError("Set a 4-digit PIN");
      return;
    }
    setElBusy(true);
    setElError(null);
    try {
      const me = await getCurrentUser();
      const adminScopeId = me?.role === "supervisor" ? me?.createdBy : me?.id;
      const createdUser = await addUser({
        name: d.name.trim(),
        phone: ph,
        pin: elPin,
        role: "driver",
        createdBy: adminScopeId || null,
        driverId: d.id,
      });
      await updateDriver(d.id, {
        userId: createdUser.id,
        loginEnabled: true,
        // Persist the phone onto the driver row too if it was empty.
        ...(d.phone ? {} : { phone: ph }),
      });
      setPinReveal({ name: d.name, phone: ph, pin: elPin });
      setEnableLoginFor(null);
      load();
    } catch (err: any) {
      setElError(String(err?.message || "Could not enable login"));
    } finally {
      setElBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Driver" : "Drivers"}
        subtitle={editing ? "Update driver details" : "Manage your drivers"}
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
          <Field
            testID="add-driver-name"
            icon="person-outline"
            label="Driver Name"
            placeholder="Enter driver name"
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (errors.name) setErrors((p) => ({ ...p, name: undefined }));
            }}
            autoFocus
            error={errors.name}
          />
          <Field
            testID="add-driver-phone"
            icon="call-outline"
            label="Phone (optional)"
            placeholder="10-digit mobile number"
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
                testID="add-driver-pick-contact"
                onPress={onPickContact}
                style={({ pressed }) => [
                  styles.contactBtn,
                  pressed && { opacity: 0.85 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Pick from Contacts"
                hitSlop={8}
              >
                <Ionicons name="person-circle" size={22} color="#FFFFFF" />
              </Pressable>
            }
          />
          <Field
            testID="add-driver-upi"
            icon="wallet-outline"
            label="UPI ID (optional)"
            placeholder="Enter UPI ID"
            value={upiId}
            onChangeText={(t) => {
              setUpiId(t.trimStart());
              if (errors.upiId) setErrors((p) => ({ ...p, upiId: undefined }));
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            mono
            error={errors.upiId}
          />

          {/* Driver Type toggle */}
          <Text style={styles.fieldLabel}>Driver type</Text>
          <View style={styles.typeRow}>
            <Pressable
              testID="add-driver-type-salaried"
              onPress={() => setDriverType("salaried")}
              style={[
                styles.typeChip,
                driverType === "salaried" && styles.typeChipActive,
              ]}
            >
              <Text
                style={[
                  styles.typeChipText,
                  driverType === "salaried" && styles.typeChipTextActive,
                ]}
              >
                Salaried
              </Text>
              <Text
                style={[
                  styles.typeChipHint,
                  driverType === "salaried" && { color: colors.onBrand },
                ]}
              >
                Monthly salary
              </Text>
            </Pressable>
            <Pressable
              testID="add-driver-type-rent"
              onPress={() => setDriverType("rent")}
              style={[
                styles.typeChip,
                driverType === "rent" && styles.typeChipActive,
              ]}
            >
              <Text
                style={[
                  styles.typeChipText,
                  driverType === "rent" && styles.typeChipTextActive,
                ]}
              >
                Rent Driver
              </Text>
              <Text
                style={[
                  styles.typeChipHint,
                  driverType === "rent" && { color: colors.onBrand },
                ]}
              >
                Per-day rent
              </Text>
            </Pressable>
          </View>

          {/* Duty shift — 24 Hours / Day / Night */}
          <Text style={styles.fieldLabel}>Duty type</Text>
          <View style={styles.typeRow}>
            {(
              [
                ["24h", "24 Hours Duty", "🕛"],
                ["day", "Day Duty", "☀️"],
                ["night", "Night Duty", "🌙"],
              ] as [DutyType, string, string][]
            ).map(([key, label, icon]) => (
              <Pressable
                key={key}
                testID={`add-driver-duty-${key}`}
                onPress={() => setDutyType(key)}
                style={[
                  styles.typeChip,
                  styles.dutyChip,
                  dutyType === key && styles.typeChipActive,
                ]}
              >
                <View style={styles.dutyChipInner}>
                  <Text
                    style={[
                      styles.dutyIcon,
                      dutyType === key && styles.typeChipTextActive,
                    ]}
                  >
                    {icon}
                  </Text>
                  <Text
                    style={[
                      styles.dutyChipText,
                      dutyType === key && styles.typeChipTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>

          {dutyType === "24h" ? (
            <Text style={styles.hintText}>
              {salary && driverType === "salaried" && Number(salary) > 0
                ? `₹${Number(salary).toLocaleString("en-IN")} ÷ 15 → ₹${Math.round(Number(salary) / 15).toLocaleString("en-IN")} per Present day (24h duty)`
                : "24 Hours duty: salary ÷ 15 per Present day"}
            </Text>
          ) : null}

          {driverType === "salaried" ? (
            <>
              <View style={styles.salaryLabelRow}>
                <Text style={styles.fieldLabel}>Monthly salary (₹)</Text>
                <Pressable
                  testID="add-driver-salary-info"
                  onPress={() => setSalaryInfoOpen(true)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Salary calculation details"
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color={colors.brand}
                  />
                </Pressable>
              </View>
              <Field
                testID="add-driver-salary"
                icon="cash-outline"
                label=""
                placeholder="Enter Monthly Salary"
                value={salary}
                onChangeText={(t) => {
                  setSalary(t.replace(/[^\d]/g, ""));
                  if (errors.salary)
                    setErrors((p) => ({ ...p, salary: undefined }));
                }}
                keyboardType="numeric"
                mono
                error={errors.salary}
              />
            </>
          ) : (
            <>
              <Field
                testID="add-driver-rent"
                icon="cash-outline"
                label="Daily Rent (₹)"
                placeholder="Enter Daily Rent"
                value={rent}
                onChangeText={(t) => {
                  setRent(t.replace(/[^\d]/g, ""));
                  if (errors.rent) setErrors((p) => ({ ...p, rent: undefined }));
                }}
                keyboardType="numeric"
                mono
                error={errors.rent}
              />
              <Text style={styles.hintText}>Paid only for Present days</Text>
            </>
          )}

          {/* ----------------- Driver Login section -----------------
              Optional per-driver toggle. When ON a User row is
              maintained so the driver can sign in on their own phone
              and see the Driver Dashboard (own profile + assigned
              loads). Disabled by default because most fleets don't
              need every driver to have app access. --------------- */}
          <View style={styles.loginCard}>
            <View style={styles.loginHeader}>
              <View style={styles.loginTitleWrap}>
                <View style={styles.loginIconWrap}>
                  <Ionicons
                    name="key-outline"
                    size={16}
                    color={colors.brand}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.loginTitle}>Enable Driver Login</Text>
                  <Text style={styles.loginHint}>
                    Let this driver sign in on their own phone and see their
                    assigned trips.
                  </Text>
                </View>
              </View>
              <Switch
                testID="add-driver-login-toggle"
                value={loginEnabled}
                onValueChange={(v) => {
                  setLoginEnabled(v);
                  setErrors((p) => ({
                    ...p,
                    login: undefined,
                    pin: undefined,
                  }));
                }}
                trackColor={{ false: colors.border, true: colors.brand }}
                thumbColor="#FFFFFF"
              />
            </View>
            {loginEnabled ? (
              <>
                <Field
                  testID="add-driver-login-pin"
                  icon="lock-closed-outline"
                  label={
                    linkedUserId
                      ? "New 4-digit PIN (leave blank to keep current)"
                      : "4-digit PIN"
                  }
                  placeholder="Enter 4-digit PIN"
                  value={loginPin}
                  onChangeText={(t) => {
                    setLoginPin(t.replace(/\D/g, "").slice(0, 4));
                    if (errors.pin)
                      setErrors((p) => ({ ...p, pin: undefined }));
                  }}
                  keyboardType="number-pad"
                  maxLength={4}
                  secureTextEntry
                  mono
                  error={errors.pin}
                />
                {errors.login ? (
                  <Text style={styles.inlineErrText}>{errors.login}</Text>
                ) : null}
                <Text style={styles.loginPhoneHint}>
                  Sign-in phone:{" "}
                  <Text style={styles.loginPhoneHintStrong}>
                    {phone || "add phone above"}
                  </Text>
                </Text>
              </>
            ) : null}
          </View>

          <Button
            testID="add-driver-save"
            label={editing ? "Save Changes" : "+ Add Driver"}
            onPress={onSave}
            variant="secondary"
            fullWidth
          />

          {!editing && (
            <>
              <Text style={styles.section}>SAVED DRIVERS ({items.length})</Text>
              {items.length === 0 ? (
                <Text style={styles.emptyText}>No drivers yet</Text>
              ) : (
                items.map((d) => {
                  const type: DType = (d.driverType as DType) || "salaried";
                  return (
                    <Pressable
                      key={d.id}
                      style={styles.row}
                      testID={`driver-row-${d.id}`}
                      onPress={() => router.push(`/driver/${d.id}` as any)}
                    >
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>
                          {d.name.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.nameRow}>
                          <Text style={styles.rowName}>{d.name}</Text>
                          <View
                            style={[
                              styles.typeBadge,
                              type === "rent"
                                ? { backgroundColor: "#FEF3C7" }
                                : { backgroundColor: colors.brandSecondary },
                            ]}
                          >
                            <Text
                              style={[
                                styles.typeBadgeText,
                                {
                                  color:
                                    type === "rent"
                                      ? "#B45309"
                                      : colors.onBrandSecondary,
                                },
                              ]}
                            >
                              {type === "rent" ? "RENT" : "SALARIED"}
                            </Text>
                          </View>
                          {d.loginEnabled && d.userId ? (
                            <View
                              style={[
                                styles.typeBadge,
                                { backgroundColor: "#DCFCE7" },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.typeBadgeText,
                                  { color: "#166534" },
                                ]}
                              >
                                LOGIN
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={styles.metaRow}>
                          {d.phone ? (
                            <Text style={styles.rowPhone}>{d.phone}</Text>
                          ) : null}
                          {type === "salaried" &&
                          typeof d.monthlySalary === "number" &&
                          d.monthlySalary > 0 ? (
                            <Text style={styles.rowSalary}>
                              ₹{d.monthlySalary.toLocaleString("en-IN")}/mo
                            </Text>
                          ) : null}
                          {type === "rent" &&
                          typeof d.dailyRent === "number" &&
                          d.dailyRent > 0 ? (
                            <Text style={styles.rowSalary}>
                              ₹{d.dailyRent.toLocaleString("en-IN")}/day
                            </Text>
                          ) : null}
                          {!(d.loginEnabled && d.userId) ? (
                            <Pressable
                              testID={`driver-enable-login-${d.id}`}
                              onPress={() => openEnableLogin(d)}
                              hitSlop={6}
                              style={({ pressed }) => [
                                styles.enableLoginBtn,
                                pressed && { opacity: 0.8 },
                              ]}
                            >
                              <Ionicons
                                name="key-outline"
                                size={11}
                                color={colors.brandPrimary}
                              />
                              <Text style={styles.enableLoginText}>
                                Enable Login
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                      <Pressable
                        testID={`driver-delete-${d.id}`}
                        onPress={() => onDelete(d.id)}
                        style={styles.delBtn}
                        hitSlop={6}
                      >
                        <Text style={styles.delBtnText}>Remove</Text>
                      </Pressable>
                    </Pressable>
                  );
                })
              )}
            </>
          )}
        </KeyboardAwareScrollView>
        <View
          style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}
        >
          <Button
            testID="add-driver-done"
            label="Done"
            onPress={() => router.back()}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      {/* Monthly Salary info popup — opened from the ⓘ icon. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={salaryInfoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSalaryInfoOpen(false)}
      >
        <Pressable
          style={styles.infoBackdrop}
          onPress={() => setSalaryInfoOpen(false)}
        >
          <Pressable style={styles.infoCard} onPress={() => {}}>
            {/* Same "Monthly Salary" card design as the Salary Details
                sheet on the driver page — rendered LIVE from the values
                in this form (salary amount + duty type), so the admin
                sees exactly what the per-day rate will be before
                saving. (Oct 2026 client request.) */}
            <View style={styles.salaryPreviewCard}>
              <Text style={styles.salaryPreviewTitle}>
                Monthly Salary
                {dutyType === "24h"
                  ? "    🕛 24h"
                  : dutyType === "night"
                    ? "    🌙 Night"
                    : "    ☀️ Day"}
              </Text>
              <Text style={styles.salaryPreviewSub}>
                {Number(salary) > 0
                  ? `₹${Number(salary).toLocaleString("en-IN")}/mo  ₹${(() => {
                      const now = new Date();
                      const dim = new Date(
                        now.getFullYear(),
                        now.getMonth() + 1,
                        0,
                      ).getDate();
                      const perDay = Math.round(
                        dutyType === "24h"
                          ? Number(salary) / 15
                          : Number(salary) / dim,
                      );
                      return perDay.toLocaleString("en-IN");
                    })()} per Present day${
                      dutyType === "24h"
                        ? " (24h: ÷ 15)"
                        : ` (÷ ${new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()})`
                    }`
                  : "Enter the monthly salary above to see the per-day rate"}
              </Text>
            </View>
            <Text style={styles.infoText}>
              Earned only on days marked{" "}
              <Text style={styles.infoStrong}>Present</Text> in Attendance.
              Absent or Holiday days are not paid.
            </Text>
            <Pressable
              testID="add-driver-salary-info-close"
              onPress={() => setSalaryInfoOpen(false)}
              style={({ pressed }) => [
                styles.infoCloseBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.infoCloseText}>Got it</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Enable Login sheet — convert an existing normal driver into a
          login-enabled one without re-adding them. Phone comes from the
          driver row (editable when missing); PIN can be generated. */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={enableLoginFor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEnableLoginFor(null)}
      >
        <Pressable
          style={styles.infoBackdrop}
          onPress={() => setEnableLoginFor(null)}
        >
          <Pressable style={styles.infoCard} onPress={() => {}}>
            <View style={styles.elHeader}>
              <Ionicons
                name="key"
                size={16}
                color={colors.brandPrimary}
              />
              <Text style={styles.elTitle}>
                Enable Login{enableLoginFor ? ` — ${enableLoginFor.name}` : ""}
              </Text>
            </View>
            <Text style={styles.infoText}>
              The driver signs in with this phone + PIN and sees their
              assigned trips.
            </Text>
            <Field
              testID="enable-login-phone"
              icon="call-outline"
              label="Sign-in Phone"
              placeholder="10-digit mobile number"
              value={elPhone}
              onChangeText={(t) => {
                setElPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                setElError(null);
              }}
              keyboardType="number-pad"
              maxLength={10}
              mono
              locked={!!enableLoginFor?.phone}
              error={undefined}
            />
            <Field
              testID="enable-login-pin"
              icon="lock-closed-outline"
              label="4-Digit PIN"
              placeholder="e.g. 4521"
              value={elPin}
              onChangeText={(t) => {
                setElPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setElError(null);
              }}
              keyboardType="number-pad"
              maxLength={4}
              mono
              right={
                <Pressable
                  testID="enable-login-generate"
                  onPress={() => {
                    setElPin(String(Math.floor(1000 + Math.random() * 9000)));
                    setElError(null);
                  }}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.elGenBtn,
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Ionicons
                    name="refresh"
                    size={13}
                    color={colors.brandPrimary}
                  />
                  <Text style={styles.elGenText}>Generate</Text>
                </Pressable>
              }
            />
            {elError ? (
              <Text style={styles.elError}>{elError}</Text>
            ) : null}
            <Pressable
              testID="enable-login-confirm"
              onPress={onEnableLoginConfirm}
              disabled={elBusy}
              style={({ pressed }) => [
                styles.infoCloseBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.infoCloseText}>
                {"Enable Login"}
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* PIN reveal — shown ONCE after enabling so the admin can copy the
          PIN and share it with the driver (same pattern as My Profile →
          Regenerate). */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={pinReveal !== null}
        animationType="fade"
        onRequestClose={() => setPinReveal(null)}
      >
        <Pressable
          style={styles.infoBackdrop}
          onPress={() => setPinReveal(null)}
        >
          <Pressable style={styles.infoCard} onPress={() => {}}>
            <View style={styles.elHeader}>
              <Ionicons name="key" size={16} color={colors.brandPrimary} />
              <Text style={styles.elTitle}>Login enabled</Text>
            </View>
            <Text style={styles.infoText}>
              {pinReveal?.name} can now sign in with phone{" "}
              {pinReveal?.phone} and this PIN:
            </Text>
            <Text style={styles.elPinBig}>{pinReveal?.pin || ""}</Text>
            <View style={styles.elBtnRow}>
              <Pressable
                testID="enable-login-copy-pin"
                onPress={async () => {
                  if (pinReveal) {
                    await Clipboard.setStringAsync(pinReveal.pin);
                    toast.success("PIN copied");
                  }
                }}
                style={({ pressed }) => [
                  styles.elGhostBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="copy-outline"
                  size={14}
                  color={colors.brandPrimary}
                />
                <Text style={styles.elGhostText}>Copy</Text>
              </Pressable>
              <Pressable
                testID="enable-login-done"
                onPress={() => setPinReveal(null)}
                style={({ pressed }) => [
                  styles.infoCloseBtn,
                  { flex: 1, marginTop: 0 },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.infoCloseText}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  contactBtn: {
    // Icon-only circular button that sits inside the phone Field's
    // right slot.
    alignItems: "center",
    justifyContent: "center",
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.brandPrimary,
    marginLeft: spacing.xs,
  },
  contactBtnText: {
    display: "none",
  },
  section: {
    color: colors.muted,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  emptyText: {
    color: colors.muted,
    textAlign: "center",
    padding: spacing.lg,
  },
  fieldLabel: {
    // Design review (Oct 2026): match the shared Field label — 13px
    // sentence-case medium instead of 11px uppercase extra-bold.
    color: colors.onSurfaceSecondary,
    fontWeight: "500",
    fontSize: 13,
    letterSpacing: 0.2,
    marginBottom: 8,
    marginTop: spacing.sm,
  },
  typeRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  typeChip: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
  },
  typeChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  typeChipText: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
  },
  typeChipTextActive: { color: colors.onBrand },
  // Duty chips — three across, icon + label perfectly centered
  dutyChip: {
    paddingVertical: 10,
    paddingHorizontal: 6,
    justifyContent: "center",
  },
  dutyChipInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    flexWrap: "nowrap",
  },
  dutyIcon: {
    fontSize: 13,
    lineHeight: 16,
  },
  dutyChipText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
    includeFontPadding: false,
  },
  // Monthly Salary label row (label + ⓘ icon) — same 6px gap every
  // other field label uses, so the whole form has one vertical rhythm.
  salaryLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  // Monthly Salary info popup
  infoBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.md,
  },
  infoCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    width: "100%",
    maxWidth: 420,
    gap: spacing.sm,
  },
  // Monthly Salary preview card — mirrors the "Monthly Salary  🌙 Night /
  // ₹23,000/mo  ₹742 per Present day (÷ 31)" card on the driver page
  // Salary Details sheet (Oct 2026 client request).
  salaryPreviewCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  salaryPreviewTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.1,
  },
  salaryPreviewSub: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: "700",
    color: colors.muted,
  },
  infoText: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.muted,
    lineHeight: 19,
  },
  infoStrong: {
    fontWeight: "800",
    color: colors.onSurface,
  },
  infoCloseBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.brand,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  infoCloseText: {
    color: colors.onBrand,
    fontSize: 14,
    fontWeight: "800",
  },
  // "Enable Login" quick pill on driver rows + its sheet styles.
  enableLoginBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  enableLoginText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  elHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: spacing.sm,
  },
  elTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
  },
  elError: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
    marginTop: -spacing.sm,
    marginBottom: spacing.sm,
  },
  elGenBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.brandTertiary,
  },
  elGenText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  elPinBig: {
    fontFamily: monoFont,
    fontSize: 32,
    fontWeight: "700",
    letterSpacing: 8,
    textAlign: "center",
    color: colors.onSurface,
    marginVertical: spacing.md,
  },
  elBtnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  elGhostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  elGhostText: {
    color: colors.brandPrimary,
    fontSize: 14,
    fontWeight: "800",
  },
  typeChipHint: {
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
    fontWeight: "700",
  },
  hintText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "700",
    marginTop: -8,
    marginBottom: spacing.md,
    marginLeft: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typeBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.onBrandSecondary, fontWeight: "800" },
  rowName: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 2,
    flexWrap: "wrap",
  },
  rowPhone: { fontSize: 12, color: colors.muted },
  rowSalary: {
    fontSize: 12,
    fontFamily: monoFont,
    color: colors.brandPrimary,
    fontWeight: "800",
  },
  delBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.errorBg,
  },
  delBtnText: { color: colors.error, fontWeight: "700", fontSize: 12 },
  loginCard: {
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  loginHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  loginTitleWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  loginIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  loginTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  loginHint: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
    lineHeight: 14,
  },
  loginPhoneHint: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
    marginTop: -6,
    marginLeft: 4,
  },
  loginPhoneHintStrong: {
    color: colors.brand,
    fontWeight: "900",
    fontFamily: monoFont,
  },
  inlineErrText: {
    color: colors.error,
    fontSize: 11,
    fontWeight: "700",
    marginTop: -6,
    marginBottom: spacing.sm,
    marginLeft: 4,
  },
});
