package com.rideassist.app

import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

enum class OpportunityClassification(val wireValue: String) {
    STRONG_MATCH("STRONG_MATCH"),
    GOOD_MATCH("GOOD_MATCH"),
    LOW_MATCH("LOW_MATCH"),
    REJECTED("REJECTED"),
    NEEDS_REVIEW("NEEDS_REVIEW"),
    INCOMPLETE_DATA("INCOMPLETE_DATA"),
    DUPLICATE("DUPLICATE")
}

data class ScoringWeights(
    val fareWeight: Int = 45,
    val routeWeight: Int = 25,
    val confidenceWeight: Int = 15,
    val detailWeight: Int = 15
)

data class SmartFilterConfig(
    val minimumFareInr: Int = 300,
    val maximumFareInr: Int? = null,
    val fareComparisonMethod: String = "gte",
    val locationFilterEnabled: Boolean = false,
    val fromLocation: String? = null,
    val toLocation: String? = null,
    val minimumFarePerKmInr: Double? = null,
    val maxDistanceKm: Double? = null,
    val maxDurationMin: Int? = null,
    val minimumOpportunityScore: Int = 0,
    /** Max distance from the driver to the pickup point (dead kilometres). Null = no limit. */
    val maxPickupDistanceKm: Double? = null,
    /** Minimum trip (drop) distance. Null = no limit. */
    val minTripDistanceKm: Double? = null,
    /** Canonical categories the driver wants (RideAssistFareParser.RIDE_CATEGORIES). Empty = any. */
    val preferredRideCategories: Set<String> = emptySet(),
    /** Minimum estimated earnings per hour (fare ÷ (pickup ETA + trip time)). Null = no limit. */
    val minEarningsPerHourInr: Double? = null,
    /** Zone / locality names to exclude from automatic acceptance or matching. */
    val excludedZones: Set<String> = emptySet(),
    /** Active driver profile ID used for acceptance rules & audit attribution. */
    val activeDriverProfileId: String? = null,
    val weights: ScoringWeights = ScoringWeights()
)

data class ScoringExplanation(
    val fareScore: Int,
    val routeScore: Int,
    val confidenceScore: Int,
    val detailScore: Int,
    val recommendation: String,
    val reasons: List<String>,
    val missingFields: List<String>
)

data class EvaluatedRideOpportunity(
    val algorithmVersion: String = RideAssistOpportunityEngine.ALGORITHM_VERSION,
    val platformSlug: String,
    val platformName: String,
    val packageName: String,
    val currency: String = "INR",
    val detectedFareInr: Double?,
    val detectedFarePaise: Long?,
    val pickupLocation: String?,
    val destinationLocation: String?,
    val distanceKm: Double?,
    val durationMin: Int?,
    val farePerKmInr: Double?,
    val extractionConfidence: Double,
    val parsingStatus: ParsingStatus,
    val routeMatchStatus: RouteMatchStatus,
    val score: Int,
    val classification: OpportunityClassification,
    val isEligible: Boolean,
    val shouldAlertDriver: Boolean,
    val processingStatus: String,
    val explanation: ScoringExplanation,
    val notificationTimestamp: String,
    val pickupDistanceKm: Double? = null,
    val rideCategory: String? = null,
    /** Seconds the offer stays open, only when the notification states it. */
    val offerExpiresInSec: Int? = null,
    /** Minutes to reach the pickup, only when the notification states it. */
    val pickupEtaMin: Int? = null,
    /** Fare ÷ (pickup ETA + trip time) in ₹/hour; null unless BOTH times are shown (never estimated). */
    val estimatedEarningsPerHourInr: Double? = null
)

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

/**
 * Canonical Phase 3 Smart Ride Evaluation, Filtering, Scoring (0..100) & Classification Engine.
 * Maintains exact deterministic parity with Backend TypeScript and Mobile TypeScript.
 */
object RideAssistOpportunityEngine {
    /**
     * Estimated ₹/hour for the driver's time on this offer: fare ÷ (minutes to pickup + trip minutes).
     * Returns null unless both times were shown — a missing pickup ETA would overstate the rate.
     */
    fun estimateEarningsPerHourInr(farePaise: Long?, pickupEtaMin: Int?, tripDurationMin: Int?): Double? {
        if (farePaise == null || farePaise <= 0 || pickupEtaMin == null || tripDurationMin == null) return null
        val totalMin = pickupEtaMin + tripDurationMin
        if (pickupEtaMin < 0 || tripDurationMin <= 0 || totalMin <= 0) return null
        return Math.round((farePaise / 100.0) * 60.0 / totalMin * 100.0) / 100.0
    }

    const val ALGORITHM_VERSION = "phase3-v1.0.0"
    private const val STRONG_MATCH_MIN = 80
    private const val GOOD_MATCH_MIN = 60


    fun computeFarePerKmInr(farePaise: Long?, distanceKm: Double?): Double? {
        if (farePaise == null || farePaise <= 0L) return null
        if (distanceKm == null || !distanceKm.isFinite() || distanceKm < 0.5) return null
        return round(farePaise.toDouble() / distanceKm) / 100.0
    }

    fun evaluateOpportunity(
        packageName: String,
        title: String?,
        body: String?,
        timestampMs: Long,
        config: SmartFilterConfig
    ): EvaluatedRideOpportunity {
        val parsed = RideAssistFareParser.parseNotification(
            packageName = packageName,
            title = title,
            body = body,
            timestampMs = timestampMs,
            locationFilterEnabled = config.locationFilterEnabled,
            fromLocation = config.fromLocation,
            toLocation = config.toLocation
        )

        // Platform-specific parser keeps the trip leg and the pickup leg apart (fare/km uses the trip leg only).
        val metrics = RideAssistFareParser.parserForPackage(packageName).extractMetrics(title, body)
        val distanceKm = metrics.tripDistanceKm
        val durationMin = metrics.tripDurationMin
        val pickupDistanceKm = metrics.pickupDistanceKm
        val pickupEtaMin = metrics.pickupEtaMin
        val rideCategory = RideAssistFareParser.extractRideCategory(title, body)
        val offerExpiresInSec = RideAssistFareParser.extractOfferExpirySeconds(title, body)

        if (parsed.parsingStatus == ParsingStatus.PROMOTIONAL_NOTIFICATION) {
            return EvaluatedRideOpportunity(
                platformSlug = parsed.platformSlug,
                platformName = parsed.platformName,
                packageName = packageName,
                detectedFareInr = null,
                detectedFarePaise = null,
                pickupLocation = null,
                destinationLocation = null,
                distanceKm = null,
                durationMin = null,
                farePerKmInr = null,
                extractionConfidence = 0.0,
                parsingStatus = ParsingStatus.PROMOTIONAL_NOTIFICATION,
                routeMatchStatus = RouteMatchStatus.NOT_APPLICABLE,
                score = 0,
                classification = OpportunityClassification.REJECTED,
                isEligible = false,
                shouldAlertDriver = false,
                processingStatus = "filtered",
                explanation = ScoringExplanation(
                    fareScore = 0,
                    routeScore = 0,
                    confidenceScore = 0,
                    detailScore = 0,
                    recommendation = "Promotional or non-ride notification ignored.",
                    reasons = listOf("Identified as promotional, earnings summary, or non-ride message."),
                    missingFields = listOf("fare", "pickup", "destination", "distance", "duration")
                ),
                notificationTimestamp = parsed.notificationTimestamp
            )
        }

        val fareInr = parsed.detectedFareInr
        if (fareInr == null || !fareInr.isFinite() || fareInr <= 0.0 || fareInr > 50000.0) {
            return EvaluatedRideOpportunity(
                platformSlug = parsed.platformSlug,
                platformName = parsed.platformName,
                packageName = packageName,
                detectedFareInr = null,
                detectedFarePaise = null,
                pickupLocation = parsed.pickupLocation,
                destinationLocation = parsed.destinationLocation,
                distanceKm = distanceKm,
                durationMin = durationMin,
                farePerKmInr = null,
                extractionConfidence = 0.0,
                parsingStatus = parsed.parsingStatus,
                routeMatchStatus = RouteMatchStatus.NOT_APPLICABLE,
                score = 0,
                classification = OpportunityClassification.REJECTED,
                isEligible = false,
                shouldAlertDriver = false,
                processingStatus = "filtered",
                explanation = ScoringExplanation(
                    fareScore = 0,
                    routeScore = 0,
                    confidenceScore = 0,
                    detailScore = 0,
                    recommendation = "No valid INR ride fare detected.",
                    reasons = listOf("Notification did not contain a valid positive INR fare amount."),
                    missingFields = listOf("fare")
                ),
                notificationTimestamp = parsed.notificationTimestamp
            )
        }

        val farePaise = RideAssistFareParser.toPaise(fareInr)
        val minPaise = config.minimumFareInr.toLong() * 100L
        val farePerKmInr = computeFarePerKmInr(farePaise, distanceKm)
        val farePassed = RideAssistFareParser.isEligible(fareInr, config.minimumFareInr, config.fareComparisonMethod)

        val hasPickup = !parsed.pickupLocation.isNullOrBlank()
        val hasDrop = !parsed.destinationLocation.isNullOrBlank()
        val hasFullRoute = hasPickup && hasDrop

        var confidence = when {
            hasFullRoute -> 0.90
            hasPickup || hasDrop -> 0.80
            else -> 0.70
        }
        if (distanceKm != null) confidence = min(0.98, round((confidence + 0.05) * 100.0) / 100.0)
        if (durationMin != null) confidence = min(0.98, round((confidence + 0.03) * 100.0) / 100.0)

        val missingFields = mutableListOf<String>()
        if (!hasPickup) missingFields.add("pickup")
        if (!hasDrop) missingFields.add("destination")
        if (distanceKm == null) missingFields.add("distance")
        if (durationMin == null) missingFields.add("duration")

        val reasons = mutableListOf<String>()
        var hardRejected = !farePassed
        var incompleteRequiredData = false

        if (farePassed) {
            reasons.add("Fare ₹${farePaise / 100.0} passed minimum rule (${config.fareComparisonMethod} ₹${config.minimumFareInr}).")
        } else {
            reasons.add("Fare ₹${farePaise / 100.0} did not meet minimum rule (${config.fareComparisonMethod} ₹${config.minimumFareInr}).")
        }

        if (config.maximumFareInr != null && config.maximumFareInr > 0) {
            if (farePaise > config.maximumFareInr.toLong() * 100L) {
                hardRejected = true
                reasons.add("Fare exceeds maximum cap ₹${config.maximumFareInr}.")
            }
        }

        if (config.locationFilterEnabled) {
            when (parsed.routeMatchStatus) {
                RouteMatchStatus.MATCHED -> reasons.add("Route preference matched pickup/destination direction.")
                RouteMatchStatus.MISMATCH -> {
                    hardRejected = true
                    reasons.add("Route did not match preferred pickup → destination direction.")
                }
                RouteMatchStatus.ROUTE_INFO_UNAVAILABLE -> {
                    incompleteRequiredData = true
                    reasons.add("Route information unavailable in notification while location filter is enabled.")
                }
                else -> {}
            }
        }

        if (config.minimumFarePerKmInr != null && config.minimumFarePerKmInr > 0.0) {
            if (farePerKmInr == null) {
                incompleteRequiredData = true
                reasons.add("Distance unavailable — cannot verify minimum ₹${config.minimumFarePerKmInr}/km rule.")
            } else if (RideAssistFareParser.toPaise(farePerKmInr) < RideAssistFareParser.toPaise(config.minimumFarePerKmInr)) {
                hardRejected = true
                reasons.add("Fare rate ₹$farePerKmInr/km is below minimum ₹${config.minimumFarePerKmInr}/km.")
            }
        }

        if (config.maxDistanceKm != null && config.maxDistanceKm > 0.0) {
            if (distanceKm == null) {
                incompleteRequiredData = true
                reasons.add("Distance unavailable — cannot verify max ${config.maxDistanceKm} km limit.")
            } else if (distanceKm > config.maxDistanceKm) {
                hardRejected = true
                reasons.add("Trip distance $distanceKm km exceeds max ${config.maxDistanceKm} km.")
            }
        }

        if (config.maxPickupDistanceKm != null && config.maxPickupDistanceKm > 0.0) {
            if (pickupDistanceKm == null) {
                incompleteRequiredData = true
                reasons.add("Pickup distance unavailable — cannot verify max ${config.maxPickupDistanceKm} km pickup limit.")
            } else if (pickupDistanceKm > config.maxPickupDistanceKm) {
                hardRejected = true
                reasons.add("Pickup is $pickupDistanceKm km away, beyond your max ${config.maxPickupDistanceKm} km.")
            }
        }

        if (config.maxDurationMin != null && config.maxDurationMin > 0) {
            if (durationMin == null) {
                incompleteRequiredData = true
                reasons.add("Duration unavailable — cannot verify max ${config.maxDurationMin} min limit.")
            } else if (durationMin > config.maxDurationMin) {
                hardRejected = true
                reasons.add("Trip duration $durationMin min exceeds max ${config.maxDurationMin} min.")
            }
        }

        if (config.minTripDistanceKm != null && config.minTripDistanceKm > 0.0) {
            if (distanceKm == null) {
                incompleteRequiredData = true
                reasons.add("Trip distance unavailable — cannot verify min ${config.minTripDistanceKm} km trip.")
            } else if (distanceKm < config.minTripDistanceKm) {
                hardRejected = true
                reasons.add("Trip distance $distanceKm km is below your min ${config.minTripDistanceKm} km.")
            }
        }

        val earningsPerHour = estimateEarningsPerHourInr(farePaise, pickupEtaMin, durationMin)
        if (config.minEarningsPerHourInr != null && config.minEarningsPerHourInr > 0.0) {
            if (earningsPerHour == null) {
                incompleteRequiredData = true
                reasons.add("Pickup or trip time not shown — cannot verify min ₹${config.minEarningsPerHourInr}/hour.")
            } else if (earningsPerHour < config.minEarningsPerHourInr) {
                hardRejected = true
                reasons.add("Estimated ₹$earningsPerHour/hour is below your min ₹${config.minEarningsPerHourInr}/hour.")
            }
        }

        if (config.preferredRideCategories.isNotEmpty()) {
            if (rideCategory == null) {
                incompleteRequiredData = true
                reasons.add("Ride category not shown — cannot verify your preferred categories.")
            } else if (rideCategory !in config.preferredRideCategories) {
                hardRejected = true
                reasons.add("Category '$rideCategory' is not in your preferred categories.")
            }
        }

        var fareScore = 0
        if (!hardRejected && farePassed) {
            val ratio = farePaise.toDouble() / max(1L, minPaise).toDouble()
            fareScore = when {
                config.fareComparisonMethod == "eq" -> 85
                ratio >= 2.0 -> 100
                ratio >= 1.5 -> 92
                ratio >= 1.25 -> 84
                ratio >= 1.1 -> 76
                else -> 68
            }
            if (farePerKmInr != null) {
                if (farePerKmInr >= 25.0) fareScore = min(100, fareScore + 8)
                else if (farePerKmInr >= 18.0) fareScore = min(100, fareScore + 4)
            }
        }

        val routeScore = if (config.locationFilterEnabled) {
            if (parsed.routeMatchStatus == RouteMatchStatus.MATCHED) 100 else 0
        } else {
            when {
                hasFullRoute -> 85
                hasPickup || hasDrop -> 60
                else -> 40
            }
        }

        val confidenceScore = round(confidence * 100.0).toInt().coerceIn(0, 100)
        var detailScore = 20
        if (hasPickup) detailScore += 25
        if (hasDrop) detailScore += 25
        if (distanceKm != null) detailScore += 15
        if (durationMin != null) detailScore += 15

        val w = config.weights
        val weightSum = max(1, w.fareWeight + w.routeWeight + w.confidenceWeight + w.detailWeight)
        var score = round(
            (fareScore * w.fareWeight +
                routeScore * w.routeWeight +
                confidenceScore * w.confidenceWeight +
                detailScore * w.detailWeight).toDouble() / weightSum.toDouble()
        ).toInt().coerceIn(0, 100)

        if (hardRejected) score = min(score, 39)
        else if (incompleteRequiredData) score = min(score, 55)

        val minScoreThreshold = config.minimumOpportunityScore.coerceIn(0, 100)
        val classification: OpportunityClassification
        val recommendation: String
        val processingStatus: String

        when {
            hardRejected -> {
                classification = OpportunityClassification.REJECTED
                recommendation = "Opportunity rejected by configured fare or route filters."
                processingStatus = "filtered"
            }
            incompleteRequiredData -> {
                classification = OpportunityClassification.INCOMPLETE_DATA
                recommendation = "Incomplete ride details — required route or trip metric missing."
                processingStatus = "incomplete"
            }
            confidence < 0.65 || score < minScoreThreshold -> {
                classification = OpportunityClassification.NEEDS_REVIEW
                recommendation = if (score < minScoreThreshold) {
                    "Score $score/100 is below your minimum acceptable score ($minScoreThreshold/100)."
                } else {
                    "Low extraction confidence — review manually in partner app."
                }
                processingStatus = "needs_review"
            }
            score >= STRONG_MATCH_MIN -> {
                classification = OpportunityClassification.STRONG_MATCH
                recommendation = "Strong opportunity matching your fare and preference rules."
                processingStatus = "alerted"
            }
            score >= GOOD_MATCH_MIN -> {
                classification = OpportunityClassification.GOOD_MATCH
                recommendation = "Good opportunity meeting your configured filters."
                processingStatus = "alerted"
            }
            else -> {
                classification = OpportunityClassification.LOW_MATCH
                recommendation = "Eligible opportunity with modest overall score."
                processingStatus = "alerted"
            }
        }

        val shouldAlert = classification == OpportunityClassification.STRONG_MATCH ||
            classification == OpportunityClassification.GOOD_MATCH ||
            classification == OpportunityClassification.LOW_MATCH

        val finalParsingStatus = if (incompleteRequiredData) {
            ParsingStatus.INCOMPLETE_NOTIFICATION
        } else {
            ParsingStatus.VALID_RIDE_OPPORTUNITY
        }

        return EvaluatedRideOpportunity(
            platformSlug = parsed.platformSlug,
            platformName = parsed.platformName,
            packageName = packageName,
            detectedFareInr = farePaise / 100.0,
            detectedFarePaise = farePaise,
            pickupLocation = parsed.pickupLocation,
            destinationLocation = parsed.destinationLocation,
            distanceKm = distanceKm,
            durationMin = durationMin,
            farePerKmInr = farePerKmInr,
            extractionConfidence = confidence,
            parsingStatus = finalParsingStatus,
            routeMatchStatus = parsed.routeMatchStatus,
            score = score,
            classification = classification,
            isEligible = shouldAlert,
            shouldAlertDriver = shouldAlert,
            processingStatus = processingStatus,
            explanation = ScoringExplanation(
                fareScore = fareScore,
                routeScore = routeScore,
                confidenceScore = confidenceScore,
                detailScore = detailScore,
                recommendation = recommendation,
                reasons = reasons,
                missingFields = missingFields
            ),
            notificationTimestamp = parsed.notificationTimestamp,
            pickupDistanceKm = pickupDistanceKm,
            rideCategory = rideCategory,
            offerExpiresInSec = offerExpiresInSec,
            pickupEtaMin = pickupEtaMin,
            estimatedEarningsPerHourInr = earningsPerHour
        )
    }
}
