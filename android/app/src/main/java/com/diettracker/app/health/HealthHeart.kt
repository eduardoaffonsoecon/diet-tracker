package com.diettracker.app.health

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Locale
import kotlin.math.roundToLong

/**
 * Batimentos por dia local, lidos do Health Connect (o Samsung Health envia para ele a frequência
 * cardíaca que o relógio mediu). Quem calcula a média, a mínima e a máxima é o próprio Health Connect;
 * aqui só se lê, para mostrar à própria pessoa. A hora do pico, as 24 horas e o pico de cada exercício ele não
 * dá: saem das medidas do dia. A frequência de repouso não é lida: não há garantia de que o Samsung Health a envie.
 */
object HealthHeart {
    val READ_HEART_RATE: String = HealthPermission.getReadPermission(HeartRateRecord::class)

    /** Faixa aceita, em batimentos por minuto (a mesma de src/lib/heart.js). */
    val BPM_RANGE = 30L..230L

    /** Batimentos de um dia, em bpm. */
    data class Day(val avg: Long, val min: Long, val max: Long) {
        fun toJs(): JSObject = JSObject().put("avg", avg).put("min", min).put("max", max)
    }

    /**
     * O dia a partir dos agregados, ou null se ele não tiver medida (o Health Connect devolve null, que
     * nunca vira zero) ou se os números não fizerem sentido.
     */
    fun dayOrNull(avg: Long?, min: Long?, max: Long?): Day? {
        if (avg == null || min == null || max == null) return null
        if (min !in BPM_RANGE || max !in BPM_RANGE || avg !in min..max) return null
        return Day(avg, min, max)
    }

    /**
     * As medidas de um dia, minuto a minuto. Durante um treino o relógio mede muito mais vezes: juntar
     * primeiro por minuto faz cada minuto pesar igual na média da hora. A memória não cresce com as medidas.
     */
    class Minutes {
        private val sum = LongArray(DAY_MINUTES)
        private val count = IntArray(DAY_MINUTES)
        private val low = LongArray(DAY_MINUTES)
        private val high = LongArray(DAY_MINUTES)

        /** Uma medida feita em [time] (hora local); fora da faixa aceita, é ignorada. */
        fun add(bpm: Long, time: LocalTime) {
            if (bpm !in BPM_RANGE) return
            val minute = minuteOf(time)
            low[minute] = if (count[minute] == 0) bpm else minOf(low[minute], bpm)
            high[minute] = maxOf(high[minute], bpm)
            sum[minute] += bpm
            count[minute]++
        }

        private fun measured(from: Int, until: Int) = (from until until.coerceAtMost(DAY_MINUTES)).filter { count[it] > 0 }

        /** Média, mínima e máxima do minuto [from] até antes de [until], ou null sem nenhuma medida. */
        fun day(from: Int = 0, until: Int = DAY_MINUTES): Day? {
            val minutes = measured(from, until)
            if (minutes.isEmpty()) return null
            val (min, max) = minutes.minOf { low[it] } to minutes.maxOf { high[it] }
            val avg = minutes.map { sum[it].toDouble() / count[it] }.average().roundToLong()
            return Day(avg.coerceIn(min, max), min, max)
        }

        /** A hora (HH:MM) da primeira vez em que o valor mais alto do trecho apareceu, ou null sem medida. */
        fun peakTime(from: Int = 0, until: Int = DAY_MINUTES): String? =
            measured(from, until).maxByOrNull { high[it] }?.let(::clock)

        /** As 24 horas do dia, "média/mínima/máxima" separadas por vírgula (vazia sem medida), ou null sem nenhuma. */
        fun hours(): String? {
            val hours = (0 until 24).map { day(it * 60, it * 60 + 60) }
            if (hours.all { it == null }) return null
            return hours.joinToString(",") { hour -> hour?.let { "${it.avg}/${it.min}/${it.max}" } ?: "" }
        }
    }

    /** Um exercício do dia: o tipo do app (HealthDay.exerciseKey), a hora local em que começou e quanto durou. */
    data class Workout(val type: String, val start: LocalTime, val minutes: Int)

    /** Os exercícios que começam em [date], em ordem; os do mesmo tipo que se sobrepõem viram um só. */
    fun workoutsOf(sessions: List<HealthDay.ExerciseSession>, date: LocalDate): List<Workout> {
        val merged = mutableListOf<HealthDay.ExerciseSession>()
        for (session in sessions.filter { it.end.isAfter(it.start) && it.startLocal.toLocalDate() == date }.sortedBy { it.start }) {
            val same = merged.indexOfLast { HealthDay.exerciseKey(it.type) == HealthDay.exerciseKey(session.type) }
            if (same >= 0 && !session.start.isAfter(merged[same].end)) {
                merged[same] = merged[same].copy(end = maxOf(merged[same].end, session.end))
            } else {
                merged += session
            }
        }
        return merged.map {
            val minutes = ((Duration.between(it.start, it.end).seconds + 30) / 60).toInt()
            Workout(HealthDay.exerciseKey(it.type), it.startLocal.toLocalTime(), minutes)
        }.filter { it.minutes > 0 }
    }

    /** { maxAt, hours, workouts } de um dia, só com o que há; os batimentos de cada exercício saem do horário dele. */
    private fun detailsToJs(minutes: Minutes, workouts: List<Workout>): JSObject {
        val list = JSArray()
        for (workout in workouts) {
            val from = minuteOf(workout.start)
            val until = from + workout.minutes.coerceAtLeast(1)
            val entry = JSObject().put("type", workout.type).put("at", clock(from)).put("minutes", workout.minutes)
            minutes.day(from, until)?.let {
                entry.put("avg", it.avg).put("max", it.max).put("maxAt", minutes.peakTime(from, until))
            }
            list.put(entry)
        }
        val result = JSObject()
        minutes.peakTime()?.let { result.put("maxAt", it) }
        minutes.hours()?.let { result.put("hours", it) }
        if (workouts.isNotEmpty()) result.put("workouts", list)
        return result
    }

    private const val DAY_MINUTES = 24 * 60

    private fun minuteOf(time: LocalTime): Int = time.hour * 60 + time.minute

    private fun clock(minute: Int): String = "%02d:%02d".format(Locale.ROOT, minute / 60, minute % 60)

    /** Medidas por página e páginas por dia: folga para um dia inteiro de medida contínua e um treino longo. */
    private const val PAGE_SIZE = 1000
    private const val MAX_PAGES = 12

    /**
     * O detalhe de cada um dos [dates] (AAAA-MM-DD → { maxAt, hours, workouts }): a hora do pico, as 24 horas e
     * os exercícios, com a média e o pico dos batimentos no horário de cada um. Os exercícios só vêm com
     * [exercises] (a permissão deles). Um dia sem medida fica de fora.
     */
    suspend fun readDetails(client: HealthConnectClient, dates: List<LocalDate>, exercises: Boolean): JSObject {
        val days = JSObject()
        for (date in dates) {
            val minutes = readMinutes(client, date)
            if (minutes.day() == null) continue
            val workouts = if (exercises) workoutsOf(HealthDay.readExercises(client, date, ZoneId.systemDefault()), date) else emptyList()
            days.put(date.toString(), detailsToJs(minutes, workouts))
        }
        return days
    }

    private suspend fun readMinutes(client: HealthConnectClient, date: LocalDate): Minutes {
        val minutes = Minutes()
        var token: String? = null
        var pages = 0
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = HeartRateRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(date.atStartOfDay(), date.plusDays(1).atStartOfDay()),
                    pageSize = PAGE_SIZE,
                    pageToken = token,
                ),
            )
            for (record in response.records) {
                for (sample in record.samples) {
                    val local = sample.time.atOffset(offsetOf(sample.time, record.startZoneOffset))
                    if (local.toLocalDate() == date) minutes.add(sample.beatsPerMinute, local.toLocalTime())
                }
            }
            token = response.pageToken
            pages++
        } while (!token.isNullOrEmpty() && pages < MAX_PAGES)
        return minutes
    }

    /** O fuso do próprio registro; sem ele, o do celular. */
    private fun offsetOf(time: Instant, offset: ZoneOffset?): ZoneOffset = offset ?: ZoneId.systemDefault().rules.getOffset(time)

    /**
     * Média, mínima e máxima por dia local, de [start] a [endInclusive]. Dias sem medida ficam de fora.
     * As chaves são datas no formato AAAA-MM-DD.
     */
    suspend fun readDaily(client: HealthConnectClient, start: LocalDate, endInclusive: LocalDate): Map<String, Day> {
        val metrics = setOf(HeartRateRecord.BPM_AVG, HeartRateRecord.BPM_MIN, HeartRateRecord.BPM_MAX)
        val days = sortedMapOf<String, Day>()
        HealthSteps.aggregateByDay(client, metrics, start, endInclusive) { date, result ->
            dayOrNull(
                avg = result[HeartRateRecord.BPM_AVG],
                min = result[HeartRateRecord.BPM_MIN],
                max = result[HeartRateRecord.BPM_MAX],
            )?.let { days[date] = it }
        }
        return days
    }
}
