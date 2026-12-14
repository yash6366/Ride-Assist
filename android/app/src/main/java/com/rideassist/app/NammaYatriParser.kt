package com.rideassist.app

import android.view.accessibility.AccessibilityNodeInfo

/**
 * Identifies Namma Yatri Driver ride offer details and accessible Accept controls.
 */
class NammaYatriParser : DriverScreenParser {
    override val platformSlug: String = "namma_yatri"
    override val platformName: String = "Namma Yatri Driver"

    override val acceptButtonRegex: Regex = Regex(
        """^(?:accept(?:\s+(?:ride|trip|booking))?|confirm(?:\s+ride)?|take\s+ride)$""",
        RegexOption.IGNORE_CASE
    )

    override val acceptViewIdHints: Set<String> = setOf(
        "accept_ride",
        "accept_button",
        "confirm_ride"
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
