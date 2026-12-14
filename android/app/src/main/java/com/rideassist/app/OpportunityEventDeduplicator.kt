package com.rideassist.app

import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.round

enum class DedupeDecision {
    ACCEPT_NEW,
    ACCEPT_UPDATE,
    SUPPRESS_DUPLICATE,
    IGNORE_OUT_OF_ORDER
}

/**
 * Thread-safe, bounded event deduplicator that uses a stable SHA-256 opportunity fingerprint
 * (platform + farePaise + pickup + drop + distanceTenths) and tracks per-notification-key updates
 * so legitimate notification updates replace pending alerts while duplicates and out-of-order
 * callbacks are cleanly suppressed without unbounded memory growth.
 */
class OpportunityEventDeduplicator(
    private val dedupeWindowMs: Long = 30_000L,
    private val maxTrackedEntries: Int = 256
) {
    private data class KeyState(val lastFingerprint: String, val lastPostTimeMs: Long, val recordedAtMs: Long)

    private val seenFingerprints = ConcurrentHashMap<String, Long>()
    private val activeKeys = ConcurrentHashMap<String, KeyState>()

    fun computeStableFingerprint(
        platformSlug: String,
        farePaise: Long,
        pickupLocation: String?,
        destinationLocation: String?,
        distanceKm: Double?
    ): String {
        val normPickup = pickupLocation?.trim()?.lowercase(Locale.US)?.take(60).orEmpty()
        val normDrop = destinationLocation?.trim()?.lowercase(Locale.US)?.take(60).orEmpty()
        val distTenths = if (distanceKm != null && distanceKm > 0.0) round(distanceKm * 10.0).toLong() else -1L
        val raw = "${platformSlug.lowercase(Locale.US)}|$farePaise|$normPickup|$normDrop|$distTenths"
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.take(16).joinToString("") { "%02x".format(it) }
    }

    @Synchronized
    fun evaluate(
        notificationKey: String?,
        fingerprint: String,
        postTimeMs: Long,
        nowMs: Long
    ): DedupeDecision {
        pruneIfNeeded(nowMs)

        if (!notificationKey.isNullOrBlank()) {
            val prevKey = activeKeys[notificationKey]
            if (prevKey != null) {
                if (postTimeMs > 0L && prevKey.lastPostTimeMs > 0L && postTimeMs < prevKey.lastPostTimeMs) {
                    return DedupeDecision.IGNORE_OUT_OF_ORDER
                }
                if (prevKey.lastFingerprint == fingerprint && (nowMs - prevKey.recordedAtMs) < dedupeWindowMs) {
                    return DedupeDecision.SUPPRESS_DUPLICATE
                }
                // Legitimate update to existing notification key (e.g., fare/route updated by partner app)
                activeKeys[notificationKey] = KeyState(fingerprint, postTimeMs, nowMs)
                seenFingerprints[fingerprint] = nowMs
                return DedupeDecision.ACCEPT_UPDATE
            }
        }

        val lastSeen = seenFingerprints[fingerprint]
        if (lastSeen != null && (nowMs - lastSeen) < dedupeWindowMs) {
            return DedupeDecision.SUPPRESS_DUPLICATE
        }

        seenFingerprints[fingerprint] = nowMs
        if (!notificationKey.isNullOrBlank()) {
            activeKeys[notificationKey] = KeyState(fingerprint, postTimeMs, nowMs)
        }
        return DedupeDecision.ACCEPT_NEW
    }

    @Synchronized
    fun removeKey(notificationKey: String?) {
        if (!notificationKey.isNullOrBlank()) {
            activeKeys.remove(notificationKey)
        }
    }

    @Synchronized
    fun clear() {
        seenFingerprints.clear()
        activeKeys.clear()
    }

    private fun pruneIfNeeded(nowMs: Long) {
        if (seenFingerprints.size > maxTrackedEntries) {
            val iter = seenFingerprints.entries.iterator()
            while (iter.hasNext()) {
                val e = iter.next()
                if ((nowMs - e.value) > dedupeWindowMs) iter.remove()
            }
            while (seenFingerprints.size > maxTrackedEntries) {
                val oldestKey = seenFingerprints.entries.minByOrNull { it.value }?.key ?: break
                seenFingerprints.remove(oldestKey)
            }
        }
        if (activeKeys.size > maxTrackedEntries) {
            val iter = activeKeys.entries.iterator()
            while (iter.hasNext()) {
                val e = iter.next()
                if ((nowMs - e.value.recordedAtMs) > dedupeWindowMs * 4L) iter.remove()
            }
        }
    }
}
