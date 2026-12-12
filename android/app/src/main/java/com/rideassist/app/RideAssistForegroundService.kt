package com.rideassist.app

import android.animation.ValueAnimator
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments
import kotlin.math.abs

/**
 * Compliant Android Foreground Service displaying a draggable, edge-snapping floating window
 * bubble and expandable compact companion panel over other apps when SYSTEM_ALERT_WINDOW
 * permission and entitlement are valid.
 *
 * Strictly companion-only: never uses Accessibility Services or simulated taps.
 */
class RideAssistForegroundService : Service() {
    companion object {
        private const val TAG = "RideAssistOverlay"
        const val ACTION_START = "com.rideassist.app.ACTION_START_OVERLAY"
        const val ACTION_REFRESH = "com.rideassist.app.ACTION_REFRESH_OVERLAY"
        const val ACTION_UPDATE_ALERT = "com.rideassist.app.ACTION_UPDATE_ALERT"
        const val ACTION_EXPAND = "com.rideassist.app.ACTION_EXPAND_OVERLAY"
        const val ACTION_STOP = "com.rideassist.app.ACTION_STOP_OVERLAY"
        private const val FOREGROUND_NOTIFICATION_ID = 4101
        private const val WATCHDOG_INTERVAL_MS = 30_000L

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        private var activeInstance: RideAssistForegroundService? = null

        /**
         * Safely delivers an eligible ride alert to an already-running floating overlay on the main thread
         * without calling Context.startService() from background (avoiding Android 8+ IllegalStateException).
         */
        fun dispatchAlertToRunningOverlay(
            platformName: String,
            packageName: String?,
            fareInr: Double,
            pickupInfo: String?,
            dropInfo: String?
        ): Boolean {
            val instance = activeInstance ?: return false
            if (!isRunning) return false
            instance.handler.post {
                if (isRunning && activeInstance === instance) {
                    instance.applyIncomingAlert(platformName, packageName, fareInr, pickupInfo, dropInfo)
                }
            }
            return true
        }

        fun refreshRunningOverlay(): Boolean {
            val instance = activeInstance ?: return false
            if (!isRunning) return false
            instance.handler.post {
                if (isRunning && activeInstance === instance) {
                    instance.updateUiState()
                    instance.updateForegroundNotification()
                }
            }
            return true
        }
    }

    private var windowManager: WindowManager? = null
    private var rootContainer: LinearLayout? = null
    private var bubbleContainer: LinearLayout? = null
    private var bubbleDot: View? = null
    private var bubbleLabel: TextView? = null
    private var panelView: LinearLayout? = null
    private var statusBadge: TextView? = null
    private var fareRuleText: TextView? = null
    private var routeText: TextView? = null
    private var smartMatchText: TextView? = null
    private var pauseBtn: TextView? = null
    private var alertCard: LinearLayout? = null
    private var alertTitleText: TextView? = null
    private var alertSubText: TextView? = null
    private var toggleBtn: TextView? = null
    private var openRideAppBtn: TextView? = null
    private var confirmAcceptBtn: TextView? = null
    private var readAloudBtn: TextView? = null
    private var voiceConfirmBtn: TextView? = null
    private var emergencyStopBtn: TextView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var edgeSnapAnimator: ValueAnimator? = null

    private var lastAlertPackage: String? = null
    private var lastAlertPlatform: String? = null
    private var lastAlertHeadline: String = "Listening for eligible ride alerts"
    private var lastAlertDetails: String = "You confirm & accept rides manually in each ride app."
    private var hasActiveAlert: Boolean = false
    private var panelExpanded: Boolean = false

    private val handler = Handler(Looper.getMainLooper())
    private val expiryWatchdog = object : Runnable {
        override fun run() {
            if (!Settings.canDrawOverlays(this@RideAssistForegroundService) ||
                !RideAssistConfigStore.hasValidEntitlement(this@RideAssistForegroundService)
            ) {
                RideAssistConfigStore.setFloatingEnabled(this@RideAssistForegroundService, false)
                if (!RideAssistConfigStore.hasValidEntitlement(this@RideAssistForegroundService)) {
                    RideAssistConfigStore.setAssistantActive(this@RideAssistForegroundService, false)
                    // Don't fail silently mid-shift: tell the driver why alerts stopped and how to resume.
                    RideAssistAlertNotifier.postAssistantPausedNotice(this@RideAssistForegroundService)
                }
                stopServiceCleanly()
                return
            }
            RideDetectionEngine.expireStaleIfNeeded()
            updateUiState()
            handler.postDelayed(this, WATCHDOG_INTERVAL_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private var foregroundStarted: Boolean = false

    private fun stopServiceCleanly() {
        try {
            if (foregroundStarted) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                } else {
                    @Suppress("DEPRECATION")
                    stopForeground(true)
                }
                foregroundStarted = false
            }
        } catch (_: Exception) {
            // Non-fatal teardown guard
        }
        stopSelf()
    }

    private fun applyIncomingAlert(
        platformName: String,
        pkg: String?,
        fare: Double,
        pickup: String?,
        drop: String?
    ) {
        lastAlertPackage = pkg
        lastAlertPlatform = platformName
        lastAlertHeadline = "Eligible: ₹${Math.round(fare)} • $platformName"
        lastAlertDetails = when {
            !pickup.isNullOrBlank() && !drop.isNullOrBlank() -> "$pickup → $drop"
            !pickup.isNullOrBlank() -> pickup
            else -> "Tap 'Open Ride App' to review and accept manually."
        }
        hasActiveAlert = true
        panelExpanded = true
        updateUiState()
        clampWindowInsideScreen()
        updateForegroundNotification()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action

        // Android 8–16 contract: if started via startForegroundService(), startForeground() MUST be called
        // BEFORE any early stopSelf() to prevent ForegroundServiceDidNotStartInTimeException.
        if (!foregroundStarted) {
            startForegroundSafely()
        }

        if (action == ACTION_STOP) {
            RideAssistConfigStore.setFloatingEnabled(this, false)
            isRunning = false
            activeInstance = null
            emitOverlayState(false)
            stopServiceCleanly()
            return START_NOT_STICKY
        }

        // Verify overlay permission & server-signed entitlement before attaching/keeping overlay alive
        if (!Settings.canDrawOverlays(this) || !RideAssistConfigStore.hasValidEntitlement(this)) {
            Log.w(TAG, "Cannot keep floating window: overlayPermission=${Settings.canDrawOverlays(this)}, entitlement=${RideAssistConfigStore.hasValidEntitlement(this)}")
            RideAssistConfigStore.setFloatingEnabled(this, false)
            isRunning = false
            activeInstance = null
            emitOverlayState(false)
            stopServiceCleanly()
            return START_NOT_STICKY
        }

        isRunning = true
        activeInstance = this
        RideAssistConfigStore.setFloatingEnabled(this, true)

        if (rootContainer == null) {
            val attached = attachOverlayViews()
            if (!attached) {
                isRunning = false
                activeInstance = null
                RideAssistConfigStore.setFloatingEnabled(this, false)
                emitOverlayState(false)
                stopServiceCleanly()
                return START_NOT_STICKY
            }
            handler.removeCallbacks(expiryWatchdog)
            handler.postDelayed(expiryWatchdog, WATCHDOG_INTERVAL_MS)
        }

        when (action) {
            ACTION_UPDATE_ALERT -> {
                applyIncomingAlert(
                    platformName = intent.getStringExtra("platformName") ?: "Ride App",
                    pkg = intent.getStringExtra("packageName"),
                    fare = intent.getDoubleExtra("fareInr", 0.0),
                    pickup = intent.getStringExtra("pickupInfo"),
                    drop = intent.getStringExtra("dropInfo")
                )
                emitOverlayState(true)
                return START_STICKY
            }
            ACTION_EXPAND -> {
                panelExpanded = true
            }
        }

        updateUiState()
        updateForegroundNotification()
        emitOverlayState(true)
        // STICKY: if Android reclaims the process mid-shift, the system recreates the service (null intent);
        // the overlay-permission + signed-lease checks above run again before anything is shown.
        return START_STICKY
    }

    private fun emitOverlayState(running: Boolean) {
        try {
            val map = Arguments.createMap().apply {
                putBoolean("running", running)
                putBoolean("active", RideAssistConfigStore.isAssistantActive(this@RideAssistForegroundService))
            }
            RideAssistEventBus.emit("RideAssistOverlayStateChanged", map)
        } catch (_: Exception) {
            // React context may not be attached in headless background
        }
    }

    private fun buildForegroundNotification(): Notification {
        RideAssistAlertNotifier.ensureChannels(this)
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, RideAssistForegroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPi = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val op = RideAssistFareParser.comparisonSymbol(RideAssistConfigStore.getComparisonMethod(this))
        val delaySec = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val active = RideAssistConfigStore.isAssistantActive(this)

        return NotificationCompat.Builder(this, RideAssistAlertNotifier.CHANNEL_FOREGROUND)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(
                if (active) "RideAssist Floating Window • $op ₹$minFare (${delaySec}s)"
                else "RideAssist Floating Window Ready"
            )
            .setContentText("Tap to open RideAssist dashboard or hide the floating window.")
            .setOngoing(true)
            .setContentIntent(pi)
            .addAction(0, "Hide Floating Window", stopPi)
            .build()
    }

    private fun startForegroundSafely() {
        val notification = buildForegroundNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                FOREGROUND_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(FOREGROUND_NOTIFICATION_ID, notification)
        }
        foregroundStarted = true
    }

    private fun updateForegroundNotification() {
        if (!RideAssistAlertNotifier.canPostNotifications(this)) return
        try {
            val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
            nm.notify(FOREGROUND_NOTIFICATION_ID, buildForegroundNotification())
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun makePillDrawable(fillHex: String, strokeHex: String? = null, radiusDp: Int = 24): GradientDrawable {
        return GradientDrawable().apply {
            cornerRadius = dp(radiusDp).toFloat()
            setColor(Color.parseColor(fillHex))
            if (strokeHex != null) {
                setStroke(dp(1), Color.parseColor(strokeHex))
            }
        }
    }

    private fun makeActionButton(
        label: String,
        bgHex: String,
        textHex: String = "#FFFFFF",
        strokeHex: String? = null,
        a11yDescription: String? = null,
        minHeightDp: Int = 48,
        onClick: () -> Unit
    ): TextView {
        return TextView(this).apply {
            text = label
            setTextColor(Color.parseColor(textHex))
            textSize = 13.5f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            minHeight = dp(minHeightDp)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = makePillDrawable(bgHex, strokeHex, 10)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            contentDescription = a11yDescription ?: label
            setOnClickListener { onClick() }
        }
    }

    private fun attachOverlayViews(): Boolean {
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val screenW = resources.displayMetrics.widthPixels
        val screenH = resources.displayMetrics.heightPixels
        val defaultX = dp(12)
        val defaultY = dp(180)
        val restoredX = RideAssistConfigStore.getOverlayPositionX(this, defaultX)
            .coerceIn(dp(8), (screenW - dp(120)).coerceAtLeast(dp(8)))
        val restoredY = RideAssistConfigStore.getOverlayPositionY(this, defaultY)
            .coerceIn(dp(36), (screenH - dp(140)).coerceAtLeast(dp(36)))

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = restoredX
            y = restoredY
        }
        layoutParams = params

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        // 1. Draggable Floating Pill (always visible, snaps to nearest screen edge)
        val bubble = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            setPadding(dp(14), dp(10), dp(16), dp(10))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            contentDescription = "RideAssist floating assistant button. Double tap to expand controls, or drag to reposition."
            background = GradientDrawable().apply {
                cornerRadius = dp(28).toFloat()
                setColor(Color.parseColor("#0B1A33"))
                setStroke(dp(2), Color.parseColor("#10B981"))
            }
            elevation = dp(8).toFloat()
        }

        val dot = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(10), dp(10)).apply {
                marginEnd = dp(8)
            }
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#10B981"))
            }
        }

        val badgeTv = TextView(this).apply {
            text = "RA"
            setTextColor(Color.WHITE)
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(dp(6), dp(2), dp(6), dp(2))
            background = makePillDrawable("#2563EB", null, 6)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = dp(7)
            }
        }

        val labelTv = TextView(this).apply {
            text = "≥₹300"
            setTextColor(Color.WHITE)
            textSize = 13.5f
            typeface = Typeface.DEFAULT_BOLD
        }

        bubble.addView(dot)
        bubble.addView(badgeTv)
        bubble.addView(labelTv)

        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        var startX = 0
        var startY = 0
        var touchStartX = 0f
        var touchStartY = 0f
        var dragging = false

        bubble.setOnTouchListener { _, event ->
            val lp = layoutParams ?: return@setOnTouchListener false
            val touchScreenW = resources.displayMetrics.widthPixels
            val touchScreenH = resources.displayMetrics.heightPixels
            val marginX = dp(10)
            val minY = dp(36)
            val maxY = (touchScreenH - dp(120)).coerceAtLeast(minY)
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    edgeSnapAnimator?.cancel()
                    startX = lp.x
                    startY = lp.y
                    touchStartX = event.rawX
                    touchStartY = event.rawY
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchStartX).toInt()
                    val dy = (event.rawY - touchStartY).toInt()
                    if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
                        dragging = true
                    }
                    val viewW = rootContainer?.width?.takeIf { it > 0 } ?: dp(120)
                    lp.x = (startX + dx).coerceIn(0, (touchScreenW - viewW).coerceAtLeast(0))
                    lp.y = (startY + dy).coerceIn(minY, maxY)
                    safeUpdateLayout(lp)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!dragging) {
                        panelExpanded = !panelExpanded
                        updateUiState()
                        clampWindowInsideScreen()
                    } else if (!panelExpanded) {
                        val viewW = bubble.width.takeIf { it > 0 } ?: dp(120)
                        val centerX = lp.x + (viewW / 2)
                        val targetX = if (centerX < touchScreenW / 2) {
                            marginX
                        } else {
                            (touchScreenW - viewW - marginX).coerceAtLeast(marginX)
                        }
                        RideAssistConfigStore.saveOverlayPosition(this@RideAssistForegroundService, targetX, lp.y)
                        animateHorizontalSnap(lp.x, targetX)
                    } else {
                        RideAssistConfigStore.saveOverlayPosition(this@RideAssistForegroundService, lp.x, lp.y)
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    clampWindowInsideScreen()
                    RideAssistConfigStore.saveOverlayPosition(this@RideAssistForegroundService, lp.x, lp.y)
                    true
                }
                else -> false
            }
        }

        // 2. Expandable Floating Companion Window Card
        val panelWidth = dp(286).coerceAtMost(resources.displayMetrics.widthPixels - dp(24))
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(panelWidth, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(8)
            }
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(18).toFloat()
                setColor(Color.parseColor("#0B1A33"))
                setStroke(dp(1), Color.parseColor("#2563EB"))
            }
            elevation = dp(10).toFloat()
            visibility = View.GONE
        }

        // Panel Header: Brand + Status Badge + Minimize + Hide X
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val titleTv = TextView(this).apply {
            text = "RideAssist"
            setTextColor(Color.WHITE)
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val statusTv = TextView(this).apply {
            text = "ACTIVE"
            setTextColor(Color.WHITE)
            textSize = 10.5f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(dp(8), dp(3), dp(8), dp(3))
            background = makePillDrawable("#10B981", null, 12)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = dp(8)
            }
        }

        val minimizeBtn = TextView(this).apply {
            text = "—"
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 14f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(2), dp(8), dp(2))
            background = makePillDrawable("#1E293B", null, 8)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = dp(6)
            }
            setOnClickListener {
                panelExpanded = false
                updateUiState()
            }
        }

        val closeWindowBtn = TextView(this).apply {
            text = "✕"
            setTextColor(Color.parseColor("#FCA5A5"))
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(2), dp(8), dp(2))
            background = makePillDrawable("#3B1621", null, 8)
            setOnClickListener {
                RideAssistConfigStore.setFloatingEnabled(this@RideAssistForegroundService, false)
                stopServiceCleanly()
            }
        }

        headerRow.addView(titleTv)
        headerRow.addView(statusTv)
        headerRow.addView(minimizeBtn)
        headerRow.addView(closeWindowBtn)

        // Fare Rule + Quick -₹50 / +₹50 Row
        val fareCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(11), dp(9), dp(11), dp(9))
            background = makePillDrawable("#13284A", "#1E3A6E", 12)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(10)
            }
        }

        val fareRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        val fareRuleTv = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 14f
            typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val minusFareBtn = makeActionButton("-₹50", "#1E293B", "#E2E8F0", "#334155") {
            adjustMinimumFare(-50)
        }.apply {
            setPadding(dp(9), dp(5), dp(9), dp(5))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = dp(6)
            }
        }

        val plusFareBtn = makeActionButton("+₹50", "#1E293B", "#E2E8F0", "#334155") {
            adjustMinimumFare(50)
        }.apply {
            setPadding(dp(9), dp(5), dp(9), dp(5))
        }

        fareRow.addView(fareRuleTv)
        fareRow.addView(minusFareBtn)
        fareRow.addView(plusFareBtn)

        val routeTv = TextView(this).apply {
            setTextColor(Color.parseColor("#93C5FD"))
            textSize = 11.5f
            setPadding(0, dp(5), 0, 0)
        }

        fareCard.addView(fareRow)
        fareCard.addView(routeTv)

        // Eligible Ride Alert Card
        val alertBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(11), dp(9), dp(11), dp(9))
            background = makePillDrawable("#0F2442", "#2563EB", 12)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(8)
            }
        }

        val alertTitleTv = TextView(this).apply {
            setTextColor(Color.parseColor("#6EE7B7"))
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
        }
        val alertSubTv = TextView(this).apply {
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 11.5f
            setPadding(0, dp(3), 0, 0)
        }

        alertBox.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        alertBox.addView(alertTitleTv)
        alertBox.addView(alertSubTv)

        // Confirm / Accept Ride Row (large 48dp accessible control)
        val confirmButton = makeActionButton(
            label = "Open ride app to accept",
            bgHex = "#059669",
            a11yDescription = "Open the ride app so you can accept this ride yourself",
            minHeightDp = 48
        ) {
            val activeReq = RideDetectionEngine.getCurrentRequest()
            if (activeReq != null && activeReq.state == RideRequestState.AWAITING_CONFIRMATION) {
                if (activeReq.hasAcceptAction && RideAssistAccessibilityService.isServiceConnected) {
                    RideAssistAccessibilityService.requestManualOrAutoAcceptance(
                        this@RideAssistForegroundService,
                        activeReq.requestId,
                        manualConfirm = true
                    )
                } else {
                    if (RideOfferLauncher.openOffer(this@RideAssistForegroundService, activeReq.packageName)) {
                        panelExpanded = false
                        updateUiState()
                    }
                }
            }
        }.apply {
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(8)
            }
        }

        // Visual Impairment Accessibility Row: Read Aloud + Voice Confirm
        val a11yRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(8)
            }
        }

        val readAloudButton = makeActionButton(
            label = "Read Aloud",
            bgHex = "#1E3A8A",
            a11yDescription = "Speak current ride details aloud",
            minHeightDp = 48
        ) {
            val cur = RideDetectionEngine.getCurrentRequest()
            val text = if (cur != null) {
                RideDetectionEngine.formatSpokenSummary(cur)
            } else {
                "$lastAlertHeadline. $lastAlertDetails"
            }
            RideAssistSpeechAndHapticManager.speak(this@RideAssistForegroundService, text)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(6)
            }
        }

        val voiceConfirmButton = makeActionButton(
            label = "Voice Confirm",
            bgHex = "#0F766E",
            a11yDescription = "Listen for voice command: Accept, Reject, or Stop",
            minHeightDp = 48
        ) {
            val cur = RideDetectionEngine.getCurrentRequest()
            RideAssistVoiceConfirmationManager.startListening(
                context = this@RideAssistForegroundService,
                onCommand = { cmd, _ ->
                    when (cmd) {
                        VoiceCommand.CONFIRM_ACCEPT -> {
                            if (cur != null) {
                                RideAssistAccessibilityService.requestManualOrAutoAcceptance(
                                    this@RideAssistForegroundService,
                                    cur.requestId,
                                    manualConfirm = true
                                )
                            }
                        }
                        VoiceCommand.DISMISS -> {
                            if (cur != null) {
                                RideDetectionEngine.transitionState(
                                    cur.requestId,
                                    RideRequestState.DISMISSED,
                                    "Dismissed via voice command."
                                )
                            }
                            RideAssistSpeechAndHapticManager.speak(this@RideAssistForegroundService, "Ride dismissed.")
                            updateUiState()
                        }
                        VoiceCommand.EMERGENCY_STOP -> {
                            RideAssistAccessibilityService.triggerEmergencyStop(this@RideAssistForegroundService)
                        }
                        VoiceCommand.REPEAT_DETAILS -> {
                            val msg = if (cur != null) RideDetectionEngine.formatSpokenSummary(cur) else lastAlertDetails
                            RideAssistSpeechAndHapticManager.speak(this@RideAssistForegroundService, msg)
                        }
                    }
                },
                onUnavailableOrError = { err ->
                    lastAlertDetails = err
                    RideAssistSpeechAndHapticManager.speak(this@RideAssistForegroundService, err)
                    updateUiState()
                }
            )
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        a11yRow.addView(readAloudButton)
        a11yRow.addView(voiceConfirmButton)

        // Primary Controls Row: Turn ON/OFF + Open Ride App
        val primaryActionsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(10)
            }
        }

        val toggleButton = makeActionButton("Turn OFF", "#10B981") {
            val next = !RideAssistConfigStore.isAssistantActive(this@RideAssistForegroundService)
            if (next && !RideAssistConfigStore.hasValidEntitlement(this@RideAssistForegroundService)) {
                lastAlertHeadline = "Subscription required"
                lastAlertDetails = "Open RideAssist to renew your plan."
                hasActiveAlert = false
                updateUiState()
                return@makeActionButton
            }
            RideAssistConfigStore.setAssistantActive(this@RideAssistForegroundService, next)
            if (!next) {
                RideNotificationListenerService.cancelAllPendingAlerts()
            }
            try {
                val map = Arguments.createMap().apply {
                    putBoolean("active", next)
                    putBoolean("keepOverlayOpen", true)
                }
                RideAssistEventBus.emit("RideAssistOverlayToggled", map)
            } catch (_: Exception) {
                // Non-fatal
            }
            updateUiState()
            updateForegroundNotification()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(6)
            }
        }

        val openRideBtn = makeActionButton("Open Ride App", "#2563EB") {
            val targetPkg = lastAlertPackage
                ?: RideAssistConfigStore.getEnabledPackages(this@RideAssistForegroundService).firstOrNull()
            if (targetPkg != null) {
                if (RideOfferLauncher.openOffer(this@RideAssistForegroundService, targetPkg)) {
                    panelExpanded = false
                    updateUiState()
                } else {
                    lastAlertHeadline = "Ride app not installed"
                    lastAlertDetails = "Package $targetPkg was not found on this phone."
                    updateUiState()
                }
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        primaryActionsRow.addView(toggleButton)
        primaryActionsRow.addView(openRideBtn)

        // Secondary Row: Open RideAssist Dashboard
        val openDashboardBtn = makeActionButton("Open RideAssist Dashboard", "#1E293B", "#E2E8F0", "#334155") {
            val openMain = Intent(this@RideAssistForegroundService, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(openMain)
            panelExpanded = false
            updateUiState()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(7)
            }
        }

        // Emergency Stop Button (large 50dp high-contrast safety control)
        val emergencyButton = makeActionButton(
            label = "EMERGENCY STOP",
            bgHex = "#DC2626",
            textHex = "#FFFFFF",
            strokeHex = "#FCA5A5",
            a11yDescription = "Emergency Stop. Immediately halts all automatic ride actions and speech.",
            minHeightDp = 50
        ) {
            if (RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(this@RideAssistForegroundService)) {
                RideAssistAccessibilityService.clearEmergencyStop(this@RideAssistForegroundService)
                RideAssistSpeechAndHapticManager.speak(this@RideAssistForegroundService, "Emergency stop cleared.")
            } else {
                RideAssistAccessibilityService.triggerEmergencyStop(this@RideAssistForegroundService)
            }
            updateUiState()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(8)
            }
        }

        container.addView(bubble)
        container.addView(panel)

        val smartMatchTv = TextView(this).apply {
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 12f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(6) }
        }
        val pauseButton = makeActionButton("Pause alerts", "#1E293B", "#E2E8F0", "#334155") {
            val ctx = this@RideAssistForegroundService
            if (RideAssistConfigStore.isAlertsSnoozed(ctx)) {
                RideAssistConfigStore.clearSnooze(ctx)
            } else {
                RideAssistConfigStore.snoozeAlerts(ctx, RideAssistConfigStore.getAlertSnoozeMinutes(ctx))
                RideNotificationListenerService.cancelAllPendingAlerts()
            }
            updateUiState()
            updateForegroundNotification()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
        }

        panel.addView(headerRow)
        panel.addView(fareCard)
        panel.addView(smartMatchTv)
        panel.addView(alertBox)
        panel.addView(confirmButton)
        panel.addView(a11yRow)
        panel.addView(primaryActionsRow)
        panel.addView(pauseButton)
        panel.addView(emergencyButton)
        panel.addView(openDashboardBtn)

        bubbleContainer = bubble
        bubbleDot = dot
        bubbleLabel = labelTv
        panelView = panel
        statusBadge = statusTv
        fareRuleText = fareRuleTv
        routeText = routeTv
        smartMatchText = smartMatchTv
        pauseBtn = pauseButton
        alertCard = alertBox
        alertTitleText = alertTitleTv
        alertSubText = alertSubTv
        toggleBtn = toggleButton
        openRideAppBtn = openRideBtn
        confirmAcceptBtn = confirmButton
        readAloudBtn = readAloudButton
        voiceConfirmBtn = voiceConfirmButton
        emergencyStopBtn = emergencyButton
        rootContainer = container

        return try {
            windowManager?.addView(container, params)
            true
        } catch (ex: WindowManager.BadTokenException) {
            Log.e(TAG, "Protected screen or invalid overlay token: ${ex.message}", ex)
            rootContainer = null
            false
        } catch (ex: SecurityException) {
            Log.e(TAG, "Overlay permission revoked or restricted: ${ex.message}", ex)
            rootContainer = null
            false
        } catch (ex: Exception) {
            Log.e(TAG, "Failed to attach floating window overlay: ${ex.message}", ex)
            rootContainer = null
            false
        }
    }

    private fun adjustMinimumFare(delta: Int) {
        val current = RideAssistConfigStore.getMinimumFare(this)
        val next = (current + delta).coerceIn(50, 50000)
        RideAssistConfigStore.setMinimumFare(this, next)
        try {
            val map = Arguments.createMap().apply { putInt("minimumFareInr", next) }
            RideAssistEventBus.emit("RideAssistFareUpdated", map)
        } catch (_: Exception) {
            // Non-fatal
        }
        updateUiState()
        updateForegroundNotification()
    }

    private fun animateHorizontalSnap(fromX: Int, toX: Int) {
        val lp = layoutParams ?: return
        edgeSnapAnimator?.cancel()
        edgeSnapAnimator = ValueAnimator.ofInt(fromX, toX).apply {
            duration = 180L
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                lp.x = anim.animatedValue as Int
                safeUpdateLayout(lp)
            }
            start()
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        clampWindowInsideScreen()
    }

    private fun clampWindowInsideScreen() {
        val lp = layoutParams ?: return
        val screenW = resources.displayMetrics.widthPixels
        val screenH = resources.displayMetrics.heightPixels
        val marginX = dp(10)
        val minY = dp(36)
        if (panelExpanded) {
            val panelW = dp(286).coerceAtMost(screenW - dp(24))
            val estimatedPanelH = dp(340)
            lp.x = lp.x.coerceIn(marginX, (screenW - panelW - marginX).coerceAtLeast(marginX))
            lp.y = lp.y.coerceIn(minY, (screenH - estimatedPanelH - dp(24)).coerceAtLeast(minY))
        } else {
            val pillW = bubbleContainer?.width?.takeIf { it > 0 } ?: dp(120)
            lp.x = lp.x.coerceIn(marginX, (screenW - pillW - marginX).coerceAtLeast(marginX))
            lp.y = lp.y.coerceIn(minY, (screenH - dp(120)).coerceAtLeast(minY))
        }
        safeUpdateLayout(lp)
    }

    private fun safeUpdateLayout(lp: WindowManager.LayoutParams) {
        try {
            rootContainer?.let { windowManager?.updateViewLayout(it, lp) }
        } catch (_: Exception) {
            // View detached during teardown
        }
    }

    private fun updateUiState() {
        val active = RideAssistConfigStore.isAssistantActive(this)
        val emergency = RideDetectionEngine.isEmergencyStopped() || RideAssistConfigStore.isEmergencyStopped(this)
        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val op = RideAssistFareParser.comparisonSymbol(RideAssistConfigStore.getComparisonMethod(this))
        val delaySec = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val routeOn = RideAssistConfigStore.isLocationFilterEnabled(this)
        val fromLoc = RideAssistConfigStore.getFromLocation(this)
        val toLoc = RideAssistConfigStore.getToLocation(this)
        val curReq = RideDetectionEngine.getCurrentRequest()

        val accentHex = when {
            emergency -> "#DC2626"
            active -> "#10B981"
            else -> "#64748B"
        }
        (bubbleDot?.background as? GradientDrawable)?.setColor(Color.parseColor(accentHex))
        (bubbleContainer?.background as? GradientDrawable)?.setStroke(dp(2), Color.parseColor(accentHex))
        val paused = RideAssistConfigStore.isAlertsSnoozed(this)
        bubbleLabel?.text = when {
            emergency -> "STOPPED"
            active && paused -> "PAUSED"
            active -> SmartMatchState.lastFareInr?.let { "₹${Math.round(it)}" } ?: "$op₹$minFare"
            else -> "OFF"
        }
        pauseBtn?.text = if (paused) "Resume alerts" else "Pause alerts (${RideAssistConfigStore.getAlertSnoozeMinutes(this)} min)"
        val autoAcceptOn = RideAssistConfigStore.isAutoAcceptAuthorized(this)
        val autoLine = when {
            !autoAcceptOn -> "Auto-accept: OFF — you accept in the ride app"
            SmartMatchState.lastAutoAcceptStatus == AutoAcceptStatus.ACCEPTED_VERIFIED -> "Auto-accept: last ride accepted (confirmed)"
            AuthorizedPlatformBoundary.getCapabilityRegistry().none { AuthorizedPlatformBoundary.autoAcceptSupport(it.platformSlug) == "AUTHORIZED" } ->
                "Auto-accept: ON, but no platform offers an authorized integration — accept manually"
            else -> "Auto-accept: ON (authorized platforms only)"
        }
        val lastLine = SmartMatchState.lastDecision?.let { d ->
            val fare = SmartMatchState.lastFareInr?.let { "₹${Math.round(it)} " } ?: ""
            "Last: $fare${SmartMatchState.lastPlatformName ?: ""} — ${d.name.replace('_', ' ')}: ${SmartMatchState.lastReason ?: ""}"
        } ?: "Last: no offers yet"
        smartMatchText?.text = "$autoLine\n$lastLine"
        bubbleContainer?.contentDescription = when {
            emergency -> "RideAssist emergency stopped. Double tap to expand and resume."
            active -> "RideAssist active, minimum fare $minFare rupees. Double tap to expand controls."
            else -> "RideAssist paused. Double tap to expand controls."
        }

        statusBadge?.text = when {
            emergency -> "STOPPED"
            active -> "ACTIVE"
            else -> "OFF"
        }
        (statusBadge?.background as? GradientDrawable)?.setColor(Color.parseColor(accentHex))

        fareRuleText?.text = "Fare $op ₹$minFare • ${delaySec}s"
        routeText?.text = if (routeOn && (!fromLoc.isNullOrBlank() || !toLoc.isNullOrBlank())) {
            "Route: ${fromLoc ?: "Any"} → ${toLoc ?: "Any"}"
        } else {
            "Route: All pickup & drop areas"
        }

        val displayHeadline: String
        val displayDetails: String
        if (emergency) {
            displayHeadline = "EMERGENCY STOP ACTIVE"
            displayDetails = "All automatic actions halted. Tap Clear Stop below to resume."
        } else if (curReq != null && curReq.state != RideRequestState.IDLE) {
            displayHeadline = when (curReq.state) {
                RideRequestState.ACCEPTED_VERIFIED -> "Accepted (Verified) • ₹${Math.round(curReq.fareInr)}"
                RideRequestState.VERIFYING_RESULT -> "Verifying Acceptance... • ₹${Math.round(curReq.fareInr)}"
                RideRequestState.ACCEPTANCE_FAILED -> "Not Verified • ₹${Math.round(curReq.fareInr)}"
                RideRequestState.AWAITING_CONFIRMATION -> "Eligible: ₹${Math.round(curReq.fareInr)} • ${curReq.platformName}"
                else -> lastAlertHeadline
            }
            displayDetails = curReq.stateReason
        } else {
            displayHeadline = lastAlertHeadline
            displayDetails = lastAlertDetails
        }

        alertTitleText?.text = displayHeadline
        alertTitleText?.setTextColor(
            Color.parseColor(
                when {
                    emergency -> "#FCA5A5"
                    hasActiveAlert -> "#34D399"
                    else -> "#93C5FD"
                }
            )
        )
        alertSubText?.text = displayDetails
        alertCard?.background = makePillDrawable(
            when {
                emergency -> "#3B1621"
                hasActiveAlert -> "#0B3228"
                else -> "#0F2442"
            },
            when {
                emergency -> "#DC2626"
                hasActiveAlert -> "#10B981"
                else -> "#2563EB"
            },
            12
        )

        val showConfirm = !emergency && curReq != null &&
            curReq.isEligible && curReq.state == RideRequestState.AWAITING_CONFIRMATION
        confirmAcceptBtn?.visibility = if (showConfirm) View.VISIBLE else View.GONE
        confirmAcceptBtn?.text = if (curReq?.hasAcceptAction == true) {
            "Open ride app — tap '${curReq.acceptActionLabel ?: "Accept"}' yourself"
        } else {
            "Open ride app to accept"
        }

        emergencyStopBtn?.text = if (emergency) "Clear Emergency Stop" else "EMERGENCY STOP"
        emergencyStopBtn?.background = makePillDrawable(
            if (emergency) "#D97706" else "#DC2626",
            if (emergency) "#FDE68A" else "#FCA5A5",
            10
        )

        toggleBtn?.text = if (active) "Turn OFF" else "Turn ON"
        toggleBtn?.background = makePillDrawable(if (active) "#DC2626" else "#10B981", null, 10)
        openRideAppBtn?.text = if (!lastAlertPlatform.isNullOrBlank()) {
            "Open ${lastAlertPlatform!!.split(" ").first()}"
        } else {
            "Open Ride App"
        }

        panelView?.visibility = if (panelExpanded) View.VISIBLE else View.GONE
    }

    override fun onDestroy() {
        edgeSnapAnimator?.cancel()
        edgeSnapAnimator = null
        handler.removeCallbacksAndMessages(null)
        RideAssistVoiceConfirmationManager.stopListening()
        RideAssistSpeechAndHapticManager.stopSpeaking()
        try {
            rootContainer?.let { windowManager?.removeViewImmediate(it) }
        } catch (_: Exception) {
            // Safe cleanup if already detached
        }
        rootContainer = null
        windowManager = null
        if (activeInstance === this) {
            activeInstance = null
        }
        foregroundStarted = false
        isRunning = false
        emitOverlayState(false)
        super.onDestroy()
    }
}
