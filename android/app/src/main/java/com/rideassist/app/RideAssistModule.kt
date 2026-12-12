package com.rideassist.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener

class RideAssistModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQUEST_POST_NOTIFICATIONS = 9043
        private const val REQUEST_LOCATION_PERMISSION = 9044
        private const val REQUEST_AUDIO_PERMISSION = 9045
    }

    private val ioExecutor = Executors.newSingleThreadExecutor()

    init {
        RideAssistEventBus.attach(reactContext)
    }

    override fun getName(): String = "RideAssistModule"

    override fun invalidate() {
        RideAssistEventBus.detach()
        ioExecutor.shutdownNow()
        super.invalidate()
    }

    private fun isNotificationListenerEnabled(): Boolean {
        val flat = Settings.Secure.getString(reactContext.contentResolver, "enabled_notification_listeners")
            ?: return false
        val expected = ComponentName(reactContext, RideNotificationListenerService::class.java).flattenToString()
        return flat.split(":").any { it.equals(expected, ignoreCase = true) }
    }

    @ReactMethod
    fun getAppConfig(promise: Promise) {
        val map = Arguments.createMap().apply {
            putString("apiBaseUrl", BuildConfig.API_BASE_URL)
            putString("appEnv", BuildConfig.APP_ENV)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun getDeviceId(promise: Promise) {
        val androidId = Settings.Secure.getString(reactContext.contentResolver, Settings.Secure.ANDROID_ID)
            ?.takeIf { it.isNotBlank() }
            ?: run {
                // Never a shared constant: that merged every such device into one guest account.
                val p = reactContext.getSharedPreferences("rideassist_device", android.content.Context.MODE_PRIVATE)
                p.getString("install_id", null) ?: java.util.UUID.randomUUID().toString().also {
                    p.edit().putString("install_id", it).apply()
                }
            }
        promise.resolve(androidId)
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    @ReactMethod
    fun getPermissionStatus(promise: Promise) {
        val listenerGranted = isNotificationListenerEnabled()
        val listenerConnected = RideNotificationListenerService.isListenerConnected
        val entitlementValid = RideAssistConfigStore.hasValidEntitlement(reactContext)
        val storedActive = RideAssistConfigStore.isAssistantActive(reactContext)
        val overlayGranted = Settings.canDrawOverlays(reactContext)
        val overlayRunning = RideAssistForegroundService.isRunning

        val decision = RideAssistServiceStateMachine.evaluateAssistantOperationalState(
            storedActive = storedActive,
            listenerGranted = listenerGranted,
            listenerConnected = listenerConnected,
            entitlementValid = entitlementValid,
            overlayPermissionGranted = overlayGranted,
            overlayRunning = overlayRunning
        )

        if (decision.shouldClearStaleActiveFlag) {
            RideAssistConfigStore.setAssistantActive(reactContext, false)
            RideNotificationListenerService.cancelAllPendingAlerts()
        }
        if (decision.shouldStopFloatingOverlay) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        if (decision.shouldRequestListenerRebind) {
            RideNotificationListenerService.requestRebindSafely(reactContext, force = false)
        }

        val map = Arguments.createMap().apply {
            putBoolean("overlayPermissionGranted", overlayGranted)
            putBoolean("notificationListenerGranted", listenerGranted)
            putBoolean("notificationListenerConnected", listenerConnected)
            putBoolean("accessibilityServiceGranted", RideAssistAccessibilityService.isEnabledInSettings(reactContext))
            putBoolean("accessibilityServiceConnected", RideAssistAccessibilityService.isServiceConnected)
            putMap("accessibilityCoverage", Arguments.createMap().apply {
                val tally = RideAssistConfigStore.getAccessibilityCoverage(reactContext)
                putInt("standard", tally.standard)
                putInt("custom", tally.custom)
                putInt("protectedOrEmpty", tally.protectedOrEmpty)
                putInt("total", tally.total)
                tally.readableRatio?.let { putDouble("readableRatio", it) }
                putBoolean("coverageDegraded", tally.coverageDegraded())
            })
            putBoolean("audioPermissionGranted", RideAssistVoiceConfirmationManager.hasAudioPermission(reactContext))
            putBoolean("talkBackEnabled", RideAssistSpeechAndHapticManager.isTalkBackActive(reactContext))
            putBoolean("emergencyStopped", RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(reactContext))
            putBoolean("autoAcceptAuthorized", RideAssistConfigStore.isAutoAcceptAuthorized(reactContext))
            // Platforms with a registered, evidence-backed acceptance integration (empty today).
            putArray("autoAcceptAuthorizedPlatforms", Arguments.createArray().apply {
                AuthorizedPlatformBoundary.getCapabilityRegistry()
                    .filter { AuthorizedPlatformBoundary.autoAcceptSupport(it.platformSlug) == "AUTHORIZED" }
                    .forEach { pushString(it.platformSlug) }
            })
            SmartMatchState.lastDecision?.let { putString("lastMatchDecision", it.name) }
            SmartMatchState.lastReason?.let { putString("lastMatchReason", it) }
            SmartMatchState.lastAutoAcceptStatus?.let { putString("lastAutoAcceptStatus", it.name) }
            SmartMatchState.lastFareInr?.let { putDouble("lastDetectedFareInr", it) }
            putBoolean("voiceAnnouncementsEnabled", RideAssistConfigStore.isVoiceAnnouncementsEnabled(reactContext))
            putBoolean("voiceConfirmationEnabled", RideAssistConfigStore.isVoiceConfirmationEnabled(reactContext))
            putBoolean("accessibilityConsentAccepted", RideAssistConfigStore.isAccessibilityConsentAccepted(reactContext))
            putBoolean("postNotificationsGranted", RideAssistAlertNotifier.canPostNotifications(reactContext))
            putBoolean("locationPermissionGranted", hasLocationPermission())
            putBoolean("floatingServiceRunning", RideAssistForegroundService.isRunning)
            putBoolean("assistantServiceActive", decision.effectiveAssistantActive)
            putString("operationalState", decision.status.wireValue)
            putBoolean("entitlementValid", entitlementValid)
            putBoolean("withinFirst24Hours", RideAssistConfigStore.isWithinFirst24Hours(reactContext))
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun requestNotificationListenerRebind(promise: Promise) {
        if (!isNotificationListenerEnabled()) {
            promise.resolve(false)
            return
        }
        val requested = RideNotificationListenerService.requestRebindSafely(reactContext, force = true)
        promise.resolve(requested)
    }

    @ReactMethod
    fun setActiveUserId(userId: String?, promise: Promise) {
        RideAssistConfigStore.setActiveUserId(reactContext, userId)
        if (userId.isNullOrBlank() && RideAssistForegroundService.isRunning) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun getDiagnosticSummary(promise: Promise) {
        val summary = RideAssistConfigStore.getDiagnosticSummary(reactContext)
        val map = Arguments.createMap().apply {
            putInt("validCount", summary.validCount)
            putInt("incompleteCount", summary.incompleteCount)
            putInt("unsupportedCount", summary.unsupportedCount)
            putInt("promotionalCount", summary.promotionalCount)
            putInt("invalidFareCount", summary.invalidFareCount)
            putInt("duplicateCount", summary.duplicateCount)
            if (summary.lastStatus != null) putString("lastStatus", summary.lastStatus) else putNull("lastStatus")
            if (summary.lastPlatformSlug != null) putString("lastPlatformSlug", summary.lastPlatformSlug) else putNull("lastPlatformSlug")
            putDouble("lastTimestampMs", summary.lastTimestampMs.toDouble())
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun requestLocationPermission(promise: Promise) {
        if (hasLocationPermission()) {
            promise.resolve(true)
            return
        }
        val activity = currentActivity
        if (activity is PermissionAwareActivity) {
            val resolved = AtomicBoolean(false)
            val listener = PermissionListener { requestCode, _, grantResults ->
                if (requestCode != REQUEST_LOCATION_PERMISSION) return@PermissionListener false
                val granted = grantResults.any { it == PackageManager.PERMISSION_GRANTED } || hasLocationPermission()
                if (resolved.compareAndSet(false, true)) {
                    promise.resolve(granted)
                }
                true
            }
            activity.requestPermissions(
                arrayOf(
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ),
                REQUEST_LOCATION_PERMISSION,
                listener
            )
        } else if (activity != null) {
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ),
                REQUEST_LOCATION_PERMISSION
            )
            promise.resolve(hasLocationPermission())
        } else {
            promise.resolve(false)
        }
    }

    /**
     * One-shot current location lookup executed ONLY when explicitly requested by the driver
     * after location permission is granted. Requests a fresh fix off the RN thread when cached
     * location is missing or stale (> 5 min), runs reverse Geocoder off the main thread, and
     * never inserts unmatchable coordinate text.
     */
    @SuppressLint("MissingPermission")
    @ReactMethod
    fun getCurrentLocationName(promise: Promise) {
        if (!hasLocationPermission()) {
            promise.reject("LOCATION_PERMISSION_REQUIRED", "Grant location permission to use your current location.")
            return
        }

        val resolved = AtomicBoolean(false)
        fun finishWithLocation(loc: Location?) {
            if (loc == null) {
                if (resolved.compareAndSet(false, true)) {
                    promise.reject(
                        "LOCATION_UNAVAILABLE",
                        "Current GPS fix is not yet available. Ensure device Location/GPS is enabled or type your area manually."
                    )
                }
                return
            }
            ioExecutor.execute {
                var label: String? = null
                try {
                    if (Geocoder.isPresent()) {
                        val geocoder = Geocoder(reactContext, Locale.getDefault())
                        @Suppress("DEPRECATION")
                        val addresses = geocoder.getFromLocation(loc.latitude, loc.longitude, 1)
                        val addr = addresses?.firstOrNull()
                        if (addr != null) {
                            val parts = listOfNotNull(
                                addr.subLocality?.takeIf { it.isNotBlank() },
                                addr.locality?.takeIf { it.isNotBlank() },
                                addr.subAdminArea?.takeIf { it.isNotBlank() }
                            ).distinct()
                            if (parts.isNotEmpty()) {
                                label = parts.joinToString(", ")
                            }
                        }
                    }
                } catch (_: Exception) {
                    label = null
                }

                if (resolved.compareAndSet(false, true)) {
                    if (!label.isNullOrBlank()) {
                        promise.resolve(label)
                    } else {
                        promise.reject(
                            "LOCATION_GEOCODE_UNAVAILABLE",
                            "GPS fix found, but area name could not be resolved offline. Please type your pickup or destination locality manually."
                        )
                    }
                }
            }
        }

        try {
            val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            val nowMs = System.currentTimeMillis()
            val maxAgeMs = 5 * 60 * 1000L
            val providers = listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
            )
            var bestFresh: Location? = null
            for (provider in providers) {
                if (!lm.isProviderEnabled(provider)) continue
                val loc = try { lm.getLastKnownLocation(provider) } catch (_: Exception) { null }
                if (loc != null && (nowMs - loc.time) <= maxAgeMs) {
                    if (bestFresh == null || loc.accuracy < bestFresh.accuracy) {
                        bestFresh = loc
                    }
                }
            }

            if (bestFresh != null) {
                finishWithLocation(bestFresh)
                return
            }

            val activeProvider = when {
                lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
                lm.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
                else -> null
            }
            if (activeProvider == null) {
                finishWithLocation(null)
                return
            }

            val mainHandler = Handler(Looper.getMainLooper())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val cancelSignal = CancellationSignal()
                mainHandler.postDelayed({
                    if (!resolved.get()) {
                        cancelSignal.cancel()
                        finishWithLocation(null)
                    }
                }, 8000L)
                lm.getCurrentLocation(activeProvider, cancelSignal, ioExecutor) { location ->
                    finishWithLocation(location)
                }
            } else {
                val listener = object : LocationListener {
                    override fun onLocationChanged(location: Location) {
                        try { lm.removeUpdates(this) } catch (_: Exception) {}
                        finishWithLocation(location)
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                    override fun onProviderEnabled(provider: String) {}
                    override fun onProviderDisabled(provider: String) {}
                }
                mainHandler.post {
                    try {
                        @Suppress("DEPRECATION")
                        lm.requestSingleUpdate(activeProvider, listener, Looper.getMainLooper())
                        mainHandler.postDelayed({
                            if (!resolved.get()) {
                                try { lm.removeUpdates(listener) } catch (_: Exception) {}
                                finishWithLocation(null)
                            }
                        }, 8000L)
                    } catch (_: Exception) {
                        finishWithLocation(null)
                    }
                }
            }
        } catch (ex: Exception) {
            if (resolved.compareAndSet(false, true)) {
                promise.reject("LOCATION_ERROR", ex.message ?: "Unable to read current location.")
            }
        }
    }

    @ReactMethod
    fun requestOverlayPermission(promise: Promise) {
        if (Settings.canDrawOverlays(reactContext)) {
            promise.resolve(true)
            return
        }
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${reactContext.packageName}")
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        reactContext.startActivity(intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun openNotificationListenerSettings(promise: Promise) {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun openAccessibilitySettings(promise: Promise) {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun requestAudioPermission(promise: Promise) {
        if (RideAssistVoiceConfirmationManager.hasAudioPermission(reactContext)) {
            promise.resolve(true)
            return
        }
        val activity = currentActivity
        if (activity is PermissionAwareActivity) {
            val resolved = AtomicBoolean(false)
            val listener = PermissionListener { requestCode, _, grantResults ->
                if (requestCode != REQUEST_AUDIO_PERMISSION) return@PermissionListener false
                val granted = grantResults.any { it == PackageManager.PERMISSION_GRANTED } ||
                    RideAssistVoiceConfirmationManager.hasAudioPermission(reactContext)
                if (resolved.compareAndSet(false, true)) {
                    promise.resolve(granted)
                }
                true
            }
            activity.requestPermissions(
                arrayOf(Manifest.permission.RECORD_AUDIO),
                REQUEST_AUDIO_PERMISSION,
                listener
            )
        } else if (activity != null) {
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.RECORD_AUDIO),
                REQUEST_AUDIO_PERMISSION
            )
            promise.resolve(RideAssistVoiceConfirmationManager.hasAudioPermission(reactContext))
        } else {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun triggerEmergencyStop(promise: Promise) {
        RideAssistAccessibilityService.triggerEmergencyStop(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun clearEmergencyStop(promise: Promise) {
        RideAssistAccessibilityService.clearEmergencyStop(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun speakAnnouncement(text: String, promise: Promise) {
        RideAssistSpeechAndHapticManager.speak(reactContext, text)
        promise.resolve(true)
    }

    @ReactMethod
    fun getCurrentRideState(promise: Promise) {
        val req = RideDetectionEngine.getCurrentRequest()
        val map = Arguments.createMap().apply {
            putBoolean("emergencyStopped", RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(reactContext))
            if (req != null) {
                putString("requestId", req.requestId)
                putString("platformName", req.platformName)
                putString("packageName", req.packageName)
                putDouble("fareInr", req.fareInr)
                putString("state", req.state.wireValue)
                putString("stateReason", req.stateReason)
                putString("source", req.source.wireValue)
                putString("screenType", req.screenType.wireValue)
                putBoolean("hasAcceptAction", req.hasAcceptAction)
            } else {
                putString("state", RideRequestState.IDLE.wireValue)
            }
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun requestPostNotificationsPermission(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || RideAssistAlertNotifier.canPostNotifications(reactContext)) {
            promise.resolve(true)
            return
        }
        val activity = currentActivity
        if (activity is PermissionAwareActivity) {
            val resolved = AtomicBoolean(false)
            val listener = PermissionListener { requestCode, _, grantResults ->
                if (requestCode != REQUEST_POST_NOTIFICATIONS) return@PermissionListener false
                val granted = grantResults.any { it == PackageManager.PERMISSION_GRANTED } ||
                    RideAssistAlertNotifier.canPostNotifications(reactContext)
                if (resolved.compareAndSet(false, true)) {
                    promise.resolve(granted)
                }
                true
            }
            activity.requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_POST_NOTIFICATIONS,
                listener
            )
        } else if (activity != null) {
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_POST_NOTIFICATIONS
            )
            promise.resolve(RideAssistAlertNotifier.canPostNotifications(reactContext))
        } else {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun syncAssistantConfig(config: ReadableMap, promise: Promise) {
        val minFare = if (config.hasKey("minimumFareInr")) config.getInt("minimumFareInr") else 300
        val maxFare = if (config.hasKey("maximumFareInr") && !config.isNull("maximumFareInr")) {
            config.getInt("maximumFareInr").takeIf { it > 0 }
        } else null
        val minFarePerKm = if (config.hasKey("minimumFarePerKmInr") && !config.isNull("minimumFarePerKmInr")) {
            config.getDouble("minimumFarePerKmInr").takeIf { it > 0.0 }
        } else null
        val maxDistanceKm = if (config.hasKey("maxDistanceKm") && !config.isNull("maxDistanceKm")) {
            config.getDouble("maxDistanceKm").takeIf { it > 0.0 }
        } else null
        val maxPickupDistanceKm = if (config.hasKey("maxPickupDistanceKm") && !config.isNull("maxPickupDistanceKm")) {
            config.getDouble("maxPickupDistanceKm").takeIf { it > 0.0 }
        } else null
        RideAssistConfigStore.setMaxPickupDistanceKm(reactContext, maxPickupDistanceKm)
        if (config.hasKey("minTripDistanceKm")) {
            RideAssistConfigStore.setMinTripDistanceKm(
                reactContext,
                if (config.isNull("minTripDistanceKm")) null else config.getDouble("minTripDistanceKm")
            )
        }
        if (config.hasKey("minEarningsPerHourInr")) {
            RideAssistConfigStore.setMinEarningsPerHour(
                reactContext,
                if (config.isNull("minEarningsPerHourInr")) null else config.getDouble("minEarningsPerHourInr")
            )
        }
        if (config.hasKey("preferredRideCategories")) {
            val arr = if (config.isNull("preferredRideCategories")) null else config.getArray("preferredRideCategories")
            val cats = mutableListOf<String>()
            if (arr != null) for (i in 0 until arr.size()) arr.getString(i)?.let { cats.add(it) }
            RideAssistConfigStore.setPreferredRideCategories(reactContext, cats)
        }
        val maxDurationMin = if (config.hasKey("maxDurationMin") && !config.isNull("maxDurationMin")) {
            config.getInt("maxDurationMin").takeIf { it > 0 }
        } else null
        val minOppScore = if (config.hasKey("minimumOpportunityScore") && !config.isNull("minimumOpportunityScore")) {
            config.getInt("minimumOpportunityScore").coerceIn(0, 100)
        } else 0
        val comparisonMethod = if (config.hasKey("fareComparisonMethod") && !config.isNull("fareComparisonMethod")) {
            config.getString("fareComparisonMethod") ?: "gte"
        } else {
            "gte"
        }
        val delaySeconds = if (config.hasKey("notificationDelaySeconds")) {
            config.getInt("notificationDelaySeconds").coerceIn(1, 5)
        } else {
            1
        }
        val locationFilterEnabled = config.hasKey("locationFilterEnabled") && config.getBoolean("locationFilterEnabled")
        val fromLocation = if (config.hasKey("fromLocation") && !config.isNull("fromLocation")) {
            config.getString("fromLocation")
        } else {
            null
        }
        val toLocation = if (config.hasKey("toLocation") && !config.isNull("toLocation")) {
            config.getString("toLocation")
        } else {
            null
        }
        val filterConfigured = config.hasKey("filterConfigured") && config.getBoolean("filterConfigured")
        val active = config.hasKey("assistantActive") && config.getBoolean("assistantActive")
        val floating = config.hasKey("floatingOverlayEnabled") && config.getBoolean("floatingOverlayEnabled")
        val sound = !config.hasKey("soundAlertsEnabled") || config.getBoolean("soundAlertsEnabled")
        val vibration = !config.hasKey("vibrationAlertsEnabled") || config.getBoolean("vibrationAlertsEnabled")
        val quietHoursEnabled = config.hasKey("quietHoursEnabled") && config.getBoolean("quietHoursEnabled")
        val quietHoursStart = if (config.hasKey("quietHoursStart") && !config.isNull("quietHoursStart")) {
            config.getString("quietHoursStart")
        } else {
            null
        }
        val quietHoursEnd = if (config.hasKey("quietHoursEnd") && !config.isNull("quietHoursEnd")) {
            config.getString("quietHoursEnd")
        } else {
            null
        }
        val alertSnoozeMinutes = if (config.hasKey("alertSnoozeMinutes")) {
            config.getInt("alertSnoozeMinutes").coerceIn(1, 240)
        } else {
            15
        }
        val lockscreenPrivacy = !config.hasKey("lockscreenPrivacyMode") || config.getBoolean("lockscreenPrivacyMode")
        val diagnosticMode = config.hasKey("diagnosticModeEnabled") && config.getBoolean("diagnosticModeEnabled")
        val autoAcceptAuthorized = if (config.hasKey("autoAcceptAuthorized")) {
            config.getBoolean("autoAcceptAuthorized")
        } else {
            RideAssistConfigStore.isAutoAcceptAuthorized(reactContext)
        }
        val voiceAnnouncementsEnabled = !config.hasKey("voiceAnnouncementsEnabled") || config.getBoolean("voiceAnnouncementsEnabled")
        val voiceConfirmationEnabled = if (config.hasKey("voiceConfirmationEnabled")) {
            config.getBoolean("voiceConfirmationEnabled")
        } else {
            RideAssistConfigStore.isVoiceConfirmationEnabled(reactContext)
        }
        val accessibilityConsentAccepted = if (config.hasKey("accessibilityConsentAccepted")) {
            config.getBoolean("accessibilityConsentAccepted")
        } else {
            RideAssistConfigStore.isAccessibilityConsentAccepted(reactContext)
        }

        val packages = mutableSetOf<String>()
        if (config.hasKey("enabledPackages") && !config.isNull("enabledPackages")) {
            val arr = config.getArray("enabledPackages")
            if (arr != null) {
                for (i in 0 until arr.size()) {
                    val pkg = arr.getString(i)
                    if (!pkg.isNullOrBlank()) packages.add(pkg)
                }
            }
        }

        RideAssistConfigStore.saveConfig(
            context = reactContext,
            minimumFareInr = minFare,
            fareComparisonMethod = comparisonMethod,
            notificationDelaySeconds = delaySeconds,
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation,
            filterConfigured = filterConfigured,
            assistantActive = active,
            floatingOverlayEnabled = floating,
            enabledPackages = packages,
            soundAlertsEnabled = sound,
            vibrationAlertsEnabled = vibration,
            maximumFareInr = maxFare,
            minimumFarePerKmInr = minFarePerKm,
            maxDistanceKm = maxDistanceKm,
            maxDurationMin = maxDurationMin,
            minimumOpportunityScore = minOppScore,
            quietHoursEnabled = quietHoursEnabled,
            quietHoursStart = quietHoursStart,
            quietHoursEnd = quietHoursEnd,
            alertSnoozeMinutes = alertSnoozeMinutes,
            lockscreenPrivacyMode = lockscreenPrivacy,
            diagnosticModeEnabled = diagnosticMode,
            autoAcceptAuthorized = autoAcceptAuthorized,
            voiceAnnouncementsEnabled = voiceAnnouncementsEnabled,
            voiceConfirmationEnabled = voiceConfirmationEnabled,
            accessibilityConsentAccepted = accessibilityConsentAccepted
        )

        if (!active) {
            RideNotificationListenerService.cancelAllPendingAlerts()
        }

        if (RideAssistForegroundService.isRunning) {
            RideAssistForegroundService.refreshRunningOverlay()
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun syncEntitlementLease(lease: ReadableMap, promise: Promise) {
        val version = if (lease.hasKey("version")) lease.getInt("version") else 0
        val algorithm = if (lease.hasKey("algorithm") && !lease.isNull("algorithm")) lease.getString("algorithm").orEmpty() else ""
        val leaseId = if (lease.hasKey("leaseId") && !lease.isNull("leaseId")) lease.getString("leaseId").orEmpty() else ""
        val userId = if (lease.hasKey("userId") && !lease.isNull("userId")) lease.getString("userId").orEmpty() else ""
        val subscriptionId = if (lease.hasKey("subscriptionId") && !lease.isNull("subscriptionId")) lease.getString("subscriptionId") else null
        val hasAccess = lease.hasKey("hasAccess") && lease.getBoolean("hasAccess")
        val issuedAtMs = if (lease.hasKey("issuedAtMs")) lease.getDouble("issuedAtMs").toLong() else 0L
        val serverNowMs = if (lease.hasKey("serverNowMs")) lease.getDouble("serverNowMs").toLong() else 0L
        val expiresAtMs = if (lease.hasKey("expiresAtMs")) lease.getDouble("expiresAtMs").toLong() else 0L
        val remaining = if (lease.hasKey("remainingSeconds")) lease.getDouble("remainingSeconds").toLong() else 0L
        val grace = if (lease.hasKey("maxOfflineGraceSeconds")) lease.getDouble("maxOfflineGraceSeconds").toLong() else 0L
        val planCode = if (lease.hasKey("planCode") && !lease.isNull("planCode")) lease.getString("planCode").orEmpty() else "none"
        val status = if (lease.hasKey("status") && !lease.isNull("status")) lease.getString("status").orEmpty() else "expired"
        val signature = if (lease.hasKey("signature") && !lease.isNull("signature")) lease.getString("signature").orEmpty() else ""
        val expectedUserId = if (lease.hasKey("expectedUserId") && !lease.isNull("expectedUserId")) {
            lease.getString("expectedUserId")
        } else {
            RideAssistConfigStore.getActiveUserId(reactContext) ?: userId.takeIf { it.isNotBlank() }
        }

        if (!hasAccess || remaining <= 0L || signature.isBlank()) {
            RideAssistConfigStore.clearEntitlementLease(reactContext)
            if (RideAssistForegroundService.isRunning) {
                reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
            }
            promise.resolve(false)
            return
        }

        val verified = RideAssistConfigStore.saveVerifiedEntitlementLease(
            context = reactContext,
            version = version,
            algorithm = algorithm,
            leaseId = leaseId,
            userId = userId,
            subscriptionId = subscriptionId,
            planCode = planCode,
            status = status,
            hasAccess = hasAccess,
            issuedAtMs = issuedAtMs,
            serverNowMs = serverNowMs,
            expiresAtMs = expiresAtMs,
            remainingSeconds = remaining,
            maxOfflineGraceSeconds = grace,
            serverSignature = signature,
            expectedUserId = expectedUserId
        )

        if (!verified && RideAssistForegroundService.isRunning) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        promise.resolve(verified)
    }

    @ReactMethod
    fun clearEntitlementLease(promise: Promise) {
        RideAssistConfigStore.clearEntitlementLease(reactContext)
        if (RideAssistForegroundService.isRunning) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun startFloatingAssistant(promise: Promise) {
        val decision = RideAssistServiceStateMachine.evaluateOverlayStart(
            overlayPermissionGranted = Settings.canDrawOverlays(reactContext),
            entitlementValid = RideAssistConfigStore.hasValidEntitlement(reactContext),
            alreadyRunning = RideAssistForegroundService.isRunning
        )
        when (decision) {
            OverlayStartDecision.REJECT_NO_VALID_ENTITLEMENT -> {
                promise.reject("SUBSCRIPTION_REQUIRED", "Active subscription required to launch Floating Assistant.")
                return
            }
            OverlayStartDecision.REJECT_NO_OVERLAY_PERMISSION -> {
                promise.reject("OVERLAY_PERMISSION_REQUIRED", "Grant Android Display over other apps permission first.")
                return
            }
            OverlayStartDecision.REFRESH_EXISTING_OVERLAY -> {
                // Prevent duplicate foreground services: refresh existing instance in place
                val refreshIntent = Intent(reactContext, RideAssistForegroundService::class.java).apply {
                    action = RideAssistForegroundService.ACTION_REFRESH
                }
                reactContext.startService(refreshIntent)
                promise.resolve(true)
                return
            }
            OverlayStartDecision.START_NEW_FOREGROUND_SERVICE -> {
                val intent = Intent(reactContext, RideAssistForegroundService::class.java).apply {
                    action = RideAssistForegroundService.ACTION_START
                }
                ContextCompat.startForegroundService(reactContext, intent)
                promise.resolve(true)
            }
        }
    }

    @ReactMethod
    fun stopFloatingAssistant(promise: Promise) {
        if (RideAssistForegroundService.isRunning) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun openRideApp(packageName: String, promise: Promise) {
        // Opens the current offer when the ride app's notification is still live, else the app itself.
        promise.resolve(RideOfferLauncher.openOffer(reactContext, packageName))
    }

    @ReactMethod
    fun triggerLocalAlertPreview(payload: ReadableMap, promise: Promise) {
        val platformName = payload.getString("platformName") ?: "Uber Driver"
        val packageName = payload.getString("packageName") ?: "com.ubercab.driver"
        val fareInr = if (payload.hasKey("fareInr")) payload.getDouble("fareInr") else 350.0
        val pickup = payload.getString("pickupInfo")
        val drop = payload.getString("dropInfo")

        RideAssistAlertNotifier.postEligibleRideAlert(reactContext, platformName, packageName, fareInr, pickup, drop)
        RideAssistForegroundService.dispatchAlertToRunningOverlay(
            platformName = platformName,
            packageName = packageName,
            fareInr = fareInr,
            pickupInfo = pickup,
            dropInfo = drop
        )
        promise.resolve(true)
    }

    @ReactMethod
    fun saveSecureItem(key: String, value: String, promise: Promise) {
        promise.resolve(RideAssistSecureKeyManager.saveEncryptedValue(reactContext, key, value))
    }

    @ReactMethod
    fun getSecureItem(key: String, promise: Promise) {
        promise.resolve(RideAssistSecureKeyManager.getDecryptedValue(reactContext, key))
    }

    @ReactMethod
    fun removeSecureItem(key: String, promise: Promise) {
        RideAssistSecureKeyManager.removeEncryptedValue(reactContext, key)
        promise.resolve(true)
    }

    @ReactMethod
    fun clearSecureVault(promise: Promise) {
        RideAssistSecureKeyManager.clearVault(reactContext)
        promise.resolve(true)
    }

    /**
     * User-initiated partner app launch ONLY. Never simulates taps or auto-accepts rides.
     */
    @ReactMethod
    fun openPartnerApp(packageName: String, promise: Promise) {
        val trimmed = packageName.trim()
        if (trimmed.isEmpty()) {
            promise.resolve(false)
            return
        }
        val launchIntent = reactContext.packageManager.getLaunchIntentForPackage(trimmed)
        if (launchIntent == null) {
            promise.resolve(false)
            return
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactContext.startActivity(launchIntent)
        promise.resolve(true)
    }

    @ReactMethod
    fun snoozeAlerts(minutes: Int, promise: Promise) {
        val untilMs = RideAssistConfigStore.snoozeAlerts(reactContext, minutes)
        RideNotificationListenerService.cancelAllPendingAlerts()
        promise.resolve(untilMs.toDouble())
    }

    @ReactMethod
    fun clearAlertSnooze(promise: Promise) {
        RideAssistConfigStore.clearSnooze(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun getPlatformCapabilities(promise: Promise) {
        val arr = Arguments.createArray()
        for (spec in AuthorizedPlatformBoundary.getCapabilityRegistry()) {
            val map = Arguments.createMap().apply {
                putString("platformSlug", spec.platformSlug)
                putString("displayName", spec.displayName)
                putBoolean("supportsNotificationDetection", spec.supportsNotificationDetection)
                putBoolean("supportsOfficialApi", spec.supportsOfficialApi)
                putBoolean("supportsAuthorizedAcceptance", spec.supportsAuthorizedAcceptance)
                putString("integrationMode", spec.integrationMode.wireValue)
                putString("integrationStatus", spec.integrationStatus)
                putString("parserVersion", spec.parserVersion)
                putString("limitations", spec.limitations)
                val pkgArr = Arguments.createArray()
                spec.packageNames.forEach { pkgArr.pushString(it) }
                putArray("packageNames", pkgArr)
            }
            arr.pushMap(map)
        }
        promise.resolve(arr)
    }

    @ReactMethod
    fun getInstalledPlatformStatuses(promise: Promise) {
        val arr = Arguments.createArray()
        val pm = reactContext.packageManager
        for (spec in AuthorizedPlatformBoundary.getCapabilityRegistry()) {
            val installedPkg = spec.packageNames.firstOrNull { pkg ->
                try {
                    pm.getPackageInfo(pkg, 0)
                    true
                } catch (_: Exception) {
                    false
                }
            }
            val map = Arguments.createMap().apply {
                putString("platformSlug", spec.platformSlug)
                putBoolean("installed", installedPkg != null)
                putString("installedPackageName", installedPkg)
            }
            arr.pushMap(map)
        }
        promise.resolve(arr)
    }

    @ReactMethod
    fun getDiagnosticExport(promise: Promise) {
        val summary = RideAssistConfigStore.getDiagnosticSummary(reactContext)
        val (delivered, suppressed, lastDeliveryStatus) = RideAssistConfigStore.getDeliveryDiagnostics(reactContext)
        val map = Arguments.createMap().apply {
            putInt("validCount", summary.validCount)
            putInt("incompleteCount", summary.incompleteCount)
            putInt("unsupportedCount", summary.unsupportedCount)
            putInt("promotionalCount", summary.promotionalCount)
            putInt("invalidFareCount", summary.invalidFareCount)
            putInt("duplicateCount", summary.duplicateCount)
            putString("lastStatus", summary.lastStatus)
            putString("lastPlatformSlug", summary.lastPlatformSlug)
            putDouble("lastTimestampMs", summary.lastTimestampMs.toDouble())
            putInt("deliveredAlertCount", delivered)
            putInt("suppressedAlertCount", suppressed)
            putString("lastDeliveryStatus", lastDeliveryStatus)
            putBoolean("alertsSnoozed", RideAssistConfigStore.isAlertsSnoozed(reactContext))
            putBoolean("quietHoursActive", RideAssistConfigStore.isWithinQuietHours(reactContext))
            putBoolean("listenerConnected", RideNotificationListenerService.isListenerConnected)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {
        // Required for React Native NativeEventEmitter
    }
}
