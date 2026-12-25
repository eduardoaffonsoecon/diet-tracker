package com.diettracker.app.health

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Locale

/**
 * Batimentos por dia local, lidos do Health Connect (o Samsung Health envia para ele a frequência
 * cardíaca que o relógio mediu). Quem calcula a média, a mínima e a máxima é o próprio Health Connect;
 * aqui só se lê, para mostrar à própria pessoa. A hora do pico ele não dá: sai das medidas do dia. A frequência de repouso não é lida: não há garantia de
 * que o Samsung Health a envie.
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

    /** Uma medida do relógio: os batimentos e a hora local em que ela foi feita. */
    data class Sample(val bpm: Long, val time: LocalTime)

    /** A hora (HH:MM) da primeira medida com o valor mais alto do dia, ou null sem nenhuma medida válida. */
    fun peakTime(samples: List<Sample>): String? =
        samples.filter { it.bpm in BPM_RANGE }
            .minWithOrNull(compareByDescending<Sample> { it.bpm }.thenBy { it.time })
            ?.let { "%02d:%02d".format(Locale.ROOT, it.time.hour, it.time.minute) }

    /** Medidas por página e páginas por dia: folga para um dia inteiro de medida contínua e um treino longo. */
    private const val PAGE_SIZE = 1000
    private const val MAX_PAGES = 12

    /** A hora do pico em cada um dos [dates] (AAAA-MM-DD → HH:MM). Um dia sem medida fica de fora. */
    suspend fun readPeakTimes(client: HealthConnectClient, dates: List<LocalDate>): Map<String, String> {
        val peaks = sortedMapOf<String, String>()
        for (date in dates) peakTime(readSamples(client, date))?.let { peaks[date.toString()] = it }
        return peaks
    }

    /** O pico de cada registro do dia: basta ele para achar o do dia, e a memória não cresce com as medidas. */
    private suspend fun readSamples(client: HealthConnectClient, date: LocalDate): List<Sample> {
        val best = mutableListOf<Sample>()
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
                val inDay = record.samples.filter { localDate(it.time, record.startZoneOffset) == date }
                val peak = inDay.filter { it.beatsPerMinute in BPM_RANGE }.maxByOrNull { it.beatsPerMinute } ?: continue
                best += Sample(peak.beatsPerMinute, peak.time.atOffset(offsetOf(peak.time, record.startZoneOffset)).toLocalTime())
            }
            token = response.pageToken
            pages++
        } while (!token.isNullOrEmpty() && pages < MAX_PAGES)
        return best
    }

    /** O fuso do próprio registro; sem ele, o do celular. */
    private fun offsetOf(time: Instant, offset: ZoneOffset?): ZoneOffset = offset ?: ZoneId.systemDefault().rules.getOffset(time)

    private fun localDate(time: Instant, offset: ZoneOffset?): LocalDate = time.atOffset(offsetOf(time, offset)).toLocalDate()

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
