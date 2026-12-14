package com.rideassist.app

import java.util.Locale

/**
 * Application-specific package registry for supported driver apps.
 */
object SupportedApps {
    const val UBER = "com.ubercab.driver"
    const val OLA = "com.olacabs.oladriver"
    const val RAPIDO = "com.rapido.rider"
    const val RAPIDO_CAPTAIN = "com.rapido.captain"
    const val NAMMA_YATRI = "in.juspay.nammayatripartner"

    val DRIVER_APPS = setOf(
        UBER,
        OLA,
        RAPIDO,
        RAPIDO_CAPTAIN,
        NAMMA_YATRI
    )

    fun isSupportedDriverApp(packageName: String?): Boolean {
        val pkg = packageName?.trim()?.lowercase(Locale.US) ?: return false
        return DRIVER_APPS.contains(pkg)
    }

    fun parserFor(packageName: String?): DriverScreenParser? {
        return when (packageName?.trim()?.lowercase(Locale.US)) {
            UBER -> UberParser()
            OLA -> OlaParser()
            RAPIDO, RAPIDO_CAPTAIN -> RapidoParser()
            NAMMA_YATRI -> NammaYatriParser()
            else -> null
        }
    }
}
