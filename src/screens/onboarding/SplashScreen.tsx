import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { RideAssistLogo } from '../../components/UIKit';
import { useAppStore } from '../../store/useAppStore';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

export const SplashScreen: React.FC<Props> = ({ navigation }) => {
  const bootstrapping = useAppStore((s) => s.bootstrapping);
  const onboardingCompleted = useAppStore((s) => s.onboardingCompleted);
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const user = useAppStore((s) => s.user);
  const scale = useRef(new Animated.Value(0.8)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 6, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 550, useNativeDriver: true }),
    ]).start();
  }, [opacity, scale]);

  useEffect(() => {
    if (bootstrapping) return;
    const timer = setTimeout(() => {
      if (isAuthenticated && user) {
        navigation.replace(user.profileCompleted ? 'MainTabs' : 'DriverProfileSetup');
      } else if (!onboardingCompleted) {
        navigation.replace('Welcome');
      } else {
        navigation.replace('Login');
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [bootstrapping, isAuthenticated, navigation, onboardingCompleted, user]);

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.center, { opacity, transform: [{ scale }] }]}>
        <RideAssistLogo size={96} />
        <Text style={styles.brand}>RideAssist</Text>
        <Text style={styles.tagline}>Smart Driver Companion & Fare Filter</Text>
      </Animated.View>
      <Text style={styles.footer}>Built for India&apos;s Multi-App Drivers</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#061021',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  center: { alignItems: 'center' },
  brand: { color: '#FFFFFF', fontSize: 32, fontWeight: '800', marginTop: 18, letterSpacing: -0.5 },
  tagline: { color: '#93C5FD', fontSize: 14, fontWeight: '600', marginTop: 6 },
  footer: { position: 'absolute', bottom: 40, color: '#64748B', fontSize: 12, fontWeight: '600' },
});
