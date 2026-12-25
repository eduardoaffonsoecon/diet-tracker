package com.diettracker.app.health

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import com.getcapacitor.JSObject
import java.time.LocalDate

/**
 * Batimentos por dia local, lidos do Health Connect (o Samsung Health envia para ele a frequência
 * cardíaca que o relógio mediu). Quem calcula a média, a mínima e a máxima é o próprio Health Connect;
 * aqui só se lê, para mostrar à própria pessoa. A frequência de repouso não é lida: não há garantia de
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
