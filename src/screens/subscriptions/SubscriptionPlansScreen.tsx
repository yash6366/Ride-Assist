import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  ConfirmDialog,
  ErrorState,
  InfoBanner,
  LoadingSkeleton,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { useCountdown } from '../../hooks/useCountdown';
import { rideAssistApi } from '../../services/api';
import { FREE_BETA_MODE, SUBSCRIPTION_WEBSITE_URL } from '../../constants/config';
import { formatCountdown, formatShortDate } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const ACTIVATION_STEPS = [
  '1. Visit the RideAssist subscription website.',
  '2. Choose your preferred subscription plan.',
  '3. Complete your payment.',
  '4. Receive your six-digit coupon code (on screen and on WhatsApp).',
  '5. Enter your coupon in the RideAssist application.',
  '6. Your subscription will be activated after successful verification.',
];

export const SubscriptionPlansScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const subscription = useAppStore((s) => s.subscription);
  const plans = useAppStore((s) => s.subscriptionPlans);
  const loadPlans = useAppStore((s) => s.loadPlans);
  const refreshSubscription = useAppStore((s) => s.refreshSubscription);

  const liveSeconds = useCountdown(subscription?.remainingSeconds ?? 0);
  const [loadingPlans, setLoadingPlans] = useState(plans.length === 0);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchPlans = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError(null);
    try {
      await loadPlans();
    } catch (err) {
      setPlansError(err instanceof Error ? err.message : 'Unable to load subscription plans from server.');
    } finally {
      setLoadingPlans(false);
    }
  }, [loadPlans]);

  useEffect(() => {
    if (plans.length === 0) {
      void fetchPlans();
    } else {
      setLoadingPlans(false);
    }
  }, [fetchPlans, plans.length]);

  const paidPlans = plans.filter((p) => p.billingCycle === 'monthly' || p.billingCycle === 'yearly');

  const handleRefresh = async () => {
    setRefreshing(true);
    setNotice(null);
    try {
      await refreshSubscription();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to refresh subscription status.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    setNotice(null);
    try {
      await rideAssistApi.cancelSubscription('Driver requested cancellation');
      await refreshSubscription();
      setCancelOpen(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to cancel subscription.');
    } finally {
      setCancelling(false);
    }
  };

  const statusBadge: { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } = !subscription
    ? { label: 'CHECKING', tone: 'neutral' }
    : subscription.status === 'trial' && subscription.hasAccess
      ? { label: 'FREE TRIAL', tone: 'warning' }
      : subscription.status === 'active' && subscription.hasAccess
        ? { label: 'ACTIVE', tone: 'success' }
        : subscription.status === 'cancelled'
          ? { label: 'CANCELLED', tone: 'danger' }
          : subscription.status === 'pending_payment'
            ? { label: 'PENDING', tone: 'warning' }
            : { label: 'EXPIRED', tone: 'danger' };

  const accessExpired = Boolean(subscription && !subscription.hasAccess);
  const isTrial = Boolean(
    subscription?.status === 'trial' || subscription?.isTrial || subscription?.planCode === 'free_trial_24h'
  );
  const showCurrentPlan = Boolean(subscription && !isTrial);

  return (
    <ScreenContainer edges={['top']}>
      <ScreenHeader
        title="Choose Your RideAssist Plan"
        subtitle="Purchase on the RideAssist website • Activate with a 6-digit coupon"
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
        rightElement={
          <TouchableOpacity onPress={() => navigation.navigate('PaymentHistory')}>
            <Text style={[typography.bodyMedium, { color: palette.primary }]}>History</Text>
          </TouchableOpacity>
        }
      />

      {FREE_BETA_MODE ? (
        <InfoBanner
          tone="success"
          title="Beta Version — Free Access Active"
          description="All RideAssist features are unlocked for free in this Beta release until the next update. Subscription plans below are preserved for our upcoming release."
        />
      ) : null}

      {showCurrentPlan ? (
        <Card darkNavy style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <Badge label={statusBadge.label} tone={statusBadge.tone} />
            <Text style={[typography.caption, { color: '#93C5FD' }]}>
              {subscription?.hasAccess ? formatCountdown(liveSeconds) : 'No active access'}
            </Text>
          </View>
          <Text style={[typography.h2, { color: '#FFFFFF', marginTop: 4 }]}>
            {subscription?.planName ?? 'No Active Plan'}
          </Text>
          {subscription?.startsAt ? (
            <Text style={[typography.micro, { color: '#CBD5E1' }]}>
              Started: {formatShortDate(subscription.startsAt)}
            </Text>
          ) : null}
          <Text style={[typography.caption, { color: '#CBD5E1' }]}>
            {subscription?.expiresAt
              ? `${subscription.hasAccess ? 'Valid until' : 'Expired on'} ${formatShortDate(subscription.expiresAt)}`
              : 'Activate a plan using a 6-digit coupon code from the RideAssist website.'}
          </Text>
          <View style={styles.actionRow}>
            <PrimaryButton
              label="Refresh Status"
              variant="outline"
              loading={refreshing}
              onPress={() => {
                void handleRefresh();
              }}
              style={{ flex: 1, borderColor: 'rgba(255,255,255,0.35)', paddingVertical: 10 }}
            />
            {subscription?.hasAccess ? (
              <PrimaryButton
                label="Cancel Plan"
                variant="danger"
                loading={cancelling}
                onPress={() => setCancelOpen(true)}
                style={{ flex: 1, paddingVertical: 10 }}
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      {accessExpired ? (
        <InfoBanner
          title="Subscription Expired"
          description="Your RideAssist subscription has expired. Purchase a Monthly or Yearly plan on the RideAssist website and redeem your 6-digit coupon code to continue."
          tone="warning"
        />
      ) : null}

      {notice ? <InfoBanner title="Notice" description={notice} tone="warning" /> : null}

      {loadingPlans ? (
        <LoadingSkeleton lines={4} />
      ) : plansError ? (
        <ErrorState
          message={plansError}
          onRetry={() => {
            void fetchPlans();
          }}
        />
      ) : paidPlans.length === 0 ? (
        <InfoBanner
          title="Plans Unavailable"
          description="No active subscription plans were returned by the server. Tap Refresh to try again."
          tone="info"
        />
      ) : (
        paidPlans.map((plan) => {
          const isYearly = plan.billingCycle === 'yearly';
          return (
            <Card
              key={plan.code}
              style={[{ gap: spacing.md }, isYearly ? { borderColor: palette.primary, borderWidth: 2 } : undefined]}
            >
              <View style={styles.rowBetween}>
                <View>
                  <Text style={[typography.micro, { color: palette.textMuted }]}>
                    {isYearly ? 'YEARLY PLAN' : 'MONTHLY PLAN'}
                  </Text>
                  <Text style={[typography.h2, { color: palette.textPrimary }]}>{plan.name}</Text>
                </View>
                {isYearly ? <Badge label="BEST VALUE" tone="success" /> : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                <Text style={[typography.hero, { color: palette.primary }]}>
                  ₹{plan.priceInr.toLocaleString('en-IN')}
                </Text>
                <Text style={[typography.caption, { color: palette.textMuted }]}>
                  /{isYearly ? '1 year' : '1 month'}
                </Text>
              </View>
              <Text style={[typography.caption, { color: palette.textSecondary }]}>{plan.description}</Text>
              <View style={{ gap: spacing.xs }}>
                {plan.features.map((feature) => (
                  <View key={feature} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <AppIcon name="check-circle" size={16} color={palette.accentGreen} />
                    <Text style={[typography.caption, { color: palette.textPrimary, flex: 1 }]}>{feature}</Text>
                  </View>
                ))}
              </View>
              <PrimaryButton
                label="Activate with Coupon"
                variant={isYearly ? 'success' : 'primary'}
                icon="check-circle"
                onPress={() => navigation.navigate('RedeemCoupon')}
              />
            </Card>
          );
        })
      )}

      <Card style={{ gap: spacing.sm }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>How to Activate Your Subscription</Text>
        <View style={{ gap: spacing.xs }}>
          {ACTIVATION_STEPS.map((step) => (
            <Text key={step} style={[typography.caption, { color: palette.textSecondary }]}>
              {step}
            </Text>
          ))}
        </View>
        {SUBSCRIPTION_WEBSITE_URL ? (
          <PrimaryButton
            label="Open Subscription Website"
            variant="outline"
            icon="external-link"
            onPress={() => {
              void Linking.openURL(SUBSCRIPTION_WEBSITE_URL);
            }}
            style={{ marginTop: spacing.xs }}
          />
        ) : null}
      </Card>

      <ConfirmDialog
        visible={cancelOpen}
        title="Cancel Active Subscription?"
        message="This stops your RideAssist companion access immediately and disables the assistant. No future charges will be made."
        confirmLabel="Yes, Cancel"
        danger
        onConfirm={handleCancel}
        onCancel={() => setCancelOpen(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
});
