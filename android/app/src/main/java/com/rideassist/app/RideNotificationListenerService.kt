package com.rideassist.app

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.bridge.Arguments
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * Permitted Android NotificationListenerService for companion ride fare & route filtering.
 * Strictly reads notifications only from driver-enabled packages while active and server-entitled.
 *
 * Phase 1 hardening:
 * - Supports Uber, Rapido (+ alias), Ola, Namma Yatri, inDrive, and Porter Partner.
 * - Handles notification updates, removals (cancelling pending delayed alerts), and grouped summaries.
 * - Cancels all pending delayed alerts immediately when assistant is turned OFF.
 * - Records strictly sanitized diagnostic counters (zero raw notification content or PII logged).
 * - Never simulates taps, never uses AccessibilityService, and never auto-accepts rides.
 */
class RideNotificationListenerService : NotificationListenerService() {
    companion object {
        @Volatile
        var isListenerConnected: Boolean = false
            private set

        @Volatile
        private var activeListener: RideNotificationListenerService? = null

        @Volatile
        private var lastRebindRequestElapsedMs: Long = 0L

        private const val REBIND_THROTTLE_MS = 10_000L

        /**
         * Requests Android's NotificationManagerService (API 24+ official framework API) to rebind
         * RideNotificationListenerService when notification access is granted but unbound
         * (e.g., after APK upgrade or OS background reclaim on Xiaomi HyperOS / Android 16).
         * Never bypasses Android restrictions; throttled to avoid binder churn.
         */
        fun requestRebindSafely(context: Context, force: Boolean = false): Boolean {
            if (isListenerConnected) return true
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
            val nowElapsed = SystemClock.elapsedRealtime()
            if (!force && lastRebindRequestElapsedMs > 0L && (nowElapsed - lastRebindRequestElapsedMs) < REBIND_THROTTLE_MS) {
                return false
            }
            return try {
                lastRebindRequestElapsedMs = nowElapsed
                val component = ComponentName(context.applicationContext, RideNotificationListenerService::class.java)
                requestRebind(component)
                true
            } catch (_: Exception) {
                false
            }
        }

        /**
         * Immediately cancels all pending delayed alert runnables (called when assistant turns OFF,
         * entitlement expires, or device reboots).
         */
        fun cancelAllPendingAlerts() {
            activeListener?.cancelPendingAlertsInternal()
        }
    }

    private val deduplicator = OpportunityEventDeduplicator(dedupeWindowMs = 30_000L, maxTrackedEntries = 256)
    private val pendingAlertsByKey = ConcurrentHashMap<String, Runnable>()
    private val dispatchHandler = Handler(Looper.getMainLooper())

    private fun cancelPendingAlertsInternal() {
        val keys = pendingAlertsByKey.keys.toList()
        for (k in keys) {
            pendingAlertsByKey.remove(k)?.let { runnable ->
                dispatchHandler.removeCallbacks(runnable)
            }
        }
        dispatchHandler.removeCallbacksAndMessages(null)
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        activeListener = this
        isListenerConnected = true
        emitListenerConnectionState(true)
    }

    override fun onListenerDisconnected() {
        isListenerConnected = false
        cancelPendingAlertsInternal()
        emitListenerConnectionState(false)
        if (activeListener === this) {
            activeListener = null
        }
        super.onListenerDisconnected()
        // OEM battery managers (HyperOS, ColorOS, FuntouchOS) unbind listeners in the background. Ask the system
        // to rebind (official API, throttled); this only works while notification access is still granted.
        if (RideAssistConfigStore.isAssistantActive(this)) {
            requestRebindSafely(applicationContext, force = true)
        }
    }

    private fun emitListenerConnectionState(connected: Boolean) {
        try {
            val map = Arguments.createMap().apply {
                putBoolean("connected", connected)
            }
            RideAssistEventBus.emit("RideAssistListenerStateChanged", map)
        } catch (_: Exception) {
            // React context may not be attached in background
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        val key = sbn?.key ?: return
        sbn.packageName?.let { RideOfferLauncher.store.forgetOffer(it, key) }
        deduplicator.removeKey(key)
        RideDetectionEngine.removeNotificationKey(key)
        pendingAlertsByKey.remove(key)?.let { runnable ->
            dispatchHandler.removeCallbacks(runnable)
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg == packageName) return

        // Ignore ongoing status notifications & group summaries
        val flags = sbn.notification.flags
        if ((flags and Notification.FLAG_ONGOING_EVENT) != 0) return
        if ((flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        if (!RideAssistConfigStore.isAssistantActive(this)) return
        if (RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(this)) return
        if (!RideAssistConfigStore.hasValidEntitlement(this)) {
            cancelPendingAlertsInternal()
            RideAssistConfigStore.setAssistantActive(this, false)
            if (RideAssistForegroundService.isRunning) {
                stopService(Intent(this, RideAssistForegroundService::class.java))
            }
            return
        }

        val enabledPackages = RideAssistConfigStore.getEnabledPackages(this)
        if (!RideAssistFareParser.matchesEnabledPackages(pkg, enabledPackages)) return

        val extras = sbn.notification.extras
        val title = extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val bigText = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val regularText = extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val subText = extras?.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()
        val summaryText = extras?.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString()
        val tickerText = sbn.notification.tickerText?.toString()
        val textLines = extras?.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotEmpty() } }
            ?.joinToString("\n")

        val bodyParts = linkedSetOf<String>()
        (bigText?.takeIf { it.isNotBlank() } ?: regularText?.takeIf { it.isNotBlank() })?.let { bodyParts.add(it.trim()) }
        textLines?.takeIf { it.isNotBlank() }?.let { bodyParts.add(it.trim()) }
        subText?.takeIf { it.isNotBlank() }?.let { bodyParts.add(it.trim()) }
        summaryText?.takeIf { it.isNotBlank() }?.let { bodyParts.add(it.trim()) }
        if (bodyParts.isEmpty()) {
            tickerText?.takeIf { it.isNotBlank() }?.let { bodyParts.add(it.trim()) }
        }
        val combinedBody = bodyParts.joinToString("\n").ifBlank { null }

        val now = System.currentTimeMillis()
        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val comparisonMethod = RideAssistConfigStore.getComparisonMethod(this)
        val delaySeconds = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val locationFilterEnabled = RideAssistConfigStore.isLocationFilterEnabled(this)
        val fromLocation = RideAssistConfigStore.getFromLocation(this)
        val toLocation = RideAssistConfigStore.getToLocation(this)

        // Minimum-fare detection path: parse the notification, then compare against the driver's minimum fare.
        val parsed = RideAssistFareParser.parseNotification(
            packageName = pkg,
            title = title,
            body = combinedBody,
            timestampMs = now,
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation
        )

        val fareInr = parsed.detectedFareInr
        if (fareInr == null) {
            RideAssistConfigStore.recordDiagnosticEvent(this, parsed.parsingStatus, parsed.platformSlug, now)
            return
        }
        val farePaise = RideAssistFareParser.toPaise(fareInr)
        val metrics = RideAssistFareParser.parserForPackage(pkg).extractMetrics(title, combinedBody)

        val detectionResult = RideDetectionEngine.processCandidate(
            packageName = pkg,
            title = title,
            body = combinedBody,
            source = DetectionSource.NOTIFICATION,
            sourceKey = sbn.key,
            postTimeMs = sbn.postTime,
            nowMs = now,
            minimumFareInr = minFare,
            comparisonMethod = comparisonMethod,
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation,
            hasAcceptAction = false,
            acceptActionLabel = null,
            screenType = ScreenInspectionType.NOTIFICATION_ONLY
        )
        if (detectionResult.duplicate || detectionResult.alreadyAlerted) {
            RideAssistConfigStore.recordDiagnosticEvent(
                this,
                ParsingStatus.DUPLICATE_NOTIFICATION,
                parsed.platformSlug,
                now
            )
            return
        }
        val fingerprint = detectionResult.request?.requestId ?: deduplicator.computeStableFingerprint(
            platformSlug = parsed.platformSlug,
            farePaise = farePaise,
            pickupLocation = parsed.pickupLocation,
            destinationLocation = parsed.destinationLocation,
            distanceKm = metrics.tripDistanceKm
        )

        RideAssistConfigStore.recordDiagnosticEvent(this, parsed.parsingStatus, parsed.platformSlug, now)

        // Keep the ride app's own tap target so "Open offer" lands on this offer (driver still taps Accept).
        RideOfferLauncher.remember(pkg, sbn.key ?: fingerprint, sbn.notification.contentIntent, now)
        val finalEligible = detectionResult.request?.isEligible == true

        val eventPayload = Arguments.createMap().apply {
            putString("platformSlug", parsed.platformSlug)
            putString("platformName", parsed.platformName)
            putString("packageName", pkg)
            putString("sourceType", "notification")
            putDouble("detectedFareInr", fareInr)
            putDouble("detectedFarePaise", farePaise.toDouble())
            putString("currency", parsed.currency)
            putInt("appliedMinimumFareInr", minFare)
            putString("appliedComparisonMethod", comparisonMethod)
            putString("routeMatchStatus", parsed.routeMatchStatus.wireValue)
            putString("parsingStatus", parsed.parsingStatus.wireValue)
            putDouble("extractionConfidence", parsed.extractionConfidence)
            putInt("notificationDelaySeconds", delaySeconds)
            putBoolean("isEligible", finalEligible)
            putBoolean("shouldAlertDriver", finalEligible)
            if (title != null) putString("rawTitle", title)
            if (combinedBody != null) putString("rawBody", combinedBody)
            if (parsed.pickupLocation != null) putString("pickupInfo", parsed.pickupLocation)
            if (parsed.destinationLocation != null) putString("dropInfo", parsed.destinationLocation)
            if (metrics.tripDistanceKm != null) putDouble("estimatedDistanceKm", metrics.tripDistanceKm)
            if (metrics.tripDurationMin != null) putInt("estimatedDurationMin", metrics.tripDurationMin)
            putString("dedupeKey", fingerprint)
            putString("notificationTimestamp", parsed.notificationTimestamp)
            putString("receivedAt", parsed.notificationTimestamp)
        }
        RideAssistEventBus.emit("RideAssistNotificationDetected", eventPayload)

        val notifKey = sbn.key ?: fingerprint
        // If this notification updated an existing key, cancel any previous pending alert before scheduling
        pendingAlertsByKey.remove(notifKey)?.let { prev ->
            dispatchHandler.removeCallbacks(prev)
        }

        if (finalEligible) {
            val delayMs = delaySeconds.coerceIn(1, 5) * 1000L
            lateinit var scheduledRunnable: Runnable
            scheduledRunnable = Runnable {
                pendingAlertsByKey.remove(notifKey, scheduledRunnable)
                if (!RideAssistConfigStore.isAssistantActive(this)) {
                    RideAssistConfigStore.recordDeliveryDiagnostic(this, "cancelled_assistant_off")
                    return@Runnable
                }
                if (!RideAssistConfigStore.hasValidEntitlement(this)) return@Runnable

                val deliveryResult = RideAssistAlertNotifier.postEligibleRideAlert(
                    context = this,
                    platformName = parsed.platformName,
                    packageName = pkg,
                    fareInr = fareInr,
                    pickupInfo = parsed.pickupLocation,
                    dropInfo = parsed.destinationLocation
                )

                if (deliveryResult == "delivered") {
                    RideAssistSpeechAndHapticManager.vibrate(this, HapticPattern.ELIGIBLE_RIDE)
                    detectionResult.request?.let { activeReq ->
                        val spoken = RideDetectionEngine.formatSpokenSummary(activeReq)
                        RideAssistSpeechAndHapticManager.announceForTalkBack(this, spoken)
                        RideAssistSpeechAndHapticManager.speak(this, spoken)
                    }
                    RideAssistForegroundService.dispatchAlertToRunningOverlay(
                        platformName = parsed.platformName,
                        packageName = pkg,
                        fareInr = fareInr,
                        pickupInfo = parsed.pickupLocation,
                        dropInfo = parsed.destinationLocation
                    )
                }
            }
            pendingAlertsByKey[notifKey] = scheduledRunnable
            // Non-blocking scheduled alert dispatch: never blocks NotificationListenerService binder thread
            dispatchHandler.postDelayed(scheduledRunnable, delayMs)
        }
    }

    override fun onDestroy() {
        isListenerConnected = false
        cancelPendingAlertsInternal()
        if (activeListener === this) {
            activeListener = null
        }
        super.onDestroy()
    }
}
