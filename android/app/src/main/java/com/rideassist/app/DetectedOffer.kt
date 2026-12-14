package com.rideassist.app

import android.view.accessibility.AccessibilityNodeInfo

/**
 * Common offer representation returned by every platform-specific screen parser.
 */
data class DetectedOffer(
    val platformSlug: String,
    val platformName: String,
    val packageName: String,
    val fareInr: Double?,
    val pickupLocation: String?,
    val destinationLocation: String?,
    val extractedLines: List<String>,
    val acceptNode: AccessibilityNodeInfo?,
    val acceptButtonLabel: String?,
    val screenType: ScreenInspectionType,
    val confirmationTextDetected: Boolean,
    val errorTextDetected: String?
)

/**
 * Platform-specific parser contract for identifying ride offer details and the Accept control.
 */
interface DriverScreenParser {
    val platformSlug: String
    val platformName: String
    val acceptButtonRegex: Regex
    val acceptViewIdHints: Set<String>

    fun parseWindow(root: AccessibilityNodeInfo?, packageName: String): DetectedOffer
}

/**
 * Shared accessibility-tree walker parameterized by each platform parser's button/viewId rules.
 */
internal object ScreenParserSupport {
    private const val MAX_TREE_DEPTH = 14
    private const val MAX_VISITED_NODES = 160

    private val CONFIRMATION_REGEX = Regex(
        """\b(?:ride\s+accepted|trip\s+accepted|heading\s+to\s+pickup|navigate\s+to\s+pickup|arriving\s+at\s+pickup|start\s+trip|arrived\s+at\s+pickup|call\s+rider|call\s+customer)\b""",
        RegexOption.IGNORE_CASE
    )

    private val ERROR_REGEX = Regex(
        """\b(?:ride\s+expired|already\s+accepted|no\s+longer\s+available|trip\s+cancelled|failed\s+to\s+accept|unable\s+to\s+accept)\b""",
        RegexOption.IGNORE_CASE
    )

    fun parseWithRules(
        root: AccessibilityNodeInfo?,
        packageName: String,
        platformSlug: String,
        platformName: String,
        acceptButtonRegex: Regex,
        acceptViewIdHints: Set<String>
    ): DetectedOffer {
        if (root == null) {
            return DetectedOffer(
                platformSlug = platformSlug,
                platformName = platformName,
                packageName = packageName,
                fareInr = null,
                pickupLocation = null,
                destinationLocation = null,
                extractedLines = emptyList(),
                acceptNode = null,
                acceptButtonLabel = null,
                screenType = ScreenInspectionType.PROTECTED_OR_EMPTY,
                confirmationTextDetected = false,
                errorTextDetected = null
            )
        }

        val actualPkg = root.packageName?.toString()?.trim()?.ifEmpty { packageName } ?: packageName
        val lines = linkedSetOf<String>()
        var nodeCount = 0
        var hasCustomCanvasOrWebView = false
        var acceptNode: AccessibilityNodeInfo? = null
        var acceptLabel: String? = null
        var confirmationDetected = false
        var errorDetected: String? = null

        fun traverse(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > MAX_TREE_DEPTH || nodeCount >= MAX_VISITED_NODES) return
            nodeCount++

            val className = node.className?.toString().orEmpty()
            if (className.contains("SurfaceView", ignoreCase = true) ||
                className.contains("TextureView", ignoreCase = true) ||
                className.contains("FlutterView", ignoreCase = true) ||
                className.contains("WebView", ignoreCase = true)
            ) {
                hasCustomCanvasOrWebView = true
            }

            if (node.isVisibleToUser) {
                val text = node.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                val desc = node.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                val viewId = node.viewIdResourceName?.trim().orEmpty()
                val candidate = text ?: desc
                if (candidate != null) {
                    lines.add(candidate)
                    if (CONFIRMATION_REGEX.containsMatchIn(candidate)) {
                        confirmationDetected = true
                    }
                    if (errorDetected == null && ERROR_REGEX.containsMatchIn(candidate)) {
                        errorDetected = candidate.take(80)
                    }
                }

                if (acceptNode == null && node.isEnabled) {
                    val textMatches = candidate != null && acceptButtonRegex.matches(candidate)
                    val idMatches = viewId.isNotEmpty() && acceptViewIdHints.any {
                        viewId.contains(it, ignoreCase = true)
                    }
                    if (textMatches || idMatches) {
                        acceptNode = resolveTappableNode(node)
                        acceptLabel = candidate ?: viewId.substringAfterLast('/')
                    }
                }
            }

            val childCount = node.childCount
            for (i in 0 until childCount) {
                if (nodeCount >= MAX_VISITED_NODES) break
                traverse(node.getChild(i), depth + 1)
            }
        }

        traverse(root, 0)

        val screenType = AccessibilityScreenClassifier.classify(lines.size, nodeCount, hasCustomCanvasOrWebView)
        val sanitized = RideAssistFareParser.sanitizeScreenLines(lines.toList())
        val combined = sanitized.joinToString("\n")
        val parser = RideAssistFareParser.parserForPackage(actualPkg)
        val fareInr = if (combined.isNotBlank()) parser.extractFareInr(null, combined) else null
        val route = if (combined.isNotBlank()) parser.extractRoute(null, combined) else ExtractedRoute(null, null)

        return DetectedOffer(
            platformSlug = platformSlug,
            platformName = platformName,
            packageName = actualPkg,
            fareInr = fareInr,
            pickupLocation = route.pickupLocation,
            destinationLocation = route.destinationLocation,
            extractedLines = lines.toList(),
            acceptNode = acceptNode,
            acceptButtonLabel = acceptLabel,
            screenType = screenType,
            confirmationTextDetected = confirmationDetected,
            errorTextDetected = errorDetected
        )
    }

    private fun resolveTappableNode(node: AccessibilityNodeInfo): AccessibilityNodeInfo {
        if (node.isEnabled && node.isClickable) return node
        val parent = node.parent
        if (parent != null && parent.isEnabled && parent.isClickable) return parent
        return node
    }
}
