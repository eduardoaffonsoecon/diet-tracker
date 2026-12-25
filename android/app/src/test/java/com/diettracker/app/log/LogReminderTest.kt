package com.diettracker.app.log

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class LogReminderTest {
    private val saoPaulo = ZoneId.of("America/Sao_Paulo")

    // Terça-feira, 22/12/2026.
    private val today = LocalDate.of(2026, 12, 22)

    private fun at(hour: Int, minute: Int = 0, date: LocalDate = today) = ZonedDateTime.of(date.atTime(hour, minute), saoPaulo)

    @Test
    fun nextTriggerIsTodayBeforeTheTimeAndTomorrowAfter() {
        assertEquals(at(21), LogSchedule.nextTrigger(at(10), 21, 0))
        assertEquals(at(21, date = today.plusDays(1)), LogSchedule.nextTrigger(at(21), 21, 0))
        assertEquals(at(21, date = today.plusDays(1)), LogSchedule.nextTrigger(at(22, 30), 21, 0))
    }

    @Test
    fun catchUpKeepsARecentReminderThatDidNotFire() {
        assertEquals(at(21), LogSchedule.catchUpTrigger(at(21, 3), 21, 0, lastFired = null))
        assertEquals(at(21), LogSchedule.catchUpTrigger(at(21, 3), 21, 0, lastFired = today.minusDays(1)))
        assertEquals(at(21, date = today.plusDays(1)), LogSchedule.catchUpTrigger(at(21, 3), 21, 0, lastFired = today))
        assertEquals(at(21, date = today.plusDays(1)), LogSchedule.catchUpTrigger(at(22, 30), 21, 0, lastFired = null))
        assertEquals(at(21), LogSchedule.catchUpTrigger(at(9), 21, 0, lastFired = null))
    }

    @Test
    fun skipsWhenEitherTheDeviceListOrTheCloudSaysTheDayIsLogged() {
        val logged = setOf("2026-12-21", "2026-12-22")
        assertFalse(LogSchedule.shouldNotify(today, logged, cloudLogged = null))
        assertFalse(LogSchedule.shouldNotify(today, logged, cloudLogged = false))
        assertFalse(LogSchedule.shouldNotify(today, setOf("2026-12-21"), cloudLogged = true))
        assertTrue(LogSchedule.shouldNotify(today, setOf("2026-12-21"), cloudLogged = false))
        // Sem rede: vale só a lista do aparelho.
        assertTrue(LogSchedule.shouldNotify(today, emptySet(), cloudLogged = null))
    }

    @Test
    fun readsTheFirebaseAnswer() {
        assertEquals(false, LogSchedule.cloudLogged("null", today))
        assertEquals(false, LogSchedule.cloudLogged(" {} ", today))
        assertEquals(true, LogSchedule.cloudLogged("""{"2026-12-22":{"date":"2026-12-22","diet":true}}""", today))
        // Registro antigo, com o horário na chave.
        assertEquals(true, LogSchedule.cloudLogged("""{"2026-12-22-1766451600000":{"date":"2026-12-22"}}""", today))
        assertEquals(false, LogSchedule.cloudLogged("""{"2026-12-21":{"date":"2026-12-21"}}""", today))
        assertNull(LogSchedule.cloudLogged("""{"error":"Permission denied"}""", today))
        assertNull(LogSchedule.cloudLogged("<html>erro</html>", today))
        assertNull(LogSchedule.cloudLogged(null, today))
    }

    @Test
    fun weighInDayChangesTheMessage() {
        val sunday = LocalDate.of(2026, 12, 20)
        assertEquals(0, LogSchedule.jsDay(sunday))
        assertEquals(2, LogSchedule.jsDay(today))
        assertEquals("Hoje é dia de pesagem ⚖️ Registre seu dia e o peso.", LogSchedule.message(sunday, 0, null))
        assertEquals("Registre seu dia. Leva menos de um minuto.", LogSchedule.message(today, 0, null))
        assertTrue(LogSchedule.message(today, 2, null).contains("pesagem"))
        assertEquals("Como foi seu dia? 📝", LogSchedule.TITLE)
    }

    @Test
    fun photosEnterTheMessageOnlyFromTheirDay() {
        val sunday = LocalDate.of(2026, 12, 20)
        assertEquals("Hoje é dia de pesagem ⚖️ Registre seu dia, o peso e as fotos.", LogSchedule.message(sunday, 0, sunday))
        assertEquals("Hoje é dia de pesagem ⚖️ Registre seu dia e o peso.", LogSchedule.message(sunday, 0, sunday.plusDays(7)))
        // Passou do dia sem as fotos: continua lembrando; antes dele, não fala delas.
        assertEquals("Registre seu dia e tire as fotos de progresso.", LogSchedule.message(today, 0, sunday))
        assertEquals("Registre seu dia. Leva menos de um minuto.", LogSchedule.message(today, 0, today.plusDays(1)))
    }

    @Test
    fun parsesThePlanFromJavaScript() {
        assertEquals(
            LogPlan(enabled = true, hour = 21, minute = 30, weighInDay = 0),
            LogPlan.fromJson(JSONObject("""{"enabled":true,"time":"21:30","weighInDay":0}""")),
        )
        assertEquals(3, LogPlan.fromJson(JSONObject("""{"enabled":true,"time":"9:05","weighInDay":3}"""))!!.weighInDay)
        assertEquals(0, LogPlan.fromJson(JSONObject("""{"enabled":true,"time":"21:00","weighInDay":9}"""))!!.weighInDay)
        assertNull(LogPlan.fromJson(JSONObject("""{"enabled":true,"time":"25:00"}""")))
        assertEquals(LogPlan.DISABLED, LogPlan.fromJson(JSONObject("""{"enabled":false,"time":"x"}""")))
        val photos = """{"enabled":true,"time":"21:00","weighInDay":0,"photosFrom":"2027-01-10"}"""
        assertEquals(LocalDate.of(2027, 1, 10), LogPlan.fromJson(JSONObject(photos))!!.photosFrom)
        assertNull(LogPlan.fromJson(JSONObject("""{"enabled":true,"time":"21:00","photosFrom":null}"""))!!.photosFrom)
        assertNull(LogPlan.fromJson(JSONObject("""{"enabled":true,"time":"21:00","photosFrom":"logo"}"""))!!.photosFrom)
        val dated = LogPlan(enabled = true, hour = 7, minute = 5, weighInDay = 6, photosFrom = today)
        assertEquals(dated, LogPlan.fromJson(dated.toJson()))
        val plan = LogPlan(enabled = true, hour = 7, minute = 5, weighInDay = 6)
        assertEquals(plan, LogPlan.fromJson(plan.toJson()))
        assertTrue(plan.sameAlarm(plan.copy(weighInDay = 1)))
        assertFalse(plan.sameAlarm(plan.copy(minute = 6)))
    }

    @Test
    fun sanitizesLoggedDays() {
        assertEquals(
            listOf("2026-12-20", "2026-12-22"),
            LogSchedule.sanitizeDays(listOf("2026-12-22", "x", "2026-12-20", "2026-2-1", "2026-02-30", "2026-12-22")),
        )
        val many = (0L until 40L).map { today.minusDays(it).toString() }
        val kept = LogSchedule.sanitizeDays(many)
        assertEquals(31, kept.size)
        assertEquals(today.toString(), kept.last())
    }

    @Test
    fun buildsTheCloudQuery() {
        val target = SyncTarget.of(" https://exemplo-default-rtdb.firebaseio.com/ ", " ana silva ")!!
        assertEquals("https://exemplo-default-rtdb.firebaseio.com", target.databaseUrl)
        assertEquals(
            "https://exemplo-default-rtdb.firebaseio.com/users/ana%20silva/entries.json" +
                "?orderBy=%22%24key%22&startAt=%222026-12-22%22&endAt=%222026-12-22%EF%A3%BF%22",
            target.entriesUrl(today),
        )
        assertNull(SyncTarget.of("ftp://x.com", "a"))
        assertNull(SyncTarget.of("https://exemplo.com", " "))
        assertNull(SyncTarget.of(null, "a"))
    }
}
