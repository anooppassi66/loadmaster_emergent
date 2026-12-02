import { footerBar, footerPadBottom } from "../src/footerBar";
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
import { useSafeAreaInsets } from "../src/safeArea";
import {
  addDriver,
  addUser,
  getDriver,
  getCurrentUser,
  listDrivers,
  updateDriver,
  updateUser,
} from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Driver } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing, fieldLabelStyle } from "../src/theme";
import { Button, Field } from "../src/ui";
import { generatePin, showDriverLoginReady } from "../src/driverLogin";
import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import {
  openAppSettings,
  PermissionSettingsError,
  pickPhoneContact,
} from "../src/pickPhoneContact";
import Ionicons from "@react-native-vector-icons/ionicons";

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
  const [showLoginPin, setShowLoginPin] = useState(false);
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
    try {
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
    } catch (err: any) {
      savingRef.current = false;
      toast.error(err?.message || "Could not save driver. Please try again.");
      return;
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

    // Share the sign-in details whenever a PIN was set / changed.
    const sharePin = effectiveLoginEnabled && /^\d{4}$/.test(loginPin);
    if (editing && params.editId) {
      toast.success("Driver updated");
      router.back();
      if (sharePin) showDriverLoginReady(name.trim(), phone, loginPin);
      return;
    }
    toast.success(
      effectiveLoginEnabled
        ? "Driver added — login enabled"
        : "Driver added successfully",
    );
    driverDraft.clear();
    if (pickerReturn) setLastAdded("driver", savedDriverId);
    router.back();
    if (sharePin) showDriverLoginReady(name.trim(), phone, loginPin);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Driver" : "Add Driver"}
        subtitle={editing ? "Update driver details" : undefined}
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
          <View style={styles.card}>
          <Text style={styles.cardTitle}>Basic details</Text>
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
            label="Phone"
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
                <Ionicons name="person-add-outline" size={18} color={colors.brand} />
              </Pressable>
            }
          />
          <Field
            testID="add-driver-upi"
            icon="wallet-outline"
            label="UPI ID"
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

          </View>

          <View style={styles.card}>
          <Text style={styles.cardTitle}>Pay & Duty</Text>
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
                  driverType === "salaried" && styles.typeChipHintActive,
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
                  driverType === "rent" && styles.typeChipHintActive,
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
                ["24h", "24 Hours", "time-outline"],
                ["day", "Day", "sunny-outline"],
                ["night", "Night", "moon-outline"],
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
                  <Ionicons
                    name={icon as any}
                    size={15}
                    color={dutyType === key ? colors.brand : colors.onSurfaceSecondary}
                  />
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
                placeholder="Monthly Salary"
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

          </View>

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
                  <Text style={styles.loginTitle}>App Login</Text>
                  <Text style={styles.loginHint}>
                    Driver signs in on own phone to see assigned trips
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
                {...({ activeThumbColor: "#FFFFFF" } as any)}
              />
            </View>
            {loginEnabled ? (
              <>
                <View style={{ height: spacing.md }} />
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
                  secureTextEntry={!showLoginPin}
                  mono
                  error={errors.pin}
                  right={
                    <Pressable
                      testID="add-driver-pin-eye"
                      onPress={() => setShowLoginPin((v) => !v)}
                      hitSlop={10}
                      accessibilityLabel={showLoginPin ? "Hide PIN" : "Show PIN"}
                      style={styles.pinEye}
                    >
                      <Ionicons name={showLoginPin ? "eye-off-outline" : "eye-outline"} size={20} color={colors.muted} />
                    </Pressable>
                  }
                />
                <Pressable
                  testID="add-driver-pin-generate"
                  onPress={() => {
                    setLoginPin(generatePin());
                    setShowLoginPin(true);
                    if (errors.pin) setErrors((p) => ({ ...p, pin: undefined }));
                  }}
                  style={({ pressed }) => [styles.pinGenBtn, pressed && { opacity: 0.8 }]}
                >
                  <Ionicons name="refresh-outline" size={15} color={colors.brand} />
                  <Text style={styles.pinGenText}>Generate PIN</Text>
                </Pressable>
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


        </KeyboardAwareScrollView>
        <View
          style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}
        >
          <Button singleLine
            testID="add-driver-save"
            label={editing ? "Save Changes" : "Save Driver"}
            onPress={onSave}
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
                  ? "  ·  24h"
                  : dutyType === "night"
                    ? "  ·  Night"
                    : "  ·  Day"}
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

    </View>
  );
}

const styles = StyleSheet.create({
  pinEye: { paddingHorizontal: 10, minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  pinGenBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    marginTop: 4,
    borderRadius: 999,
    backgroundColor: colors.brandTertiary,
  },
  pinGenText: { color: colors.brand, fontWeight: "700", fontSize: 13 },
  footer: { ...footerBar, },
  contactBtn: {
    // Icon-only circular button that sits inside the phone Field's
    // right slot.
    alignItems: "center",
    justifyContent: "center",
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginLeft: spacing.xs,
  },
  fieldLabel: { ...fieldLabelStyle, marginTop: spacing.sm },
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
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brand,
  },
  typeChipHintActive: { color: colors.brand },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.md },
  typeChipText: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
  },
  typeChipTextActive: { color: colors.brand },
  // Duty chips — three across, icon + label perfectly centered
  dutyChip: {
    minHeight: 48,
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
  dutyChipText: {
    fontSize: 13,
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
  typeChipHint: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
    fontWeight: "700",
  },
  hintText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    marginTop: -8,
    marginBottom: spacing.md,
    marginLeft: 4,
  },
  loginCard: {
    marginBottom: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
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
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  loginTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  loginHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
    lineHeight: 14,
  },
  loginPhoneHint: {
    fontSize: 12,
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
    fontSize: 12,
    fontWeight: "700",
    marginTop: -6,
    marginBottom: spacing.sm,
    marginLeft: 4,
  },
});
