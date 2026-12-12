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

/**
 * Trip metrics with pickup leg and trip leg kept apart. Ride offers usually show both
 * ("3 min (1.1 km) away · Trip 25 min (12.3 km)"); mixing them up inflates fare/km and defeats distance rules.
 */
data class TripMetrics(
    val tripDistanceKm: Double?,
    val pickupDistanceKm: Double?,
    val tripDurationMin: Int?,
    val pickupEtaMin: Int?
)

/** Platform wording used to classify distance/duration mentions. Labels are lowercase regex fragments. */
data class PlatformVocabulary(
    val tripLabels: List<String>,
    val pickupLabels: List<String>
)

interface PlatformNotificationParser {
    val slug: String
    val displayName: String
    /** True only once the format has been checked against captured real notifications. Never set from guesses. */
    val notificationFormatVerified: Boolean
        get() = false
    val vocabulary: PlatformVocabulary
        get() = RideAssistFareParser.GENERIC_VOCABULARY

    fun extractFareInr(title: String?, body: String?): Double?
    fun extractRoute(title: String?, body: String?): ExtractedRoute
    fun extractMetrics(title: String?, body: String?): TripMetrics =
        RideAssistFareParser.extractTripMetrics(title, body, vocabulary)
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

/**
 * Uber Driver. Expected shapes (synthetic, NOT captured from a device — see docs/final-verification/MANUAL_TEST_PLAN.md):
 * "₹245.50 · 3 min (1.1 km) away · Trip: 25 min (12.3 km)", upfront fare ranges "₹245–₹290".
 */
class UberNotificationParser : BaseIndianRideParser("uber", "Uber Driver") {
    override val vocabulary = PlatformVocabulary(
        tripLabels = listOf("trip", "ride", "journey", "total", "to destination", "drop"),
        pickupLabels = listOf("pickup", "pick-up", "pick up", "to rider", "to you")
    )
}

/**
 * Rapido Captain. Expected shapes (synthetic): "New Order ₹62 · Pickup 0.8 km away · Drop 5.4 km",
 * "Pickup distance: 1.2 km | Drop distance: 6 km". On Rapido "drop distance" is the trip length.
 */
class RapidoNotificationParser : BaseIndianRideParser("rapido", "Rapido Captain") {
    override val vocabulary = PlatformVocabulary(
        tripLabels = listOf("drop distance", "drop", "trip", "ride", "order distance", "total"),
        pickupLabels = listOf("pickup distance", "pickup", "pick up", "pick-up", "from you")
    )
}
class NammaYatriNotificationParser : BaseIndianRideParser("namma_yatri", "Namma Yatri Driver")
/**
 * Ola Driver. Expected shapes (synthetic): "Booking request · Pickup: MG Road (1.2 km away) · Drop: Whitefield ·
 * Est. fare ₹410 · Trip distance 14.2 km · 38 mins".
 */
class OlaNotificationParser : BaseIndianRideParser("ola", "Ola Driver") {
    override val vocabulary = PlatformVocabulary(
        tripLabels = listOf("trip distance", "ride distance", "total distance", "trip", "ride", "drop", "journey"),
        pickupLabels = listOf("pickup distance", "pickup", "pick up", "pick-up", "customer is", "from you")
    )
}
class InDriveNotificationParser : BaseIndianRideParser("indrive", "inDrive Driver")
class PorterNotificationParser : BaseIndianRideParser("porter", "Porter Partner")
class GenericRideNotificationParser : BaseIndianRideParser("unknown", "Ride App")

object RideAssistFareParser {
    // Unified with backend NON_RIDE_NOTIFICATION_PATTERNS
    private val NON_RIDE_REGEX = Regex(
        """\b(bonus|incentive|quest|streak|referral|refer\s+and\s+earn|cashback|promo|offer\s+unlocked|today'?s\s+earnings|daily\s+earnings|weekly\s+earnings|weekly\s+summary|payout|credited\s+to\s+bank|wallet\s+balance|settled|trip\s+completed|ride\s+completed|payment\s+received|rating\s+updated|document\s+expir|kyc|account\s+verified|cancell?ed|cancellation|(?:rider|customer|passenger)\s+(?:is\s+)?waiting|rate\s+(?:your\s+)?(?:rider|customer|passenger|trip|ride)|you(?:'re|\s+are)\s+(?:now\s+)?(?:online|offline)|go\s+online|(?:request|ride|trip|order|booking)\s+(?:expired|missed|timed\s+out)|tip\s+received|received\s+a\s+tip)\b""",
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
        """([+-])?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.|rs\b|inr\b|₹)""",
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

    private val FARE_PLUS_EXTRA_REGEX = Regex(
        """(?:₹|(?<![a-zA-Z])(?:rs\.?|inr))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*\+\s*(?:₹|(?<![a-zA-Z])(?:rs\.?|inr))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:%|km|m|min|mins)\b)""",
        RegexOption.IGNORE_CASE
    )

    private val FARE_RANGE_REGEX = Regex(
        """(?:₹|(?<![a-zA-Z])(?:rs\.?|inr))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:-|–|—|to)\s*(?:₹|(?<![a-zA-Z])(?:rs\.?|inr))?\s*(?:\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:km|m|min|mins)\b)""",
        RegexOption.IGNORE_CASE
    )

    // Earnings / wallet / incentive lines shown on ride-app screens next to a request card
    private val SCREEN_NOISE_LINE_REGEX = Regex(
        """\b(?:today|this\s+week|earnings?|earned|wallet|balance|cash\s+collected|incentive|bonus|target|goal|quest|streak|payout|rating)\b""",
        RegexOption.IGNORE_CASE
    )

    private val LOCATION_ONLY_NOISE_REGEX = Regex(
        """^(?:away|approx\.?|distance|eta|mins?|km|kms|from\s+you|\(|\)|\s)+$""",
        RegexOption.IGNORE_CASE
    )

    val GENERIC_VOCABULARY = PlatformVocabulary(
        tripLabels = listOf("trip", "ride", "journey", "total", "drop", "destination"),
        pickupLabels = listOf("pickup", "pick-up", "pick up", "from you", "to rider")
    )

    private val DISTANCE_MENTION_REGEX = Regex(
        """(?<![\d.])(\d{1,4}(?:\.\d{1,2})?)\s*((?:kms?|kilomet(?:er|re)s?|m|mtrs?|met(?:er|re)s?)\b|किमी|कि\.\s?मी\.?|किलोमीटर|मीटर)""",
        RegexOption.IGNORE_CASE
    )

    private val DURATION_MENTION_REGEX = Regex(
        """(?<![\d.])(?:(\d{1,2})\s*(?:h|hr|hrs|hours?|घंटे|घंटा|तास)\s*)?(\d{1,3})\s*(?:(?:mins?|minutes?)\b|मिनट|मिनिटे|मिनिट)|(?<![\d.])(\d{1,2})\s*(?:(?:h|hr|hrs|hours?)\b|घंटे|घंटा|तास)""",
        RegexOption.IGNORE_CASE
    )

    private val AWAY_AFTER_REGEX = Regex("""^\s*(?:\(\s*\d+(?:\.\d+)?\s*(?:kms?|m)\s*\)\s*)?\)?\s*(?:away|to\s+pick\s*-?\s*up|from\s+you)\b""", RegexOption.IGNORE_CASE)

    private val SEGMENT_BREAK_REGEX = Regex("""[•|\n;·]""")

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

    /**
     * Accessibility package gate: only explicitly enabled ride apps are inspected. An empty selection means
     * "no apps" (never "every app"), so chats, maps or banking screens are never scanned for fares.
     */
    fun shouldInspectAccessibilityPackage(packageName: String, enabledPackages: Set<String>): Boolean {
        if (enabledPackages.isEmpty()) return false
        return matchesEnabledPackages(packageName, enabledPackages)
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
        if (rawText.isEmpty() || NON_RIDE_REGEX.containsMatchIn(rawText) || isPostAcceptanceState(rawText)) return null

        // Strip Indian phone numbers so contact digits are never misparsed as INR fares
        val noPhones = PHONE_NUMBER_STRIP_REGEX.replace(rawText, " ").replace(Regex("\\s+"), " ").trim()
        // Upfront fare ranges ("₹245–₹290", "Rs 245 to 290"): keep the lower bound so a fare is never overstated
        val ranged = FARE_RANGE_REGEX.replace(noPhones) { m -> "₹${m.groupValues[1]}" }
        // Base fare plus a customer-added extra ("₹120 + ₹20"): the driver earns the sum
        val text = FARE_PLUS_EXTRA_REGEX.replace(ranged) { m ->
            val a = m.groupValues[1].replace(",", "").toDoubleOrNull()
            val b = m.groupValues[2].replace(",", "").toDoubleOrNull()
            if (a == null || b == null) m.value else "₹${"%.2f".format(Locale.US, a + b)}"
        }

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
        s = s.replace(Regex("""\(\s*(?:away)?\s*\)|\baway\b"""), " ")
        s = s.replace(Regex("\\s+"), " ").trim('•', '|', '-', ':', ',', '.', ' ', '(', ')')
        if (s.length < 2 || LOCATION_ONLY_NOISE_REGEX.matches(s)) return null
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

    /** Removes earnings/wallet/incentive lines from accessibility screen text so they are never read as a fare. */
    /**
     * Canonical ride categories. Matching is on platform wording (synthetic until real captures exist), most
     * specific first so "Prime SUV" is an SUV and "Bike Taxi" a bike.
     */
    private val RIDE_CATEGORY_RULES: List<Pair<String, Regex>> = listOf(
        "parcel" to Regex("""\b(?:parcel|delivery|courier|send\s+package)\b""", RegexOption.IGNORE_CASE),
        "rental" to Regex("""\b(?:rentals?|hourly)\b""", RegexOption.IGNORE_CASE),
        "intercity" to Regex("""\b(?:intercity|outstation)\b""", RegexOption.IGNORE_CASE),
        "suv" to Regex("""\b(?:prime\s+suv|suv|uber\s*xl|xl|innova|ertiga)\b""", RegexOption.IGNORE_CASE),
        "auto" to Regex("""\b(?:auto(?:\s*rickshaw)?|uber\s*auto|e-?rickshaw)\b(?![-\s]*accept)""", RegexOption.IGNORE_CASE),
        "bike" to Regex("""\b(?:bike(?:\s*taxi)?|moto|two[-\s]?wheeler|uber\s*moto)\b""", RegexOption.IGNORE_CASE),
        "sedan" to Regex("""\b(?:prime(?:\s+sedan)?|sedan|premier|cab\s+premium|dzire)\b""", RegexOption.IGNORE_CASE),
        "mini" to Regex("""\b(?:mini|uber\s*go|uberx|hatchback|cab\s+economy|economy|non\s*ac\s*taxi)\b""", RegexOption.IGNORE_CASE),
    )

    val RIDE_CATEGORIES: List<String> = RIDE_CATEGORY_RULES.map { it.first }

    /** Returns a canonical category or null when the text names none (never guessed). */
    fun extractRideCategory(title: String?, body: String?): String? {
        val text = "${title.orEmpty()} ${body.orEmpty()}"
        if (text.isBlank()) return null
        return RIDE_CATEGORY_RULES.firstOrNull { it.second.containsMatchIn(text) }?.first
    }

    private val OFFER_EXPIRY_REGEX = Regex(
        """\b(?:accept\s+(?:with)?in|expires?\s+in|respond\s+(?:with)?in|valid\s+for|ends?\s+in)\s*(\d{1,3})\s*(?:s|sec|secs|seconds?)\b|(?<![\d.])(\d{1,3})\s*(?:s|sec|secs|seconds?)\s+(?:left|remaining|to\s+accept)\b""",
        RegexOption.IGNORE_CASE
    )

    /** Seconds the offer remains open, only when the text states it explicitly ("Accept in 12 sec"). */
    fun extractOfferExpirySeconds(title: String?, body: String?): Int? {
        val m = OFFER_EXPIRY_REGEX.find("${title.orEmpty()} ${body.orEmpty()}") ?: return null
        val v = (m.groupValues[1].ifEmpty { m.groupValues[2] }).toIntOrNull() ?: return null
        return v.takeIf { it in 1..600 }
    }

    fun sanitizeScreenLines(lines: List<String>): List<String> =
        lines.filter { line -> !SCREEN_NOISE_LINE_REGEX.containsMatchIn(line) && !NON_RIDE_REGEX.containsMatchIn(line) }

    /**
     * Wording shown AFTER a ride was accepted (heading to pickup, OTP, trip in progress). Such notifications and
     * screens often still show the fare and must not be mistaken for a new offer. Carried over from the legacy
     * FastCatcher app's rules (docs/legacy/FASTCATCHER_RECOVERY.md); not yet confirmed against real captures.
     */
    private val POST_ACCEPTANCE_REGEX = Regex(
        """\b(?:arrived(?:\s+at\s+pick\s*-?\s*up)?|you(?:'ve|\s+have)\s+arrived|go\s+to\s+pick\s*-?\s*up|head(?:ing)?\s+to\s+pick\s*-?\s*up|picking\s+up\s+(?:your\s+)?(?:rider|customer|passenger)|start\s+(?:the\s+)?(?:trip|ride)|(?:trip|ride)\s+(?:started|in\s+progress)|otp|navigating|en\s+route|drop\s*-?\s*off\s+(?:the\s+)?(?:rider|customer|passenger)|end\s+(?:the\s+)?(?:trip|ride)|call\s+(?:the\s+)?(?:rider|customer|passenger)|message\s+(?:the\s+)?(?:rider|customer|passenger))\b""",
        RegexOption.IGNORE_CASE
    )

    private val ACCEPT_WORD_REGEX = Regex("""\baccept""", RegexOption.IGNORE_CASE)

    /** True for trip-in-progress text that carries no new-offer wording. */
    fun isPostAcceptanceState(text: String): Boolean =
        POST_ACCEPTANCE_REGEX.containsMatchIn(text) &&
            !RIDE_REQUEST_PHRASE_REGEX.containsMatchIn(text) &&
            !ACCEPT_WORD_REGEX.containsMatchIn(text)

    private val RIDE_REQUEST_PHRASE_REGEX = Regex(
        """\b(?:new\s+(?:ride|trip|order|booking|request|delivery)|(?:ride|trip|order|booking|delivery)\s+request|incoming\s+(?:ride|trip|order|request)|request\s+for\s+(?:a\s+)?(?:ride|trip))\b""",
        RegexOption.IGNORE_CASE
    )

    /** A screen counts as a ride request only with a visible Accept control or an explicit request phrase. */
    fun isLikelyRideRequestScreen(lines: List<String>, acceptButtonVisible: Boolean): Boolean {
        if (lines.isEmpty()) return false
        if (acceptButtonVisible) return true
        return lines.any { RIDE_REQUEST_PHRASE_REGEX.containsMatchIn(it) }
    }

    private enum class Leg { TRIP, PICKUP, UNKNOWN }

    /** Classifies a number+unit mention by the nearest label before it (same segment) and "away" after it. */
    private fun classifyLeg(text: String, start: Int, end: Int, prevMentionEnd: Int, vocab: PlatformVocabulary): Leg {
        val after = text.substring(end, minOf(text.length, end + 24))
        if (AWAY_AFTER_REGEX.containsMatchIn(after)) return Leg.PICKUP
        var windowStart = maxOf(0, start - 32, prevMentionEnd)
        val breakIdx = SEGMENT_BREAK_REGEX.findAll(text.substring(windowStart, start)).lastOrNull()
        if (breakIdx != null) windowStart += breakIdx.range.last + 1
        val before = text.substring(windowStart, start).lowercase(Locale.US)
        var bestPos = -1
        var best = Leg.UNKNOWN
        for (label in vocab.pickupLabels) {
            val pos = before.lastIndexOf(label)
            if (pos > bestPos) { bestPos = pos; best = Leg.PICKUP }
        }
        for (label in vocab.tripLabels) {
            val pos = before.lastIndexOf(label)
            // On ties ("pickup distance" vs "distance") the longer/later label wins; trip labels win exact ties.
            if (pos >= 0 && pos >= bestPos) { bestPos = pos; best = Leg.TRIP }
        }
        return best
    }

    fun extractTripMetrics(title: String?, body: String?, vocab: PlatformVocabulary = GENERIC_VOCABULARY): TripMetrics {
        val raw = listOfNotNull(title, body).joinToString("\n")
        if (raw.isBlank()) return TripMetrics(null, null, null, null)
        val text = PHONE_NUMBER_STRIP_REGEX.replace(raw, " ")

        var tripKm: Double? = null
        var pickupKm: Double? = null
        val unknownKm = mutableListOf<Double>()
        var prevEnd = 0
        for (m in DISTANCE_MENTION_REGEX.findAll(text)) {
            val value = m.groupValues[1].toDoubleOrNull()
            val unit = m.groupValues[2].lowercase(Locale.US)
            val km = when {
                value == null || !value.isFinite() || value <= 0.0 -> null
                unit.startsWith("k") || unit.startsWith("कि") -> value.takeIf { it <= 1000.0 }
                else -> (value / 1000.0).takeIf { value >= 50.0 && value <= 50000.0 }
            }
            if (km != null) {
                val rounded = round(km * 100.0) / 100.0
                when (classifyLeg(text, m.range.first, m.range.last + 1, prevEnd, vocab)) {
                    Leg.TRIP -> if (tripKm == null) tripKm = rounded
                    Leg.PICKUP -> if (pickupKm == null) pickupKm = rounded
                    Leg.UNKNOWN -> unknownKm.add(rounded)
                }
            }
            prevEnd = m.range.last + 1
        }
        // Unlabelled distances: the trip leg is the longer one; a lone unlabelled value is treated as the trip.
        if (tripKm == null && unknownKm.isNotEmpty()) tripKm = unknownKm.maxOrNull()
        if (pickupKm == null && unknownKm.size >= 2 && tripKm != null) {
            pickupKm = unknownKm.filter { it < tripKm!! }.minOrNull()
        }

        var tripMin: Int? = null
        var pickupMin: Int? = null
        val unknownMin = mutableListOf<Int>()
        prevEnd = 0
        for (m in DURATION_MENTION_REGEX.findAll(text)) {
            val total = if (m.groupValues[3].isNotEmpty()) {
                (m.groupValues[3].toIntOrNull() ?: 0) * 60
            } else {
                (m.groupValues[1].toIntOrNull() ?: 0) * 60 + (m.groupValues[2].toIntOrNull() ?: 0)
            }
            if (total in 1..1440) {
                when (classifyLeg(text, m.range.first, m.range.last + 1, prevEnd, vocab)) {
                    Leg.TRIP -> if (tripMin == null) tripMin = total
                    Leg.PICKUP -> if (pickupMin == null) pickupMin = total
                    Leg.UNKNOWN -> unknownMin.add(total)
                }
            }
            prevEnd = m.range.last + 1
        }
        if (tripMin == null && unknownMin.isNotEmpty()) tripMin = unknownMin.maxOrNull()
        if (pickupMin == null && unknownMin.size >= 2 && tripMin != null) {
            pickupMin = unknownMin.filter { it < tripMin!! }.minOrNull()
        }
        return TripMetrics(tripKm, pickupKm, tripMin, pickupMin)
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

        if (NON_RIDE_REGEX.containsMatchIn(rawText) || isPostAcceptanceState(rawText)) {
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
