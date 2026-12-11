import React, { useRef, useState } from 'react';
import {
  Keyboard,
  NativeSyntheticEvent,
  StyleSheet,
  Text,
  TextInput,
  TextInputKeyPressEventData,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, InfoBanner, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { ApiError } from '../../services/api';
import { spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const CODE_LENGTH = 6;

/** Maps backend redemption error codes to driver-friendly messages. */
function describeRedeemError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'INVALID_COUPON_FORMAT':
        return 'Please enter a valid 6-digit numeric coupon code.';
      case 'INVALID_COUPON':
        return 'Invalid or expired coupon code. Please verify your code and try again.';
      case 'COUPON_EXPIRED':
        return 'This coupon has expired. Coupons are valid for 24 hours from purchase.';
      case 'COUPON_ALREADY_REDEEMED':
        return 'This coupon has already been redeemed.';
      case 'COUPON_REVOKED':
        return 'This coupon has been revoked and cannot be used.';
      case 'ACTIVE_SUBSCRIPTION_EXISTS':
        return 'You already have an active paid subscription.';
      case 'COUPON_RATE_LIMITED':
      case 'RATE_LIMITED':
        return 'Too many attempts. Please wait a few minutes before trying again.';
      case 'UNAUTHORIZED':
      case 'TOKEN_EXPIRED':
        return 'Your session has expired. Please sign in again.';
      case 'NETWORK_ERROR':
        return 'Unable to reach RideAssist servers. Check your internet connection and try again.';
      case 'REQUEST_TIMEOUT':
        return 'Request timed out while verifying your coupon. Please check your connection and try again.';
      default:
        return err.message || 'Unable to verify coupon code. Please try again.';
    }
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Unable to verify coupon code. Please check your connection and try again.';
}

export const RedeemCouponScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const redeemCoupon = useAppStore((s) => s.redeemCoupon);
  const refreshSubscription = useAppStore((s) => s.refreshSubscription);

  const inputs = useRef<Array<TextInput | null>>([]);
  const submittingRef = useRef(false);
  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(''));
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const code = digits.join('');
  const isComplete = /^\d{6}$/.test(code);

  const handleChange = (index: number, text: string) => {
    const clean = text.replace(/\D/g, '');
    if (error) setError(null);
    if (clean.length > 1) {
      // Pasted or autofilled code: spread it across the boxes
      const next = [...digits];
      const start = clean.length >= CODE_LENGTH ? 0 : index;
      for (let i = 0; i < clean.length && start + i < CODE_LENGTH; i++) {
        next[start + i] = clean[i];
      }
      setDigits(next);
      inputs.current[Math.min(CODE_LENGTH - 1, start + clean.length)]?.focus();
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (clean.length === 1 && index < CODE_LENGTH - 1) {
      inputs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (index: number, e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (e.nativeEvent.key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      inputs.current[index - 1]?.focus();
    }
  };

  const submit = async () => {
    if (submittingRef.current || submitting || !isComplete) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    Keyboard.dismiss();
    try {
      const { subscription, deviceEntitlement } = await redeemCoupon(code);
      navigation.replace('SubscriptionSuccess', { subscription, deviceEntitlement });
    } catch (err) {
      // The redemption may have succeeded even if the response was lost: check before showing an error
      if (
        err instanceof ApiError &&
        (err.code === 'NETWORK_ERROR' || err.code === 'REQUEST_TIMEOUT' || err.status === 0)
      ) {
        const latest = await refreshSubscription().catch(() => null);
        if (latest && latest.status === 'active' && latest.hasAccess) {
          navigation.replace('SubscriptionSuccess', {
            subscription: latest,
            deviceEntitlement: useAppStore.getState().deviceEntitlement ?? undefined,
          });
          return;
        }
      }
      setError(describeRedeemError(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Activate Your Subscription"
        subtitle="Enter the six-digit coupon code received after purchasing your RideAssist subscription."
        onBack={navigation.canGoBack() && !submitting ? () => navigation.goBack() : undefined}
      />

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h2, { color: palette.textPrimary }]}>Activate Your Subscription</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          Enter the six-digit coupon code received after purchasing your RideAssist subscription. It was shown on
          the payment page and sent to your WhatsApp.
        </Text>
        <Text style={[typography.caption, { color: palette.textMuted, marginTop: spacing.xs }]}>
          Enter Your Coupon Code
        </Text>
        <View style={styles.otpContainer}>
          {digits.map((digit, index) => (
            <TextInput
              key={index}
              ref={(el) => {
                inputs.current[index] = el;
              }}
              testID={`coupon-digit-${index}`}
              accessibilityLabel={`Coupon digit ${index + 1}`}
              value={digit}
              onChangeText={(text) => handleChange(index, text)}
              onKeyPress={(e) => handleKeyPress(index, e)}
              onFocus={() => setFocusedIndex(index)}
              keyboardType="number-pad"
              maxLength={CODE_LENGTH}
              autoFocus={index === 0}
              editable={!submitting}
              selectTextOnFocus
              returnKeyType={index === CODE_LENGTH - 1 ? 'done' : 'next'}
              onSubmitEditing={() => {
                if (isComplete) void submit();
              }}
              style={[
                styles.digitBox,
                {
                  backgroundColor: palette.background,
                  borderColor: focusedIndex === index ? palette.primary : palette.border,
                  color: palette.textPrimary,
                },
              ]}
            />
          ))}
        </View>

        {error ? <InfoBanner title="Activation Failed" description={error} tone="warning" /> : null}

        <PrimaryButton
          label="VERIFY & ACTIVATE"
          variant="primary"
          icon="check-circle"
          loading={submitting}
          disabled={!isComplete || submitting}
          onPress={() => {
            void submit();
          }}
        />
      </Card>

      <InfoBanner
        title="How Coupon Activation Works"
        description="Purchase a Monthly or Yearly plan on the RideAssist website to receive a unique 6-digit coupon code. Coupons are valid for 24 hours from purchase and can be redeemed once."
        tone="info"
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginVertical: spacing.xs,
  },
  digitBox: {
    flex: 1,
    height: 54,
    borderRadius: 12,
    borderWidth: 1.5,
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
  },
});
