import { UserSubscription } from '../types';

export type RootStackParamList = {
  Splash: undefined;
  Welcome: undefined;
  Onboarding: undefined;
  Login: undefined;
  Register: undefined;
  DriverProfileSetup: { isEditing?: boolean } | undefined;
  MainTabs: undefined;
  RideAssistant: undefined;
  FareFilter: { activationFlow?: boolean } | undefined;
  FloatingAssistant: undefined;
  PlatformManagement: undefined;
  RideActivity: undefined;
  OpportunityDetail: { opportunityId: string };
  Analytics: undefined;
  SubscriptionPlans: undefined;
  /** Enter the 6-digit code bought on the RideAssist website */
  RedeemCoupon: undefined;
  SubscriptionSuccess: {
    subscription: UserSubscription;
    /** 'failed' = active on the account but this device could not verify the signed entitlement */
    deviceEntitlement?: 'verified' | 'failed' | 'not_applicable';
  };
  PaymentHistory: undefined;
  Settings: undefined;
  HelpSupport: undefined;
  PrivacyPolicy: undefined;
  TermsConditions: undefined;
};

export type MainTabParamList = {
  HomeTab: undefined;
  SubscriptionTab: undefined;
  ProfileTab: undefined;
};
