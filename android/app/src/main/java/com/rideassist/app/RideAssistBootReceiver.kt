package com.rideassist.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Reconciles companion service flags cleanly after device reboot or app upgrade.
 * Monotonic entitlement leases require re-sync from backend after reboot, so active flags reset safely
 * and the assistant is never silently reactivated against the driver's saved preference.
 */
class RideAssistBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_LOCKED_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            RideNotificationListenerService.cancelAllPendingAlerts()
            RideAssistConfigStore.setAssistantActive(context, false)
            RideAssistConfigStore.setFloatingEnabled(context, false)
        }
    }
}
