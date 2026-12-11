package com.rideassist.app

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.lang.ref.WeakReference

object RideAssistEventBus {
    private var reactContextRef: WeakReference<ReactApplicationContext>? = null

    fun attach(context: ReactApplicationContext) {
        reactContextRef = WeakReference(context)
    }

    fun detach() {
        reactContextRef?.clear()
        reactContextRef = null
    }

    fun emit(eventName: String, payload: WritableMap) {
        val ctx = reactContextRef?.get() ?: return
        if (!ctx.hasActiveReactInstance()) return
        try {
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, payload)
        } catch (_: Exception) {
            // Safe no-op if JS catalyst instance is tearing down
        }
    }
}
