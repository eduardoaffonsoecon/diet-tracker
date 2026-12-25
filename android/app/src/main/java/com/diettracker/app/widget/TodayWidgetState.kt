package com.diettracker.app.widget

import java.time.LocalDate
import java.time.ZonedDateTime
import java.time.format.DateTimeParseException
import java.util.Locale

/**
 * O que o app mandou por setWidgetData (contrato em src/native/index.js): a sequência na dieta e a
 * meta de passos, com o dia em que foram calculadas, e, para o widget Semana, os dias recentes com
 * registro (true quando a dieta foi cumprida).
 */
data class WidgetData(
    val date: LocalDate,
    val streak: Int,
    val stepGoal: Int,
    val dietDays: Map<LocalDate, Boolean> = emptyMap(),
) {
    companion object {
        /** Os dados que o app mandou, ou null se algum não servir (data fora de AAAA-MM-DD, número ausente). */
        fun of(
            date: String?,
            streak: Int?,
            stepGoal: Int?,
            dietDays: Map<LocalDate, Boolean> = emptyMap(),
        ): WidgetData? {
            val day = date?.let(TodayWidgetLogic::parseDay) ?: return null
            if (streak == null || stepGoal == null) return null
            return WidgetData(day, streak.coerceAtLeast(0), stepGoal.coerceAtLeast(0), dietDays)
        }
    }
}

/** Última leitura de passos guardada no aparelho, com o dia a que pertence. */
data class DaySteps(val date: LocalDate, val count: Long)

/** Passos de hoje no widget. */
sealed interface StepsState {
    /** Sem Health Connect ou sem permissão de ler passos: convite para abrir o app. */
    data object Disconnected : StepsState

    /** Conectado, mas ainda sem leitura de hoje (app fechado sem a leitura em segundo plano). */
    data object Pending : StepsState

    data class Count(val steps: Long, val goal: Int) : StepsState {
        val reached: Boolean get() = steps >= goal

        /** Parte do anel preenchida, de 0 a 1. */
        val fraction: Float get() = TodayWidgetLogic.ringFraction(steps, goal)

        /** Porcentagem da meta; abaixo da meta nunca passa de 99 (o "100%" fica para a meta batida). */
        val percent: Int
            get() {
                val exact = steps * 100 / goal.coerceAtLeast(1)
                return if (reached) exact.coerceAtMost(999).toInt() else exact.coerceAtMost(99).toInt()
            }
    }
}

/**
 * Tudo o que o widget mostra.
 *
 * @property streak dias seguidos na dieta, ou null quando o número guardado já não vale para hoje.
 */
data class TodayState(val steps: StepsState, val logged: Boolean, val streak: Int?)

/** Regras do widget, sem Android (testadas em TodayWidgetStateTest). */
object TodayWidgetLogic {
    /** Meta padrão do app (src/lib/settings.js), usada enquanto ele não mandar a meta. */
    const val DEFAULT_STEP_GOAL = 8000

    /** A partir deste tamanho (em dp) o widget usa o layout largo, com a sequência e o botão. */
    const val WIDE_MIN_WIDTH_DP = 250
    const val WIDE_MIN_HEIGHT_DP = 150

    /** Menor arco desenhado quando já há passos, em graus: vira um ponto visível no topo do anel. */
    const val MIN_SWEEP = 2f

    /**
     * Estado de [today].
     *
     * @param connected o app pode ler passos no Health Connect.
     * @param fresh passos lidos agora, ou null se a leitura não foi feita ou não respondeu.
     * @param cached última leitura guardada; só vale se for de [today].
     * @param data sequência e meta mandadas pelo app.
     * @param loggedDays dias com registro (AAAA-MM-DD), a mesma lista do lembrete de registro.
     */
    fun state(
        today: LocalDate,
        connected: Boolean,
        fresh: Long?,
        cached: DaySteps?,
        data: WidgetData?,
        loggedDays: Set<String>,
    ): TodayState = TodayState(
        steps = steps(today, connected, fresh, cached, stepGoal(data)),
        logged = today.toString() in loggedDays,
        streak = streak(today, data, loggedDays),
    )

    fun steps(today: LocalDate, connected: Boolean, fresh: Long?, cached: DaySteps?, goal: Int): StepsState = when {
        !connected -> StepsState.Disconnected
        fresh != null -> StepsState.Count(fresh.coerceAtLeast(0), goal)
        // Passos de outro dia nunca aparecem como os de hoje.
        cached != null && cached.date == today -> StepsState.Count(cached.count.coerceAtLeast(0), goal)
        else -> StepsState.Pending
    }

    /** A meta não depende do dia: vale a última que o app mandou. */
    fun stepGoal(data: WidgetData?): Int = data?.stepGoal?.takeIf { it > 0 } ?: DEFAULT_STEP_GOAL

    /**
     * Sequência na dieta válida para [today], ou null se não der para saber.
     *
     * O app calcula a sequência como em src/lib/stats.js (dietStreak): com hoje ainda sem registro,
     * ela conta até ontem. Por isso o número calculado ontem continua valendo hoje se ontem ficou
     * registrado (ele já inclui ontem, ou é zero). Em qualquer outro caso (ontem sem registro
     * neste aparelho, ou o app fechado há mais de um dia) o número guardado é de outro dia e não
     * é mostrado.
     */
    fun streak(today: LocalDate, data: WidgetData?, loggedDays: Set<String>): Int? {
        if (data == null) return null
        val streak = data.streak.coerceAtLeast(0)
        return when {
            data.date == today -> streak
            data.date == today.minusDays(1) && data.date.toString() in loggedDays -> streak
            else -> null
        }
    }

    /** Parte do anel preenchida: passos sobre a meta, entre 0 e 1 (sem meta, vazio). */
    fun ringFraction(steps: Long, goal: Int): Float {
        if (goal <= 0 || steps <= 0) return 0f
        return (steps.toDouble() / goal).coerceIn(0.0, 1.0).toFloat()
    }

    /** Ângulo do arco, em graus: 0 sem passos, uma volta inteira com a meta batida. */
    fun ringSweep(fraction: Float): Float {
        if (fraction.isNaN() || fraction <= 0f) return 0f
        return (360f * fraction).coerceIn(MIN_SWEEP, 360f)
    }

    /** O widget tem espaço para o layout largo? Medidas em dp. */
    fun isWide(widthDp: Int, heightDp: Int): Boolean = widthDp >= WIDE_MIN_WIDTH_DP && heightDp >= WIDE_MIN_HEIGHT_DP

    fun parseDay(value: String): LocalDate? = try {
        LocalDate.parse(value)
    } catch (_: DateTimeParseException) {
        null
    }

    /** Começo do dia seguinte ao de [now], no fuso dele: quando o widget precisa virar o dia. */
    fun nextDayStart(now: ZonedDateTime): ZonedDateTime = now.toLocalDate().plusDays(1).atStartOfDay(now.zone)
}

/** Textos do widget, em português do Brasil (testados em TodayWidgetStateTest). */
object TodayWidgetText {
    const val CONNECT = "Abra o app para conectar os passos"
    const val PENDING = "Abra o app para atualizar os passos"
    const val LOGGED = "Dia registrado"
    const val NOT_LOGGED = "Hoje ainda sem registro"
    const val NOT_LOGGED_SHORT = "Falta registrar" // cabe na largura mínima do widget largo
    const val REGISTER = "Registrar hoje"
    const val EDIT = "Editar registro"

    /** Milhar com ponto, como no app ("8.240"), sem depender do idioma do aparelho. */
    fun number(value: Long): String = "%,d".format(Locale.ROOT, value).replace(',', '.')

    fun number(value: Int): String = number(value.toLong())

    /** Número dentro do anel; sem leitura, nada (o anel mostra o ícone dos passos). */
    fun steps(state: StepsState): String = if (state is StepsState.Count) number(state.steps) else ""

    /** Linha de apoio: o progresso até a meta ou o convite para abrir o app. */
    fun detail(state: StepsState): String = when (state) {
        StepsState.Disconnected -> CONNECT
        StepsState.Pending -> PENDING
        is StepsState.Count ->
            if (state.reached) "Meta de ${number(state.goal)} atingida" else "${state.percent}% da meta de ${number(state.goal)}"
    }

    /** O mesmo, por extenso, para o leitor de tela (descrição do anel). */
    fun ringDescription(state: StepsState): String = when (state) {
        StepsState.Disconnected -> "Passos de hoje indisponíveis. $CONNECT"
        StepsState.Pending -> "Passos de hoje ainda não lidos. $PENDING"
        is StepsState.Count -> {
            val steps = "${number(state.steps)} ${if (state.steps == 1L) "passo" else "passos"} hoje"
            if (state.reached) {
                "$steps, meta de ${number(state.goal)} atingida"
            } else {
                "$steps de ${number(state.goal)}, ${state.percent}% da meta"
            }
        }
    }

    /** Linha do registro no widget pequeno: sem registro, ela é o próprio convite. */
    fun status(logged: Boolean): String = if (logged) LOGGED else REGISTER

    /** Linha do registro no widget largo, que tem o botão ao lado para registrar. */
    fun statusWide(logged: Boolean): String = if (logged) LOGGED else NOT_LOGGED_SHORT

    fun button(logged: Boolean): String = if (logged) EDIT else REGISTER

    /** "5 dias seguidos"; sem sequência (zero ou desconhecida), null. */
    fun streak(streak: Int?): String? = when {
        streak == null || streak <= 0 -> null
        streak == 1 -> "1 dia seguido"
        else -> "${number(streak)} dias seguidos"
    }

    /** Descrição do widget inteiro para o leitor de tela. */
    fun description(state: TodayState, wide: Boolean): String = buildString {
        append("Áureo. ")
        append(ringDescription(state.steps))
        append(". ")
        append(if (state.logged) LOGGED else NOT_LOGGED)
        append(". ")
        if (wide) streak(state.streak)?.let { append(it).append(" na dieta. ") }
        append(if (state.logged) "Toque para abrir o registro de hoje." else "Toque para registrar hoje.")
    }
}
