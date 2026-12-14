import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MainTabParamList } from './types';
import { useTheme } from '../context/ThemeContext';
import { AppIcon } from '../components/AppIcon';
import { HomeDashboardScreen } from '../screens/dashboard/HomeDashboardScreen';
import { RideAssistantScreen } from '../screens/rides/RideAssistantScreen';
import { SubscriptionPlansScreen } from '../screens/subscriptions/SubscriptionPlansScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { FREE_BETA_MODE } from '../constants/config';

const Tab = createBottomTabNavigator<MainTabParamList>();

export const MainTabNavigator: React.FC = () => {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.inactive,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          borderTopWidth: 1,
          height: 60 + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 8,
          elevation: 12,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeDashboardScreen}
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <AppIcon name="home" size={size - 1} color={color} />,
        }}
      />
      {FREE_BETA_MODE ? (
        <Tab.Screen
          name="AssistantTab"
          component={RideAssistantScreen as React.ComponentType<object>}
          options={{
            title: 'Assistant',
            tabBarIcon: ({ color, size }) => <AppIcon name="shield" size={size - 1} color={color} />,
          }}
        />
      ) : (
        <Tab.Screen
          name="SubscriptionTab"
          component={SubscriptionPlansScreen}
          options={{
            title: 'Subscription',
            tabBarIcon: ({ color, size }) => <AppIcon name="crown" size={size - 1} color={color} />,
          }}
        />
      )}
      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <AppIcon name="user" size={size - 1} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
};
