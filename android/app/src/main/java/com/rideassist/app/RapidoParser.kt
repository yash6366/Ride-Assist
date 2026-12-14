package com.rideassist.app

import android.view.accessibility.AccessibilityNodeInfo

/**
 * Identifies Rapido Captain ride offer details and accessible Accept/Take Ride controls.
 */
class RapidoParser : DriverScreenParser {
    override val platformSlug: String = "rapido"
    override val platformName: String = "Rapido Captain"

    override val acceptButtonRegex: Regex = Regex(
        """^(?:accept(?:\s+(?:order|ride|trip))?|take\s+ride|confirm(?:\s+order)?)$""",
        RegexOption.IGNORE_CASE
    )

    override val acceptViewIdHints: Set<String> = setOf(
        "accept_order",
        "btn_accept",
        "take_ride"
    )

    override fun parseWindow(root: AccessibilityNodeInfo?, packageName: String): DetectedOffer {
        return ScreenParserSupport.parseWithRules(
            root = root,
            packageName = packageName,
            platformSlug = platformSlug,
            platformName = platformName,
            acceptButtonRegex = acceptButtonRegex,
            acceptViewIdHints = acceptViewIdHints
        )
    }
}
