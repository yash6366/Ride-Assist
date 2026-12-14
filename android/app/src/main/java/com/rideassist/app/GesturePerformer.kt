package com.rideassist.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Shared, application-independent gesture-dispatch component.
 *
 * Validates that the target application is still the active window and that the
 * identified control belongs to the current offer before dispatching any click or tap gesture.
 */
object GesturePerformer {

    private const val TAP_DURATION_MS = 60L

    /**
     * Pure validation helper: confirms the active window package matches the offer's package
     * and the control node is visible, enabled, and belongs to that same package.
     */
    fun isOfferControlValid(
        activeWindowPackage: String?,
        offerPackage: String,
        nodePackage: String?,
        isVisibleToUser: Boolean,
        isEnabled: Boolean
    ): Boolean {
        val active = activeWindowPackage?.trim().orEmpty()
        val expected = offerPackage.trim()
        if (active.isEmpty() || expected.isEmpty()) return false
        if (!active.equals(expected, ignoreCase = true)) return false

        val nodePkg = nodePackage?.trim().orEmpty()
        if (nodePkg.isNotEmpty() && !nodePkg.equals(expected, ignoreCase = true)) return false

        return isVisibleToUser && isEnabled
    }

    /**
     * Dispatches a tap on [offer.acceptNode] after verifying that [offer.packageName] is still
     * the active window and the control belongs to the current offer.
     */
    fun tapOfferAcceptButton(
        service: AccessibilityService,
        offer: DetectedOffer
    ): Boolean {
        val node = offer.acceptNode ?: return false
        val activeRoot = try {
            service.rootInActiveWindow
        } catch (_: Exception) {
            null
        } ?: return false

        val activePkg = activeRoot.packageName?.toString()
        val nodePkg = node.packageName?.toString()

        if (!isOfferControlValid(
                activeWindowPackage = activePkg,
                offerPackage = offer.packageName,
                nodePackage = nodePkg,
                isVisibleToUser = node.isVisibleToUser,
                isEnabled = node.isEnabled
            )
        ) {
            return false
        }

        // Refresh node state to ensure it wasn't detached since parsing
        node.refresh()
        if (!node.isVisibleToUser || !node.isEnabled) return false

        // 1. Prefer direct Accessibility ACTION_CLICK when clickable
        val clickableTarget = when {
            node.isClickable -> node
            node.parent?.let { it.isEnabled && it.isClickable } == true -> node.parent
            else -> null
        }
        if (clickableTarget != null && clickableTarget.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }

        // 2. Fallback to coordinate tap gesture on the node's visible screen bounds
        val bounds = Rect()
        node.getBoundsInScreen(bounds)
        if (bounds.isEmpty || bounds.centerX() <= 0 || bounds.centerY() <= 0) {
            return false
        }
        return tapAt(service, bounds.centerX().toFloat(), bounds.centerY().toFloat())
    }

    fun tapAt(service: AccessibilityService, x: Float, y: Float): Boolean {
        if (x < 0f || y < 0f) return false
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, TAP_DURATION_MS)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return service.dispatchGesture(gesture, null, null)
    }
}
