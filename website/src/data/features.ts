import { Activity, BellRing, Gauge, LocateFixed, Route as RouteIcon, Smartphone, TicketCheck, Timer } from 'lucide-react'

export const features = [
  { icon: Gauge, title: 'Intelligent Fare Filtering', text: 'Set your own fare threshold so each incoming request is evaluated consistently.' },
  { icon: RouteIcon, title: 'Minimum Fare Configuration', text: 'Configure the minimum fare you want to see in incoming ride requests.' },
  { icon: LocateFixed, title: 'Pickup Distance Filtering', text: 'Control which requests appear based on your configured pickup distance.' },
  { icon: RouteIcon, title: 'Drop Distance Filtering', text: 'Apply distance preferences for the drop location before making a decision.' },
  { icon: BellRing, title: 'Floating Assistant', text: 'Keep RideAssist controls available while you use compatible ride applications.' },
  { icon: Timer, title: 'Acceptance Timer', text: 'Set a configurable timer that fits the way you review incoming ride requests.' },
  { icon: Smartphone, title: 'Platform Preferences', text: 'Organize your experience across the ride platforms available on your device.' },
  { icon: Activity, title: 'Ride Activity Tracking', text: 'Review activity and recent ride decisions from within your account.' },
  { icon: TicketCheck, title: 'Subscription Management', text: 'Purchase and redeem RideAssist subscriptions through secure activation codes.' },
]

export const steps = [
  ['01', 'Download RideAssist', 'Install the Android APK on your compatible device.'],
  ['02', 'Register your account', 'Sign in or create an account using the existing RideAssist service.'],
  ['03', 'Configure preferences', 'Set fare, distance and timer preferences.'],
  ['04', 'Activate subscription', 'Redeem your verified activation code in the app.'],
] as const

export const platforms = ['Yber', 'Tapido', 'Eola', 'Tamma Yatri', 'onDrive']

export const installSteps = [
  'Download the APK',
  'Open the downloaded file',
  'Allow installation from this source if Android requests it',
  'Install RideAssist',
  'Open the app and log in',
  'Configure required permissions',
  'Activate your subscription',
]
