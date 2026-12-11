# Razorpay Android Checkout SDK
-keep class com.razorpay.** { *; }
-dontwarn com.razorpay.**
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Narrow keep rules for RideAssist Android components & React Native bridge ONLY
# (Business logic classes such as RideAssistFareParser, RideAssistConfigStore,
#  RideAssistSecureKeyManager, and RideAssistServiceStateMachine remain obfuscated in release builds.)
-keep class com.rideassist.app.MainActivity { *; }
-keep class com.rideassist.app.MainApplication { *; }
-keep class com.rideassist.app.RazorpayCheckoutActivity { *; }
-keep class com.rideassist.app.RideAssistForegroundService { *; }
-keep class com.rideassist.app.RideNotificationListenerService { *; }
-keep class com.rideassist.app.RideAssistBootReceiver { *; }
-keep class com.rideassist.app.RideAssistPackage { *; }
-keep class com.rideassist.app.RideAssistModule {
    public <init>(com.facebook.react.bridge.ReactApplicationContext);
    @com.facebook.react.bridge.ReactMethod <methods>;
}
