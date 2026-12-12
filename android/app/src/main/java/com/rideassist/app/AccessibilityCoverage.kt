package com.rideassist.app

/**
 * Pure accessibility-screen classification and coverage accounting. Kept free of Android types so it can be
 * unit tested. RideAssist reads screens; it never taps them. This only decides whether a screen was readable
 * and records how often each outcome occurred, so coverage gaps (e.g. a ride app that moved to a fully
 * custom-rendered UI RideAssist can no longer read) are visible to the driver and to admins.
 */
object AccessibilityScreenClassifier {
    /**
     * @param lineCount number of readable text/description lines found on the active window
     * @param nodeCount accessibility nodes visited
     * @param hasCustomCanvasOrWebView a SurfaceView/TextureView/FlutterView/WebView was seen
     */
    fun classify(lineCount: Int, nodeCount: Int, hasCustomCanvasOrWebView: Boolean): ScreenInspectionType = when {
        lineCount == 0 && (hasCustomCanvasOrWebView || nodeCount <= 4) -> ScreenInspectionType.CUSTOM_RENDERED
        lineCount == 0 -> ScreenInspectionType.PROTECTED_OR_EMPTY
        else -> ScreenInspectionType.STANDARD_ACCESSIBLE
    }
}

/**
 * Running tally of accessibility screen inspections by outcome. Immutable and pure; [RideAssistConfigStore]
 * persists it. Only the three real inspection outcomes are counted (notification-only detection does not go
 * through screen inspection).
 */
data class AccessibilityCoverageTally(
    val standard: Int = 0,
    val custom: Int = 0,
    val protectedOrEmpty: Int = 0
) {
    fun record(type: ScreenInspectionType): AccessibilityCoverageTally = when (type) {
        ScreenInspectionType.STANDARD_ACCESSIBLE -> copy(standard = standard + 1)
        ScreenInspectionType.CUSTOM_RENDERED -> copy(custom = custom + 1)
        ScreenInspectionType.PROTECTED_OR_EMPTY -> copy(protectedOrEmpty = protectedOrEmpty + 1)
        else -> this
    }

    val total: Int get() = standard + custom + protectedOrEmpty

    /** Share of inspected screens RideAssist could actually read (0..1), or null when none were inspected. */
    val readableRatio: Double?
        get() = if (total == 0) null else Math.round(standard * 1000.0 / total) / 1000.0

    /**
     * True when enough screens were inspected but almost none were readable — a sign a ride app has moved to a
     * UI accessibility cannot read, so the driver should rely on notification alerts for it.
     */
    fun coverageDegraded(minSamples: Int = 20, floor: Double = 0.1): Boolean {
        val ratio = readableRatio ?: return false
        return total >= minSamples && ratio < floor
    }
}
