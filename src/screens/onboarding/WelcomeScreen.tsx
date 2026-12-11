import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Badge, Card, PrimaryButton, RideAssistLogo, ScreenContainer } from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Welcome'>;

export const WelcomeScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();

  return (
    <ScreenContainer contentStyle={{ justifyContent: 'space-between', flexGrow: 1 }}>
      <View style={{ gap: spacing.lg }}>
        <Card darkNavy style={{ padding: spacing.xl }}>
          <View style={styles.topRow}>
            <RideAssistLogo size={54} />
            <Badge label="24-HR FREE TRIAL" tone="success" />
          </View>
          <Text style={[typography.hero, { color: '#FFFFFF', marginTop: spacing.lg }]}>
            Drive Smarter Across Every Ride App.
          </Text>
          <Text style={[typography.body, { color: '#CBD5E1', marginTop: spacing.sm }]}>
            Filter ride opportunities by your minimum fare across Uber, Rapido, Namma Yatri, Ola,
            and inDrive while keeping 100% manual ride confirmation in the original apps.
          </Text>
        </Card>

        <View style={{ gap: spacing.md }}>
          {[
            {
              icon: 'filter' as const,
              title: 'Minimum Fare Filtering',
              desc: 'Set presets from ₹100 to ₹500 or any custom amount. Only receive alerts when a fare meets your rule.',
            },
            {
              icon: 'layers' as const,
              title: 'Floating Driver Assistant',
              desc: 'Optional draggable overlay stays visible over other apps with quick status and one-tap app switching.',
            },
            {
              icon: 'shield' as const,
              title: 'Safe & Compliant Companion',
              desc: 'Uses explicit Android notification & overlay permissions only. Never simulates taps or auto-accepts rides.',
            },
          ].map((item) => (
            <Card key={item.title} style={styles.featureRow}>
              <View style={[styles.iconBox, { backgroundColor: palette.primaryLight }]}>
                <AppIcon name={item.icon} size={22} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>{item.title}</Text>
                <Text style={[typography.caption, { color: palette.textSecondary, marginTop: 3 }]}>
                  {item.desc}
                </Text>
              </View>
            </Card>
          ))}
        </View>
      </View>

      <View style={{ gap: spacing.md, marginTop: spacing.xl }}>
        <PrimaryButton
          label="Explore Features"
          icon="sparkles"
          onPress={() => navigation.navigate('Onboarding')}
        />
        <PrimaryButton
          label="Already Registered? Sign In"
          variant="outline"
          onPress={() => navigation.navigate('Login')}
        />
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconBox: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
