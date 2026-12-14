package com.rideassist.app

import android.view.accessibility.AccessibilityNodeInfo

/**
 * Identifies Ola Driver ride offer details and accessible Accept/Confirm controls.
 */
class OlaParser : DriverScreenParser {
    override val platformSlug: String = "ola"
    override val platformName: String = "Ola Driver"

    override val acceptButtonRegex: Regex = Regex(
        """^(?:accept(?:\s+(?:ride|booking|trip))?|confirm(?:\s+(?:ride|booking))?|take\s+booking)$""",
        RegexOption.IGNORE_CASE
    )

    override val acceptViewIdHints: Set<String> = setOf(
        "btn_accept",
        "accept_ride",
        "accept_booking"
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
