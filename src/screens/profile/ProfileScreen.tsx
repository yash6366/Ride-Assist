import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  InfoBanner,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { AppIcon, IconName } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { FREE_BETA_MODE, VEHICLE_TYPE_OPTIONS } from '../../constants/config';
import { DriverVehicle, VehicleStatus, VehicleType } from '../../types';
import { formatInr, formatShortDate } from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const VEHICLE_STATUS_OPTIONS: Array<{ value: VehicleStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'maintenance', label: 'Maintenance' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'RD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const user = useAppStore((s) => s.user);
  const subscription = useAppStore((s) => s.subscription);
  const subscriptionHistory = useAppStore((s) => s.subscriptionHistory);
  const vehicles = useAppStore((s) => s.vehicles);
  const loadVehicles = useAppStore((s) => s.loadVehicles);
  const loadSubscriptionHistory = useAppStore((s) => s.loadSubscriptionHistory);
  const addVehicle = useAppStore((s) => s.addVehicle);
  const updateVehicle = useAppStore((s) => s.updateVehicle);
  const deleteVehicle = useAppStore((s) => s.deleteVehicle);
  const logout = useAppStore((s) => s.logout);
  const deleteAccount = useAppStore((s) => s.deleteAccount);

  // Vehicle form state (never pre-seeded with fake sample vehicles!)
  const [formOpen, setFormOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<DriverVehicle | null>(null);
  const [regInput, setRegInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [typeInput, setTypeInput] = useState<VehicleType>('auto');
  const [statusInput, setStatusInput] = useState<VehicleStatus>('active');
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [vehicleError, setVehicleError] = useState<string | null>(null);
  const [pendingDeleteVehicle, setPendingDeleteVehicle] = useState<DriverVehicle | null>(null);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [deleteAccountDialogOpen, setDeleteAccountDialogOpen] = useState(false);
  const [accountActionBusy, setAccountActionBusy] = useState(false);
  const [accountActionError, setAccountActionError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.allSettled([loadVehicles(), loadSubscriptionHistory()]);
  }, [loadSubscriptionHistory, loadVehicles]);

  const openAddVehicle = () => {
    setEditingVehicle(null);
    setRegInput('');
    setModelInput('');
    setTypeInput('auto');
    setStatusInput('active');
    setVehicleError(null);
    setFormOpen(true);
  };

  const openEditVehicle = (v: DriverVehicle) => {
    setEditingVehicle(v);
    setRegInput(v.registrationNumber);
    setModelInput(v.vehicleModel);
    setTypeInput(v.vehicleType);
    setStatusInput(v.status);
    setVehicleError(null);
    setFormOpen(true);
  };

  const handleSaveVehicle = async () => {
    const reg = regInput.trim().toUpperCase();
    const model = modelInput.trim();
    if (reg.length < 4 || !/^[A-Z0-9\s\-]+$/.test(reg)) {
      setVehicleError('Enter a valid vehicle registration number (letters & numbers, min 4 chars).');
      return;
    }
    if (model.length < 2) {
      setVehicleError('Enter the vehicle model name (min 2 characters).');
      return;
    }

    setSavingVehicle(true);
    setVehicleError(null);
    try {
      if (editingVehicle) {
        await updateVehicle(editingVehicle.id, {
          registrationNumber: reg,
          vehicleType: typeInput,
          vehicleModel: model,
          status: statusInput,
        });
      } else {
        await addVehicle({
          registrationNumber: reg,
          vehicleType: typeInput,
          vehicleModel: model,
          status: statusInput,
        });
      }
      setFormOpen(false);
      setEditingVehicle(null);
    } catch (err) {
      setVehicleError(err instanceof Error ? err.message : 'Unable to save vehicle.');
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleConfirmDeleteVehicle = async () => {
    if (!pendingDeleteVehicle) return;
    const target = pendingDeleteVehicle;
    setPendingDeleteVehicle(null);
    try {
      await deleteVehicle(target.id);
    } catch (err) {
      setVehicleError(err instanceof Error ? err.message : 'Unable to delete vehicle.');
    }
  };

  const handleConfirmLogout = async () => {
    setLogoutDialogOpen(false);
    setAccountActionBusy(true);
    setAccountActionError(null);
    try {
      await logout();
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    } catch (err) {
      setAccountActionError(err instanceof Error ? err.message : 'Unable to sign out right now.');
    } finally {
      setAccountActionBusy(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setDeleteAccountDialogOpen(false);
    setAccountActionBusy(true);
    setAccountActionError(null);
    try {
      await deleteAccount();
      navigation.reset({ index: 0, routes: [{ name: 'Welcome' }] });
    } catch (err) {
      setAccountActionError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setAccountActionBusy(false);
    }
  };

  const driverName = user?.profile?.fullName ?? 'RideAssist Driver';
  const initials = getInitials(driverName);

  const quickLinks: Array<{ icon: IconName; label: string; sub?: string; onPress: () => void }> = [
    {
      icon: 'credit-card',
      label: 'Payment History',
      sub: 'Subscription receipts & refund status',
      onPress: () => navigation.navigate('PaymentHistory'),
    },
    {
      icon: 'settings',
      label: 'App Settings',
      sub: 'Theme, sound/vibration & backend URL',
      onPress: () => navigation.navigate('Settings'),
    },
    {
      icon: 'help',
      label: 'Help & Support',
      sub: 'Raise support tickets & view replies',
      onPress: () => navigation.navigate('HelpSupport'),
    },
    {
      icon: 'shield',
      label: 'Privacy Policy',
      onPress: () => navigation.navigate('PrivacyPolicy'),
    },
    {
      icon: 'file-text',
      label: 'Terms & Conditions',
      onPress: () => navigation.navigate('TermsConditions'),
    },
  ];

  return (
    <ScreenContainer edges={['top']}>
      <ScreenHeader title="Driver Profile" subtitle="Account, vehicles & subscription history" />

      {/* A. Driver Information */}
      <Card darkNavy style={{ gap: spacing.md }}>
        <View style={styles.profileTop}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[typography.h2, { color: '#FFFFFF' }]}>{driverName}</Text>
            <Text style={[typography.body, { color: '#93C5FD', marginTop: 2 }]}>
              {user?.phoneNumber || 'Contact number not linked'}
            </Text>
            {user?.profile?.city ? (
              <Text style={[typography.micro, { color: '#CBD5E1', marginTop: 2 }]}>
                {user.profile.city}
                {user.createdAt ? ` • Joined ${formatShortDate(user.createdAt)}` : ''}
              </Text>
            ) : null}
          </View>
          <Badge
            label={FREE_BETA_MODE ? 'BETA FREE' : subscription?.hasAccess ? 'ACTIVE' : 'INACTIVE'}
            tone={FREE_BETA_MODE || subscription?.hasAccess ? 'success' : 'warning'}
          />
        </View>

        <PrimaryButton
          label="Edit Driver Details"
          variant="outline"
          icon="edit"
          onPress={() => navigation.navigate('DriverProfileSetup', { isEditing: true })}
          style={{ borderColor: 'rgba(255,255,255,0.35)', paddingVertical: 10 }}
        />
      </Card>

      {/* B. My Vehicles */}
      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={styles.titleIconRow}>
            <AppIcon name="car" size={20} color={palette.primary} />
            <View>
              <Text style={[typography.h3, { color: palette.textPrimary }]}>My Vehicles</Text>
              <Text style={[typography.micro, { color: palette.textMuted }]}>
                {vehicles.length} registered vehicle{vehicles.length === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={openAddVehicle}
            style={[styles.addBtn, { backgroundColor: palette.primary }]}
          >
            <AppIcon name="plus" size={14} color="#FFFFFF" />
            <Text style={[typography.micro, { color: '#FFFFFF' }]}>Add Vehicle</Text>
          </TouchableOpacity>
        </View>

        {formOpen ? (
          <View style={[styles.formCard, { backgroundColor: palette.background, borderColor: palette.border }]}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              {editingVehicle ? 'Edit Vehicle' : 'Add New Vehicle'}
            </Text>

            <View style={{ gap: 4 }}>
              <Text style={[typography.micro, { color: palette.textSecondary }]}>
                Registration Number
              </Text>
              <TextInput
                value={regInput}
                onChangeText={(t) => {
                  setRegInput(t.toUpperCase());
                  setVehicleError(null);
                }}
                autoCapitalize="characters"
                placeholder="e.g., KA01AB1234"
                placeholderTextColor={palette.textMuted}
                style={[styles.textInput, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.textPrimary }]}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={[typography.micro, { color: palette.textSecondary }]}>Vehicle Model</Text>
              <TextInput
                value={modelInput}
                onChangeText={(t) => {
                  setModelInput(t);
                  setVehicleError(null);
                }}
                placeholder="e.g., Bajaj RE Compact / Maruti Dzire"
                placeholderTextColor={palette.textMuted}
                style={[styles.textInput, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.textPrimary }]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={[typography.micro, { color: palette.textSecondary }]}>Vehicle Type</Text>
              <View style={styles.chipWrap}>
                {VEHICLE_TYPE_OPTIONS.map((opt) => {
                  const selected = typeInput === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      onPress={() => setTypeInput(opt.value)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? palette.primary : palette.surface,
                          borderColor: selected ? palette.primary : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          typography.micro,
                          { color: selected ? '#FFFFFF' : palette.textPrimary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={[typography.micro, { color: palette.textSecondary }]}>Status</Text>
              <View style={styles.chipWrap}>
                {VEHICLE_STATUS_OPTIONS.map((opt) => {
                  const selected = statusInput === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      onPress={() => setStatusInput(opt.value)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? palette.primary : palette.surface,
                          borderColor: selected ? palette.primary : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          typography.micro,
                          { color: selected ? '#FFFFFF' : palette.textPrimary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {vehicleError ? (
              <Text style={[typography.caption, { color: palette.danger }]}>{vehicleError}</Text>
            ) : null}

            <View style={styles.formActions}>
              <TouchableOpacity
                onPress={() => {
                  setFormOpen(false);
                  setEditingVehicle(null);
                  setVehicleError(null);
                }}
                style={[styles.cancelFormBtn, { borderColor: palette.border }]}
              >
                <Text style={[typography.bodyMedium, { color: palette.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label={editingVehicle ? 'Update Vehicle' : 'Save Vehicle'}
                  loading={savingVehicle}
                  onPress={handleSaveVehicle}
                  style={{ paddingVertical: 11 }}
                />
              </View>
            </View>
          </View>
        ) : null}

        {vehicles.length === 0 ? (
          <EmptyState
            icon="car"
            title="No Vehicles Added Yet"
            description="Add your auto, bike, or cab registration numbers to keep your driver profile complete."
          />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {vehicles.map((v) => (
              <View
                key={v.id}
                style={[styles.vehicleCard, { backgroundColor: palette.background, borderColor: palette.border }]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.h3, { color: palette.textPrimary }]}>
                      {v.registrationNumber}
                    </Text>
                    <Text style={[typography.caption, { color: palette.textSecondary }]}>
                      {v.vehicleModel} • {v.vehicleType.replace('_', ' ').toUpperCase()}
                    </Text>
                  </View>
                  <Badge
                    label={v.status.toUpperCase()}
                    tone={v.status === 'active' ? 'success' : v.status === 'maintenance' ? 'warning' : 'neutral'}
                  />
                </View>

                <View style={styles.vehicleActions}>
                  <TouchableOpacity
                    onPress={() => openEditVehicle(v)}
                    style={[styles.smallBtn, { borderColor: palette.border }]}
                  >
                    <AppIcon name="edit" size={14} color={palette.primary} />
                    <Text style={[typography.micro, { color: palette.primary }]}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setPendingDeleteVehicle(v)}
                    style={[styles.smallBtn, { borderColor: palette.danger }]}
                  >
                    <AppIcon name="trash" size={14} color={palette.danger} />
                    <Text style={[typography.micro, { color: palette.danger }]}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>

      {/* C. My Subscription History */}
      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={styles.titleIconRow}>
            <AppIcon name="crown" size={20} color="#D97706" />
            <View>
              <Text style={[typography.h3, { color: palette.textPrimary }]}>
                My Subscription History
              </Text>
              <Text style={[typography.micro, { color: palette.textMuted }]}>
                Latest verified backend records first
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('SubscriptionPlans')}>
            <Text style={[typography.micro, { color: palette.primary }]}>Plans →</Text>
          </TouchableOpacity>
        </View>

        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <PrimaryButton
            label="Activate Subscription"
            variant="outline"
            onPress={() => navigation.navigate('SubscriptionPlans')}
            style={{ flex: 1, paddingVertical: 9 }}
          />
          <PrimaryButton
            label="Redeem Coupon"
            variant="primary"
            onPress={() => navigation.navigate('RedeemCoupon')}
            style={{ flex: 1, paddingVertical: 9 }}
          />
        </View>

        {subscriptionHistory.length === 0 ? (
          <InfoBanner
            title="No Verified Subscription History Yet"
            description="Completed trials and coupon-activated Monthly or Yearly subscriptions verified by the RideAssist backend will appear here automatically."
            tone="info"
          />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {subscriptionHistory.map((item) => (
              <View
                key={item.id}
                style={[styles.subHistoryCard, { backgroundColor: palette.background, borderColor: palette.border }]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
                      {item.planName}
                    </Text>
                    <Text style={[typography.micro, { color: palette.textMuted }]}>
                      {item.billingCycle.toUpperCase()} • Paid {formatInr(item.amountPaidInr)}
                    </Text>
                  </View>
                  <Badge
                    label={item.subscriptionStatus.toUpperCase()}
                    tone={
                      item.subscriptionStatus === 'active'
                        ? 'success'
                        : item.subscriptionStatus === 'trial'
                          ? 'warning'
                          : 'neutral'
                    }
                  />
                </View>

                <View style={styles.subMetaRow}>
                  <Text style={[typography.micro, { color: palette.textSecondary }]}>
                    Start: {formatShortDate(item.startsAt)}
                  </Text>
                  <Text style={[typography.micro, { color: palette.textSecondary }]}>
                    Expiry: {formatShortDate(item.expiresAt)}
                  </Text>
                </View>

                <View style={styles.subMetaRow}>
                  <Text style={[typography.micro, { color: palette.textMuted }]}>
                    Payment: {item.paymentStatus.replace(/_/g, ' ').toUpperCase()}
                  </Text>
                  {item.paymentId ? (
                    <Text style={[typography.micro, { color: palette.textMuted }]}>
                      ID: {item.paymentId}
                    </Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>

      {/* Quick Settings & Legal Links */}
      <Card style={{ paddingVertical: spacing.xs, paddingHorizontal: spacing.md }}>
        {quickLinks.map((item, idx) => (
          <TouchableOpacity
            key={item.label}
            onPress={item.onPress}
            style={[
              styles.menuRow,
              idx > 0 ? { borderTopWidth: 1, borderTopColor: palette.divider } : undefined,
            ]}
          >
            <View style={[styles.iconBox, { backgroundColor: palette.primaryLight }]}>
              <AppIcon name={item.icon} size={18} color={palette.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>{item.label}</Text>
              {item.sub ? (
                <Text style={[typography.micro, { color: palette.textMuted }]}>{item.sub}</Text>
              ) : null}
            </View>
            <AppIcon name="chevron-right" size={18} color={palette.textMuted} />
          </TouchableOpacity>
        ))}
      </Card>

      {/* Account Session Controls: Sign Out & Delete Account */}
      <Card style={{ gap: spacing.sm }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Account & Security</Text>
        <Text style={[typography.caption, { color: palette.textMuted }]}>
          Sign out revokes this device session and clears cached driver data. Account deletion
          permanently disables your account while retaining legally required billing records.
        </Text>
        {accountActionError ? (
          <Text style={[typography.caption, { color: palette.danger }]}>{accountActionError}</Text>
        ) : null}
        <PrimaryButton
          label="Sign Out"
          variant="outline"
          icon="logout"
          loading={accountActionBusy}
          onPress={() => setLogoutDialogOpen(true)}
        />
        <PrimaryButton
          label="Delete Driver Account"
          variant="danger"
          icon="trash"
          loading={accountActionBusy}
          onPress={() => setDeleteAccountDialogOpen(true)}
        />
      </Card>

      <ConfirmDialog
        visible={Boolean(pendingDeleteVehicle)}
        title="Delete Vehicle?"
        message={`Remove ${pendingDeleteVehicle?.registrationNumber ?? ''} (${pendingDeleteVehicle?.vehicleModel ?? ''}) from your driver profile?`}
        confirmLabel="Delete Vehicle"
        danger
        onConfirm={() => void handleConfirmDeleteVehicle()}
        onCancel={() => setPendingDeleteVehicle(null)}
      />

      <ConfirmDialog
        visible={logoutDialogOpen}
        title="Sign Out of RideAssist?"
        message="This stops active ride monitoring on this phone, revokes your session, and clears cached driver data."
        confirmLabel="Sign Out"
        onConfirm={() => void handleConfirmLogout()}
        onCancel={() => setLogoutDialogOpen(false)}
      />

      <ConfirmDialog
        visible={deleteAccountDialogOpen}
        title="Permanently Delete Account?"
        message="Your driver account will be deactivated immediately and all active sessions revoked. Existing trial redemption and payment records are retained for compliance."
        confirmLabel="Yes, Delete Account"
        danger
        onConfirm={() => void handleConfirmDeleteAccount()}
        onCancel={() => setDeleteAccountDialogOpen(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  profileTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 19, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  titleIconRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  formCard: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  formActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  cancelFormBtn: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  vehicleCard: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  vehicleActions: { flexDirection: 'row', gap: spacing.sm },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  subHistoryCard: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 6,
  },
  subMetaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 13 },
  iconBox: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
