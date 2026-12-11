package com.rideassist.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import java.util.Locale

enum class VoiceCommand(val wireValue: String) {
    CONFIRM_ACCEPT("confirm_accept"),
    DISMISS("dismiss"),
    EMERGENCY_STOP("emergency_stop"),
    REPEAT_DETAILS("repeat_details")
}

/**
 * Hands-free voice confirmation manager using Android SpeechRecognizer.
 * Gracefully degrades when RECORD_AUDIO permission or SpeechRecognizer service is unavailable.
 */
object RideAssistVoiceConfirmationManager {
    private val mainHandler: Handler by lazy { Handler(Looper.getMainLooper()) }
    private var recognizer: SpeechRecognizer? = null

    @Volatile
    var isListening: Boolean = false
        private set

    fun hasAudioPermission(context: Context): Boolean {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun isAvailable(context: Context): Boolean {
        return hasAudioPermission(context) && SpeechRecognizer.isRecognitionAvailable(context)
    }

    /**
     * Pure deterministic voice transcript parser (unit-testable on JVM).
     */
    fun parseVoiceCommand(transcript: String?): VoiceCommand? {
        val norm = transcript?.trim()?.lowercase(Locale.US)?.replace(Regex("\\s+"), " ") ?: return null
        if (norm.isEmpty()) return null
        if (norm.contains("emergency") || norm.contains("stop") || norm.contains("halt")) {
            return VoiceCommand.EMERGENCY_STOP
        }
        if (norm.contains("accept") || norm.contains("confirm") || norm == "yes" ||
            norm.contains("yes accept") || norm.contains("take it") || norm.contains("book")
        ) {
            return VoiceCommand.CONFIRM_ACCEPT
        }
        if (norm.contains("reject") || norm.contains("dismiss") || norm.contains("skip") ||
            norm.contains("cancel") || norm == "no" || norm.contains("decline")
        ) {
            return VoiceCommand.DISMISS
        }
        if (norm.contains("repeat") || norm.contains("read") || norm.contains("again")) {
            return VoiceCommand.REPEAT_DETAILS
        }
        return null
    }

    fun startListening(
        context: Context,
        onCommand: (VoiceCommand, String) -> Unit,
        onUnavailableOrError: (String) -> Unit
    ) {
        if (!hasAudioPermission(context)) {
            onUnavailableOrError("Microphone permission required for voice confirmation.")
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            onUnavailableOrError("Speech recognition service unavailable on this device.")
            return
        }

        val appCtx = context.applicationContext
        mainHandler.post {
            stopListeningInternal()
            try {
                val sr = SpeechRecognizer.createSpeechRecognizer(appCtx)
                recognizer = sr
                isListening = true
                sr.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        isListening = false
                    }
                    override fun onError(error: Int) {
                        isListening = false
                        stopListeningInternal()
                        onUnavailableOrError("Voice recognition error ($error). Use touch controls.")
                    }
                    override fun onResults(results: Bundle?) {
                        isListening = false
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
                        for (phrase in matches) {
                            val cmd = parseVoiceCommand(phrase)
                            if (cmd != null) {
                                stopListeningInternal()
                                onCommand(cmd, phrase)
                                return
                            }
                        }
                        stopListeningInternal()
                        onUnavailableOrError("Command not recognized. Say Accept, Reject, or Stop.")
                    }
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                }
                sr.startListening(intent)
            } catch (ex: Exception) {
                isListening = false
                stopListeningInternal()
                onUnavailableOrError(ex.message ?: "Unable to start voice confirmation.")
            }
        }
    }

    fun stopListening() {
        mainHandler.post {
            stopListeningInternal()
        }
    }

    private fun stopListeningInternal() {
        isListening = false
        try {
            recognizer?.stopListening()
            recognizer?.cancel()
            recognizer?.destroy()
        } catch (_: Exception) {
            // Ignore
        }
        recognizer = null
    }
}
