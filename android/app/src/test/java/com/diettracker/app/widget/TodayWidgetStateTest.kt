package com.diettracker.app.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class TodayWidgetStateTest {
    // Terça-feira, 22/12/2026.
    private val today = LocalDate.of(2026, 12, 22)
    private val yesterday = today.minusDays(1)
    private val data = WidgetData(today, streak = 5, stepGoal = 10_000)

    private fun state(
        connected: Boolean = true,
        fresh: Long? = null,
        cached: DaySteps? = null,
        data: WidgetData? = this.data,
        logged: Set<String> = emptySet(),
    ) = TodayWidgetLogic.state(today, connected, fresh, cached, data, logged)

    @Test
    fun freshStepsWinOverTheSavedReading() {
        assertEquals(StepsState.Count(8_240, 10_000), state(fresh = 8_240, cached = DaySteps(today, 100)).steps)
        assertEquals(StepsState.Count(100, 10_000), state(cached = DaySteps(today, 100)).steps)
    }

    @Test
    fun stepsOfAnotherDayAreNeverShownAsTodays() {
        assertEquals(StepsState.Pending, state(cached = DaySteps(yesterday, 12_000)).steps)
        assertEquals(StepsState.Disconnected, state(connected = false, cached = DaySteps(today, 12_000)).steps)
    }

    @Test
    fun withoutAGoalUsesTheAppDefault() {
        assertEquals(StepsState.Count(1, 8_000), state(fresh = 1, data = null).steps)
        assertEquals(StepsState.Count(1, 8_000), state(fresh = 1, data = data.copy(stepGoal = 0)).steps)
    }

    @Test
    fun percentOnlyReachesOneHundredAtTheGoal() {
        assertEquals(99, StepsState.Count(9_999, 10_000).percent)
        assertEquals(100, StepsState.Count(10_000, 10_000).percent)
        assertFalse(StepsState.Count(9_999, 10_000).reached)
        assertTrue(StepsState.Count(10_000, 10_000).reached)
    }

    @Test
    fun yesterdaysStreakHoldsOnlyIfYesterdayWasLogged() {
        val old = data.copy(date = yesterday)
        assertEquals(5, state(data = old, logged = setOf(yesterday.toString())).streak)
        assertNull(state(data = old).streak)
        assertNull(state(data = data.copy(date = today.minusDays(2)), logged = setOf(yesterday.toString())).streak)
        assertNull(state(data = null).streak)
    }

    @Test
    fun loggedComesFromTheListOfDays() {
        assertTrue(state(logged = setOf("2026-12-22")).logged)
        assertFalse(state(logged = setOf("2026-12-21")).logged)
    }

    @Test
    fun ringGoesFromADotToAFullTurn() {
        assertEquals(0f, TodayWidgetLogic.ringSweep(TodayWidgetLogic.ringFraction(0, 10_000)))
        assertEquals(TodayWidgetLogic.MIN_SWEEP, TodayWidgetLogic.ringSweep(TodayWidgetLogic.ringFraction(1, 10_000)))
        assertEquals(180f, TodayWidgetLogic.ringSweep(TodayWidgetLogic.ringFraction(5_000, 10_000)))
        assertEquals(360f, TodayWidgetLogic.ringSweep(TodayWidgetLogic.ringFraction(25_000, 10_000)))
    }

    @Test
    fun textsInPortuguese() {
        assertEquals("82% da meta de 10.000", TodayWidgetText.detail(StepsState.Count(8_240, 10_000)))
        assertEquals("Meta de 10.000 atingida", TodayWidgetText.detail(StepsState.Count(12_000, 10_000)))
        assertEquals("1 dia seguido", TodayWidgetText.streak(1))
        assertEquals("5 dias seguidos", TodayWidgetText.streak(5))
        assertNull(TodayWidgetText.streak(0))
        assertEquals(
            "Áureo. 8.240 passos hoje de 10.000, 82% da meta. Hoje ainda sem registro. " +
                "5 dias seguidos na dieta. Toque para registrar hoje.",
            TodayWidgetText.description(state(fresh = 8_240), wide = true),
        )
    }

    @Test
    fun dataFromTheAppIsChecked() {
        assertEquals(WidgetData(today, 0, 8_000), WidgetData.of("2026-12-22", -3, 8_000))
        assertNull(WidgetData.of("22/12/2026", 3, 8_000))
        assertNull(WidgetData.of(null, 3, 8_000))
        assertNull(WidgetData.of("2026-12-22", null, 8_000))
    }

    @Test
    fun theDayTurnsAtLocalMidnight() {
        val saoPaulo = ZoneId.of("America/Sao_Paulo")
        val now = ZonedDateTime.of(today.atTime(23, 59), saoPaulo)
        assertEquals(today.plusDays(1).atStartOfDay(saoPaulo), TodayWidgetLogic.nextDayStart(now))
    }
}
