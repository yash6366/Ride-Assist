package com.rideassist.app

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.round

enum class RouteMatchStatus(val wireValue: String) {
    NOT_APPLICABLE("not_applicable"),
    MATCHED("matched"),
    MISMATCH("mismatch"),
    ROUTE_INFO_UNAVAILABLE("route_info_unavailable")
}

enum class ParsingStatus(val wireValue: String) {
    VALID_RIDE_OPPORTUNITY("valid_ride_opportunity"),
    INCOMPLETE_NOTIFICATION("incomplete_notification"),
    UNSUPPORTED_FORMAT("unsupported_format"),
    PROMOTIONAL_NOTIFICATION("promotional_notification"),
    INVALID_FARE("invalid_fare"),
    DUPLICATE_NOTIFICATION("duplicate_notification")
}

data class RouteMatchResult(
    val status: RouteMatchStatus,
    val passes: Boolean
)

data class ExtractedRoute(
    val pickupLocation: String?,
    val destinationLocation: String?
)

data class ParsedRideOpportunity(
    val platformSlug: String,
    val platformName: String,
    val packageName: String,
    val rawText: String,
    val detectedFareInr: Double?,
    val currency: String = "INR",
    val pickupLocation: String?,
    val destinationLocation: String?,
    val notificationTimestamp: String,
    val extractionConfidence: Double,
    val routeMatchStatus: RouteMatchStatus,
    val parsingStatus: ParsingStatus,
    val notificationFormatVerified: Boolean = false
)

interface PlatformNotificationParser {
    val slug: String
    val displayName: String
    val notificationFormatVerified: Boolean
        get() = false

    fun extractFareInr(title: String?, body: String?): Double?
    fun extractRoute(title: String?, body: String?): ExtractedRoute
}

open class BaseIndianRideParser(
    override val slug: String,
    override val displayName: String
) : PlatformNotificationParser {
    override fun extractFareInr(title: String?, body: String?): Double? =
        RideAssistFareParser.extractFareInr(title, body)

    override fun extractRoute(title: String?, body: String?): ExtractedRoute =
        RideAssistFareParser.extractRouteLocations(title, body)
}

class UberNotificationParser : BaseIndianRideParser("uber", "Uber Driver")
class RapidoNotificationParser : BaseIndianRideParser("rapido", "Rapido Captain")
class NammaYatriNotificationParser : BaseIndianRideParser("namma_yatri", "Namma Yatri Driver")
class OlaNotificationParser : BaseIndianRideParser("ola", "Ola Driver")
class InDriveNotificationParser : BaseIndianRideParser("indrive", "inDrive Driver")
class PorterNotificationParser : BaseIndianRideParser("porter", "Porter Partner")
class GenericRideNotificationParser : BaseIndianRideParser("unknown", "Ride App")

object RideAssistFareParser {
    // Unified with backend NON_RIDE_NOTIFICATION_PATTERNS
    private val NON_RIDE_REGEX = Regex(
        """\b(bonus|incentive|quest|streak|referral|refer\s+and\s+earn|cashback|promo|offer\s+unlocked|today'?s\s+earnings|daily\s+earnings|weekly\s+earnings|weekly\s+summary|payout|credited\s+to\s+bank|wallet\s+balance|settled|trip\s+completed|ride\s+completed|payment\s+received|rating\s+updated|document\s+expir|kyc|account\s+verified)\b""",
        RegexOption.IGNORE_CASE
    )

    // Reject percentage discounts ("Festive offer 50% off"), trip counts ("Total 5 trips"), and negative values ("Fare -50")
    private val LABELED_REGEX = Regex(
        """\b(?:total\s*(?:fare|amount)?|est\.?\s*fare|estimated\s*fare|trip\s*fare|ride\s*fare|fare|offer)\s*(?::\s*|\s+)(?!\s*-)(?:(₹|(?<![a-zA-Z])(?:rs\.|rs\b|inr\b))\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|percent|off|km|m|min|mins|hr|hrs|trips?|rides?|orders?|pts?|points?|stars?|rating)\b)""",
        RegexOption.IGNORE_CASE
    )

    private val CURRENCY_REGEX = Regex(
        """(?<![a-zA-Z])([+-])?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|percent|km|m|min|mins|hr|hrs|trips?|rides?|orders?)\b)""",
        RegexOption.IGNORE_CASE
    )

    private val RUPEES_SUFFIX_REGEX = Regex(
        """([+-])?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.|rs\b|inr\b)""",
        RegexOption.IGNORE_CASE
    )

    private val LABELED_PICKUP_REGEX = Regex(
        """\b(?:pickup|pick\s*-?\s*up|from)\s*[:\-]\s*([^\n•|;]+?)(?=\s*(?:\b(?:drop|drop\s*-?\s*off|destination|to)\s*[:\-]|•|\||$))""",
        RegexOption.IGNORE_CASE
    )

    private val LABELED_DROP_REGEX = Regex(
        """\b(?:drop|drop\s*-?\s*off|destination|to)\s*[:\-]\s*([^\n•|;]+?)(?=\s*(?:•|\||$|₹|\b(?:rs\.?|inr|fare|est\.?|total|km|min)\b))""",
        RegexOption.IGNORE_CASE
    )

    private val ARROW_SPLIT_REGEX = Regex("""\s*(?:→|->|\bto\b)\s*""", RegexOption.IGNORE_CASE)

    private val LOCATION_NOISE_PREFIX_REGEX = Regex(
        """^(?:new\s+(?:ride|trip|order|booking|request)|ride\s+request|trip\s+request|uber(?:\s+driver)?|rapido(?:\s+captain)?|ola(?:\s+driver)?|namma\s+yatri(?:\s+driver)?|indrive(?:\s+driver)?|est\.?\s*fare|estimated\s*fare|total|fare|offer)\b[\s:•\-|]*""",
        RegexOption.IGNORE_CASE
    )

    private val FARE_OR_METRIC_STRIP_REGEX = Regex(
        """(?:[+-]?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:rupees|rs\.|rs\b|inr\b)|\b\d+(?:\.\d+)?\s*(?:km|m|min|mins|hr|hrs)\b)""",
        RegexOption.IGNORE_CASE
    )

    private val STOP_WORDS = setOf("to", "in", "at", "of", "on", "by", "the", "and", "for", "via", "from")

    private val PHONE_NUMBER_STRIP_REGEX = Regex("""(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b|\b\d{10,12}\b""")

    private val INVALID_FARE_HINT_REGEX = Regex(
        """(?:\b(?:fare|total|offer|est\.?\s*fare|estimated\s*fare)\s*(?::\s*|\s+)(?:-\d+|(?:₹|rs\.?|inr)\s*(?:-\d+|0(?:\.0{1,2})?\b))|-\s*\d+(?:\.\d{1,2})?\s*(?:rupees|rs\.?|inr)\b|(?:₹|rs\.?|inr)\s*(?:-\d+|0(?:\.0{1,2})?\b))""",
        RegexOption.IGNORE_CASE
    )

    private val PACKAGE_MAP = mapOf(
        "com.ubercab.driver" to Pair("uber", "Uber Driver"),
        "com.rapido.rider" to Pair("rapido", "Rapido Captain"),
        "com.rapido.captain" to Pair("rapido", "Rapido Captain"),
        "in.juspay.nammayatripartner" to Pair("namma_yatri", "Namma Yatri Driver"),
        "com.olacabs.oladriver" to Pair("ola", "Ola Driver"),
        "sinet.startup.indriver" to Pair("indrive", "inDrive Driver"),
        "com.theporter.android.driverapp" to Pair("porter", "Porter Partner")
    )

    private val PARSERS: Map<String, PlatformNotificationParser> = mapOf(
        "uber" to UberNotificationParser(),
        "rapido" to RapidoNotificationParser(),
        "namma_yatri" to NammaYatriNotificationParser(),
        "ola" to OlaNotificationParser(),
        "indrive" to InDriveNotificationParser(),
        "porter" to PorterNotificationParser()
    )

    private val GENERIC_PARSER: PlatformNotificationParser = GenericRideNotificationParser()

    fun formatUtcIso8601(epochMillis: Long): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date(epochMillis))
    }

    fun identifyPlatform(packageName: String): Pair<String, String>? {
        return PACKAGE_MAP[packageName.trim().lowercase(Locale.US)]
    }

    /**
     * Case-insensitive package matching that also links known package aliases (e.g. Rapido
     * com.rapido.rider <-> com.rapido.captain) so either alias matches when Rapido is enabled.
     */
    fun matchesEnabledPackages(packageName: String, enabledPackages: Set<String>): Boolean {
        val normalizedPkg = packageName.trim().lowercase(Locale.US)
        if (normalizedPkg.isEmpty()) return false
        if (enabledPackages.any { it.trim().equals(normalizedPkg, ignoreCase = true) }) {
            return true
        }
        val targetSlug = identifyPlatform(normalizedPkg)?.first ?: return false
        return enabledPackages.any { enabled ->
            identifyPlatform(enabled)?.first == targetSlug
        }
    }

    fun parserForPackage(packageName: String): PlatformNotificationParser {
        val slug = identifyPlatform(packageName)?.first ?: return GENERIC_PARSER
        return PARSERS[slug] ?: GENERIC_PARSER
    }

    fun comparisonSymbol(method: String): String = when (method) {
        "gt" -> ">"
        "eq" -> "="
        else -> "≥"
    }

    fun toPaise(amountInr: Double): Long = round(amountInr * 100.0).toLong()

    private fun parseNumber(raw: String): Double? {
        val clean = raw.replace(",", "").trim()
        val value = clean.toDoubleOrNull() ?: return null
        if (!value.isFinite() || value <= 0.0 || value > 50000.0) return null
        return toPaise(value) / 100.0
    }

    fun extractFareInr(title: String?, body: String?): Double? {
        val rawText = "${title.orEmpty()} ${body.orEmpty()}".replace(Regex("\\s+"), " ").trim()
        if (rawText.isEmpty() || NON_RIDE_REGEX.containsMatchIn(rawText)) return null

        // Strip Indian phone numbers so contact digits are never misparsed as INR fares
        val text = PHONE_NUMBER_STRIP_REGEX.replace(rawText, " ").replace(Regex("\\s+"), " ").trim()

        val labeledWithCurrency = mutableListOf<Double>()
        val labeledBare = mutableListOf<Double>()
        for (match in LABELED_REGEX.findAll(text)) {
            val matchedText = match.value.lowercase(Locale.US)
            val currencyToken = match.groupValues[1]
            val num = parseNumber(match.groupValues[2]) ?: continue
            if (currencyToken.isNotBlank()) {
                labeledWithCurrency.add(num)
            } else {
                // Require explicit fare context ("fare" or "total fare") for bare numbers without ₹/Rs/INR;
                // never treat generic "offer 50" or "total 5" without currency as a ride fare
                if (matchedText.contains("fare")) {
                    labeledBare.add(num)
                }
            }
        }
        if (labeledWithCurrency.isNotEmpty()) return labeledWithCurrency.maxOrNull()
        if (labeledBare.isNotEmpty()) return labeledBare.maxOrNull()

        val primaryCurrency = mutableListOf<Double>()
        for (match in CURRENCY_REGEX.findAll(text)) {
            val sign = match.groupValues[1]
            if (sign == "+" || sign == "-") continue
            parseNumber(match.groupValues[2])?.let { primaryCurrency.add(it) }
        }
        if (primaryCurrency.isNotEmpty()) return primaryCurrency.maxOrNull()

        val suffix = mutableListOf<Double>()
        for (match in RUPEES_SUFFIX_REGEX.findAll(text)) {
            val sign = match.groupValues[1]
            if (sign == "+" || sign == "-") continue
            parseNumber(match.groupValues[2])?.let { suffix.add(it) }
        }
        if (suffix.isNotEmpty()) return suffix.maxOrNull()

        return null
    }

    private fun cleanLocationSegment(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        var s = raw.replace(Regex("\\s+"), " ").trim()
        s = FARE_OR_METRIC_STRIP_REGEX.replace(s, " ").trim()
        // Strip leading noise labels iteratively
        var prev: String
        do {
            prev = s
            s = LOCATION_NOISE_PREFIX_REGEX.replace(s, "").trim()
            s = s.trim('•', '|', '-', ':', ',', '.', ' ')
        } while (s != prev && s.isNotEmpty())
        s = s.replace(Regex("\\s+"), " ").trim('•', '|', '-', ':', ',', '.', ' ')
        if (s.length < 2) return null
        // Must contain at least two letters to avoid pure numeric/punctuation fragments
        val letterCount = s.count { it.isLetter() }
        if (letterCount < 2) return null
        return s.take(120)
    }

    /**
     * Extracts structured pickup and destination locations without ever inventing missing fields.
     */
    fun extractRouteLocations(title: String?, body: String?): ExtractedRoute {
        val combined = listOfNotNull(title?.trim()?.takeIf { it.isNotEmpty() }, body?.trim()?.takeIf { it.isNotEmpty() })
            .joinToString("\n")
            .trim()
        if (combined.isEmpty()) return ExtractedRoute(null, null)

        // 1. Explicit labeled fields (e.g., "Pickup: Majestic • Drop: Electronic City", "From: ... To: ...")
        val labeledPickup = LABELED_PICKUP_REGEX.find(combined)?.groupValues?.getOrNull(1)?.let { cleanLocationSegment(it) }
        val labeledDrop = LABELED_DROP_REGEX.find(combined)?.groupValues?.getOrNull(1)?.let { cleanLocationSegment(it) }
        if (labeledPickup != null || labeledDrop != null) {
            return ExtractedRoute(labeledPickup, labeledDrop)
        }

        // 2. Delimited directional segments ("Majestic → Electronic City", "Majestic -> Electronic City", "Majestic to Electronic City")
        val segments = combined.split(Regex("[\\n•|]+"))
        for (seg in segments) {
            val trimmedSeg = seg.trim()
            if (trimmedSeg.isEmpty()) continue
            val parts = ARROW_SPLIT_REGEX.split(trimmedSeg, limit = 2)
            if (parts.size == 2) {
                val pickup = cleanLocationSegment(parts[0])
                val drop = cleanLocationSegment(parts[1])
                if (pickup != null || drop != null) {
                    return ExtractedRoute(pickup, drop)
                }
            }
        }

        // 3. Fallback: try full single-line delimiter split across combined text
        val flat = combined.replace(Regex("\\s+"), " ")
        val flatParts = ARROW_SPLIT_REGEX.split(flat, limit = 2)
        if (flatParts.size == 2) {
            val pickup = cleanLocationSegment(flatParts[0])
            val drop = cleanLocationSegment(flatParts[1])
            if (pickup != null || drop != null) {
                return ExtractedRoute(pickup, drop)
            }
        }

        return ExtractedRoute(null, null)
    }

    /**
     * Exact integer-paise monetary comparison avoiding floating-point drift across all layers.
     */
    fun isEligible(fareInr: Double?, minimumFareInr: Int, comparisonMethod: String = "gte"): Boolean {
        if (fareInr == null || !fareInr.isFinite() || fareInr <= 0.0 || fareInr > 50000.0) return false
        if (minimumFareInr < 1 || minimumFareInr > 50000) return false
        val farePaise = toPaise(fareInr)
        val minPaise = minimumFareInr.toLong() * 100L
        return when (comparisonMethod) {
            "gt" -> farePaise > minPaise
            "eq" -> farePaise == minPaise
            else -> farePaise >= minPaise
        }
    }

    private fun normalizeTokens(value: String): List<String> {
        return value.lowercase(Locale.US)
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .split(Regex("\\s+"))
            .filter { token -> token.length >= 2 && !STOP_WORDS.contains(token) }
    }

    private fun textMatchesLocation(haystack: String, target: String): Boolean {
        val cleanH = haystack.lowercase(Locale.US).replace(Regex("\\s+"), " ").trim()
        val cleanT = target.lowercase(Locale.US).replace(Regex("\\s+"), " ").trim()
        if (cleanH.isEmpty() || cleanT.isEmpty()) return false
        if (cleanH.contains(cleanT)) return true
        val haystackTokens = normalizeTokens(cleanH).toSet()
        val targetTokens = normalizeTokens(cleanT)
        if (targetTokens.isEmpty()) return false
        return targetTokens.all { t ->
            haystackTokens.contains(t) || (t.length >= 3 && cleanH.contains(t))
        }
    }

    /**
     * Direction-aware route evaluation:
     * - Reversed routes ("Electronic City → Bengaluru Majestic") NEVER match From=Majestic, To=Electronic City.
     * - Missing pickup or destination when required returns ROUTE_INFO_UNAVAILABLE (passes = false).
     */
    fun evaluateRouteMatch(
        locationFilterEnabled: Boolean,
        fromLocation: String?,
        toLocation: String?,
        pickupInfo: String?,
        dropInfo: String?,
        rawText: String?
    ): RouteMatchResult {
        if (!locationFilterEnabled) {
            return RouteMatchResult(RouteMatchStatus.NOT_APPLICABLE, true)
        }
        val wantFrom = fromLocation?.trim().orEmpty()
        val wantTo = toLocation?.trim().orEmpty()
        if (wantFrom.isEmpty() && wantTo.isEmpty()) {
            return RouteMatchResult(RouteMatchStatus.NOT_APPLICABLE, true)
        }

        val extracted = if (pickupInfo.isNullOrBlank() || dropInfo.isNullOrBlank()) {
            extractRouteLocations(null, rawText)
        } else {
            ExtractedRoute(null, null)
        }

        val resolvedPickup = pickupInfo?.trim()?.takeIf { it.isNotEmpty() } ?: extracted.pickupLocation
        val resolvedDrop = dropInfo?.trim()?.takeIf { it.isNotEmpty() } ?: extracted.destinationLocation

        // Require directional fields: never fall back to matching both From and To against the unsplit raw string
        if (wantFrom.isNotEmpty() && wantTo.isNotEmpty()) {
            if (resolvedPickup.isNullOrBlank() || resolvedDrop.isNullOrBlank()) {
                return RouteMatchResult(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, false)
            }
            val fromOk = textMatchesLocation(resolvedPickup, wantFrom)
            val toOk = textMatchesLocation(resolvedDrop, wantTo)
            return if (fromOk && toOk) {
                RouteMatchResult(RouteMatchStatus.MATCHED, true)
            } else {
                RouteMatchResult(RouteMatchStatus.MISMATCH, false)
            }
        }

        if (wantFrom.isNotEmpty()) {
            val pickupCandidate = resolvedPickup ?: cleanLocationSegment(rawText)
            if (pickupCandidate.isNullOrBlank()) {
                return RouteMatchResult(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, false)
            }
            return if (textMatchesLocation(pickupCandidate, wantFrom)) {
                RouteMatchResult(RouteMatchStatus.MATCHED, true)
            } else {
                RouteMatchResult(RouteMatchStatus.MISMATCH, false)
            }
        }

        // Only wantTo is set: require an explicit destination segment so a pickup-only notification is not falsely matched
        if (resolvedDrop.isNullOrBlank()) {
            return RouteMatchResult(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, false)
        }
        return if (textMatchesLocation(resolvedDrop, wantTo)) {
            RouteMatchResult(RouteMatchStatus.MATCHED, true)
        } else {
            RouteMatchResult(RouteMatchStatus.MISMATCH, false)
        }
    }

    /**
     * Complete platform-aware parsing pipeline returning a normalized ParsedRideOpportunity.
     */
    fun parseNotification(
        packageName: String,
        title: String?,
        body: String?,
        timestampMs: Long,
        locationFilterEnabled: Boolean = false,
        fromLocation: String? = null,
        toLocation: String? = null
    ): ParsedRideOpportunity {
        val parser = parserForPackage(packageName)
        val platformInfo = identifyPlatform(packageName)
        val slug = platformInfo?.first ?: parser.slug
        val name = platformInfo?.second ?: packageName
        val rawText = "${title.orEmpty()} ${body.orEmpty()}".replace(Regex("\\s+"), " ").trim()
        val isoTs = formatUtcIso8601(timestampMs)

        if (rawText.isEmpty()) {
            return ParsedRideOpportunity(
                platformSlug = slug,
                platformName = name,
                packageName = packageName,
                rawText = "",
                detectedFareInr = null,
                pickupLocation = null,
                destinationLocation = null,
                notificationTimestamp = isoTs,
                extractionConfidence = 0.0,
                routeMatchStatus = RouteMatchStatus.NOT_APPLICABLE,
                parsingStatus = ParsingStatus.UNSUPPORTED_FORMAT,
                notificationFormatVerified = parser.notificationFormatVerified
            )
        }

        if (NON_RIDE_REGEX.containsMatchIn(rawText)) {
            return ParsedRideOpportunity(
                platformSlug = slug,
                platformName = name,
                packageName = packageName,
                rawText = rawText,
                detectedFareInr = null,
                pickupLocation = null,
                destinationLocation = null,
                notificationTimestamp = isoTs,
                extractionConfidence = 0.0,
                routeMatchStatus = RouteMatchStatus.NOT_APPLICABLE,
                parsingStatus = ParsingStatus.PROMOTIONAL_NOTIFICATION,
                notificationFormatVerified = parser.notificationFormatVerified
            )
        }

        val fareInr = parser.extractFareInr(title, body)
        val route = parser.extractRoute(title, body)

        if (fareInr == null) {
            val status = if (INVALID_FARE_HINT_REGEX.containsMatchIn(rawText)) {
                ParsingStatus.INVALID_FARE
            } else {
                ParsingStatus.UNSUPPORTED_FORMAT
            }
            return ParsedRideOpportunity(
                platformSlug = slug,
                platformName = name,
                packageName = packageName,
                rawText = rawText,
                detectedFareInr = null,
                pickupLocation = route.pickupLocation,
                destinationLocation = route.destinationLocation,
                notificationTimestamp = isoTs,
                extractionConfidence = 0.0,
                routeMatchStatus = RouteMatchStatus.NOT_APPLICABLE,
                parsingStatus = status,
                notificationFormatVerified = parser.notificationFormatVerified
            )
        }

        val routeEval = evaluateRouteMatch(
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation,
            pickupInfo = route.pickupLocation,
            dropInfo = route.destinationLocation,
            rawText = rawText
        )

        val hasFullRoute = !route.pickupLocation.isNullOrBlank() && !route.destinationLocation.isNullOrBlank()
        val parsingStatus = when {
            routeEval.status == RouteMatchStatus.ROUTE_INFO_UNAVAILABLE -> ParsingStatus.INCOMPLETE_NOTIFICATION
            locationFilterEnabled && !hasFullRoute && routeEval.status != RouteMatchStatus.MATCHED -> ParsingStatus.INCOMPLETE_NOTIFICATION
            else -> ParsingStatus.VALID_RIDE_OPPORTUNITY
        }
        val confidence = when {
            hasFullRoute -> 0.90
            !route.pickupLocation.isNullOrBlank() || !route.destinationLocation.isNullOrBlank() -> 0.75
            else -> 0.60
        }

        return ParsedRideOpportunity(
            platformSlug = slug,
            platformName = name,
            packageName = packageName,
            rawText = rawText,
            detectedFareInr = fareInr,
            pickupLocation = route.pickupLocation,
            destinationLocation = route.destinationLocation,
            notificationTimestamp = isoTs,
            extractionConfidence = confidence,
            routeMatchStatus = routeEval.status,
            parsingStatus = parsingStatus,
            notificationFormatVerified = parser.notificationFormatVerified
        )
    }
}
