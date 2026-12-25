package com.diettracker.app.health

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Locale
import kotlin.reflect.KClass

/**
 * Sono, exercício e peso de um dia, lidos do Health Connect (o Samsung Health e o relógio gravam
 * lá). O app usa esses dados só para preencher o Registrar; nada é gravado no Health Connect.
 *
 * Regras do dia D (no fuso de cada registro):
 * - Sono: a noite que termina em D, ou seja, sessões que terminam depois das 18:00 da véspera e até as
 *   18:00 de D (o cochilo da tarde conta; o sono da noite fica para o dia seguinte, mesmo quando a
 *   pessoa acorda antes da meia-noite e volta a dormir). Conta o tempo da
 *   sessão menos as fases acordado (acordado, fora da cama, acordado na cama). Sessões sobrepostas
 *   (celular e relógio) contam uma vez só.
 * - Exercício: sessões que começam em D, somadas por tipo (sobrepostas do mesmo tipo contam uma vez).
 * - Peso: a última pesagem de D, em kg.
 */
object HealthDay {
    val READ_SLEEP: String = HealthPermission.getReadPermission(SleepSessionRecord::class)
    val READ_EXERCISE: String = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    val READ_WEIGHT: String = HealthPermission.getReadPermission(WeightRecord::class)

    /** Tipos do app (src/native/index.js) e a permissão de leitura de cada um. */
    val TYPES: Map<String, String> = linkedMapOf(
        "steps" to HealthSteps.READ_STEPS,
        "sleep" to READ_SLEEP,
        "exercise" to READ_EXERCISE,
        "weight" to READ_WEIGHT,
        "heart" to HealthHeart.READ_HEART_RATE,
    )

    /** Até que horas uma sessão de sono que termina no dia conta como a noite desse dia. */
    val SLEEP_WINDOW_END: LocalTime = LocalTime.of(18, 0)

    private const val MAX_PAGES = 5

    // ---- Modelos simples (testados em HealthDayTest, sem o Health Connect) ----------------------

    data class Interval(val start: Instant, val end: Instant)

    /** Fase do sono: [type] é uma das constantes SleepSessionRecord.STAGE_TYPE_*. */
    data class Stage(val start: Instant, val end: Instant, val type: Int)

    /** Sessão de sono; [endLocal] é o fim no fuso do próprio registro. */
    data class SleepSession(val start: Instant, val end: Instant, val endLocal: LocalDateTime, val stages: List<Stage>)

    /** Sessão de exercício; [type] é uma das constantes ExerciseSessionRecord.EXERCISE_TYPE_*. */
    data class ExerciseSession(val start: Instant, val end: Instant, val startLocal: LocalDateTime, val type: Int)

    data class Weighing(val time: LocalDateTime, val kg: Double)

    data class Summary(val sleepMinutes: Long?, val exercises: Map<String, Long>, val weightKg: Double?) {
        fun toJs(): JSObject {
            val list = JSArray()
            exercises.forEach { (type, minutes) -> list.put(JSObject().put("type", type).put("minutes", minutes)) }
            return JSObject()
                .put("sleepMinutes", sleepMinutes ?: JSONObject.NULL)
                .put("exercises", list)
                .put("weightKg", weightKg ?: JSONObject.NULL)
        }

        companion object {
            val EMPTY = Summary(null, emptyMap(), null)
        }
    }

    // ---- Sono -----------------------------------------------------------------------------------

    private val AWAKE_STAGES = setOf(
        SleepSessionRecord.STAGE_TYPE_AWAKE,
        SleepSessionRecord.STAGE_TYPE_OUT_OF_BED,
        SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED,
    )

    /** A sessão termina na janela da noite de [date] (depois das 18:00 da véspera, até as 18:00, inclusive)? */
    fun endsInSleepWindow(endLocal: LocalDateTime, date: LocalDate): Boolean =
        endLocal.isAfter(date.minusDays(1).atTime(SLEEP_WINDOW_END)) && !endLocal.isAfter(date.atTime(SLEEP_WINDOW_END))

    /** Trechos dormidos de uma sessão: ela inteira menos as fases acordado. */
    fun asleepIntervals(session: SleepSession): List<Interval> {
        val awake = session.stages.filter { it.type in AWAKE_STAGES }.map { Interval(it.start, it.end) }
        return subtract(Interval(session.start, session.end), awake)
    }

    /** Minutos dormidos na noite de [date], ou null sem nenhuma sessão nela. */
    fun sleepMinutes(sessions: List<SleepSession>, date: LocalDate): Long? {
        val night = sessions.filter { it.end.isAfter(it.start) && endsInSleepWindow(it.endLocal, date) }
        if (night.isEmpty()) return null
        val minutes = unionMinutes(night.flatMap(::asleepIntervals))
        return minutes.takeIf { it > 0 }
    }

    /**
     * A noite de um dia: os minutos dormidos, a hora em que o sono principal começou e acabou e, se o relógio
     * as registrou, as fases em minutos ([stages]: deep, rem, light e awake).
     */
    data class Night(val minutes: Long, val from: LocalTime, val to: LocalTime, val stages: Map<String, Long>) {
        fun toJs(): JSObject {
            val clock = { time: LocalTime -> "%02d:%02d".format(Locale.ROOT, time.hour, time.minute) }
            val result = JSObject().put("minutes", minutes).put("from", clock(from)).put("to", clock(to))
            stages.forEach { (name, value) -> result.put(name, value) }
            return result
        }
    }

    private val STAGE_NAMES = linkedMapOf(
        "deep" to setOf(SleepSessionRecord.STAGE_TYPE_DEEP),
        "rem" to setOf(SleepSessionRecord.STAGE_TYPE_REM),
        "light" to setOf(SleepSessionRecord.STAGE_TYPE_LIGHT),
        "awake" to AWAKE_STAGES,
    )

    /** Quem acorda e volta a dormir dentro deste tempo continua na mesma noite; um cochilo da tarde, não. */
    private val SAME_SLEEP: Duration = Duration.ofMinutes(90)

    /** A noite de [date], ou null sem nenhum sono nela. */
    fun night(sessions: List<SleepSession>, date: LocalDate): Night? {
        val minutes = sleepMinutes(sessions, date) ?: return null
        val inNight = sessions.filter { it.end.isAfter(it.start) && endsInSleepWindow(it.endLocal, date) }.sortedBy { it.start }
        // O sono principal: o maior trecho, juntando as sessões que quase se emendam.
        val blocks = mutableListOf<MutableList<SleepSession>>()
        for (session in inNight) {
            val open = blocks.lastOrNull()
            if (open != null && !session.start.isAfter(open.maxOf { it.end }.plus(SAME_SLEEP))) open += session else blocks += mutableListOf(session)
        }
        val main = blocks.maxBy { block -> Duration.between(block.first().start, block.maxOf { it.end }) }
        val last = main.maxBy { it.end }
        val length = Duration.between(main.first().start, last.end)
        val stages = STAGE_NAMES
            .mapValues { (_, types) ->
                unionMinutes(inNight.flatMap { it.stages }.filter { it.type in types }.map { Interval(it.start, it.end) })
            }
            .filterValues { it > 0 }
        return Night(minutes, last.endLocal.minus(length).toLocalTime(), last.endLocal.toLocalTime(), stages)
    }

    // ---- Exercício ------------------------------------------------------------------------------

    /** Tipo do Health Connect para a chave usada no app (src/lib/health.js, EXERCISE_KINDS). */
    fun exerciseKey(type: Int): String = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "running"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running_treadmill"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "biking"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "biking_stationary"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING -> "strength_training"
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "weightlifting"
        ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS -> "calisthenics"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL,
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER,
        -> "swimming"
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "hiit"
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "elliptical"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING,
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE,
        -> "rowing"
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING,
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE,
        -> "stair_climbing"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "yoga"
        ExerciseSessionRecord.EXERCISE_TYPE_PILATES -> "pilates"
        ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING -> "stretching"
        ExerciseSessionRecord.EXERCISE_TYPE_DANCING -> "dancing"
        ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS -> "martial_arts"
        ExerciseSessionRecord.EXERCISE_TYPE_BOXING -> "boxing"
        ExerciseSessionRecord.EXERCISE_TYPE_SOCCER -> "soccer"
        ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL -> "basketball"
        ExerciseSessionRecord.EXERCISE_TYPE_VOLLEYBALL -> "volleyball"
        ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "tennis"
        else -> "other"
    }

    /** Minutos por tipo das sessões que começam em [date], do maior para o menor (sem tipos zerados). */
    fun exerciseMinutesByKey(sessions: List<ExerciseSession>, date: LocalDate): Map<String, Long> =
        sessions
            .filter { it.end.isAfter(it.start) && it.startLocal.toLocalDate() == date }
            .groupBy { exerciseKey(it.type) }
            .mapValues { (_, list) -> unionMinutes(list.map { Interval(it.start, it.end) }) }
            .filterValues { it > 0 }
            .entries
            .sortedByDescending { it.value }
            .associate { it.key to it.value }

    // ---- Peso -----------------------------------------------------------------------------------

    /** Última pesagem de [date] em kg, ou null sem pesagem válida nesse dia. */
    fun latestWeightKg(weighings: List<Weighing>, date: LocalDate): Double? =
        weighings
            .filter { it.time.toLocalDate() == date && it.kg.isFinite() && it.kg > 0 }
            .maxByOrNull { it.time }
            ?.kg

    // ---- Intervalos -----------------------------------------------------------------------------

    /** [base] sem os trechos de [cuts]. */
    fun subtract(base: Interval, cuts: List<Interval>): List<Interval> {
        var pieces = listOf(base)
        for (cut in cuts) {
            pieces = pieces.flatMap { piece ->
                if (!cut.end.isAfter(piece.start) || !cut.start.isBefore(piece.end)) {
                    listOf(piece)
                } else {
                    listOfNotNull(
                        Interval(piece.start, cut.start).takeIf { cut.start.isAfter(piece.start) },
                        Interval(cut.end, piece.end).takeIf { cut.end.isBefore(piece.end) },
                    )
                }
            }
        }
        return pieces
    }

    /** Minutos cobertos por [intervals], sem contar duas vezes o que se sobrepõe (arredondado). */
    fun unionMinutes(intervals: List<Interval>): Long {
        var total = Duration.ZERO
        var current: Interval? = null
        for (interval in intervals.filter { it.end.isAfter(it.start) }.sortedBy { it.start }) {
            val open = current
            current = when {
                open == null -> interval
                interval.start.isAfter(open.end) -> {
                    total += Duration.between(open.start, open.end)
                    interval
                }
                else -> Interval(open.start, maxOf(open.end, interval.end))
            }
        }
        current?.let { total += Duration.between(it.start, it.end) }
        return (total.seconds + 30) / 60
    }

    // ---- Leitura no Health Connect --------------------------------------------------------------

    /**
     * Lê o dia [date] no Health Connect, só os tipos com permissão em [granted]. [zone] é o fuso usado
     * quando um registro não traz o próprio.
     */
    suspend fun read(client: HealthConnectClient, date: LocalDate, zone: ZoneId, granted: Set<String>): Summary {
        val localOf = { instant: Instant, offset: ZoneOffset? -> LocalDateTime.ofInstant(instant, offset ?: zone) }

        val sleep = if (READ_SLEEP in granted) {
            sleepMinutes(readSleep(client, date, date, zone), date)
        } else {
            null
        }

        val exercises = if (READ_EXERCISE in granted) {
            exerciseMinutesByKey(readExercises(client, date, zone), date)
        } else {
            emptyMap()
        }

        val weight = if (READ_WEIGHT in granted) {
            val records = readAll(client, WeightRecord::class, date.atStartOfDay(), date.plusDays(1).atStartOfDay())
            latestWeightKg(records.map { Weighing(localOf(it.time, it.zoneOffset), it.weight.inKilograms) }, date)
        } else {
            null
        }

        return Summary(sleep, exercises, weight)
    }

    /** As noites de [start] a [end] (AAAA-MM-DD → noite); um dia sem sono medido fica de fora. */
    suspend fun readNights(client: HealthConnectClient, start: LocalDate, end: LocalDate, zone: ZoneId): JSObject {
        val sessions = readSleep(client, start, end, zone)
        val nights = JSObject()
        generateSequence(start) { it.plusDays(1) }.takeWhile { !it.isAfter(end) }.forEach { date ->
            night(sessions, date)?.let { nights.put(date.toString(), it.toJs()) }
        }
        return nights
    }

    // Do meio-dia da véspera até o fim do último dia: as noites inteiras, filtradas depois pela janela.
    private suspend fun readSleep(client: HealthConnectClient, start: LocalDate, end: LocalDate, zone: ZoneId): List<SleepSession> =
        readAll(client, SleepSessionRecord::class, start.minusDays(1).atTime(12, 0), end.plusDays(1).atStartOfDay()).map { record ->
            SleepSession(
                start = record.startTime,
                end = record.endTime,
                endLocal = LocalDateTime.ofInstant(record.endTime, record.endZoneOffset ?: zone),
                stages = record.stages.map { Stage(it.startTime, it.endTime, it.stage) },
            )
        }

    /** As sessões de exercício de [date] (e as que só passam por ele), com o começo no fuso de cada uma. */
    suspend fun readExercises(client: HealthConnectClient, date: LocalDate, zone: ZoneId): List<ExerciseSession> =
        readAll(client, ExerciseSessionRecord::class, date.atStartOfDay(), date.plusDays(1).atStartOfDay()).map {
            val startLocal = LocalDateTime.ofInstant(it.startTime, it.startZoneOffset ?: zone)
            ExerciseSession(it.startTime, it.endTime, startLocal, it.exerciseType)
        }

    // Com LocalDateTime, o Health Connect usa o fuso de cada registro.
    private suspend fun <T : Record> readAll(
        client: HealthConnectClient,
        type: KClass<T>,
        start: LocalDateTime,
        end: LocalDateTime,
    ): List<T> {
        val records = mutableListOf<T>()
        var token: String? = null
        var pages = 0
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = type,
                    timeRangeFilter = TimeRangeFilter.between(start, end),
                    pageSize = 200,
                    pageToken = token,
                ),
            )
            records += response.records
            token = response.pageToken
            pages++
        } while (!token.isNullOrEmpty() && pages < MAX_PAGES)
        return records
    }
}
