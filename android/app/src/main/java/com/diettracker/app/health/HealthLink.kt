package com.diettracker.app.health

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.net.toUri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSObject
import kotlinx.coroutines.CancellationException
import java.time.Duration
import java.time.Instant
import kotlin.reflect.KClass

/**
 * Até onde os dados do relógio chegaram. O caminho é relógio → Samsung Health → Health Connect → Áureo, e
 * daqui só se enxerga o Health Connect: por isso, para cada tipo, o que se responde é se o app pode ler e
 * de quando é o último dado que o Samsung Health deixou lá. Nenhum valor sai daqui, só a hora.
 */
object HealthLink {
    const val SAMSUNG_HEALTH = "com.sec.android.app.shealth"

    /** Até quando procurar o último dado. */
    private val LOOKBACK: Duration = Duration.ofDays(30)

    private val RECORDS: Map<String, KClass<out Record>> = mapOf(
        "steps" to StepsRecord::class,
        "sleep" to SleepSessionRecord::class,
        "exercise" to ExerciseSessionRecord::class,
        "weight" to WeightRecord::class,
        "heart" to HeartRateRecord::class,
    )

    /** O último dado de um tipo; [samsung] diz se foi o Samsung Health que o gravou. */
    data class Arrival(val at: Instant, val samsung: Boolean)

    /**
     * De quando é um dado que termina em [end] e foi gravado em [saved]. O Samsung Health pode gravar os
     * passos em um registro do dia inteiro, que termina às 23:59: nesse caso vale a hora da gravação.
     */
    fun momentOf(end: Instant, saved: Instant): Instant = if (saved > Instant.EPOCH) minOf(end, saved) else end

    /** { tipo: { granted, at (milissegundos), samsung, failed } } para todos os tipos do app. */
    suspend fun read(client: HealthConnectClient, granted: Set<String>, now: Instant): JSObject {
        val result = JSObject()
        for ((type, permission) in HealthDay.TYPES) {
            val entry = JSObject().put("granted", permission in granted)
            val record = RECORDS[type]
            if (permission in granted && record != null) {
                try {
                    latest(client, record, now)?.let { entry.put("at", it.at.toEpochMilli()).put("samsung", it.samsung) }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    entry.put("failed", true) // ex.: limite de consultas do Health Connect
                }
            }
            result.put(type, entry)
        }
        return result
    }

    /** O último dado do Samsung Health ou, se ele não gravou nada, o de qualquer outro app. */
    private suspend fun latest(client: HealthConnectClient, type: KClass<out Record>, now: Instant): Arrival? =
        latest(client, type, now, setOf(DataOrigin(SAMSUNG_HEALTH)))?.let { Arrival(it, samsung = true) }
            ?: latest(client, type, now, emptySet())?.let { Arrival(it, samsung = false) }

    private suspend fun <T : Record> latest(
        client: HealthConnectClient,
        type: KClass<T>,
        now: Instant,
        origins: Set<DataOrigin>,
    ): Instant? {
        val response = client.readRecords(
            ReadRecordsRequest(
                recordType = type,
                timeRangeFilter = TimeRangeFilter.after(now.minus(LOOKBACK)),
                dataOriginFilter = origins,
                ascendingOrder = false,
                pageSize = 1,
            ),
        )
        val record = response.records.firstOrNull() ?: return null
        return momentOf(endOf(record), record.metadata.lastModifiedTime)
    }

    private fun endOf(record: Record): Instant = when (record) {
        is StepsRecord -> record.endTime
        is SleepSessionRecord -> record.endTime
        is ExerciseSessionRecord -> record.endTime
        is HeartRateRecord -> record.endTime
        is WeightRecord -> record.time
        else -> record.metadata.lastModifiedTime
    }

    fun isSamsungHealthInstalled(context: Context): Boolean =
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(SAMSUNG_HEALTH, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(SAMSUNG_HEALTH, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }

    /**
     * Abrir o Samsung Health (a tela inicial dele é o que faz o relógio mandar o que guardou) ou, sem ele no
     * celular, a página dele na loja.
     */
    fun openIntents(context: Context): List<Intent> = listOfNotNull(
        context.packageManager.getLaunchIntentForPackage(SAMSUNG_HEALTH),
        Intent(Intent.ACTION_VIEW, "market://details?id=$SAMSUNG_HEALTH".toUri()),
        Intent(Intent.ACTION_VIEW, "https://play.google.com/store/apps/details?id=$SAMSUNG_HEALTH".toUri()),
    )
}
