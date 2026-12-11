import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Badge, Card, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { rideAssistApi } from '../../services/api';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Register'>;

export const RegisterScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const setSessionAfterAuth = useAppStore((s) => s.setSessionAfterAuth);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [accepted, setAccepted] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async () => {
    const cleaned = phone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    if (!/^\d{4}$/.test(pin.trim())) {
      setError('Create a 4-digit numeric PIN.');
      return;
    }
    if (pin.trim() !== confirmPin.trim()) {
      setError('PIN and Confirm PIN do not match.');
      return;
    }
    if (!accepted) {
      setError('Please accept the Terms & Privacy Policy to continue.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await rideAssistApi.registerWithPin(cleaned, pin.trim(), 'Android Device');
      await setSessionAfterAuth({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        user: result.user,
        subscription: result.subscription,
      });
      navigation.reset({
        index: 0,
        routes: [{ name: result.user.profileCompleted ? 'MainTabs' : 'DriverProfileSetup' }],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Driver Registration"
        subtitle="Create your 4-digit PIN to activate your 24-hour free trial"
        onBack={() => navigation.goBack()}
      />

      <Card darkNavy style={{ gap: spacing.sm }}>
        <Badge label="24-HOUR FREE TRIAL" tone="success" />
        <Text style={[typography.h3, { color: '#FFFFFF', marginTop: 4 }]}>
          Start Filtering Rides in Minutes
        </Text>
        <Text style={[typography.caption, { color: '#CBD5E1' }]}>
          First-time drivers receive 24 hours of full companion access with zero payment required.
        </Text>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Mobile Number</Text>
        <View
          style={[
            styles.phoneRow,
            { backgroundColor: palette.background, borderColor: error ? palette.danger : palette.border },
          ]}
        >
          <View style={[styles.prefix, { borderRightColor: palette.border }]}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>+91</Text>
          </View>
          <TextInput
            value={phone}
            onChangeText={(t) => {
              setPhone(t.replace(/\D/g, '').slice(0, 10));
              setError(null);
            }}
            keyboardType="phone-pad"
            placeholder="Enter 10-digit mobile number"
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.textPrimary }]}
            maxLength={10}
          />
        </View>

        <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Create 4-Digit PIN</Text>
        <TextInput
          value={pin}
          onChangeText={(t) => {
            setPin(t.replace(/\D/g, '').slice(0, 4));
            setError(null);
          }}
          keyboardType="number-pad"
          secureTextEntry
          placeholder="••••"
          placeholderTextColor={palette.textMuted}
          style={[
            styles.pinInput,
            { backgroundColor: palette.background, borderColor: error ? palette.danger : palette.border, color: palette.textPrimary },
          ]}
          maxLength={4}
        />

        <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Confirm 4-Digit PIN</Text>
        <TextInput
          value={confirmPin}
          onChangeText={(t) => {
            setConfirmPin(t.replace(/\D/g, '').slice(0, 4));
            setError(null);
          }}
          keyboardType="number-pad"
          secureTextEntry
          placeholder="••••"
          placeholderTextColor={palette.textMuted}
          style={[
            styles.pinInput,
            { backgroundColor: palette.background, borderColor: error ? palette.danger : palette.border, color: palette.textPrimary },
          ]}
          maxLength={4}
        />

        <TouchableOpacity
          style={styles.checkRow}
          onPress={() => setAccepted((v) => !v)}
          activeOpacity={0.8}
        >
          <View
            style={[
              styles.checkbox,
              {
                backgroundColor: accepted ? palette.primary : 'transparent',
                borderColor: accepted ? palette.primary : palette.border,
              },
            ]}
          >
            {accepted ? <AppIcon name="check" size={14} color="#FFFFFF" /> : null}
          </View>
          <Text style={[typography.caption, { color: palette.textSecondary, flex: 1 }]}>
            I agree to RideAssist&apos;s{' '}
            <Text
              style={{ color: palette.primary, fontWeight: '700' }}
              onPress={() => navigation.navigate('TermsConditions')}
            >
              Terms & Conditions
            </Text>{' '}
            and{' '}
            <Text
              style={{ color: palette.primary, fontWeight: '700' }}
              onPress={() => navigation.navigate('PrivacyPolicy')}
            >
              Privacy Policy
            </Text>
            .
          </Text>
        </TouchableOpacity>

        {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}

        <PrimaryButton
          label="Create Account & Start Trial"
          variant="success"
          loading={loading}
          onPress={handleRegister}
        />
      </Card>

      <TouchableOpacity onPress={() => navigation.replace('Login')} style={{ alignItems: 'center', padding: 8 }}>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          Already have an account? <Text style={{ color: palette.primary, fontWeight: '700' }}>Sign In</Text>
        </Text>
      </TouchableOpacity>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  phoneRow: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: 1.5 },
  prefix: { paddingHorizontal: spacing.md, paddingVertical: 14, borderRightWidth: 1 },
  input: { flex: 1, fontSize: 16, fontWeight: '600', paddingHorizontal: spacing.md, paddingVertical: 12 },
  pinInput: {
    borderRadius: radius.md,
    borderWidth: 1.5,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 12,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
