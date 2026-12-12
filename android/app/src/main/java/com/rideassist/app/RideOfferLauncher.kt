package com.rideassist.app

import android.app.ActivityOptions
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Remembers, per ride app, the offer notification's own tap target for a short time. Pure logic so it can be
 * unit tested without Android; [RideOfferLauncher] wraps it with PendingIntent.
 */
class OfferTargetStore<T : Any>(private val ttlMs: Long = DEFAULT_TTL_MS) {
    private data class Entry<T>(val target: T, val offerKey: String, val storedAtMs: Long)

    private val byPackage = HashMap<String, Entry<T>>()

    @Synchronized
    fun remember(packageName: String, offerKey: String, target: T, nowMs: Long) {
        byPackage[packageName] = Entry(target, offerKey, nowMs)
    }

    /** The newest live target for this app, or null when none was seen or it has expired. */
    @Synchronized
    fun current(packageName: String, nowMs: Long): T? {
        val e = byPackage[packageName] ?: return null
        if (nowMs - e.storedAtMs > ttlMs || nowMs < e.storedAtMs) {
            byPackage.remove(packageName)
            return null
        }
        return e.target
    }

    @Synchronized
    fun forget(packageName: String) {
        byPackage.remove(packageName)
    }

    /** Drops the target only if it still belongs to this offer (the notification was removed). */
    @Synchronized
    fun forgetOffer(packageName: String, offerKey: String) {
        if (byPackage[packageName]?.offerKey == offerKey) byPackage.remove(packageName)
    }

    @Synchronized
    fun clear() = byPackage.clear()

    companion object {
        /** Ride offers expire within seconds to a couple of minutes; never reuse an older tap target. */
        const val DEFAULT_TTL_MS = 120_000L
    }
}

/**
 * Opens the ride app directly on the offer by sending the ride app's OWN notification tap target
 * (`Notification.contentIntent`) — exactly what happens when the driver taps that notification. It does not tap,
 * click or accept anything: the driver accepts in the ride app. Falls back to the app's launcher screen.
 *
 * Targets are kept in memory only (never persisted) and expire after [OfferTargetStore.DEFAULT_TTL_MS].
 */
object RideOfferLauncher {
    val store = OfferTargetStore<PendingIntent>()

    fun remember(packageName: String, offerKey: String, contentIntent: PendingIntent?, nowMs: Long = System.currentTimeMillis()) {
        if (contentIntent != null) store.remember(packageName, offerKey, contentIntent, nowMs)
    }

    fun currentOfferIntent(packageName: String, nowMs: Long = System.currentTimeMillis()): PendingIntent? =
        store.current(packageName, nowMs)

    /**
     * Must be called from a driver action (button / notification tap). Returns true when the offer screen or
     * the app was opened.
     */
    fun openOffer(context: Context, packageName: String): Boolean {
        currentOfferIntent(packageName)?.let { pi ->
            try {
                if (Build.VERSION.SDK_INT >= 34) {
                    val opts = ActivityOptions.makeBasic()
                        .setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
                    pi.send(context, 0, null, null, null, null, opts.toBundle())
                } else {
                    pi.send()
                }
                return true
            } catch (_: PendingIntent.CanceledException) {
                store.forget(packageName) // offer gone (expired/taken) — fall back to the app
            } catch (_: Exception) {
                store.forget(packageName)
            }
        }
        return openApp(context, packageName)
    }

    fun openApp(context: Context, packageName: String): Boolean {
        val launch = context.packageManager.getLaunchIntentForPackage(packageName) ?: return false
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        return try {
            context.startActivity(launch)
            true
        } catch (_: Exception) {
            false
        }
    }
}
