import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { FareComparisonMethod } from '../types';
import { formatComparisonSymbol, formatInr } from '../utils/fareFilter';
import { AppIcon } from './AppIcon';

interface AssistantPowerButtonProps {
  active: boolean;
  loading?: boolean;
  onPress: () => void;
  minimumFareInr: number;
  comparisonMethod?: FareComparisonMethod;
  delaySeconds?: number;
}

export const AssistantPowerButton: React.FC<AssistantPowerButtonProps> = ({
  active,
  loading,
  onPress,
  minimumFareInr,
  comparisonMethod = 'gte',
  delaySeconds = 1,
}) => {
  const { palette } = useTheme();
  const glowAnim = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (active) {
      // Calm, non-distracting subtle glow breathing while active
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(glowAnim, {
            toValue: 1,
            duration: 1800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(glowAnim, {
            toValue: 0,
            duration: 1800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
    glowAnim.setValue(0);
    return undefined;
  }, [active, glowAnim]);

  const haloScale = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.08],
  });
  const haloOpacity = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.22, 0.42],
  });

  const opSymbol = formatComparisonSymbol(comparisonMethod);
  const buttonBg = active ? palette.accentGreen : '#0B1A33';
  const borderCol = active ? '#34D399' : '#2563EB';
  const haloBg = active ? 'rgba(16, 185, 129, 0.28)' : 'rgba(37, 99, 235, 0.16)';

  return (
    <View style={styles.wrapper}>
      <View style={styles.circleHost}>
        <Animated.View
          style={[
            styles.glowHalo,
            {
              backgroundColor: haloBg,
              transform: [{ scale: active ? haloScale : 1 }],
              opacity: active ? haloOpacity : 0.65,
            },
          ]}
        />

        <Animated.View style={{ transform: [{ scale: pressScale }] }}>
          <Pressable
            onPress={onPress}
            disabled={loading}
            onPressIn={() => {
              Animated.spring(pressScale, {
                toValue: 0.95,
                speed: 28,
                bounciness: 4,
                useNativeDriver: true,
              }).start();
            }}
            onPressOut={() => {
              Animated.spring(pressScale, {
                toValue: 1,
                speed: 22,
                bounciness: 6,
                useNativeDriver: true,
              }).start();
            }}
            style={[
              styles.coreButton,
              {
                backgroundColor: buttonBg,
                borderColor: borderCol,
                shadowColor: active ? palette.accentGreen : '#2563EB',
              },
            ]}
            accessibilityRole="switch"
            accessibilityState={{ checked: active }}
            accessibilityLabel={
              active
                ? 'Assistant active, tap to stop monitoring'
                : 'Assistant off, tap to configure fare filter and activate'
            }
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" size="large" />
            ) : (
              <>
                <View style={[styles.iconCircle, { backgroundColor: active ? 'rgba(255,255,255,0.22)' : 'rgba(37,99,235,0.28)' }]}>
                  <AppIcon name="power" size={34} color="#FFFFFF" strokeWidth={2.5} />
                </View>
                <Text style={styles.statusLabel}>
                  {active ? 'ASSISTANT ACTIVE' : 'ASSISTANT OFF'}
                </Text>
                <Text style={styles.subLabel}>
                  {active
                    ? `${opSymbol} ${formatInr(minimumFareInr)} • ${delaySeconds}s delay`
                    : 'Tap to Configure & Start'}
                </Text>
              </>
            )}
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  circleHost: { width: 224, height: 224, alignItems: 'center', justifyContent: 'center' },
  glowHalo: {
    position: 'absolute',
    width: 214,
    height: 214,
    borderRadius: 107,
  },
  coreButton: {
    width: 186,
    height: 186,
    borderRadius: 93,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 14,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  statusLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.7,
    textAlign: 'center',
  },
  subLabel: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center',
  },
});
