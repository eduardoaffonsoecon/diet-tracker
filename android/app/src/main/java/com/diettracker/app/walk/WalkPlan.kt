package com.diettracker.app.walk

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZonedDateTime
import java.time.format.DateTimeParseException
import java.time.temporal.TemporalAdjusters
import java.util.Locale

/**
 * Plano de caminhada definido no app (contrato de src/native/index.js).
 *
 * @property days dias da semana como no JavaScript: 0 = domingo … 6 = sábado.
 * @property onlyIfBelowGoal só avisa se os passos de hoje ainda não chegaram a [stepGoal].
 */
data class WalkPlan(
    val enabled: Boolean,
    val days: Set<Int>,
    val hour: Int,
    val minute: Int,
    val onlyIfBelowGoal: Boolean,
    val stepGoal: Int,
) {
    /** Há lembretes para agendar? */
    val isActive: Boolean get() = enabled && days.isNotEmpty()

    /** Mesmos alarmes (ligado, dias e horário)? A meta e "só abaixo da meta" valem só na hora do disparo. */
    fun sameAlarms(other: WalkPlan): Boolean =
        enabled == other.enabled && days == other.days && hour == other.hour && minute == other.minute

    val time: String get() = "%02d:%02d".format(Locale.ROOT, hour, minute)

    fun toJson(): JSONObject = JSONObject()
        .put("enabled", enabled)
        .put("days", JSONArray(days.sorted()))
        .put("time", time)
        .put("onlyIfBelowGoal", onlyIfBelowGoal)
        .put("stepGoal", stepGoal)

    companion object {
        val DISABLED = WalkPlan(enabled = false, days = emptySet(), hour = 18, minute = 0, onlyIfBelowGoal = false, stepGoal = 0)

        private val TIME = Regex("^([01]?\\d|2[0-3]):([0-5]\\d)$")

        /**
         * Lê o plano vindo do JavaScript (ou do armazenamento). Dias fora de 0–6 são ignorados.
         * Devolve null se o horário for inválido num plano ativo.
         */
        fun fromJson(json: JSONObject): WalkPlan? {
            val enabled = json.optBoolean("enabled", false)
            val days = buildSet {
                val array = json.optJSONArray("days") ?: JSONArray()
                for (i in 0 until array.length()) {
                    val value = array.opt(i)
                    if (value is Number && value.toDouble() == value.toInt().toDouble() && value.toInt() in 0..6) add(value.toInt())
                }
            }
            val match = TIME.matchEntire(json.optString("time", "").trim())
            if (match == null && enabled && days.isNotEmpty()) return null
            val hour = match?.groupValues?.get(1)?.toInt() ?: DISABLED.hour
            val minute = match?.groupValues?.get(2)?.toInt() ?: DISABLED.minute
            val goal = json.optDouble("stepGoal", 0.0).let { if (it.isFinite() && it > 0) it.toInt() else 0 }
            return WalkPlan(enabled, days, hour, minute, json.optBoolean("onlyIfBelowGoal", false), goal)
        }
    }
}

/** Guarda o plano no aparelho, para reagendar depois de reiniciar, atualizar o app ou mudar o fuso. */
object WalkPlanStore {
    private const val PREFS = "walk_reminders"
    private const val KEY_PLAN = "plan"

    fun load(context: Context): WalkPlan {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, null) ?: return WalkPlan.DISABLED
        return try {
            WalkPlan.fromJson(JSONObject(raw)) ?: WalkPlan.DISABLED
        } catch (_: org.json.JSONException) {
            WalkPlan.DISABLED
        }
    }

    fun save(context: Context, plan: WalkPlan) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putString(KEY_PLAN, plan.toJson().toString()) }
    }

    /** Último dia em que o lembrete de [jsDay] disparou (null se nunca). */
    fun lastFired(context: Context, jsDay: Int): LocalDate? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("fired_$jsDay", null)?.let {
            try {
                LocalDate.parse(it)
            } catch (_: java.time.format.DateTimeParseException) {
                null
            }
        }

    fun markFired(context: Context, jsDay: Int, date: LocalDate) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putString("fired_$jsDay", date.toString()) }
    }
}

/** Cálculos puros dos lembretes (testados em WalkScheduleTest). */
object WalkSchedule {
    /** Dia da semana do JavaScript (0 = domingo) para o do java.time. */
    fun dayOfWeek(jsDay: Int): DayOfWeek = if (jsDay == 0) DayOfWeek.SUNDAY else DayOfWeek.of(jsDay)

    /** O dia de um alarme marcado para [scheduled] (AAAA-MM-DD): ele mesmo se for hoje ou ontem; senão, hoje. */
    fun dueDay(scheduled: String?, today: LocalDate): LocalDate {
        val day = try {
            scheduled?.let(LocalDate::parse)
        } catch (_: DateTimeParseException) {
            null
        }
        return day?.takeIf { it == today || it == today.minusDays(1) } ?: today
    }

    /** Próximo disparo estritamente depois de [after], no dia da semana e horário dados (no fuso de [after]). */
    fun nextTrigger(after: ZonedDateTime, jsDay: Int, hour: Int, minute: Int): ZonedDateTime {
        val day = dayOfWeek(jsDay)
        val sameWeek = after.toLocalDate().with(TemporalAdjusters.nextOrSame(day)).atTime(hour, minute).atZone(after.zone)
        if (sameWeek.isAfter(after)) return sameWeek
        return after.toLocalDate().with(TemporalAdjusters.next(day)).atTime(hour, minute).atZone(after.zone)
    }

    /**
     * Por quanto tempo um lembrete que o sistema ainda não entregou (atrasado pelo modo de economia)
     * continua valendo quando os alarmes são refeitos: abrir o app às 18:03 não descarta o das 18:00.
     */
    const val CATCH_UP_MINUTES = 60L

    /**
     * Disparo ao refazer os alarmes de um plano que não mudou: o horário de hoje que passou há menos
     * de [CATCH_UP_MINUTES] e ainda não disparou ([lastFired]) vale (no passado, o alarme toca na
     * hora); senão, o próximo depois de [now].
     */
    fun catchUpTrigger(now: ZonedDateTime, jsDay: Int, hour: Int, minute: Int, lastFired: LocalDate?): ZonedDateTime {
        val recent = nextTrigger(now.minusMinutes(CATCH_UP_MINUTES), jsDay, hour, minute)
        if (!recent.isAfter(now) && recent.toLocalDate() != lastFired) return recent
        return nextTrigger(now, jsDay, hour, minute)
    }

    /** Se o lembrete deve aparecer, dado o plano e os passos de hoje (null quando não foi possível ler). */
    fun shouldNotify(plan: WalkPlan, stepsToday: Long?): Boolean =
        !(plan.onlyIfBelowGoal && plan.stepGoal > 0 && stepsToday != null && stepsToday >= plan.stepGoal)

    const val TITLE = "Hora da caminhada 👟"

    /** Texto da notificação, com os passos e o que falta para a meta quando conhecidos. */
    fun message(stepsToday: Long?, stepGoal: Int): String {
        val format = NumberFormat.getIntegerInstance(Locale.forLanguageTag("pt-BR"))
        return when {
            stepsToday == null && stepGoal > 0 -> "Bora caminhar? Sua meta é de ${format.format(stepGoal)} passos."
            stepsToday == null -> "Bora caminhar? Uma volta já faz diferença."
            stepGoal <= 0 -> "Você está em ${format.format(stepsToday)} passos hoje. Bora caminhar?"
            stepsToday < stepGoal ->
                "Você está em ${format.format(stepsToday)} passos. Faltam ${format.format(stepGoal - stepsToday)} para a meta."
            else -> "Você já tem ${format.format(stepsToday)} passos e bateu a meta. Uma volta a mais é bônus!"
        }
    }
}
