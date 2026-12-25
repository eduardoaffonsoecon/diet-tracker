package com.diettracker.app.health

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.aggregate.AggregationResult
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period

/**
 * Leitura de passos no Health Connect.
 *
 * O Samsung Health (e outros apps, como o do relógio) grava os passos no Health Connect; aqui só se lê
 * o total agregado, que o próprio Health Connect calcula sem contar duas vezes os passos registrados
 * ao mesmo tempo pelo celular e pelo relógio.
 */
object HealthSteps {
    /** Pacote do Health Connect até o Android 13 (do 14 em diante ele faz parte do sistema). */
    const val PROVIDER_PACKAGE = "com.google.android.apps.healthdata"

    val READ_STEPS: String = HealthPermission.getReadPermission(StepsRecord::class)
    const val READ_IN_BACKGROUND: String = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    /** Dias por consulta agregada (o Health Connect limita o tamanho de cada resposta). */
    private const val DAYS_PER_REQUEST = 60L

    enum class Status(val js: String) {
        UNAVAILABLE("unavailable"),
        NOT_INSTALLED("not_installed"),
        NEEDS_UPDATE("needs_update"),
        NEEDS_PERMISSION("needs_permission"),
        GRANTED("granted"),
    }

    /**
     * Por que o Health Connect não pode ser usado (sem aparelho compatível, não instalado ou desatualizado),
     * ou null se ele estiver disponível. Não olha as permissões.
     */
    fun unavailableReason(context: Context): Status? =
        when (HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE)) {
            HealthConnectClient.SDK_AVAILABLE -> null
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
                if (isProviderInstalled(context)) Status.NEEDS_UPDATE else Status.NOT_INSTALLED
            else -> Status.UNAVAILABLE
        }

    /** Cliente do Health Connect, ou null se ele não estiver disponível no aparelho. */
    fun clientOrNull(context: Context): HealthConnectClient? =
        if (unavailableReason(context) == null) HealthConnectClient.getOrCreate(context, PROVIDER_PACKAGE) else null

    suspend fun status(context: Context): Status {
        val client = clientOrNull(context) ?: return unavailableReason(context) ?: Status.UNAVAILABLE
        val granted = client.permissionController.getGrantedPermissions()
        return if (READ_STEPS in granted) Status.GRANTED else Status.NEEDS_PERMISSION
    }

    /** O aparelho permite ler dados de saúde com o app em segundo plano (Android 15+ ou Health Connect recente)? */
    fun isBackgroundReadSupported(client: HealthConnectClient): Boolean =
        client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    /** Permissões pedidas ao Health Connect: passos e, quando existe, a leitura em segundo plano. */
    fun permissionsToRequest(client: HealthConnectClient): Set<String> =
        if (isBackgroundReadSupported(client)) setOf(READ_STEPS, READ_IN_BACKGROUND) else setOf(READ_STEPS)

    /** O app consegue ler os passos com ele fechado (na hora de um lembrete)? */
    suspend fun canReadInBackground(context: Context): Boolean {
        val client = clientOrNull(context) ?: return false
        if (!isBackgroundReadSupported(client)) return false
        val granted = client.permissionController.getGrantedPermissions()
        return READ_STEPS in granted && READ_IN_BACKGROUND in granted
    }

    /**
     * Total de passos por dia local, de [start] a [endInclusive]. Dias sem nenhum registro ficam de fora.
     * As chaves são datas no formato AAAA-MM-DD.
     */
    suspend fun readDailySteps(client: HealthConnectClient, start: LocalDate, endInclusive: LocalDate): Map<String, Long> {
        val days = sortedMapOf<String, Long>()
        aggregateByDay(client, setOf(StepsRecord.COUNT_TOTAL), start, endInclusive) { date, result ->
            result[StepsRecord.COUNT_TOTAL]?.let { days[date] = it }
        }
        return days
    }

    /**
     * Agregados de cada dia local, de [start] a [endInclusive], entregues a [onDay] com a data (AAAA-MM-DD).
     * Usado pelos passos e pelos batimentos (HealthHeart).
     */
    internal suspend fun aggregateByDay(
        client: HealthConnectClient,
        metrics: Set<AggregateMetric<*>>,
        start: LocalDate,
        endInclusive: LocalDate,
        onDay: (date: String, result: AggregationResult) -> Unit,
    ) {
        var chunkStart = start
        while (!chunkStart.isAfter(endInclusive)) {
            val chunkEnd = minOf(endInclusive, chunkStart.plusDays(DAYS_PER_REQUEST - 1))
            // Com LocalDateTime, o Health Connect usa o fuso de cada registro: o "dia" é o dia local da pessoa.
            val groups = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = metrics,
                    timeRangeFilter = TimeRangeFilter.between(chunkStart.atStartOfDay(), chunkEnd.plusDays(1).atStartOfDay()),
                    timeRangeSlicer = Period.ofDays(1),
                ),
            )
            for (group in groups) onDay(group.startTime.toLocalDate().toString(), group.result)
            chunkStart = chunkEnd.plusDays(1)
        }
    }

    /**
     * Passos de hoje até agora, ou null se não for possível ler (sem Health Connect, sem permissão,
     * sem permissão de leitura em segundo plano com o app fechado, erro ou limite de consultas).
     */
    suspend fun readTodayOrNull(context: Context): Long? {
        val client = clientOrNull(context) ?: return null
        return try {
            if (READ_STEPS !in client.permissionController.getGrantedPermissions()) return null
            val now = LocalDateTime.now()
            val response = client.aggregate(
                AggregateRequest(
                    metrics = setOf(StepsRecord.COUNT_TOTAL),
                    timeRangeFilter = TimeRangeFilter.between(now.toLocalDate().atStartOfDay(), now),
                ),
            )
            response[StepsRecord.COUNT_TOTAL] ?: 0L
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            null
        }
    }

    private fun isProviderInstalled(context: Context): Boolean =
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(PROVIDER_PACKAGE, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(PROVIDER_PACKAGE, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
}
