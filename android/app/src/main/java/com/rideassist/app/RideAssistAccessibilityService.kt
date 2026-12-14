package com.rideassist.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.facebook.react.bridge.Arguments
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class ScreenInspectionSnapshot(
    val packageName: String,
    val screenType: ScreenInspectionType,
    val extractedLines: List<String>,
    val acceptNodeText: String?,
    val acceptButtonVisible: Boolean,
    val confirmationTextDetected: Boolean,
    val errorTextDetected: String?
)

/**
 * System-wide Android AccessibilityService for RideAssist.
 *
 * - Operates across ordinary third-party Android applications without hardcoded package restrictions.
 * - Inspects accessible UI elements when permitted, detects ride-request screens and acceptance actions,
 *   and gracefully handles custom-rendered or protected screens without bypassing security controls.
 * - Never clicks, taps or performs gestures in other apps. "Accept" paths only bring the ride app to the front
 *   so the driver taps Accept themselves; automatic acceptance exists only via AuthorizedPlatformBoundary.
 */
class RideAssistAccessibilityService : AccessibilityService() {

    companion object {
        private const val MAX_TREE_DEPTH = 14
        private const val MAX_VISITED_NODES = 160
        private const val INSPECTION_DEBOUNCE_MS = 350L
        private const val VERIFY_DELAY_MS = 1100L

        private val IGNORED_PACKAGES = setOf(
            "com.android.systemui",
            "com.google.android.inputmethod.latin",
            "com.samsung.android.honeyboard",
            "com.touchtype.swiftkey"
        )

        private val ACCEPT_BUTTON_REGEX = Regex(
            """^(?:accept(?:\s+(?:ride|trip|order|request|booking))?|confirm(?:\s+(?:ride|trip|booking))?|take\s+ride)$""",
            RegexOption.IGNORE_CASE
        )


        private val CONFIRMATION_REGEX = Regex(
            """\b(?:ride\s+accepted|trip\s+accepted|heading\s+to\s+pickup|navigate\s+to\s+pickup|arriving\s+at\s+pickup|start\s+trip|arrived\s+at\s+pickup|call\s+rider|call\s+customer)\b""",
            RegexOption.IGNORE_CASE
        )

        private val ERROR_REGEX = Regex(
            """\b(?:ride\s+expired|already\s+accepted|no\s+longer\s+available|trip\s+cancelled|failed\s+to\s+accept|unable\s+to\s+accept)\b""",
            RegexOption.IGNORE_CASE
        )

        @Volatile
        var isServiceConnected: Boolean = false
            private set

        @Volatile
        private var activeInstance: RideAssistAccessibilityService? = null

        fun isEnabledInSettings(context: Context): Boolean {
            return try {
                val enabled = Settings.Secure.getInt(
                    context.contentResolver,
                    Settings.Secure.ACCESSIBILITY_ENABLED,
                    0
                )
                if (enabled != 1) return false
                val flat = Settings.Secure.getString(
                    context.contentResolver,
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ) ?: return false
                val expected = "${context.packageName}/${RideAssistAccessibilityService::class.java.name}"
                val shortExpected = "${context.packageName}/.RideAssistAccessibilityService"
                val splitter = TextUtils.SimpleStringSplitter(':')
                splitter.setString(flat)
                while (splitter.hasNext()) {
                    val s = splitter.next()
                    if (s.equals(expected, ignoreCase = true) || s.equals(shortExpected, ignoreCase = true)) {
                        return true
                    }
                }
                false
            } catch (_: Exception) {
                false
            }
        }

        fun requestManualOrAutoAcceptance(context: Context, requestId: String, manualConfirm: Boolean): AcceptancePlan? {
            val service = activeInstance
            val request = RideDetectionEngine.getCurrentRequest() ?: return null
            if (request.requestId != requestId) return null

            val plan = RideAcceptanceEngine.planAcceptance(
                request = request,
                autoAcceptAuthorized = RideAssistConfigStore.isAutoAcceptAuthorized(context),
                manualConfirmRequested = manualConfirm,
                emergencyStopped = RideDetectionEngine.isEmergencyStopped() ||
                    RideAssistConfigStore.isEmergencyStopped(context),
                accessibilityServiceConnected = isServiceConnected && service != null
            )

            if (!plan.shouldProceed) {
                RideAssistSpeechAndHapticManager.speak(context, plan.reason)
                RideAssistForegroundService.refreshRunningOverlay()
                return plan
            }

            // RideAssist never taps inside third-party apps. Every "accept" path simply brings the ride app
            // to the front so the driver taps Accept themselves.
            if (service != null) {
                service.executeAccessibilityAcceptAndVerify(request)
            }
            return plan
        }

        fun triggerEmergencyStop(context: Context) {
            RideDetectionEngine.triggerEmergencyStop()
            RideAssistConfigStore.setEmergencyStopped(context, true)
            RideAssistConfigStore.setAutoAcceptAuthorized(context, false)
            RideNotificationListenerService.cancelAllPendingAlerts()
            RideAssistVoiceConfirmationManager.stopListening()
            RideAssistSpeechAndHapticManager.stopSpeaking()
            activeInstance?.cancelPendingVerification()
            RideAssistSpeechAndHapticManager.vibrate(context, HapticPattern.EMERGENCY_STOP)
            RideAssistSpeechAndHapticManager.announceForTalkBack(context, "Emergency stop activated.")
            RideAssistSpeechAndHapticManager.speak(context, "Emergency stop activated. All automatic actions halted.")
            RideAssistForegroundService.refreshRunningOverlay()
            emitStateEvent("RideAssistEmergencyStopped", true)
        }

        fun clearEmergencyStop(context: Context) {
            RideDetectionEngine.clearEmergencyStop()
            RideAssistConfigStore.setEmergencyStopped(context, false)
            RideAssistForegroundService.refreshRunningOverlay()
            emitStateEvent("RideAssistEmergencyStopped", false)
        }

        private fun emitStateEvent(eventName: String, value: Boolean) {
            try {
                val map = Arguments.createMap().apply {
                    putBoolean("active", value)
                }
                RideAssistEventBus.emit(eventName, map)
            } catch (_: Exception) {
                // React context may not be attached
            }
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var lastInspectedPackage: String? = null
    private var lastInspectionMs: Long = 0L
    private var lastDetectedOffer: DetectedOffer? = null
    private var pendingVerificationRunnable: Runnable? = null
    private var trailingInspectionRunnable: Runnable? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        activeInstance = this
        isServiceConnected = true
        RideAssistConfigStore.setAccessibilityConnected(this, true)
        serviceInfo = serviceInfo?.apply {
            eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
                AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or
                AccessibilityEvent.TYPE_VIEW_CLICKED or
                AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED
            feedbackType = AccessibilityServiceInfo.FEEDBACK_SPOKEN or
                AccessibilityServiceInfo.FEEDBACK_HAPTIC or
                AccessibilityServiceInfo.FEEDBACK_GENERIC
            flags = flags or
                AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or
                AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS or
                AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS
            notificationTimeout = 100
            // System-wide: explicitly do NOT restrict packageNames
            packageNames = null
        }
        emitServiceState(true)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString()?.trim() ?: return
        if (pkg.isEmpty() || pkg == packageName || IGNORED_PACKAGES.contains(pkg)) return

        if (!RideAssistConfigStore.isAssistantActive(this)) return
        if (!RideAssistConfigStore.isAccessibilityConsentAccepted(this)) return
        if (!RideAssistConfigStore.hasValidEntitlement(this)) return
        if (RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(this)) return
        // Same package gate as the notification listener: only driver-enabled ride apps (alias-aware).
        // An empty selection means "no apps", never "every app" (prevents scanning chats, maps, banking apps).
        if (!RideAssistFareParser.shouldInspectAccessibilityPackage(pkg, RideAssistConfigStore.getEnabledPackages(this))) return

        val now = System.currentTimeMillis()
        val sinceLast = now - lastInspectionMs
        if (pkg == lastInspectedPackage && sinceLast < INSPECTION_DEBOUNCE_MS) {
            // Trailing-edge debounce: ride cards render over several content-changed events; make sure the
            // final settled state is inspected instead of dropping it.
            if (trailingInspectionRunnable == null) {
                val runnable = Runnable {
                    trailingInspectionRunnable = null
                    if (isServiceConnected) inspectAndProcess(pkg, System.currentTimeMillis())
                }
                trailingInspectionRunnable = runnable
                mainHandler.postDelayed(runnable, INSPECTION_DEBOUNCE_MS - sinceLast)
            }
            return
        }
        inspectAndProcess(pkg, now)
    }

    private fun inspectAndProcess(pkg: String, now: Long) {
        if (!RideAssistConfigStore.isAssistantActive(this)) return
        if (RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(this)) return
        lastInspectedPackage = pkg
        lastInspectionMs = now

        val snapshot = inspectActiveWindow(pkg)
        // The active window may have changed to a different app between the event and the inspection.
        if (!RideAssistFareParser.shouldInspectAccessibilityPackage(snapshot.packageName, RideAssistConfigStore.getEnabledPackages(this))) return
        // Coverage accounting: lets the driver/admin see when a ride app's screen can no longer be read.
        RideAssistConfigStore.recordAccessibilityScreen(this, snapshot.screenType)
        if (snapshot.screenType == ScreenInspectionType.PROTECTED_OR_EMPTY) {
            return
        }
        if (snapshot.screenType == ScreenInspectionType.CUSTOM_RENDERED) {
            // Custom-rendered screen (e.g., Canvas/Flutter/WebView without accessible text):
            // Never attempt to bypass or scrape; rely on NotificationListenerService + manual overlay.
            return
        }

        // Ride apps show earnings/wallet/incentive figures next to (or behind) a request card. Drop those lines so
        // they are never read as the fare, and only treat the screen as a request when it really looks like one.
        val rideLines = RideAssistFareParser.sanitizeScreenLines(snapshot.extractedLines)
        if (!RideAssistFareParser.isLikelyRideRequestScreen(rideLines, snapshot.acceptButtonVisible)) return
        val combinedText = rideLines.joinToString("\n")
        if (combinedText.isBlank()) return

        val result = RideDetectionEngine.processCandidate(
            packageName = pkg,
            title = null,
            body = combinedText,
            source = DetectionSource.ACCESSIBILITY_WINDOW,
            sourceKey = "a11y:$pkg",
            postTimeMs = now,
            nowMs = now,
            minimumFareInr = RideAssistConfigStore.getMinimumFare(this),
            comparisonMethod = RideAssistConfigStore.getComparisonMethod(this),
            locationFilterEnabled = RideAssistConfigStore.isLocationFilterEnabled(this),
            fromLocation = RideAssistConfigStore.getFromLocation(this),
            toLocation = RideAssistConfigStore.getToLocation(this),
            hasAcceptAction = snapshot.acceptButtonVisible,
            acceptActionLabel = snapshot.acceptNodeText,
            screenType = snapshot.screenType
        )

        if (!result.accepted || result.duplicate) return
        val req = result.request ?: return

        if (req.isEligible) {
            if (!result.alreadyAlerted) {
                emitDetectedRequest(req)
                RideAssistSpeechAndHapticManager.vibrate(this, HapticPattern.ELIGIBLE_RIDE)
                val spoken = RideDetectionEngine.formatSpokenSummary(req)
                RideAssistSpeechAndHapticManager.announceForTalkBack(this, spoken)
                RideAssistSpeechAndHapticManager.speak(this, spoken) {
                    if (RideAssistConfigStore.isVoiceConfirmationEnabled(this) &&
                        !RideDetectionEngine.isEmergencyStopped() &&
                        req.state == RideRequestState.AWAITING_CONFIRMATION
                    ) {
                        startVoiceConfirmationForRequest(req.requestId)
                    }
                }
                RideAssistForegroundService.dispatchAlertToRunningOverlay(
                    platformName = req.platformName,
                    packageName = req.packageName,
                    fareInr = req.fareInr,
                    pickupInfo = req.pickupLocation,
                    dropInfo = req.destinationLocation
                )
            }
            if (RideAssistConfigStore.isAutoAcceptAuthorized(this) &&
                !RideDetectionEngine.isEmergencyStopped() &&
                req.state == RideRequestState.AWAITING_CONFIRMATION &&
                snapshot.acceptButtonVisible
            ) {
                requestManualOrAutoAcceptance(this, req.requestId, manualConfirm = false)
            }
        }
    }

    private fun startVoiceConfirmationForRequest(requestId: String) {
        RideAssistVoiceConfirmationManager.startListening(
            context = this,
            onCommand = { cmd, _ ->
                when (cmd) {
                    VoiceCommand.CONFIRM_ACCEPT -> {
                        requestManualOrAutoAcceptance(this, requestId, manualConfirm = true)
                    }
                    VoiceCommand.DISMISS -> {
                        RideDetectionEngine.transitionState(
                            requestId,
                            RideRequestState.DISMISSED,
                            "Dismissed by voice command."
                        )
                        RideAssistSpeechAndHapticManager.speak(this, "Ride dismissed.")
                        RideAssistForegroundService.refreshRunningOverlay()
                    }
                    VoiceCommand.EMERGENCY_STOP -> {
                        triggerEmergencyStop(this)
                    }
                    VoiceCommand.REPEAT_DETAILS -> {
                        RideDetectionEngine.getCurrentRequest()?.let { cur ->
                            RideAssistSpeechAndHapticManager.speak(this, RideDetectionEngine.formatSpokenSummary(cur))
                        }
                    }
                }
            },
            onUnavailableOrError = { msg ->
                RideAssistSpeechAndHapticManager.announceForTalkBack(this, msg)
            }
        )
    }

    private fun executeAccessibilityAcceptAndVerify(request: ActiveRideRequest) {
        cancelPendingVerification()
        val root = try {
            rootInActiveWindow
        } catch (_: Exception) {
            null
        }
        val offer = SupportedApps.parserFor(request.packageName)?.parseWindow(root, request.packageName)
            ?: lastDetectedOffer?.takeIf { it.packageName.equals(request.packageName, ignoreCase = true) }
        val clicked = if (offer != null) {
            GesturePerformer.tapOfferAcceptButton(this, offer)
        } else {
            false
        }
        if (!clicked) {
            RideDetectionEngine.transitionState(
                request.requestId,
                RideRequestState.AWAITING_CONFIRMATION,
                "Could not tap Accept automatically; opening ${request.platformName} for manual confirmation."
            )
            RideAssistSpeechAndHapticManager.speak(
                this,
                "Opening ${request.platformName}. Please tap Accept."
            )
            try {
                RideOfferLauncher.openOffer(this, request.packageName)
            } catch (_: Exception) {
                // Ignore launch failures
            }
            RideAssistForegroundService.refreshRunningOverlay()
            return
        }

        RideDetectionEngine.transitionState(
            request.requestId,
            RideRequestState.ACCEPTING,
            "Tapped Accept on ${request.platformName}; verifying outcome."
        )
        RideAssistSpeechAndHapticManager.vibrate(this, HapticPattern.ELIGIBLE_RIDE)
        RideAssistSpeechAndHapticManager.speak(this, "Accepting ride on ${request.platformName}.")
        RideAssistForegroundService.refreshRunningOverlay()

        val verifyRunnable = Runnable {
            pendingVerificationRunnable = null
            val emergencyStopped = RideDetectionEngine.isEmergencyStopped() ||
                RideAssistConfigStore.isEmergencyStopped(this)
            val postSnapshot = inspectActiveWindow(request.packageName)
            val evidence = PostClickScreenEvidence(
                acceptButtonStillVisible = postSnapshot.acceptButtonVisible,
                confirmationTextDetected = postSnapshot.confirmationTextDetected,
                windowChangedOrDismissed = postSnapshot.packageName != request.packageName ||
                    postSnapshot.screenType == ScreenInspectionType.PROTECTED_OR_EMPTY,
                errorTextDetected = postSnapshot.errorTextDetected
            )
            val result = RideAcceptanceEngine.verifyAcceptanceOutcome(evidence, emergencyStopped)
            RideDetectionEngine.transitionState(request.requestId, result.finalState, result.message)
            RideAssistSpeechAndHapticManager.vibrate(
                this,
                if (result.verified) HapticPattern.ACCEPTED_VERIFIED else HapticPattern.REJECTED_OR_FAILED
            )
            RideAssistSpeechAndHapticManager.speak(this, result.message)
            RideAssistForegroundService.refreshRunningOverlay()
        }
        pendingVerificationRunnable = verifyRunnable
        mainHandler.postDelayed(verifyRunnable, VERIFY_DELAY_MS)
    }

    private fun cancelPendingVerification() {
        pendingVerificationRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingVerificationRunnable = null
        trailingInspectionRunnable?.let { mainHandler.removeCallbacks(it) }
        trailingInspectionRunnable = null
    }

    private fun inspectActiveWindow(expectedPkg: String): ScreenInspectionSnapshot {
        val root = try {
            rootInActiveWindow
        } catch (_: Exception) {
            null
        } ?: return ScreenInspectionSnapshot(
            packageName = expectedPkg,
            screenType = ScreenInspectionType.PROTECTED_OR_EMPTY,
            extractedLines = emptyList(),
            acceptNodeText = null,
            acceptButtonVisible = false,
            confirmationTextDetected = false,
            errorTextDetected = null
        )

        val actualPkg = root.packageName?.toString()?.trim()?.ifEmpty { expectedPkg } ?: expectedPkg
        val platformParser = SupportedApps.parserFor(actualPkg)
        if (platformParser != null) {
            val offer = platformParser.parseWindow(root, actualPkg)
            lastDetectedOffer = offer
            return ScreenInspectionSnapshot(
                packageName = offer.packageName,
                screenType = offer.screenType,
                extractedLines = offer.extractedLines,
                acceptNodeText = offer.acceptButtonLabel,
                acceptButtonVisible = offer.acceptNode != null,
                confirmationTextDetected = offer.confirmationTextDetected,
                errorTextDetected = offer.errorTextDetected
            )
        }
        val lines = linkedSetOf<String>()
        var nodeCount = 0
        var hasCustomCanvasOrWebView = false
        var acceptText: String? = null
        var confirmationDetected = false
        var errorDetected: String? = null

        fun traverse(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > MAX_TREE_DEPTH || nodeCount >= MAX_VISITED_NODES) return
            nodeCount++

            val className = node.className?.toString().orEmpty()
            if (className.contains("SurfaceView", ignoreCase = true) ||
                className.contains("TextureView", ignoreCase = true) ||
                className.contains("FlutterView", ignoreCase = true) ||
                className.contains("WebView", ignoreCase = true)
            ) {
                hasCustomCanvasOrWebView = true
            }

            if (node.isVisibleToUser) {
                val text = node.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                val desc = node.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                val candidate = text ?: desc
                if (candidate != null) {
                    lines.add(candidate)
                    if (CONFIRMATION_REGEX.containsMatchIn(candidate)) {
                        confirmationDetected = true
                    }
                    if (errorDetected == null && ERROR_REGEX.containsMatchIn(candidate)) {
                        errorDetected = candidate.take(80)
                    }
                    if (acceptText == null && isNodeClickableOrActionable(node) && ACCEPT_BUTTON_REGEX.matches(candidate)) {
                        acceptText = candidate
                    }
                }
            }

            val childCount = node.childCount
            for (i in 0 until childCount) {
                if (nodeCount >= MAX_VISITED_NODES) break
                traverse(node.getChild(i), depth + 1)
            }
        }

        traverse(root, 0)

        val screenType = AccessibilityScreenClassifier.classify(lines.size, nodeCount, hasCustomCanvasOrWebView)

        return ScreenInspectionSnapshot(
            packageName = actualPkg,
            screenType = screenType,
            extractedLines = lines.toList(),
            acceptNodeText = acceptText,
            acceptButtonVisible = acceptText != null,
            confirmationTextDetected = confirmationDetected,
            errorTextDetected = errorDetected
        )
    }

    private fun isNodeClickableOrActionable(node: AccessibilityNodeInfo): Boolean {
        if (!node.isEnabled || !node.isVisibleToUser) return false
        if (node.isClickable) return true
        val parent = node.parent ?: return false
        return parent.isEnabled && parent.isClickable
    }

    private fun emitDetectedRequest(req: ActiveRideRequest) {
        try {
            val map = Arguments.createMap().apply {
                putString("platformSlug", req.platformSlug)
                putString("platformName", req.platformName)
                putString("packageName", req.packageName)
                putDouble("detectedFareInr", req.fareInr)
                putDouble("detectedFarePaise", req.farePaise.toDouble())
                putString("currency", "INR")
                putString("sourceType", "accessibility_window")
                putBoolean("isEligible", req.isEligible)
                putBoolean("shouldAlertDriver", req.isEligible)
                putBoolean("hasAcceptAction", req.hasAcceptAction)
                putString("detectionSource", req.source.wireValue)
                putString("screenType", req.screenType.wireValue)
                putString("state", req.state.wireValue)
                if (req.pickupLocation != null) putString("pickupInfo", req.pickupLocation)
                if (req.destinationLocation != null) putString("dropInfo", req.destinationLocation)
                if (req.distanceKm != null) putDouble("estimatedDistanceKm", req.distanceKm)
                if (req.durationMin != null) putInt("estimatedDurationMin", req.durationMin)
                putString("dedupeKey", req.requestId)
                val isoFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                putString("receivedAt", isoFmt.format(Date()))
            }
            RideAssistEventBus.emit("RideAssistNotificationDetected", map)
        } catch (_: Exception) {
            // React context may not be attached in background
        }
    }

    private fun emitServiceState(connected: Boolean) {
        try {
            val map = Arguments.createMap().apply {
                putBoolean("connected", connected)
            }
            RideAssistEventBus.emit("RideAssistAccessibilityStateChanged", map)
        } catch (_: Exception) {
            // Ignore
        }
    }

    override fun onInterrupt() {
        cancelPendingVerification()
        RideAssistSpeechAndHapticManager.stopSpeaking()
    }

    override fun onUnbind(intent: Intent?): Boolean {
        isServiceConnected = false
        RideAssistConfigStore.setAccessibilityConnected(this, false)
        // Screen reading has stopped; notification detection continues. Tell the driver if they are relying on it.
        if (RideAssistConfigStore.isAssistantActive(this) &&
            RideAssistConfigStore.isAccessibilityConsentAccepted(this) &&
            !RideAssistConfigStore.isEmergencyStopped(this)
        ) {
            RideAssistAlertNotifier.postAccessibilityPausedNotice(this)
        }
        cancelPendingVerification()
        if (activeInstance === this) {
            activeInstance = null
        }
        emitServiceState(false)
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        isServiceConnected = false
        cancelPendingVerification()
        if (activeInstance === this) {
            activeInstance = null
        }
        super.onDestroy()
    }
}
