import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  InfoBanner,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { RideAssistNative } from '../../android/RideAssistNative';
import {
  FARE_COMPARISON_OPTIONS,
  NOTIFICATION_DELAY_OPTIONS,
  PRESET_MINIMUM_FARES,
} from '../../constants/config';
import { FareComparisonMethod, RIDE_CATEGORIES, RideCategory } from '../../types';
import {
  formatComparisonExample,
  formatComparisonSymbol,
  formatInr,
  isFareEligible,
} from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'FareFilter'>;

export const FareFilterScreen: React.FC<Props> = ({ navigation, route }) => {
  const { palette } = useTheme();
  const activationFlow = Boolean(route.params?.activationFlow);

  const preferences = useAppStore((s) => s.preferences);
  const androidPermissions = useAppStore((s) => s.androidPermissions);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const saveFareFilterConfig = useAppStore((s) => s.saveFareFilterConfig);
  const confirmAndActivateAssistant = useAppStore((s) => s.confirmAndActivateAssistant);

  const [amountInput, setAmountInput] = useState<string>(String(preferences.minimumFareInr));
  const [maxFareInput, setMaxFareInput] = useState<string>(
    preferences.maximumFareInr ? String(preferences.maximumFareInr) : ''
  );
  const [comparisonMethod, setComparisonMethod] = useState<FareComparisonMethod>(
    preferences.fareComparisonMethod
  );
  const [delaySeconds, setDelaySeconds] = useState<number>(preferences.notificationDelaySeconds);
  const [locationEnabled, setLocationEnabled] = useState<boolean>(preferences.locationFilterEnabled);
  const [fromLocation, setFromLocation] = useState<string>(preferences.fromLocation ?? '');
  const [toLocation, setToLocation] = useState<string>(preferences.toLocation ?? '');
  const [minFarePerKmInput, setMinFarePerKmInput] = useState<string>(
    preferences.minimumFarePerKmInr ? String(preferences.minimumFarePerKmInr) : ''
  );
  const [maxDistanceInput, setMaxDistanceInput] = useState<string>(
    preferences.maxDistanceKm ? String(preferences.maxDistanceKm) : ''
  );
  const [maxPickupInput, setMaxPickupInput] = useState<string>(
    preferences.maxPickupDistanceKm ? String(preferences.maxPickupDistanceKm) : ''
  );
  const [minTripInput, setMinTripInput] = useState<string>(
    preferences.minTripDistanceKm ? String(preferences.minTripDistanceKm) : ''
  );
  const [minHourlyInput, setMinHourlyInput] = useState<string>(
    preferences.minEarningsPerHourInr ? String(preferences.minEarningsPerHourInr) : ''
  );
  const [categories, setCategories] = useState<RideCategory[]>(preferences.preferredRideCategories ?? []);
  const [autoAcceptEnabled, setAutoAcceptEnabled] = useState<boolean>(preferences.autoAcceptEnabled === true);
  const [maxDurationInput, setMaxDurationInput] = useState<string>(
    preferences.maxDurationMin ? String(preferences.maxDurationMin) : ''
  );
  const [minScoreInput, setMinScoreInput] = useState<string>(
    String(preferences.minimumOpportunityScore ?? 0)
  );

  const [savingOnly, setSavingOnly] = useState(false);
  const [activating, setActivating] = useState(false);
  const [reconnectingListener, setReconnectingListener] = useState(false);
  const [locatingField, setLocatingField] = useState<'from' | 'to' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    void refreshPermissions();
  }, [refreshPermissions]);

  // Keep form fields synchronized when preferences load or change externally
  useEffect(() => {
    setAmountInput(String(preferences.minimumFareInr));
    setMaxFareInput(preferences.maximumFareInr ? String(preferences.maximumFareInr) : '');
    setComparisonMethod(preferences.fareComparisonMethod);
    setDelaySeconds(preferences.notificationDelaySeconds);
    setLocationEnabled(preferences.locationFilterEnabled);
    setFromLocation(preferences.fromLocation ?? '');
    setToLocation(preferences.toLocation ?? '');
    setMinFarePerKmInput(preferences.minimumFarePerKmInr ? String(preferences.minimumFarePerKmInr) : '');
    setMaxDistanceInput(preferences.maxDistanceKm ? String(preferences.maxDistanceKm) : '');
    setMaxPickupInput(preferences.maxPickupDistanceKm ? String(preferences.maxPickupDistanceKm) : '');
    setMinTripInput(preferences.minTripDistanceKm ? String(preferences.minTripDistanceKm) : '');
    setMinHourlyInput(preferences.minEarningsPerHourInr ? String(preferences.minEarningsPerHourInr) : '');
    setCategories(preferences.preferredRideCategories ?? []);
    setAutoAcceptEnabled(preferences.autoAcceptEnabled === true);
    setMaxDurationInput(preferences.maxDurationMin ? String(preferences.maxDurationMin) : '');
    setMinScoreInput(String(preferences.minimumOpportunityScore ?? 0));
  }, [preferences]);

  const parsedFare = Number(amountInput);
  const previewFare = Number.isFinite(parsedFare) && parsedFare > 0 ? Math.round(parsedFare) : 0;
  const opSymbol = formatComparisonSymbol(comparisonMethod);

  const validateFields = (): string | null => {
    if (!Number.isFinite(parsedFare) || parsedFare < 1 || parsedFare > 50000) {
      return 'Enter a valid positive minimum fare between ₹1 and ₹50,000.';
    }
    const maxFareVal = maxFareInput.trim() ? Number(maxFareInput.trim()) : null;
    if (maxFareVal !== null && (!Number.isFinite(maxFareVal) || maxFareVal < Math.round(parsedFare) || maxFareVal > 50000)) {
      return 'Maximum fare must be greater than or equal to minimum fare (up to ₹50,000).';
    }
    if (delaySeconds < 1 || delaySeconds > 5) {
      return 'Select a notification delay between 1 and 5 seconds.';
    }
    if (locationEnabled && !fromLocation.trim() && !toLocation.trim()) {
      return 'Enter a Pickup (From) or Destination (To) location, or turn off Location Filtering.';
    }
    const minPerKmVal = minFarePerKmInput.trim() ? Number(minFarePerKmInput.trim()) : null;
    if (minPerKmVal !== null && (!Number.isFinite(minPerKmVal) || minPerKmVal < 1 || minPerKmVal > 500)) {
      return 'Minimum fare per km must be between ₹1 and ₹500.';
    }
    const maxDistVal = maxDistanceInput.trim() ? Number(maxDistanceInput.trim()) : null;
    if (maxDistVal !== null && (!Number.isFinite(maxDistVal) || maxDistVal < 0.5 || maxDistVal > 500)) {
      return 'Maximum distance must be between 0.5 and 500 km.';
    }
    const maxPickupVal = maxPickupInput.trim() ? Number(maxPickupInput.trim()) : null;
    if (maxPickupVal !== null && (!Number.isFinite(maxPickupVal) || maxPickupVal < 0.1 || maxPickupVal > 50)) {
      return 'Maximum pickup distance must be between 0.1 and 50 km.';
    }
    const minTripVal = minTripInput.trim() ? Number(minTripInput.trim()) : null;
    if (minTripVal !== null && (!Number.isFinite(minTripVal) || minTripVal < 0.1 || minTripVal > 500)) {
      return 'Minimum trip distance must be between 0.1 and 500 km.';
    }
    if (minTripVal !== null && maxDistVal !== null && minTripVal > maxDistVal) {
      return 'Minimum trip distance cannot be more than the maximum distance.';
    }
    const minHourlyVal = minHourlyInput.trim() ? Number(minHourlyInput.trim()) : null;
    if (minHourlyVal !== null && (!Number.isFinite(minHourlyVal) || minHourlyVal < 1 || minHourlyVal > 10000)) {
      return 'Minimum earnings per hour must be between ₹1 and ₹10,000.';
    }
    const maxDurVal = maxDurationInput.trim() ? Number(maxDurationInput.trim()) : null;
    if (maxDurVal !== null && (!Number.isFinite(maxDurVal) || maxDurVal < 1 || maxDurVal > 720)) {
      return 'Maximum duration must be between 1 and 720 minutes.';
    }
    return null;
  };

  const buildPayload = () => ({
    minimumFareInr: Math.round(parsedFare),
    maximumFareInr: maxFareInput.trim() ? Math.round(Number(maxFareInput.trim())) : null,
    fareComparisonMethod: comparisonMethod,
    notificationDelaySeconds: delaySeconds,
    locationFilterEnabled: locationEnabled,
    fromLocation: fromLocation.trim() || null,
    toLocation: toLocation.trim() || null,
    minimumFarePerKmInr: minFarePerKmInput.trim() ? Number(minFarePerKmInput.trim()) : null,
    maxDistanceKm: maxDistanceInput.trim() ? Number(maxDistanceInput.trim()) : null,
    maxPickupDistanceKm: maxPickupInput.trim() ? Number(maxPickupInput.trim()) : null,
    minTripDistanceKm: minTripInput.trim() ? Number(minTripInput.trim()) : null,
    minEarningsPerHourInr: minHourlyInput.trim() ? Number(minHourlyInput.trim()) : null,
    preferredRideCategories: categories,
    autoAcceptEnabled,
    maxDurationMin: maxDurationInput.trim() ? Math.round(Number(maxDurationInput.trim())) : null,
    minimumOpportunityScore: minScoreInput.trim()
      ? Math.max(0, Math.min(100, Math.round(Number(minScoreInput.trim()) || 0)))
      : 0,
  });

  const handleUseCurrentLocation = async (target: 'from' | 'to') => {
    setError(null);
    setErrorCode(null);
    setLocatingField(target);
    try {
      const perms = await refreshPermissions();
      if (!perms.locationPermissionGranted) {
        await RideAssistNative.requestLocationPermission();
        const updatedPerms = await refreshPermissions();
        if (!updatedPerms.locationPermissionGranted) {
          setError(
            'Location permission is required only to fill your current area once. Grant permission or type your area manually.'
          );
          return;
        }
      }
      const areaName = await RideAssistNative.getCurrentLocationName();
      if (target === 'from') {
        setFromLocation(areaName);
      } else {
        setToLocation(areaName);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to detect current location. You can type your location manually.'
      );
    } finally {
      setLocatingField(null);
    }
  };

  const handleSwapLocations = () => {
    const prevFrom = fromLocation;
    setFromLocation(toLocation);
    setToLocation(prevFrom);
    setSuccessMsg(null);
  };

  const handleClearLocations = () => {
    setFromLocation('');
    setToLocation('');
    setSuccessMsg(null);
  };

  const handleSaveOnly = async () => {
    setError(null);
    setErrorCode(null);
    setSuccessMsg(null);
    const errMsg = validateFields();
    if (errMsg) {
      setError(errMsg);
      return;
    }

    setSavingOnly(true);
    try {
      await saveFareFilterConfig(buildPayload());
      setSuccessMsg(
        `Settings saved (${opSymbol} ${formatInr(previewFare)}, ${delaySeconds}s delay${
          locationEnabled ? ', route filter ON' : ''
        }).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save fare filter settings.');
    } finally {
      setSavingOnly(false);
    }
  };

  const handleConfirmAndActivate = async () => {
    setError(null);
    setErrorCode(null);
    setSuccessMsg(null);
    const errMsg = validateFields();
    if (errMsg) {
      setError(errMsg);
      return;
    }

    setActivating(true);
    try {
      const res = await confirmAndActivateAssistant(buildPayload());
      if (!res.ok) {
        setError(res.error ?? 'Could not activate RideAssist.');
        setErrorCode(res.code ?? null);
        if (res.code === 'SUBSCRIPTION_REQUIRED') {
          navigation.navigate('SubscriptionPlans');
        }
        return;
      }

      // Navigate cleanly back to Home Screen showing ASSISTANT ACTIVE
      navigation.navigate('MainTabs');
    } finally {
      setActivating(false);
    }
  };

  const sampleFares = previewFare > 0
    ? [Math.max(50, previewFare - 50), Math.max(1, previewFare - 1), previewFare, previewFare + 1, previewFare + 150]
    : [150, 250, 299, 300, 450];

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Fare Filter"
        subtitle={
          activationFlow
            ? 'Review your rules and tap Confirm to start RideAssist'
            : 'Configure fare rules, timing & route filter'
        }
        onBack={() => navigation.goBack()}
      />

      {RideAssistNative.isAvailable() &&
      androidPermissions.notificationListenerGranted &&
      androidPermissions.notificationListenerConnected === false ? (
        <Card style={{ borderColor: palette.warning, borderWidth: 1.5, gap: spacing.sm }}>
          <InfoBanner
            tone="warning"
            title="Notification listener is reconnecting"
            description="Notification Access is granted, but Android has not bound the listener service yet. Tap Reconnect Listener or toggle RideAssist OFF and ON inside Android Notification Access settings."
          />
          <PrimaryButton
            label="Reconnect Notification Listener"
            variant="outline"
            icon="bell"
            loading={reconnectingListener}
            onPress={async () => {
              setReconnectingListener(true);
              try {
                await RideAssistNative.requestNotificationListenerRebind();
                await refreshPermissions();
              } finally {
                setReconnectingListener(false);
              }
            }}
            style={{ paddingVertical: 10 }}
          />
        </Card>
      ) : null}

      {/* Live Rule Hero Card */}
      <Card darkNavy style={{ alignItems: 'center', paddingVertical: spacing.xl, gap: 6 }}>
        <Badge
          label={`RULE: FARE ${opSymbol} ${formatInr(previewFare)} • ${delaySeconds}S DELAY`}
          tone="primary"
        />
        <Text style={styles.bigAmount}>
          {opSymbol} {formatInr(previewFare)}
        </Text>
        <Text style={[typography.caption, { color: '#CBD5E1', textAlign: 'center' }]}>
          {formatComparisonExample(comparisonMethod, previewFare)}
        </Text>
      </Card>

      {/* A. Minimum Fare Amount */}
      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Minimum Fare Amount (INR)</Text>
        <View style={[styles.inputRow, { backgroundColor: palette.background, borderColor: palette.border }]}>
          <Text style={[typography.h2, { color: palette.primary, paddingLeft: spacing.md }]}>₹</Text>
          <TextInput
            value={amountInput}
            onChangeText={(t) => {
              const digits = t.replace(/\D/g, '').slice(0, 5);
              setAmountInput(digits);
              setError(null);
              setSuccessMsg(null);
            }}
            keyboardType="number-pad"
            placeholder="300"
            placeholderTextColor={palette.textMuted}
            style={[styles.fareInput, { color: palette.textPrimary }]}
            accessibilityLabel="Minimum fare amount in rupees"
          />
        </View>

        <View style={styles.presetGrid}>
          {PRESET_MINIMUM_FARES.map((amt) => {
            const isSelected = previewFare === amt;
            return (
              <TouchableOpacity
                key={amt}
                onPress={() => {
                  setAmountInput(String(amt));
                  setError(null);
                  setSuccessMsg(null);
                }}
                style={[
                  styles.presetBtn,
                  {
                    backgroundColor: isSelected ? palette.primary : palette.background,
                    borderColor: isSelected ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    typography.bodyMedium,
                    { color: isSelected ? '#FFFFFF' : palette.textPrimary },
                  ]}
                >
                  ₹{amt}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      {/* B. Select Fare Comparison Method */}
      <Card style={{ gap: spacing.sm }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>
          Select Fare Comparison Method
        </Text>
        <View style={{ gap: spacing.sm }}>
          {FARE_COMPARISON_OPTIONS.map((opt) => {
            const active = comparisonMethod === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                onPress={() => {
                  setComparisonMethod(opt.value);
                  setSuccessMsg(null);
                }}
                style={[
                  styles.methodOption,
                  {
                    backgroundColor: active ? palette.primaryLight : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <View
                  style={[
                    styles.symbolCircle,
                    { backgroundColor: active ? palette.primary : palette.surface },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : palette.textPrimary,
                      fontWeight: '800',
                      fontSize: 16,
                    }}
                  >
                    {opt.symbol}
                  </Text>
                </View>
                <Text
                  style={[
                    typography.bodyMedium,
                    { color: palette.textPrimary, flex: 1 },
                  ]}
                >
                  {opt.title}
                </Text>
                {active ? <AppIcon name="check-circle" size={20} color={palette.primary} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.exampleBox, { backgroundColor: palette.background }]}>
          <Text style={[typography.micro, { color: palette.primary }]}>EXAMPLE</Text>
          <Text style={[typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
            {formatComparisonExample(comparisonMethod, previewFare || 300)}
          </Text>
        </View>
      </Card>

      {/* C. Notification Delay (1–5 sec) */}
      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>Notification Delay</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Non-blocking alert dispatch timing (1–5 seconds)
            </Text>
          </View>
          <Badge label={`${delaySeconds} SEC`} tone="primary" />
        </View>

        <View style={styles.delayRow}>
          {NOTIFICATION_DELAY_OPTIONS.map((sec) => {
            const active = delaySeconds === sec;
            return (
              <TouchableOpacity
                key={sec}
                onPress={() => {
                  setDelaySeconds(sec);
                  setSuccessMsg(null);
                }}
                style={[
                  styles.delayPill,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    typography.bodyMedium,
                    { color: active ? '#FFFFFF' : palette.textPrimary, fontSize: 13 },
                  ]}
                >
                  {sec} sec
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      {/* D. Location Filter — From and To */}
      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>
              Select Your Ride Location
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              {locationEnabled
                ? 'Filter rides matching your pickup & destination'
                : 'Disabled — fare filtering runs across all routes'}
            </Text>
          </View>
          <Switch
            value={locationEnabled}
            onValueChange={(val) => {
              setLocationEnabled(val);
              setError(null);
              setSuccessMsg(null);
            }}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
            accessibilityLabel="Enable location filter"
          />
        </View>

        {locationEnabled ? (
          <View style={{ gap: spacing.sm }}>
            {/* From Location */}
            <View style={{ gap: 6 }}>
              <View style={styles.rowBetween}>
                <View style={styles.inlineLabel}>
                  <AppIcon name="map-pin" size={15} color={palette.accentGreen} />
                  <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
                    From Location (Pickup)
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => void handleUseCurrentLocation('from')}
                  disabled={locatingField !== null}
                  style={styles.currentLocBtn}
                >
                  <AppIcon name="navigation" size={13} color={palette.primary} />
                  <Text style={[typography.micro, { color: palette.primary }]}>
                    {locatingField === 'from' ? 'Locating...' : 'Use Current'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View
                style={[
                  styles.searchInputWrap,
                  { backgroundColor: palette.background, borderColor: palette.border },
                ]}
              >
                <AppIcon name="search" size={16} color={palette.textMuted} />
                <TextInput
                  value={fromLocation}
                  onChangeText={(t) => {
                    setFromLocation(t);
                    setError(null);
                  }}
                  placeholder="e.g., Bengaluru Majestic"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.searchInput, { color: palette.textPrimary }]}
                />
                {fromLocation.length > 0 ? (
                  <TouchableOpacity onPress={() => setFromLocation('')} accessibilityLabel="Clear pickup">
                    <AppIcon name="x" size={16} color={palette.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Swap & Clear Row */}
            <View style={styles.routeActionsRow}>
              <TouchableOpacity
                onPress={handleSwapLocations}
                style={[styles.routeActionChip, { borderColor: palette.border, backgroundColor: palette.background }]}
              >
                <AppIcon name="swap" size={14} color={palette.primary} />
                <Text style={[typography.micro, { color: palette.primary }]}>Swap From / To</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleClearLocations}
                style={[styles.routeActionChip, { borderColor: palette.border, backgroundColor: palette.background }]}
              >
                <AppIcon name="x" size={14} color={palette.textSecondary} />
                <Text style={[typography.micro, { color: palette.textSecondary }]}>Clear Both</Text>
              </TouchableOpacity>
            </View>

            {/* To Location */}
            <View style={{ gap: 6 }}>
              <View style={styles.rowBetween}>
                <View style={styles.inlineLabel}>
                  <AppIcon name="map-pin" size={15} color={palette.primary} />
                  <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
                    To Location (Destination)
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => void handleUseCurrentLocation('to')}
                  disabled={locatingField !== null}
                  style={styles.currentLocBtn}
                >
                  <AppIcon name="navigation" size={13} color={palette.primary} />
                  <Text style={[typography.micro, { color: palette.primary }]}>
                    {locatingField === 'to' ? 'Locating...' : 'Use Current'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View
                style={[
                  styles.searchInputWrap,
                  { backgroundColor: palette.background, borderColor: palette.border },
                ]}
              >
                <AppIcon name="search" size={16} color={palette.textMuted} />
                <TextInput
                  value={toLocation}
                  onChangeText={(t) => {
                    setToLocation(t);
                    setError(null);
                  }}
                  placeholder="e.g., Electronic City"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.searchInput, { color: palette.textPrimary }]}
                />
                {toLocation.length > 0 ? (
                  <TouchableOpacity onPress={() => setToLocation('')} accessibilityLabel="Clear destination">
                    <AppIcon name="x" size={16} color={palette.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Selected Location Cards */}
            {fromLocation.trim() || toLocation.trim() ? (
              <View style={[styles.selectedRouteCard, { backgroundColor: palette.primaryLight }]}>
                <Text style={[typography.micro, { color: palette.primary }]}>SELECTED ROUTE FILTER</Text>
                <Text style={[typography.bodyMedium, { color: palette.textPrimary, marginTop: 3 }]}>
                  From: {fromLocation.trim() || 'Any pickup area'}
                </Text>
                <Text style={[typography.bodyMedium, { color: palette.textPrimary, marginTop: 2 }]}>
                  To: {toLocation.trim() || 'Any destination area'}
                </Text>
              </View>
            ) : null}

            <InfoBanner
              title="Location Matching & Maps Provider Notice"
              description="Live autocomplete suggestions require a backend-configured Places API key (no secrets are embedded in the mobile app). If an incoming ride notification does not include route details, it is honestly marked as 'Route information unavailable' rather than falsely matched."
              tone="info"
            />
          </View>
        ) : null}
      </Card>

      {/* D2. Phase 3 Smart Opportunity Scoring & Trip Limits */}
      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>Smart Opportunity Filters</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Optional caps & minimum score (0–100) enforced only when trip metrics exist
            </Text>
          </View>
          <Badge label="PHASE 3" tone="primary" />
        </View>

        <View style={styles.smartGrid}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[typography.micro, { color: palette.textSecondary }]}>MAX FARE (₹)</Text>
            <TextInput
              value={maxFareInput}
              onChangeText={(t) => setMaxFareInput(t.replace(/\D/g, '').slice(0, 5))}
              keyboardType="number-pad"
              placeholder="Optional"
              placeholderTextColor={palette.textMuted}
              style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[typography.micro, { color: palette.textSecondary }]}>MIN SCORE (0-100)</Text>
            <TextInput
              value={minScoreInput}
              onChangeText={(t) => setMinScoreInput(t.replace(/\D/g, '').slice(0, 3))}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={palette.textMuted}
              style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
            />
          </View>
        </View>

        <View style={styles.smartGrid}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[typography.micro, { color: palette.textSecondary }]}>MIN ₹ / KM</Text>
            <TextInput
              value={minFarePerKmInput}
              onChangeText={(t) => setMinFarePerKmInput(t.replace(/[^\d.]/g, '').slice(0, 5))}
              keyboardType="decimal-pad"
              placeholder="Optional"
              placeholderTextColor={palette.textMuted}
              style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[typography.micro, { color: palette.textSecondary }]}>MAX KM</Text>
            <TextInput
              value={maxDistanceInput}
              onChangeText={(t) => setMaxDistanceInput(t.replace(/[^\d.]/g, '').slice(0, 5))}
              keyboardType="decimal-pad"
              placeholder="Optional"
              placeholderTextColor={palette.textMuted}
              style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[typography.micro, { color: palette.textSecondary }]}>MAX MIN</Text>
            <TextInput
              value={maxDurationInput}
              onChangeText={(t) => setMaxDurationInput(t.replace(/\D/g, '').slice(0, 3))}
              keyboardType="number-pad"
              placeholder="Optional"
              placeholderTextColor={palette.textMuted}
              style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
            />
          </View>
        </View>
        <View style={{ gap: 4 }}>
          <Text style={[typography.micro, { color: palette.textSecondary }]}>MAX PICKUP KM (distance to the rider)</Text>
          <TextInput
            value={maxPickupInput}
            onChangeText={(t) => setMaxPickupInput(t.replace(/[^\d.]/g, '').slice(0, 4))}
            keyboardType="decimal-pad"
            placeholder="Optional"
            placeholderTextColor={palette.textMuted}
            accessibilityLabel="Maximum pickup distance in kilometres"
            style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
          />
          <Text style={[typography.micro, { color: palette.textMuted }]}>
            Offers whose pickup distance is not shown are held back (not alerted) while this is set.
          </Text>
        </View>
        <View style={{ gap: 4 }}>
          <Text style={[typography.micro, { color: palette.textSecondary }]}>MIN TRIP KM</Text>
          <TextInput
            value={minTripInput}
            onChangeText={(t) => setMinTripInput(t.replace(/[^\d.]/g, '').slice(0, 5))}
            keyboardType="decimal-pad"
            placeholder="Optional"
            placeholderTextColor={palette.textMuted}
            accessibilityLabel="Minimum trip distance in kilometres"
            style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
          />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={[typography.micro, { color: palette.textSecondary }]}>MIN ₹ PER HOUR (estimated)</Text>
          <TextInput
            value={minHourlyInput}
            onChangeText={(t) => setMinHourlyInput(t.replace(/\D/g, '').slice(0, 5))}
            keyboardType="number-pad"
            placeholder="Optional"
            placeholderTextColor={palette.textMuted}
            accessibilityLabel="Minimum estimated earnings per hour in rupees"
            style={[styles.smartInput, { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary }]}
          />
          <Text style={[typography.micro, { color: palette.textMuted }]}>
            Fare ÷ (time to pickup + trip time). Only checked when the offer shows both times; otherwise it is
            marked “review needed”.
          </Text>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={[typography.micro, { color: palette.textSecondary }]}>PREFERRED RIDE TYPES (none selected = any)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {RIDE_CATEGORIES.map((cat) => {
              const on = categories.includes(cat);
              return (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setCategories((prev) => (on ? prev.filter((c) => c !== cat) : [...prev, cat]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`Ride type ${cat}`}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: on ? palette.accentGreen : palette.border,
                    backgroundColor: on ? palette.accentGreen : palette.background,
                  }}
                >
                  <Text style={[typography.caption, { color: on ? '#FFFFFF' : palette.textPrimary }]}>
                    {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[typography.micro, { color: palette.textMuted }]}>
            When a ride type is selected, offers that do not show their type are marked “review needed”.
          </Text>
        </View>
      </Card>

      {/* Smart Auto-Accept */}
      <Card style={{ gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: spacing.sm }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>Smart Auto-Accept</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              {autoAcceptEnabled ? 'On — only through authorized platform integrations' : 'Off — you accept every ride yourself'}
            </Text>
          </View>
          <Switch
            value={autoAcceptEnabled}
            onValueChange={(val) => {
              setAutoAcceptEnabled(val);
              setError(null);
              setSuccessMsg(null);
            }}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
            accessibilityLabel="Enable Smart Auto-Accept for authorized platforms"
          />
        </View>
        <Text style={[typography.micro, { color: palette.textMuted }]}>
          RideAssist never taps buttons inside Uber, Ola, Rapido or other apps. Automatic acceptance works only
          for a platform that gives RideAssist an official, authorized integration. No platform does today, so
          every platform shows “Unsupported for auto-accept”: you still get Smart Match alerts and one-tap
          “Open ride app”, and you accept in the ride app.
        </Text>
      </Card>

      {/* Dynamic Threshold Preview */}
      <Card style={{ gap: spacing.xs }}>
        <Text style={[typography.h3, { color: palette.textPrimary, marginBottom: 4 }]}>
          Live Rule Preview ({opSymbol} {formatInr(previewFare)})
        </Text>
        {sampleFares.map((sample, idx) => {
          const ok = isFareEligible(sample, previewFare, comparisonMethod);
          return (
            <View key={`${sample}-${idx}`} style={[styles.previewRow, { borderTopColor: palette.divider }]}>
              <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
                {formatInr(sample)} Ride
              </Text>
              <Badge label={ok ? 'QUALIFIES' : 'REJECT'} tone={ok ? 'success' : 'neutral'} />
            </View>
          );
        })}
      </Card>

      {/* Validation / Activation Feedback */}
      {error ? (
        <Card style={{ borderColor: palette.danger, borderWidth: 1.5, gap: spacing.sm }}>
          <InfoBanner title="Action Needed" description={error} tone="warning" />
          {errorCode === 'NOTIFICATION_LISTENER_REQUIRED' ? (
            <PrimaryButton
              label="Open Android Notification Access Settings"
              variant="outline"
              icon="bell"
              onPress={() => void RideAssistNative.openNotificationListenerSettings()}
            />
          ) : null}
        </Card>
      ) : null}

      {successMsg ? <InfoBanner title="Saved" description={successMsg} tone="success" /> : null}

      {!androidPermissions.notificationListenerGranted && RideAssistNative.isAvailable() ? (
        <InfoBanner
          title="Notification Permission Required for Activation"
          description="Grant Notification Access to RideAssist before confirming activation so permitted ride alerts can be monitored."
          tone="warning"
        />
      ) : null}

      {/* Floating Window Permission Readiness */}
      {RideAssistNative.isAvailable() ? (
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.h3, { color: palette.textPrimary }]}>
                Floating Window Over Ride Apps
              </Text>
              <Text style={[typography.caption, { color: palette.textMuted }]}>
                {androidPermissions.overlayPermissionGranted
                  ? 'Ready — floating bubble will appear automatically on activation'
                  : 'Grant "Display over other apps" so the floating bubble stays visible over Uber/Rapido'}
              </Text>
            </View>
            <Badge
              label={androidPermissions.overlayPermissionGranted ? 'READY' : 'ENABLE'}
              tone={androidPermissions.overlayPermissionGranted ? 'success' : 'warning'}
            />
          </View>
          {!androidPermissions.overlayPermissionGranted ? (
            <PrimaryButton
              label="Grant Display Over Other Apps"
              variant="outline"
              icon="smartphone"
              onPress={async () => {
                await RideAssistNative.requestOverlayPermission();
                await refreshPermissions();
              }}
              style={{ paddingVertical: 10 }}
            />
          ) : null}
        </Card>
      ) : null}

      {/* E. Confirm & Activate Assistant + Save Settings Only */}
      <View style={{ gap: spacing.sm }}>
        <PrimaryButton
          label="CONFIRM & ACTIVATE ASSISTANT"
          variant="success"
          icon="power"
          loading={activating}
          disabled={savingOnly}
          onPress={handleConfirmAndActivate}
        />
        <PrimaryButton
          label="SAVE SETTINGS ONLY"
          variant="outline"
          icon="check"
          loading={savingOnly}
          disabled={activating}
          onPress={handleSaveOnly}
        />
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  bigAmount: { color: '#FFFFFF', fontSize: 40, fontWeight: '800', letterSpacing: -1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: radius.md },
  fareInput: { flex: 1, fontSize: 22, fontWeight: '700', paddingHorizontal: spacing.md, paddingVertical: 12 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  presetBtn: {
    flexBasis: '22%',
    flexGrow: 1,
    minWidth: 72,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  methodOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  symbolCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exampleBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: 2,
  },
  delayRow: { flexDirection: 'row', gap: 6 },
  delayPill: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  inlineLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  currentLocBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 11 },
  routeActionsRow: { flexDirection: 'row', gap: spacing.sm },
  routeActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  selectedRouteCard: {
    borderRadius: radius.md,
    padding: spacing.md,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopWidth: 1,
  },
  smartGrid: { flexDirection: 'row', gap: spacing.sm },
  smartInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 9,
    fontSize: 14,
    fontWeight: '600',
  },
});
