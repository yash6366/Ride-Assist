package com.rideassist.app

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import java.util.Locale

enum class HapticPattern {
    ELIGIBLE_RIDE,
    ACCEPTED_VERIFIED,
    REJECTED_OR_FAILED,
    EMERGENCY_STOP
}

/**
 * Provides full Visual Impairment Accessibility support:
 * - Spoken ride details & state announcements via Android TextToSpeech
 * - TalkBack accessibility event announcements when TalkBack is active
 * - Distinct vibration feedback patterns across Android API 24-35+
 */
object RideAssistSpeechAndHapticManager {
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var tts: TextToSpeech? = null

    @Volatile
    private var ttsReady: Boolean = false

    @Volatile
    private var pendingUtterance: String? = null

    fun isTalkBackActive(context: Context): Boolean {
        return try {
            val am = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
                ?: return false
            am.isEnabled && am.isTouchExplorationEnabled
        } catch (_: Exception) {
            false
        }
    }

    fun speak(context: Context, text: String, interrupt: Boolean = true, onDone: (() -> Unit)? = null) {
        if (text.isBlank()) return
        if (!RideAssistConfigStore.isVoiceAnnouncementsEnabled(context)) {
            onDone?.invoke()
            return
        }
        val appCtx = context.applicationContext
        mainHandler.post {
            ensureTts(appCtx) { engine ->
                if (engine == null) {
                    onDone?.invoke()
                    return@ensureTts
                }
                val utteranceId = "ra_${System.currentTimeMillis()}"
                if (onDone != null) {
                    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(id: String?) {}
                        override fun onDone(id: String?) {
                            if (id == utteranceId) {
                                mainHandler.post { onDone() }
                            }
                        }
                        @Deprecated("Deprecated in Java")
                        override fun onError(id: String?) {
                            if (id == utteranceId) {
                                mainHandler.post { onDone() }
                            }
                        }
                    })
                }
                val queueMode = if (interrupt) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                engine.speak(text, queueMode, null, utteranceId)
            }
        }
    }

    fun announceForTalkBack(context: Context, text: String) {
        if (text.isBlank()) return
        try {
            val am = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager ?: return
            if (!am.isEnabled) return
            val event = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                AccessibilityEvent(AccessibilityEvent.TYPE_ANNOUNCEMENT)
            } else {
                @Suppress("DEPRECATION")
                AccessibilityEvent.obtain(AccessibilityEvent.TYPE_ANNOUNCEMENT)
            }
            event.packageName = context.packageName
            event.className = RideAssistSpeechAndHapticManager::class.java.name
            event.text.add(text)
            am.sendAccessibilityEvent(event)
        } catch (_: Exception) {
            // Non-fatal if accessibility manager rejects announcement
        }
    }

    fun stopSpeaking() {
        mainHandler.post {
            pendingUtterance = null
            try {
                tts?.stop()
            } catch (_: Exception) {
                // Ignore
            }
        }
    }

    fun shutdown() {
        mainHandler.post {
            pendingUtterance = null
            ttsReady = false
            try {
                tts?.stop()
                tts?.shutdown()
            } catch (_: Exception) {
                // Ignore
            }
            tts = null
        }
    }

    fun vibrate(context: Context, pattern: HapticPattern) {
        if (!RideAssistConfigStore.isVibrationEnabled(context)) return
        val timings = when (pattern) {
            HapticPattern.ELIGIBLE_RIDE -> longArrayOf(0L, 120L, 90L, 160L)
            HapticPattern.ACCEPTED_VERIFIED -> longArrayOf(0L, 80L, 60L, 220L)
            HapticPattern.REJECTED_OR_FAILED -> longArrayOf(0L, 180L)
            HapticPattern.EMERGENCY_STOP -> longArrayOf(0L, 140L, 80L, 140L, 80L, 240L)
        }
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                vm?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            } ?: return

            if (!vibrator.hasVibrator()) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(timings, -1))
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(timings, -1)
            }
        } catch (_: Exception) {
            // Non-fatal on devices without vibrator permission or hardware
        }
    }

    private fun ensureTts(appCtx: Context, callback: (TextToSpeech?) -> Unit) {
        val existing = tts
        if (existing != null && ttsReady) {
            callback(existing)
            return
        }
        if (existing != null) {
            // Initialization in progress; invoke once ready
            mainHandler.postDelayed({
                if (ttsReady) callback(tts) else callback(null)
            }, 350L)
            return
        }
        try {
            lateinit var engine: TextToSpeech
            engine = TextToSpeech(appCtx) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    val locale = Locale("en", "IN")
                    val res = engine.setLanguage(locale)
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        engine.setLanguage(Locale.US)
                    }
                    ttsReady = true
                    callback(engine)
                } else {
                    ttsReady = false
                    callback(null)
                }
            }
            tts = engine
        } catch (_: Exception) {
            ttsReady = false
            callback(null)
        }
    }
}
