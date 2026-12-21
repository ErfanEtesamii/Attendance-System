package com.farazhonar.alarm

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Scheduler.refresh keeps the last good stored schedule unless the fresh response is usable. */
class ScheduleUsableTest {

    // Api.call turns an unparsable 200 body (truncated JSON, HTML error page) into "{}".
    @Test fun emptyObjectFromUnparsableBodyIsRejected() = assertFalse(Scheduler.isUsableSchedule("{}"))

    @Test fun nullBlankAndGarbageAreRejected() {
        assertFalse(Scheduler.isUsableSchedule(null))
        assertFalse(Scheduler.isUsableSchedule(""))
        assertFalse(Scheduler.isUsableSchedule("{\"days\":[{\"date\":\"2026-12-05\""))
        assertFalse(Scheduler.isUsableSchedule("<html>502 Bad Gateway</html>"))
    }

    @Test fun missingOrWrongTypeDaysIsRejected() {
        assertFalse(Scheduler.isUsableSchedule("""{"user":{"name":"x"}}"""))
        assertFalse(Scheduler.isUsableSchedule("""{"days":"oops"}"""))
    }

    @Test fun eventsSentButNoneValidIsRejected() {
        assertFalse(Scheduler.isUsableSchedule("""{"days":[{"date":"2026-12-05","events":[{"kind":"break_end"},{"time":"25:99","kind":"x"}]}]}"""))
        assertFalse(Scheduler.isUsableSchedule("""{"days":[{"events":[{"time":"09:00","kind":"break_start"}]}]}""")) // no date
    }

    @Test fun normalScheduleIsAccepted() =
        assertTrue(Scheduler.isUsableSchedule("""{"days":[{"date":"2026-12-05","events":[{"time":"10:30","kind":"break_start"}]}],"user":{}}"""))

    @Test fun partlyBrokenScheduleIsAcceptedForItsValidEvents() =
        assertTrue(Scheduler.isUsableSchedule("""{"days":[{"date":"2026-12-05","events":[{"time":"10:30","kind":"break_start"},{"time":"bad"}]}]}"""))

    // A real day off must replace the old schedule so cancelled alarms are cleared.
    @Test fun emptyButWellFormedScheduleIsAccepted() {
        assertTrue(Scheduler.isUsableSchedule("""{"days":[]}"""))
        assertTrue(Scheduler.isUsableSchedule("""{"days":[{"date":"2026-12-05","events":[]},{"date":"2026-12-06"}]}"""))
    }
}
