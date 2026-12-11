package com.rideassist.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Direct NotificationManager alert dispatcher for eligible ride alerts.
 * Honors driver sound and vibration preferences via dedicated API 26+ channels and API 24–25 defaults.
 * Safe on Android 7–15+ background without invoking startForegroundService() from background.
 */
object RideAssistAlertNotifier {
    const val CHANNEL_FOREGROUND = "rideassist_foreground_channel"
    const val CHANNEL_ELIGIBLE_ALERTS = "rideassist_eligible_ride_alerts"
    const val CHANNEL_ELIGIBLE_ALERTS_NO_VIBRATE = "rideassist_eligible_ride_alerts_no_vibrate"
    private const val ALERT_NOTIFICATION_BASE_ID = 4200

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val fgChannel = NotificationChannel(
            CHANNEL_FOREGROUND,
            "RideAssist Companion Service",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Persistent status notification while Floating Assistant is active."
            setShowBadge(false)
        }

        val alertChannel = NotificationChannel(
            CHANNEL_ELIGIBLE_ALERTS,
            "Eligible Ride Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Alerts with vibration when a permitted ride notification meets your minimum fare."
            enableVibration(true)
        }

        val alertNoVibrateChannel = NotificationChannel(
            CHANNEL_ELIGIBLE_ALERTS_NO_VIBRATE,
            "Eligible Ride Alerts (No Vibration)",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Alerts without vibration when vibration alerts are disabled in RideAssist settings."
            enableVibration(false)
            vibrationPattern = longArrayOf(0L)
        }

        nm.createNotificationChannel(fgChannel)
        nm.createNotificationChannel(alertChannel)
        nm.createNotificationChannel(alertNoVibrateChannel)
    }

    fun canPostNotifications(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun postEligibleRideAlert(
        context: Context,
        platformName: String,
        packageName: String,
        fareInr: Double,
        pickupInfo: String?,
        dropInfo: String?
    ): String {
        ensureChannels(context)
        if (!canPostNotifications(context)) {
            RideAssistConfigStore.recordDeliveryDiagnostic(context, "suppressed_permission")
            return "suppressed_permission"
        }
        if (RideAssistConfigStore.isAlertsSnoozed(context)) {
            RideAssistConfigStore.recordDeliveryDiagnostic(context, "suppressed_snoozed")
            return "suppressed_snoozed"
        }
        if (RideAssistConfigStore.isWithinQuietHours(context)) {
            RideAssistConfigStore.recordDeliveryDiagnostic(context, "suppressed_quiet_hours")
            return "suppressed_quiet_hours"
        }

        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
            ?: Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }

        val pendingIntent = PendingIntent.getActivity(
            context,
            packageName.hashCode(),
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val roundedFare = Math.round(fareInr)
        val routeText = when {
            !pickupInfo.isNullOrBlank() && !dropInfo.isNullOrBlank() -> "$pickupInfo → $dropInfo"
            !pickupInfo.isNullOrBlank() -> pickupInfo
            else -> "Tap to open $platformName and review manually."
        }

        val soundEnabled = RideAssistConfigStore.isSoundEnabled(context)
        val vibrationEnabled = RideAssistConfigStore.isVibrationEnabled(context)
        val lockscreenPrivacy = RideAssistConfigStore.isLockscreenPrivacyEnabled(context)
        val channelId = if (vibrationEnabled) CHANNEL_ELIGIBLE_ALERTS else CHANNEL_ELIGIBLE_ALERTS_NO_VIBRATE

        val builder = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Eligible Ride: ₹$roundedFare • $platformName")
            .setContentText(routeText)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        if (lockscreenPrivacy) {
            val publicVersion = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_launcher_foreground)
                .setContentTitle("RideAssist Alert")
                .setContentText("New eligible ride opportunity available. Unlock to review.")
                .build()
            builder.setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            builder.setPublicVersion(publicVersion)
        } else {
            builder.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        }

        if (!soundEnabled && !vibrationEnabled) {
            builder.setSilent(true)
        } else {
            if (!soundEnabled) {
                builder.setSound(null)
            }
            if (!vibrationEnabled) {
                builder.setVibrate(longArrayOf(0L))
            }
        }

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(ALERT_NOTIFICATION_BASE_ID + (platformName.hashCode() and 0xFF), builder.build())
        RideAssistConfigStore.recordDeliveryDiagnostic(context, "delivered")
        return "delivered"
    }
}
