package com.farazhonar.alarm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class PresenceTest {
    private val now = 1_800_000_000_000L
    private val min = 60_000L

    // ---- freshness

    @Test fun freshJustSaved() = assertTrue(Presence.isFresh(now, now))
    @Test fun freshAtExactly20Minutes() = assertTrue(Presence.isFresh(now - Presence.FRESH_MS, now))
    @Test fun staleAfter20Minutes() = assertFalse(Presence.isFresh(now - Presence.FRESH_MS - 1, now))
    @Test fun neverSavedIsStale() = assertFalse(Presence.isFresh(0L, now))
    @Test fun savedInTheFutureIsStale() = assertFalse(Presence.isFresh(now + 5 * min, now)) // clock moved back

    @Test fun cachedPresentNeedsBothTrueAndFresh() {
        assertTrue(Presence.cachedPresent(true, now - 5 * min, now))
        assertFalse(Presence.cachedPresent(false, now - 5 * min, now))
        assertFalse(Presence.cachedPresent(true, now - 21 * min, now))
    }

    // ---- should this alarm ring?

    @Test fun serverPresentRings() = assertTrue(Presence.shouldRing(true, true, false, 0L, now))

    @Test fun serverAbsentWinsOverFreshCache() = assertFalse(Presence.shouldRing(true, false, true, now - min, now))

    @Test fun offlineWithFreshPresentCacheRings() = assertTrue(Presence.shouldRing(true, null, true, now - 10 * min, now))

    @Test fun offlineWithStalePresentCacheDoesNotRing() = assertFalse(Presence.shouldRing(true, null, true, now - 25 * min, now))

    @Test fun offlineWithFreshAbsentCacheDoesNotRing() = assertFalse(Presence.shouldRing(true, null, false, now - min, now))

    @Test fun offlineNeverCheckedDoesNotRing() = assertFalse(Presence.shouldRing(true, null, true, 0L, now))

    @Test fun loggedOutNeverRings() {
        assertFalse(Presence.shouldRing(false, true, true, now, now))
        assertFalse(Presence.shouldRing(false, null, true, now, now))
    }

    // ---- check schedule (Tehran)

    private val zone = ZoneId.of("Asia/Tehran")
    private fun at(h: Int, m: Int) = LocalDateTime.of(2026, 12, 5, h, m).atZone(zone).toInstant().toEpochMilli()

    @Test fun dayChecksEvery10Minutes() {
        assertEquals(at(10, 10), Presence.nextCheckAt(at(10, 0), zone))
        assertEquals(at(6, 10), Presence.nextCheckAt(at(6, 0), zone))
        assertEquals(at(22, 5), Presence.nextCheckAt(at(21, 55), zone))
    }

    @Test fun nightChecksHourly() {
        assertEquals(at(23, 0), Presence.nextCheckAt(at(22, 0), zone))
        assertEquals(at(3, 30), Presence.nextCheckAt(at(2, 30), zone))
    }

    @Test fun nightCheckNeverSkipsStartOfDay() {
        assertEquals(at(6, 0), Presence.nextCheckAt(at(5, 20), zone))
    }

    @Test fun lateNightRollsToNextDayStartIfSooner() {
        // 23:30 → +60 min = 00:30 next day, which is before 06:00
        assertEquals(at(23, 30) + 60 * min, Presence.nextCheckAt(at(23, 30), zone))
    }
}
