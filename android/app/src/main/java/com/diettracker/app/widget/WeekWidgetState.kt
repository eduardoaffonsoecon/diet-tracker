package com.diettracker.app.widget

import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

/** A marca de um dia no widget Semana. */
enum class DayMark {
    /** Dia registrado, com a dieta cumprida: dourado. */
    MET,

    /** Dia registrado, com a dieta não cumprida: rosa. */
    MISSED,

    /** Dia sem registro (ou sem notícia dele neste aparelho): vazio. */
    EMPTY,

    /** Dia que ainda não chegou. */
    FUTURE,
}

/** Um dos sete dias do widget Semana. */
data class WeekDay(val date: LocalDate, val mark: DayMark, val today: Boolean)

/** Qual desenho do widget Semana cabe no espaço que a tela inicial deu. */
enum class WeekLayout {
    /** Uma linha de altura ou mais: a sequência e os passos em cima, os dias embaixo. */
    STACKED,

    /** Baixo e largo (a tela inicial deitada): os dias e, ao lado, a sequência e os passos. */
    SIDE,

    /** Baixo e estreito: só os dias. */
    COMPACT,
}

/**
 * Tudo o que o widget Semana mostra.
 *
 * @property days os sete dias da semana corrente, de domingo a sábado.
 * @property streak dias seguidos na dieta, ou null quando o número guardado já não vale para hoje.
 * @property steps os passos de hoje, como no widget Hoje.
 */
data class WeekState(val days: List<WeekDay>, val streak: Int?, val steps: StepsState)

/** Regras do widget Semana, sem Android (testadas em WeekWidgetStateTest). */
object WeekWidgetLogic {
    const val DAYS_IN_WEEK = 7

    /** O app manda duas semanas (src/lib/widget-data.js); o que passar de um mês é descartado. */
    const val MAX_DIET_DAYS = 31

    /** Menor tamanho do widget, em dp: três células de largura por uma de altura, com a tela deitada. */
    const val MIN_WIDTH_DP = 180
    const val MIN_HEIGHT_DP = 40

    /** A partir desta altura (em dp) cabem a linha de cima e os dias; abaixo dela, só os dias. */
    const val STACKED_MIN_HEIGHT_DP = 84

    /** A partir desta largura (em dp), no widget baixo, a sequência e os passos cabem ao lado dos dias. */
    const val SIDE_MIN_WIDTH_DP = 320

    /** O domingo da semana de [day]: as semanas do app começam no domingo (src/lib/dates.js). */
    fun weekStart(day: LocalDate): LocalDate = day.minusDays((day.dayOfWeek.value % DAYS_IN_WEEK).toLong())

    /**
     * Os sete dias da semana de [today], de domingo a sábado.
     *
     * @param dietDays dias com registro que o app mandou: true quando a dieta foi cumprida.
     */
    fun days(today: LocalDate, dietDays: Map<LocalDate, Boolean>): List<WeekDay> {
        val start = weekStart(today)
        return (0 until DAYS_IN_WEEK).map { offset ->
            val date = start.plusDays(offset.toLong())
            val mark = when {
                date.isAfter(today) -> DayMark.FUTURE
                dietDays[date] == true -> DayMark.MET
                dietDays[date] == false -> DayMark.MISSED
                else -> DayMark.EMPTY
            }
            WeekDay(date, mark, today = date == today)
        }
    }

    /**
     * Estado de [today]: os dias vêm do que o app mandou; os passos e a sequência são os mesmos do
     * widget Hoje ([day]), para os dois nunca discordarem.
     */
    fun state(today: LocalDate, day: TodayState, data: WidgetData?): WeekState =
        WeekState(days = days(today, data?.dietDays.orEmpty()), streak = day.streak, steps = day.steps)

    /** O desenho que cabe em um widget de [widthDp] por [heightDp]. */
    fun layout(widthDp: Int, heightDp: Int): WeekLayout = when {
        heightDp >= STACKED_MIN_HEIGHT_DP -> WeekLayout.STACKED
        widthDp >= SIDE_MIN_WIDTH_DP -> WeekLayout.SIDE
        else -> WeekLayout.COMPACT
    }

    /**
     * Os dias que o app mandou (`{ "AAAA-MM-DD": true | false }`, contrato em src/native/index.js): só
     * as datas válidas com valor booleano, no máximo os [MAX_DIET_DAYS] mais recentes.
     */
    fun dietDays(raw: Map<String, Any?>?): Map<LocalDate, Boolean> {
        if (raw == null) return emptyMap()
        val days = raw.mapNotNull { (key, value) ->
            val date = TodayWidgetLogic.parseDay(key)
            if (date != null && value is Boolean) date to value else null
        }
        return days.sortedBy { it.first }.takeLast(MAX_DIET_DAYS).toMap()
    }

    /** Os dias em texto, para guardar no aparelho: "2026-12-20=1,2026-12-21=0". */
    fun encodeDietDays(days: Map<LocalDate, Boolean>): String =
        days.entries.sortedBy { it.key }.joinToString(",") { (date, met) -> "$date=${if (met) 1 else 0}" }

    /** O contrário de [encodeDietDays]; o que não estiver no formato é ignorado. */
    fun decodeDietDays(text: String?): Map<LocalDate, Boolean> {
        if (text.isNullOrBlank()) return emptyMap()
        val raw = text.split(',').mapNotNull { item ->
            val (date, met) = item.split('=').takeIf { it.size == 2 } ?: return@mapNotNull null
            when (met) {
                "1" -> date to true
                "0" -> date to false
                else -> null
            }
        }
        return dietDays(raw.toMap())
    }
}

/** Textos do widget Semana, em português do Brasil (testados em WeekWidgetStateTest). */
object WeekWidgetText {
    /** Título no lugar da sequência, quando não há sequência para mostrar. */
    const val TITLE = "Esta semana"

    /** Cabe ao lado da sequência: o convite inteiro fica na descrição para o leitor de tela. */
    const val STEPS_UNKNOWN = "Passos: abra o app"

    private val LETTERS = listOf("D", "S", "T", "Q", "Q", "S", "S")
    private val LOCALE = Locale.forLanguageTag("pt-BR")

    /** A letra do dia da semana, como na faixa de dias do app: D S T Q Q S S. */
    fun letter(date: LocalDate): String = LETTERS[date.dayOfWeek.value % WeekWidgetLogic.DAYS_IN_WEEK]

    /** "5 dias seguidos"; sem sequência, o título. */
    fun streak(streak: Int?): String = TodayWidgetText.streak(streak) ?: TITLE

    /** "8.240 passos"; sem leitura, o convite curto para abrir o app. */
    fun steps(state: StepsState): String = when (state) {
        is StepsState.Count -> "${TodayWidgetText.number(state.steps)} ${if (state.steps == 1L) "passo" else "passos"}"
        StepsState.Disconnected, StepsState.Pending -> STEPS_UNKNOWN
    }

    /** "domingo", "segunda-feira"… */
    fun weekday(date: LocalDate): String = date.dayOfWeek.getDisplayName(TextStyle.FULL, LOCALE)

    private fun markText(mark: DayMark): String = when (mark) {
        DayMark.MET -> "dieta cumprida"
        DayMark.MISSED -> "dieta não cumprida"
        DayMark.EMPTY -> "sem registro"
        DayMark.FUTURE -> ""
    }

    /** Descrição do widget inteiro para o leitor de tela: os dias até hoje, a sequência e os passos. */
    fun description(state: WeekState): String = buildString {
        append("Áureo, semana. ")
        state.days.filter { it.mark != DayMark.FUTURE }.forEach { day ->
            if (day.today) append("Hoje, ")
            append(weekday(day.date)).append(": ").append(markText(day.mark)).append(". ")
        }
        TodayWidgetText.streak(state.streak)?.let { append(it).append(" na dieta. ") }
        append(TodayWidgetText.ringDescription(state.steps)).append(". ")
        append("Toque para abrir o registro de hoje.")
    }
}
