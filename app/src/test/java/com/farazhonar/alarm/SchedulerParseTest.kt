package com.farazhonar.alarm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SchedulerParseTest {

    @Test fun nullOrBlankIsEmpty() {
        assertTrue(Scheduler.parse(null).isEmpty())
        assertTrue(Scheduler.parse("").isEmpty())
        assertTrue(Scheduler.parse("   ").isEmpty())
    }

    @Test fun invalidJsonIsEmpty() {
        assertTrue(Scheduler.parse("{not json").isEmpty())
        assertTrue(Scheduler.parse("[]").isEmpty())
        assertTrue(Scheduler.parse("<html>502 Bad Gateway</html>").isEmpty())
    }

    @Test fun missingDaysIsEmpty() = assertTrue(Scheduler.parse("""{"user":{}}""").isEmpty())

    @Test fun parsesAndSortsAcrossDays() {
        val json = """{"days":[
            {"date":"2026-12-06","events":[{"time":"08:00","kind":"work_end","title":"t3"}]},
            {"date":"2026-12-05","events":[
                {"time":"13:00","kind":"lunch_start","title":"t2","body":"b","id":"7"},
                {"time":"10:30","kind":"break_start","title":"t1"}
            ]}
        ]}"""
        val items = Scheduler.parse(json)
        assertEquals(listOf("t1", "t2", "t3"), items.map { it.title })
        assertEquals("7", items[1].id)
        assertEquals("b", items[1].body)
        assertEquals("", items[0].body)
    }

    @Test fun skipsMalformedEventsButKeepsGoodOnes() {
        val json = """{"days":[
            {"events":[{"time":"09:00","kind":"break_start"}]},
            {"date":"2026-12-05","events":[
                {"time":"09:00","kind":"break_start","title":"ok"},
                {"kind":"break_end"},
                {"time":"09:30"},
                {"time":"25:99","kind":"lunch_start"},
                {"time":"","kind":"lunch_end"},
                "not an object",
                null
            ]},
            {"date":"not-a-date","events":[{"time":"10:00","kind":"work_end"}]},
            {"date":"2026-12-05","events":"oops"},
            42
        ]}"""
        val items = Scheduler.parse(json)
        assertEquals(1, items.size)
        assertEquals("ok", items[0].title)
    }

    @Test fun acceptsTimeWithSeconds() {
        val items = Scheduler.parse("""{"days":[{"date":"2026-12-05","events":[{"time":"09:00:30","kind":"custom"}]}]}""")
        assertEquals(1, items.size)
    }

    @Test fun usesTehranTime() {
        val item = Scheduler.parse("""{"days":[{"date":"2026-12-05","events":[{"time":"12:00","kind":"custom"}]}]}""").single()
        // 12:00 Tehran (UTC+03:30) = 08:30 UTC
        assertEquals(java.time.Instant.parse("2026-12-05T08:30:00Z").toEpochMilli(), item.epochMs)
    }
}
