package com.diettracker.app.walk

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class WalkScheduleTest {
    private val saoPaulo = ZoneId.of("America/Sao_Paulo")

    // Quarta-feira, 16/12/2026, 10:00 em São Paulo.
    private val wednesdayMorning = ZonedDateTime.of(2026, 12, 16, 10, 0, 0, 0, saoPaulo)

    private fun plan(
        days: Set<Int> = setOf(1, 3, 5),
        onlyIfBelowGoal: Boolean = true,
        stepGoal: Int = 8000,
    ) = WalkPlan(enabled = true, days = days, hour = 18, minute = 30, onlyIfBelowGoal = onlyIfBelowGoal, stepGoal = stepGoal)

    @Test
    fun mapsJavaScriptDaysToDayOfWeek() {
        assertEquals(DayOfWeek.SUNDAY, WalkSchedule.dayOfWeek(0))
        assertEquals(DayOfWeek.MONDAY, WalkSchedule.dayOfWeek(1))
        assertEquals(DayOfWeek.SATURDAY, WalkSchedule.dayOfWeek(6))
    }

    @Test
    fun nextTriggerIsLaterTodayWhenTheTimeHasNotPassed() {
        val next = WalkSchedule.nextTrigger(wednesdayMorning, 3, 18, 30)
        assertEquals(ZonedDateTime.of(2026, 12, 16, 18, 30, 0, 0, saoPaulo), next)
    }

    @Test
    fun nextTriggerSkipsToNextWeekWhenTheTimeHasPassed() {
        val evening = wednesdayMorning.withHour(19)
        assertEquals(ZonedDateTime.of(2026, 12, 23, 18, 30, 0, 0, saoPaulo), WalkSchedule.nextTrigger(evening, 3, 18, 30))
        // Exatamente no horário (o alarme acabou de tocar): também vai para a semana seguinte.
        val atTime = wednesdayMorning.withHour(18).withMinute(30)
        assertEquals(ZonedDateTime.of(2026, 12, 23, 18, 30, 0, 0, saoPaulo), WalkSchedule.nextTrigger(atTime, 3, 18, 30))
    }

    @Test
    fun nextTriggerFindsOtherDaysOfTheWeek() {
        // Domingo seguinte (20/12) e segunda seguinte (21/12).
        assertEquals(ZonedDateTime.of(2026, 12, 20, 7, 0, 0, 0, saoPaulo), WalkSchedule.nextTrigger(wednesdayMorning, 0, 7, 0))
        assertEquals(ZonedDateTime.of(2026, 12, 21, 7, 0, 0, 0, saoPaulo), WalkSchedule.nextTrigger(wednesdayMorning, 1, 7, 0))
    }

    @Test
    fun nextTriggerKeepsTheLocalTimeAcrossDaylightSavingChanges() {
        val newYork = ZoneId.of("America/New_York")
        // Sábado 07/03/2026; o horário de verão começa no domingo 08/03 às 2h.
        val saturday = ZonedDateTime.of(2026, 3, 7, 12, 0, 0, 0, newYork)
        val next = WalkSchedule.nextTrigger(saturday, 0, 18, 0)
        assertEquals(8, next.dayOfMonth)
        assertEquals(18, next.hour)
        assertEquals(-4, next.offset.totalSeconds / 3600)
    }

    @Test
    fun notifiesUnlessTheGoalWasMetAndThePlanAsksForIt() {
        assertTrue(WalkSchedule.shouldNotify(plan(), 3240))
        assertFalse(WalkSchedule.shouldNotify(plan(), 8000))
        assertFalse(WalkSchedule.shouldNotify(plan(), 12000))
        // Sem leitura dos passos, avisa (melhor um lembrete a mais do que nenhum).
        assertTrue(WalkSchedule.shouldNotify(plan(), null))
        // Sem a condição, ou sem meta, sempre avisa.
        assertTrue(WalkSchedule.shouldNotify(plan(onlyIfBelowGoal = false), 12000))
        assertTrue(WalkSchedule.shouldNotify(plan(stepGoal = 0), 12000))
    }

    @Test
    fun messageShowsStepsAndWhatIsMissing() {
        assertEquals("Você está em 3.240 passos. Faltam 4.760 para a meta.", WalkSchedule.message(3240, 8000))
        assertEquals("Bora caminhar? Sua meta é de 8.000 passos.", WalkSchedule.message(null, 8000))
        assertEquals("Você já tem 9.100 passos e bateu a meta. Uma volta a mais é bônus!", WalkSchedule.message(9100, 8000))
        assertEquals("Você está em 1.500 passos hoje. Bora caminhar?", WalkSchedule.message(1500, 0))
        assertEquals("Bora caminhar? Uma volta já faz diferença.", WalkSchedule.message(null, 0))
    }

    @Test
    fun parsesThePlanFromJavaScript() {
        val json = JSONObject()
            .put("enabled", true)
            .put("days", JSONArray(listOf(5, 1, 9, -1, 1, 3)))
            .put("time", "7:05")
            .put("onlyIfBelowGoal", true)
            .put("stepGoal", 8000)
        val plan = WalkPlan.fromJson(json)!!
        assertEquals(setOf(1, 3, 5), plan.days)
        assertEquals(7, plan.hour)
        assertEquals(5, plan.minute)
        assertEquals("07:05", plan.time)
        assertTrue(plan.isActive)
        assertEquals(8000, plan.stepGoal)

        // Ida e volta pelo armazenamento.
        assertEquals(plan, WalkPlan.fromJson(JSONObject(plan.toJson().toString())))
    }

    @Test
    fun rejectsAnInvalidTimeOnlyWhenThereIsSomethingToSchedule() {
        val active = JSONObject().put("enabled", true).put("days", JSONArray(listOf(1))).put("time", "25:00")
        assertNull(WalkPlan.fromJson(active))
        val disabled = JSONObject().put("enabled", false).put("days", JSONArray(listOf(1))).put("time", "")
        assertFalse(WalkPlan.fromJson(disabled)!!.isActive)
        val noDays = JSONObject().put("enabled", true).put("days", JSONArray()).put("time", "x")
        assertFalse(WalkPlan.fromJson(noDays)!!.isActive)
    }

    // Quarta, 16/12/2026: o lembrete das 18:30 e a hora em que os alarmes são refeitos.
    private val wednesday = LocalDate.of(2026, 12, 16)
    private fun at(hour: Int, minute: Int) = ZonedDateTime.of(2026, 12, 16, hour, minute, 0, 0, saoPaulo)

    @Test
    fun catchUpKeepsTodaysReminderThatHasNotFiredYet() {
        // Abriu o app às 18:33 e o lembrete das 18:30 ainda não tinha chegado: toca agora.
        assertEquals(at(18, 30), WalkSchedule.catchUpTrigger(at(18, 33), 3, 18, 30, lastFired = null))
        assertEquals(at(18, 30), WalkSchedule.catchUpTrigger(at(18, 33), 3, 18, 30, lastFired = wednesday.minusWeeks(1)))
    }

    @Test
    fun catchUpSkipsTodaysReminderThatAlreadyFired() {
        val next = WalkSchedule.catchUpTrigger(at(18, 33), 3, 18, 30, lastFired = wednesday)
        assertEquals(ZonedDateTime.of(2026, 12, 23, 18, 30, 0, 0, saoPaulo), next)
    }

    @Test
    fun catchUpIgnoresRemindersOlderThanTheWindow() {
        val now = at(18, 30).plusMinutes(WalkSchedule.CATCH_UP_MINUTES + 1)
        val next = WalkSchedule.catchUpTrigger(now, 3, 18, 30, lastFired = null)
        assertEquals(ZonedDateTime.of(2026, 12, 23, 18, 30, 0, 0, saoPaulo), next)
    }

    @Test
    fun catchUpBeforeTheTimeIsTheUsualNextTrigger() {
        assertEquals(at(18, 30), WalkSchedule.catchUpTrigger(at(10, 0), 3, 18, 30, lastFired = null))
        assertEquals(
            WalkSchedule.nextTrigger(at(10, 0), 5, 18, 30),
            WalkSchedule.catchUpTrigger(at(10, 0), 5, 18, 30, lastFired = null),
        )
    }

    @Test
    fun sameAlarmsIgnoresTheGoalSettings() {
        val base = plan()
        assertTrue(base.sameAlarms(base.copy(stepGoal = 12000, onlyIfBelowGoal = false)))
        assertFalse(base.sameAlarms(base.copy(minute = 0)))
        assertFalse(base.sameAlarms(base.copy(days = setOf(1))))
        assertFalse(base.sameAlarms(base.copy(enabled = false)))
    }

    @Test
    fun aLateAlarmStillBelongsToItsOwnDay() {
        val today = java.time.LocalDate.of(2026, 12, 23)
        assertEquals(today.minusDays(1), WalkSchedule.dueDay("2026-12-22", today))
        assertEquals(today, WalkSchedule.dueDay("2026-12-23", today))
        // Alarme antigo demais, sem o dia (agendado por uma versão anterior) ou ilegível: vale o dia de hoje.
        for (value in listOf("2026-12-01", "2026-12-24", null, "ontem")) assertEquals(today, WalkSchedule.dueDay(value, today))
    }
}
