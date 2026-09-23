import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addDriver,
  deleteDriver,
  getDriver,
  listDrivers,
  updateDriver,
} from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import type { Driver } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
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
  const pickerReturn = params.pickerReturn === "1";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [driverType, setDriverType] = useState<DType>("salaried");
  const [dutyType, setDutyType] = useState<DutyType>("day");
  // Pay multiplier for 24h / night duty — applied to the per-day rate.
  // Suggested default 1.5 for those shifts; plain "1" for day duty.
  const [dutyMultiplier, setDutyMultiplier] = useState("1");
  const [salary, setSalary] = useState("");
  const [rent, setRent] = useState("");
  const [items, setItems] = useState<Driver[]>([]);
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    salary?: string;
    rent?: string;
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
        const dt = (d.driverType as DType) || "salaried";
        setDriverType(dt);
        setDutyType((d.dutyType as DutyType) || "day");
        setDutyMultiplier(
          typeof d.dutyMultiplier === "number" && d.dutyMultiplier > 0
            ? String(d.dutyMultiplier)
            : "1",
        );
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
        Alert.alert(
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
    const e: { name?: string; phone?: string; salary?: string; rent?: string } =
      {};
    if (!name.trim()) e.name = "Driver name is required";
    if (phone && !/^\d{10}$/.test(phone))
      e.phone = "Phone must be exactly 10 digits";
    if (driverType === "salaried" && salary && isNaN(Number(salary)))
      e.salary = "Salary must be a number";
    if (driverType === "rent" && rent && isNaN(Number(rent)))
      e.rent = "Daily rent must be a number";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    const salaryNum =
      driverType === "salaried" && salary ? Number(salary) : undefined;
    const rentNum = driverType === "rent" && rent ? Number(rent) : undefined;
    // Duty multiplier only makes sense for 24h/night; store 1 for day.
    const multNum =
      dutyType === "day"
        ? 1
        : Math.max(1, Number(dutyMultiplier) || 1);
    if (editing && params.editId) {
      await updateDriver(params.editId, {
        name,
        phone,
        driverType,
        dutyType,
        dutyMultiplier: multNum,
        monthlySalary: salaryNum,
        dailyRent: rentNum,
      });
      toast.success("Driver updated");
      router.back();
      return;
    }
    const created = await addDriver({
      name,
      phone,
      driverType,
      dutyType,
      dutyMultiplier: multNum,
      monthlySalary: salaryNum,
      dailyRent: rentNum,
    });
    toast.success("Driver added successfully");
    if (pickerReturn) {
      setLastAdded("driver", created.id);
      router.back();
      return;
    }
    setName("");
    setPhone("");
    setDriverType("salaried");
    setSalary("");
    setRent("");
    load();
  };

  const onDelete = async (id: string) => {
    await deleteDriver(id);
    load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Driver" : "Drivers"}
        subtitle={editing ? "Update driver details" : "Manage your drivers"}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="add-driver-name"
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

          {/* Driver Type toggle */}
          <Text style={styles.fieldLabel}>DRIVER TYPE</Text>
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
          <Text style={styles.fieldLabel}>DUTY</Text>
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
                onPress={() => {
                  setDutyType(key);
                  // Night duty suggests ×1.5 on the per-day rate.
                  // 24 Hours duty needs no multiplier — salary ÷ 15 is
                  // applied automatically (double shifts).
                  if (key === "night" && dutyMultiplier === "1") {
                    setDutyMultiplier("1.5");
                  } else if (key === "day" || key === "24h") {
                    setDutyMultiplier("1");
                  }
                }}
                style={[
                  styles.typeChip,
                  styles.dutyChip,
                  dutyType === key && styles.typeChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.dutyChipText,
                    dutyType === key && styles.typeChipTextActive,
                  ]}
                >
                  {icon} {label}
                </Text>
              </Pressable>
            ))}
          </View>

          {dutyType === "night" ? (
            <>
              <Field
                testID="add-driver-duty-multiplier"
                label="Pay Multiplier (× per-day rate)"
                placeholder="e.g. 1.5"
                value={dutyMultiplier}
                onChangeText={(t) =>
                  setDutyMultiplier(t.replace(/[^\d.]/g, ""))
                }
                keyboardType="decimal-pad"
                mono
              />
              <Text style={styles.hintText}>
                {salary || rent
                  ? (() => {
                      const base =
                        driverType === "salaried"
                          ? Number(salary) / 30
                          : Number(rent);
                      const mult = Number(dutyMultiplier) || 1;
                      if (!base || !mult) return "";
                      return `₹${Math.round(base).toLocaleString("en-IN")}/day → ₹${Math.round(base * mult).toLocaleString("en-IN")}/day with ×${mult}`;
                    })()
                  : "Night duty usually pays 1.5× the day rate"}
              </Text>
            </>
          ) : dutyType === "24h" ? (
            <Text style={styles.hintText}>
              {salary && driverType === "salaried" && Number(salary) > 0
                ? `₹${Number(salary).toLocaleString("en-IN")} ÷ 15 → ₹${Math.round(Number(salary) / 15).toLocaleString("en-IN")} per Present day (24h duty)`
                : "24 Hours duty: salary ÷ 15 per Present day (no multiplier)"}
            </Text>
          ) : null}

          {driverType === "salaried" ? (
            <>
              <Field
                testID="add-driver-salary"
                label="Monthly Salary (₹, optional)"
                placeholder="e.g. 20000"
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
              <Text style={styles.hintText}>
                {salary && Number(salary) > 0
                  ? `≈ ₹${Math.round(Number(salary) / 30).toLocaleString("en-IN")} per Present day (₹${Number(salary).toLocaleString("en-IN")} ÷ 30)`
                  : "Divided by 30 → earned only on Present days"}
              </Text>
            </>
          ) : (
            <>
              <Field
                testID="add-driver-rent"
                label="Daily Rent (₹)"
                placeholder="e.g. 800"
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
                    <View
                      key={d.id}
                      style={styles.row}
                      testID={`driver-row-${d.id}`}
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
                        </View>
                        <View style={styles.metaRow}>
                          {d.phone ? (
                            <Text style={styles.rowPhone}>📞 {d.phone}</Text>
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
                        </View>
                      </View>
                      <Pressable
                        testID={`driver-delete-${d.id}`}
                        onPress={() => onDelete(d.id)}
                        style={styles.delBtn}
                      >
                        <Text style={styles.delBtnText}>Remove</Text>
                      </Pressable>
                    </View>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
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
    color: colors.muted,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginBottom: 6,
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
  // Duty chips — three across, single-line label
  dutyChip: {
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  dutyChipText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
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
});
