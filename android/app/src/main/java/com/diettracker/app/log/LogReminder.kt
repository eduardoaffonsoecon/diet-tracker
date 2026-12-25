package com.diettracker.app.log

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZonedDateTime
import java.time.format.DateTimeParseException
import java.util.Locale

/**
 * Lembrete de registro definido no app (contrato de src/native/index.js, scheduleLogReminder): um
 * aviso por dia no horário escolhido, só se o dia ainda não tiver registro.
 *
 * @property weighInDay dia da pesagem como no JavaScript (0 = domingo … 6 = sábado): nesse dia o
 *   texto fala do peso.
 * @property photosFrom a partir de que dia o texto fala das fotos de progresso (a cada duas semanas);
 *   null: não fala delas.
 */
data class LogPlan(
    val enabled: Boolean,
    val hour: Int,
    val minute: Int,
    val weighInDay: Int,
    val photosFrom: LocalDate? = null,
) {
    /** Mesmo alarme (ligado e horário)? O dia da pesagem e o das fotos valem só na hora do disparo. */
    fun sameAlarm(other: LogPlan): Boolean = enabled == other.enabled && hour == other.hour && minute == other.minute

    val time: String get() = "%02d:%02d".format(Locale.ROOT, hour, minute)

    fun toJson(): JSONObject = JSONObject().put("enabled", enabled).put("time", time).put("weighInDay", weighInDay)
        .put("photosFrom", photosFrom?.toString() ?: JSONObject.NULL)

    companion object {
        val DISABLED = LogPlan(enabled = false, hour = 21, minute = 0, weighInDay = 0)

        private val TIME = Regex("^([01]?\\d|2[0-3]):([0-5]\\d)$")

        /** Lê o plano vindo do JavaScript (ou do armazenamento); null se ligado com horário inválido. */
        fun fromJson(json: JSONObject): LogPlan? {
            val enabled = json.optBoolean("enabled", false)
            val match = TIME.matchEntire(json.optString("time", "").trim())
            if (match == null && enabled) return null
            val day = json.opt("weighInDay")
            val weighInDay = if (day is Number && day.toDouble() == day.toInt().toDouble() && day.toInt() in 0..6) day.toInt() else 0
            return LogPlan(
                enabled = enabled,
                hour = match?.groupValues?.get(1)?.toInt() ?: DISABLED.hour,
                minute = match?.groupValues?.get(2)?.toInt() ?: DISABLED.minute,
                weighInDay = weighInDay,
                photosFrom = if (json.isNull("photosFrom")) null else LogSchedule.parseDay(json.optString("photosFrom")),
            )
        }
    }
}

/** Onde conferir na nuvem se o dia já tem registro (Firebase Realtime Database, REST). */
data class SyncTarget(val databaseUrl: String, val userId: String) {
    /**
     * Registros de [date]: os novos têm a data como chave e os antigos, "data-horário"; a busca pela
     * faixa de chaves pega os dois sem precisar de índice no banco.
     */
    fun entriesUrl(date: LocalDate): String {
        val day = date.toString()
        val user = java.net.URLEncoder.encode(userId, "UTF-8").replace("+", "%20")
        val start = java.net.URLEncoder.encode("\"$day\"", "UTF-8")
        val end = java.net.URLEncoder.encode("\"$day\uf8ff\"", "UTF-8")
        return "$databaseUrl/users/$user/entries.json?orderBy=%22%24key%22&startAt=$start&endAt=$end"
    }

    companion object {
        /** Valida o endereço (http ou https, sem barra no fim) e o ID; null se algum for inválido. */
        fun of(databaseUrl: String?, userId: String?): SyncTarget? {
            val url = databaseUrl?.trim()?.trimEnd('/') ?: return null
            val user = userId?.trim() ?: return null
            if (!(url.startsWith("https://") || url.startsWith("http://")) || url.length < 10 || user.isEmpty()) return null
            return SyncTarget(url, user)
        }
    }
}

/** Guarda o plano, os dias registrados e o destino da nuvem no aparelho. */
object LogReminderStore {
    private const val PREFS = "log_reminders"
    private const val KEY_PLAN = "plan"
    private const val KEY_FIRED = "fired"
    private const val KEY_LOGGED = "logged_days"
    private const val KEY_URL = "database_url"
    private const val KEY_USER = "user_id"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun loadPlan(context: Context): LogPlan {
        val raw = prefs(context).getString(KEY_PLAN, null) ?: return LogPlan.DISABLED
        return try {
            LogPlan.fromJson(JSONObject(raw)) ?: LogPlan.DISABLED
        } catch (_: JSONException) {
            LogPlan.DISABLED
        }
    }

    fun savePlan(context: Context, plan: LogPlan) {
        prefs(context).edit { putString(KEY_PLAN, plan.toJson().toString()) }
    }

    fun lastFired(context: Context): LocalDate? = prefs(context).getString(KEY_FIRED, null)?.let(LogSchedule::parseDay)

    fun markFired(context: Context, date: LocalDate) {
        prefs(context).edit { putString(KEY_FIRED, date.toString()) }
    }

    fun loggedDays(context: Context): Set<String> {
        val raw = prefs(context).getString(KEY_LOGGED, null) ?: return emptySet()
        return try {
            val array = JSONArray(raw)
            (0 until array.length()).map { array.optString(it) }.toSet()
        } catch (_: JSONException) {
            emptySet()
        }
    }

    fun saveLoggedDays(context: Context, days: List<String>) {
        prefs(context).edit { putString(KEY_LOGGED, JSONArray(LogSchedule.sanitizeDays(days)).toString()) }
    }

    fun syncTarget(context: Context): SyncTarget? =
        SyncTarget.of(prefs(context).getString(KEY_URL, null), prefs(context).getString(KEY_USER, null))

    fun saveSyncTarget(context: Context, target: SyncTarget) {
        prefs(context).edit {
            putString(KEY_URL, target.databaseUrl)
            putString(KEY_USER, target.userId)
        }
    }
}

/** Cálculos puros do lembrete de registro (testados em LogReminderTest). */
object LogSchedule {
    /** Próximo disparo estritamente depois de [after], no horário dado (no fuso de [after]). */
    fun nextTrigger(after: ZonedDateTime, hour: Int, minute: Int): ZonedDateTime {
        val today = after.toLocalDate().atTime(hour, minute).atZone(after.zone)
        return if (today.isAfter(after)) today else after.toLocalDate().plusDays(1).atTime(hour, minute).atZone(after.zone)
    }

    /** Como em WalkSchedule: um lembrete atrasado pelo sistema há menos disso ainda vale ao refazer o alarme. */
    const val CATCH_UP_MINUTES = 60L

    /** O horário de hoje que passou há menos de [CATCH_UP_MINUTES] e não disparou vale; senão, o próximo. */
    fun catchUpTrigger(now: ZonedDateTime, hour: Int, minute: Int, lastFired: LocalDate?): ZonedDateTime {
        val recent = nextTrigger(now.minusMinutes(CATCH_UP_MINUTES), hour, minute)
        if (!recent.isAfter(now) && recent.toLocalDate() != lastFired) return recent
        return nextTrigger(now, hour, minute)
    }

    /**
     * O aviso aparece? Não, se o dia já está na lista que o app mandou ([loggedDays]) ou se a nuvem
     * diz que ele tem registro ([cloudLogged]: null quando a consulta falhou ou não foi feita).
     */
    fun shouldNotify(today: LocalDate, loggedDays: Set<String>, cloudLogged: Boolean?): Boolean =
        today.toString() !in loggedDays && cloudLogged != true

    /**
     * Resposta do Firebase para os registros de [date] (veja [SyncTarget.entriesUrl]): true se há um
     * registro do dia, false se não há, null se a resposta não for entendida (erro, texto estranho).
     */
    fun cloudLogged(body: String?, date: LocalDate): Boolean? {
        val text = body?.trim() ?: return null
        if (text == "null") return false
        return try {
            val json = JSONObject(text)
            if (json.has("error")) return null
            val day = date.toString()
            json.keys().asSequence().any { key ->
                val entry = json.optJSONObject(key)
                entry != null && (entry.optString("date") == day || (key == day || key.startsWith("$day-")))
            }
        } catch (_: JSONException) {
            null
        }
    }

    /** Datas AAAA-MM-DD válidas, sem repetição, em ordem e no máximo as 31 mais recentes. */
    fun sanitizeDays(days: List<String>): List<String> =
        days.mapNotNull { parseDay(it)?.toString()?.takeIf { parsed -> parsed == it } }.toSortedSet().toList().takeLast(31)

    fun parseDay(value: String): LocalDate? =
        try {
            LocalDate.parse(value)
        } catch (_: DateTimeParseException) {
            null
        }

    /** Dia da semana como no JavaScript (0 = domingo). */
    fun jsDay(date: LocalDate): Int = if (date.dayOfWeek == DayOfWeek.SUNDAY) 0 else date.dayOfWeek.value

    const val TITLE = "Como foi seu dia? 📝"

    /** Texto da notificação; no dia da pesagem, fala do peso e, a partir de [photosFrom], das fotos. */
    fun message(today: LocalDate, weighInDay: Int, photosFrom: LocalDate?): String {
        val photos = photosFrom != null && !today.isBefore(photosFrom)
        return when {
            jsDay(today) == weighInDay && photos -> "Hoje é dia de pesagem ⚖️ Registre seu dia, o peso e as fotos."
            jsDay(today) == weighInDay -> "Hoje é dia de pesagem ⚖️ Registre seu dia e o peso."
            photos -> "Registre seu dia e tire as fotos de progresso."
            else -> "Registre seu dia. Leva menos de um minuto."
        }
    }
}
