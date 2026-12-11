import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, PrimaryButton, ScreenContainer } from '../../components/UIKit';
import { AppIcon, IconName } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Onboarding'>;

const SLIDES: Array<{ icon: IconName; badge: string; title: string; desc: string; bullets: string[] }> = [
  {
    icon: 'filter',
    badge: 'STEP 1 OF 3',
    title: 'Configure Your Minimum Fare',
    desc: 'Pick ₹100–₹500 presets or enter a custom threshold. RideAssist compares every permitted ride alert against your rule.',
    bullets: [
      'Example: ₹300 minimum ignores ₹150, ₹250, ₹299 alerts',
      'Triggers instant eligible-ride alert for ₹300, ₹350, ₹500+',
      'Adjust your minimum fare anytime in seconds',
    ],
  },
  {
    icon: 'bell',
    badge: 'STEP 2 OF 3',
    title: 'Transparent Permission Model',
    desc: 'RideAssist is an independent companion app—never modifying third-party apps or auto-accepting bookings.',
    bullets: [
      'Monitors Uber, Rapido, Namma Yatri, Ola & inDrive notifications you allow',
      'Optional draggable floating assistant button over other apps',
      'One-tap jump to the official ride app to accept manually',
    ],
  },
  {
    icon: 'crown',
    badge: 'STEP 3 OF 3',
    title: 'Start With a 24-Hour Free Trial',
    desc: 'Create your 4-digit PIN with your mobile number to unlock a 24-hour free trial. Upgrade to ₹199/mo or ₹1,999/yr only when you choose.',
    bullets: [
      'Server-verified trial & subscription status',
      'Buy on the RideAssist website, activate with a 6-digit code',
      'Zero automatic charges without explicit consent',
    ],
  },
];

export const OnboardingScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);
  const [step, setStep] = useState(0);
  const current = SLIDES[step];

  const finish = async (route: 'Register' | 'Login') => {
    await completeOnboarding();
    navigation.replace(route);
  };

  return (
    <ScreenContainer contentStyle={{ justifyContent: 'space-between', flexGrow: 1 }}>
      <View style={styles.topRow}>
        <Text style={[typography.micro, { color: palette.primary }]}>{current.badge}</Text>
        <TouchableOpacity onPress={() => finish('Login')}>
          <Text style={[typography.bodyMedium, { color: palette.textMuted }]}>Skip</Text>
        </TouchableOpacity>
      </View>

      <View style={{ gap: spacing.lg }}>
        <Card darkNavy style={styles.heroCard}>
          <View style={styles.iconRing}>
            <AppIcon name={current.icon} size={42} color="#FFFFFF" />
          </View>
          <Text style={[typography.h1, { color: '#FFFFFF', textAlign: 'center', marginTop: spacing.lg }]}>
            {current.title}
          </Text>
          <Text style={[typography.body, { color: '#CBD5E1', textAlign: 'center', marginTop: spacing.sm }]}>
            {current.desc}
          </Text>
        </Card>

        <Card style={{ gap: spacing.md }}>
          {current.bullets.map((b) => (
            <View key={b} style={styles.bulletRow}>
              <AppIcon name="check-circle" size={18} color={palette.accentGreen} />
              <Text style={[typography.body, { color: palette.textPrimary, flex: 1 }]}>{b}</Text>
            </View>
          ))}
        </Card>
      </View>

      <View style={{ gap: spacing.md }}>
        <View style={styles.dots}>
          {SLIDES.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                {
                  width: i === step ? 26 : 8,
                  backgroundColor: i === step ? palette.primary : palette.border,
                },
              ]}
            />
          ))}
        </View>
        {step < SLIDES.length - 1 ? (
          <PrimaryButton label="Continue" onPress={() => setStep((s) => s + 1)} />
        ) : (
          <View style={{ gap: spacing.sm }}>
            <PrimaryButton
              label="Register Driver Account (24h Free Trial)"
              variant="success"
              onPress={() => finish('Register')}
            />
            <PrimaryButton label="Sign In" variant="outline" onPress={() => finish('Login')} />
          </View>
        )}
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroCard: { alignItems: 'center', paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xl },
  iconRing: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(37, 99, 235, 0.35)',
    borderWidth: 2,
    borderColor: '#3B82F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  dot: { height: 8, borderRadius: radius.pill },
});
