package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Replays REAL notifications captured from phones (the .tsv files in src/test/resources/real-notifications, written by
 * tools/notification-capture/capture-ride-notifications.ps1) through the same body assembly and parsers the
 * notification listener uses, and compares against what the ride app's screen showed.
 *
 * With no capture files this test reports "0 real samples" and passes: it proves nothing about real formats
 * until fixtures exist. It never contains invented samples.
 */
class RideAssistRealNotificationReplayTest {

    private data class Sample(
        val file: String, val line: Int, val pkg: String, val title: String?, val body: String?,
        val expectedFare: String, val expectedPickup: String, val expectedTrip: String
    )

    private fun unescape(s: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '\\' && i + 1 < s.length) {
                when (s[i + 1]) {
                    'n' -> out.append('\n'); 't' -> out.append('\t'); '\\' -> out.append('\\'); else -> out.append(s[i + 1])
                }
                i += 2
            } else {
                out.append(c); i += 1
            }
        }
        return out.toString()
    }

    /** Mirrors RideNotificationListenerService: (bigText ?: text) + subText + summaryText, newline-joined. */
    private fun body(text: String?, bigText: String?, subText: String?, summary: String?): String? {
        val parts = linkedSetOf<String>()
        (bigText?.takeIf { it.isNotBlank() } ?: text?.takeIf { it.isNotBlank() })?.let { parts.add(it.trim()) }
        subText?.takeIf { it.isNotBlank() }?.let { parts.add(it.trim()) }
        summary?.takeIf { it.isNotBlank() }?.let { parts.add(it.trim()) }
        return parts.joinToString("\n").ifBlank { null }
    }

    private fun loadSamples(): List<Sample> {
        val dir = File("src/test/resources/real-notifications")
        val files = dir.listFiles { f -> f.name.endsWith(".tsv") }?.sortedBy { it.name } ?: return emptyList()
        return files.flatMap { f ->
            f.readLines(Charsets.UTF_8).mapIndexedNotNull { idx, raw ->
                val line = raw.trimStart('﻿')
                if (line.isBlank() || line.startsWith("#")) return@mapIndexedNotNull null
                val c = line.split('\t').map { unescape(it) }
                require(c.size >= 9) { "${f.name}:${idx + 1} has ${c.size} columns, expected >= 9" }
                Sample(
                    f.name, idx + 1, c[0], c[1].ifBlank { null },
                    body(c[2].ifBlank { null }, c[3].ifBlank { null }, c[4].ifBlank { null }, c[5].ifBlank { null }),
                    c[6].trim(), c[7].trim(), c[8].trim()
                )
            }
        }
    }

    @Test
    fun realCapturedNotifications_matchWhatTheRideAppShowed() {
        val samples = loadSamples()
        println("Real notification replay: ${samples.size} captured samples")
        val failures = mutableListOf<String>()
        var asserted = 0
        for (s in samples) {
            val parser = RideAssistFareParser.parserForPackage(s.pkg)
            val fare = parser.extractFareInr(s.title, s.body)
            val m = parser.extractMetrics(s.title, s.body)
            // Minimum-fare detection: a captured notification "alerts" when a valid ride fare is parsed and
            // passes the lowest valid minimum (₹1). Non-offers parse to a null fare and never alert.
            val parsedAlert = RideAssistFareParser.parseNotification(s.pkg, s.title, s.body, 0L).detectedFareInr
            val alerts = parsedAlert != null && RideAssistFareParser.isEligible(parsedAlert, 1, "gte")
            val where = "${s.file}:${s.line} [${s.pkg}] \"${s.title}\""
            println("  $where -> fare=$fare pickupKm=${m.pickupDistanceKm} tripKm=${m.tripDistanceKm} alert=$alerts")
            fun cmp(label: String, expected: String, actual: Double?) {
                if (expected == "?" || expected.isEmpty()) return
                asserted += 1
                val want = expected.toDoubleOrNull()
                if (want == null || actual == null || Math.abs(want - actual) > 0.051) failures += "$where $label expected=$expected actual=$actual"
            }
            if (s.expectedFare == "-") {
                asserted += 1
                if (alerts) failures += "$where is not a ride offer but would alert (fare=$fare)"
            } else {
                cmp("fare", s.expectedFare, fare)
            }
            cmp("pickupKm", s.expectedPickup, m.pickupDistanceKm)
            cmp("tripKm", s.expectedTrip, m.tripDistanceKm)
        }
        println("Real notification replay: $asserted assertions, ${failures.size} mismatches")
        failures.forEach { println("  MISMATCH $it") }
        assertTrue("Parser disagrees with real captured notifications:\n" + failures.joinToString("\n"), failures.isEmpty())
    }

    @Test
    fun fixtureFormat_unescapesAndAssemblesBodyLikeTheListener() {
        assertEquals("a\nb\tc\\d", unescape("a\\nb\\tc\\\\d"))
        assertEquals("BIG\nsub", body("short", "BIG", "sub", null))
        assertEquals("short", body("short", "", null, null))
    }
}
