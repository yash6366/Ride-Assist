package com.rideassist.app

import android.view.accessibility.AccessibilityNodeInfo

/**
 * Identifies Uber Driver ride offer details and accessible Accept/Match controls.
 */
class UberParser : DriverScreenParser {
    override val platformSlug: String = "uber"
    override val platformName: String = "Uber Driver"

    override val acceptButtonRegex: Regex = Regex(
        """^(?:accept(?:\s+(?:ride|trip|request))?|match|confirm(?:\s+trip)?|tap\s+to\s+accept)$""",
        RegexOption.IGNORE_CASE
    )

    override val acceptViewIdHints: Set<String> = setOf(
        "ub__accept_button",
        "accept_button",
        "trip_accept"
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
