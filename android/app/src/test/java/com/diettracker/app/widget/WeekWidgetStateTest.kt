package com.diettracker.app.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.DayOfWeek
import java.time.LocalDate

class WeekWidgetStateTest {
    // Terça-feira, 22/12/2026; a semana vai de domingo, 20/12, a sábado, 26/12.
    private val today = LocalDate.of(2026, 12, 22)
    private val sunday = LocalDate.of(2026, 12, 20)
    private val monday = sunday.plusDays(1)

    private fun marks(today: LocalDate = this.today, dietDays: Map<LocalDate, Boolean> = emptyMap()) =
        WeekWidgetLogic.days(today, dietDays).map { it.mark }

    @Test
    fun theWeekStartsOnSundayLikeInTheApp() {
        assertEquals(sunday, WeekWidgetLogic.weekStart(today))
        assertEquals(sunday, WeekWidgetLogic.weekStart(sunday))
        assertEquals(sunday, WeekWidgetLogic.weekStart(sunday.plusDays(6)))
        assertEquals(sunday.plusDays(7), WeekWidgetLogic.weekStart(sunday.plusDays(7)))

        val days = WeekWidgetLogic.days(today, emptyMap())
        assertEquals(7, days.size)
        assertEquals(DayOfWeek.SUNDAY, days.first().date.dayOfWeek)
        assertEquals(DayOfWeek.SATURDAY, days.last().date.dayOfWeek)
        assertEquals((0L..6L).map(sunday::plusDays), days.map { it.date })
    }

    @Test
    fun everyDayGetsItsMark() {
        val week = marks(dietDays = mapOf(sunday to false, monday to true, today to true))
        assertEquals(
            listOf(
                DayMark.MISSED,
                DayMark.MET,
                DayMark.MET,
                DayMark.FUTURE,
                DayMark.FUTURE,
                DayMark.FUTURE,
                DayMark.FUTURE,
            ),
            week,
        )
    }

    @Test
    fun aPastDayWithoutRecordIsEmptyAndTodayToo() {
        assertEquals(listOf(DayMark.EMPTY, DayMark.EMPTY, DayMark.EMPTY), marks().take(3))
        assertEquals(List(7) { DayMark.EMPTY }, marks(today = sunday.plusDays(6)))
    }

    @Test
    fun aRecordOfAFutureDayIsNotShownBeforeTheDayComes() {
        // O relógio do aparelho voltou, ou o registro foi feito adiantado: o dia continua como futuro.
        assertEquals(DayMark.FUTURE, marks(dietDays = mapOf(today.plusDays(1) to true))[3])
    }

    @Test
    fun daysOfOtherWeeksDoNotLeakIntoThisOne() {
        val lastWeek = (1L..7L).associate { sunday.minusDays(it) to true }
        assertEquals(listOf(DayMark.EMPTY, DayMark.EMPTY, DayMark.EMPTY), marks(dietDays = lastWeek).take(3))
    }

    @Test
    fun onlyTodayIsMarkedAsToday() {
        val days = WeekWidgetLogic.days(today, emptyMap())
        assertEquals(listOf(today), days.filter { it.today }.map { it.date })
        assertEquals(listOf(sunday), WeekWidgetLogic.days(sunday, emptyMap()).filter { it.today }.map { it.date })
    }

    @Test
    fun stepsAndStreakAreTheSameOfTheTodayWidget() {
        val day = TodayState(StepsState.Count(8_240, 10_000), logged = true, streak = 5)
        val data = WidgetData(today, streak = 5, stepGoal = 10_000, dietDays = mapOf(monday to true))
        val week = WeekWidgetLogic.state(today, day, data)
        assertEquals(5, week.streak)
        assertEquals(StepsState.Count(8_240, 10_000), week.steps)
        assertEquals(DayMark.MET, week.days[1].mark)

        // Sem nada do app (widget posto antes de abrir o app): a semana vazia, sem sequência.
        val empty = WeekWidgetLogic.state(today, TodayState(StepsState.Disconnected, logged = false, streak = null), null)
        assertNull(empty.streak)
        assertEquals(DayMark.EMPTY, empty.days[1].mark)
    }

    @Test
    fun theLayoutFollowsTheSpaceTheLauncherGives() {
        // 4 x 1 em pé (276 x 102 dp na grade de referência do Android): a linha de cima e os dias.
        assertEquals(WeekLayout.STACKED, WeekWidgetLogic.layout(276, 102))
        assertEquals(WeekLayout.STACKED, WeekWidgetLogic.layout(250, 72))
        assertEquals(WeekLayout.STACKED, WeekWidgetLogic.layout(554, 102))
        // 3 x 1 em pé (203 x 102 dp): o mesmo, com os textos de cima encurtados.
        assertEquals(WeekLayout.STACKED_NARROW, WeekWidgetLogic.layout(203, 102))
        assertEquals(WeekLayout.STACKED_NARROW, WeekWidgetLogic.layout(249, 102))
        assertEquals(WeekLayout.STACKED_NARROW, WeekWidgetLogic.layout(180, 72))
        // Tela deitada (4 x 1 = 554 x 51 dp): os dias com a sequência e os passos ao lado.
        assertEquals(WeekLayout.SIDE, WeekWidgetLogic.layout(554, 51))
        assertEquals(WeekLayout.SIDE, WeekWidgetLogic.layout(320, 71))
        // Baixo e estreito: só os dias.
        assertEquals(WeekLayout.COMPACT, WeekWidgetLogic.layout(319, 51))
        assertEquals(WeekLayout.COMPACT, WeekWidgetLogic.layout(0, 0))
    }

    /**
     * A escolha que o Android 12+ faz entre os desenhos entregues (RemoteViews com um mapa de tamanhos):
     * dos que cabem no widget, o de menor distância até o tamanho dele; sem nenhum que caiba, o menor.
     */
    private fun systemChoice(widthDp: Int, heightDp: Int): Pair<Int, Int> {
        val sizes = WeekWidgetLogic.SIZES_DP
        val fitting = sizes.filter { (w, h) -> w <= widthDp && h <= heightDp }
        fun distance(size: Pair<Int, Int>) = (widthDp - size.first).let { it * it } + (heightDp - size.second).let { it * it }
        return fitting.minByOrNull(::distance) ?: sizes.minBy { it.first * it.second }
    }

    @Test
    fun whateverTheSizeTheSystemPicksTheDrawingThatTheRulesWouldPick() {
        assertEquals(WeekWidgetLogic.SIZES_DP.size, WeekWidgetLogic.SIZES_DP.toSet().size)
        for (width in WeekWidgetLogic.MIN_WIDTH_DP..700) {
            for (height in WeekWidgetLogic.MIN_HEIGHT_DP..400) {
                val (w, h) = systemChoice(width, height)
                assertEquals("$width x $height dp", WeekWidgetLogic.layout(width, height), WeekWidgetLogic.layout(w, h))
            }
        }
        // Menor que o mínimo declarado (uma grade muito apertada): fica o menor desenho, só os dias.
        assertEquals(WeekLayout.COMPACT, systemChoice(150, 36).let { (w, h) -> WeekWidgetLogic.layout(w, h) })
    }

    @Test
    fun onlyValidDaysFromTheAppAreKept() {
        val raw = mapOf<String, Any?>(
            "2026-12-21" to true,
            "2026-12-20" to false,
            "2026-02-30" to true,
            "ontem" to true,
            "2026-12-22" to "true",
            "2026-12-19" to 1,
            "2026-12-18" to null,
        )
        assertEquals(mapOf(sunday to false, monday to true), WeekWidgetLogic.dietDays(raw))
        assertEquals(listOf(sunday, monday), WeekWidgetLogic.dietDays(raw).keys.toList())
        assertEquals(emptyMap<LocalDate, Boolean>(), WeekWidgetLogic.dietDays(null))
    }

    @Test
    fun onlyTheMostRecentMonthIsKept() {
        val raw = (0L until 40L).associate { today.minusDays(it).toString() to true }
        val days = WeekWidgetLogic.dietDays(raw)
        assertEquals(WeekWidgetLogic.MAX_DIET_DAYS, days.size)
        assertEquals(today, days.keys.last())
        assertEquals(today.minusDays(30), days.keys.first())
    }

    @Test
    fun theDaysSurviveBeingSavedOnTheDevice() {
        val days = mapOf(sunday to false, monday to true, today to true)
        val text = WeekWidgetLogic.encodeDietDays(days)
        assertEquals("2026-12-20=0,2026-12-21=1,2026-12-22=1", text)
        assertEquals(days, WeekWidgetLogic.decodeDietDays(text))
        assertEquals("", WeekWidgetLogic.encodeDietDays(emptyMap()))
    }

    @Test
    fun aDamagedSavedTextNeverBreaksTheWidget() {
        val empty = emptyMap<LocalDate, Boolean>()
        assertEquals(empty, WeekWidgetLogic.decodeDietDays(null))
        assertEquals(empty, WeekWidgetLogic.decodeDietDays(""))
        assertEquals(empty, WeekWidgetLogic.decodeDietDays("lixo"))
        assertEquals(empty, WeekWidgetLogic.decodeDietDays("2026-12-20=sim,=1,2026-12-21,2026-13-01=1,a=b=c"))
        assertEquals(mapOf(monday to true), WeekWidgetLogic.decodeDietDays("x,2026-12-21=1,,2026-12-20=2"))
    }

    @Test
    fun theLettersOfTheWeekAreTheOnesOfTheApp() {
        val letters = WeekWidgetLogic.days(today, emptyMap()).joinToString("") { WeekWidgetText.letter(it.date) }
        assertEquals("DSTQQSS", letters)
    }

    @Test
    fun theHeaderShowsTheStreakOrTheTitle() {
        assertEquals("5 dias seguidos", WeekWidgetText.streak(5))
        assertEquals("1 dia seguido", WeekWidgetText.streak(1))
        assertEquals("1.200 dias seguidos", WeekWidgetText.streak(1_200))
        assertEquals("Esta semana", WeekWidgetText.streak(0))
        assertEquals("Esta semana", WeekWidgetText.streak(null))
    }

    @Test
    fun theStepsOfTodayOrTheInviteToOpenTheApp() {
        assertEquals("8.240 passos", WeekWidgetText.steps(StepsState.Count(8_240, 10_000)))
        assertEquals("1 passo", WeekWidgetText.steps(StepsState.Count(1, 10_000)))
        assertEquals("0 passos", WeekWidgetText.steps(StepsState.Count(0, 10_000)))
        assertEquals("Passos: abra o app", WeekWidgetText.steps(StepsState.Pending))
        assertEquals("Passos: abra o app", WeekWidgetText.steps(StepsState.Disconnected))
    }

    @Test
    fun theNarrowWidgetShortensTheHeader() {
        assertEquals("5 dias", WeekWidgetText.streakShort(5))
        assertEquals("1 dia", WeekWidgetText.streakShort(1))
        assertEquals("1.200 dias", WeekWidgetText.streakShort(1_200))
        assertEquals("Semana", WeekWidgetText.streakShort(0))
        assertEquals("Semana", WeekWidgetText.streakShort(null))
        // Só o número: o ícone dos passos fica ao lado. Sem leitura, nada aparece.
        assertEquals("8.240", WeekWidgetText.stepsShort(StepsState.Count(8_240, 10_000)))
        assertEquals("0", WeekWidgetText.stepsShort(StepsState.Count(0, 10_000)))
        assertNull(WeekWidgetText.stepsShort(StepsState.Pending))
        assertNull(WeekWidgetText.stepsShort(StepsState.Disconnected))
    }

    @Test
    fun theDescriptionReadsTheWeekUpToToday() {
        val days = WeekWidgetLogic.days(today, mapOf(sunday to false, monday to true))
        val text = WeekWidgetText.description(WeekState(days, streak = 1, steps = StepsState.Count(8_240, 10_000)))
        assertEquals(
            "Áureo, semana. domingo: dieta não cumprida. segunda-feira: dieta cumprida. " +
                "Hoje, terça-feira: sem registro. 1 dia seguido na dieta. " +
                "8.240 passos hoje de 10.000, 82% da meta. Toque para abrir o registro de hoje.",
            text,
        )
        assertFalse(text.contains("quarta"))

        val quiet = WeekWidgetText.description(WeekState(days, streak = null, steps = StepsState.Disconnected))
        assertFalse(quiet.contains("seguido"))
        assertTrue(quiet.contains("Passos de hoje indisponíveis. Abra o app para conectar os passos."))
    }
}
