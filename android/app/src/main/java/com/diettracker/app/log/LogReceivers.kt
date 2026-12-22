package com.diettracker.app.log

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.ZonedDateTime

/**
 * Disparo do lembrete de registro: agenda o do dia seguinte e confere se hoje já tem registro, pela
 * lista que o app mandou (setLoggedDays) e pela nuvem (Firebase, com limite de ~5 s). Se qualquer
 * uma disser que sim, não avisa; sem rede, vale só a lista do aparelho.
 */
class LogReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != LogReminders.ACTION_REMIND) return
        val plan = LogReminderStore.loadPlan(context)
        if (!plan.enabled) return

        // Um minuto à frente, para nunca reagendar o horário que acabou de disparar.
        val now = ZonedDateTime.now()
        val today = now.toLocalDate()
        LogReminderStore.markFired(context, today)
        LogReminders.schedule(context, plan, now.plusMinutes(1))

        val app = context.applicationContext
        val pending = goAsync()
        scope.launch {
            try {
                val logged = LogReminderStore.loggedDays(app)
                // Se a lista do aparelho já diz que sim, nem consulta a nuvem.
                val cloud = if (today.toString() in logged) {
                    null
                } else {
                    LogReminderStore.syncTarget(app)?.let { target ->
                        withTimeoutOrNull(CLOUD_TIMEOUT_MS) { fetchCloud(target, today) }
                    }
                }
                if (LogSchedule.shouldNotify(today, logged, cloud)) LogNotifier.show(app, plan, today)
            } finally {
                pending.finish()
            }
        }
    }

    private suspend fun fetchCloud(target: SyncTarget, today: LocalDate): Boolean? = withContext(Dispatchers.IO) {
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(target.entriesUrl(today)).openConnection() as HttpURLConnection).apply {
                connectTimeout = HTTP_TIMEOUT_MS
                readTimeout = HTTP_TIMEOUT_MS
                setRequestProperty("Accept", "application/json")
            }
            if (connection.responseCode !in 200..299) return@withContext null
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            LogSchedule.cloudLogged(body, today)
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    private companion object {
        // Um receiver tem ~10 s antes de o sistema considerar o app travado.
        const val CLOUD_TIMEOUT_MS = 6_000L
        const val HTTP_TIMEOUT_MS = 5_000
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    }
}

/**
 * Reagenda o lembrete de registro quando o sistema apaga ou desloca os alarmes: ao ligar o aparelho,
 * ao atualizar o app, ao mudar o fuso ou a hora e quando a permissão de alarmes exatos muda.
 */
class LogRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED,
            -> LogReminders.apply(context, LogReminderStore.loadPlan(context), catchUp = true)
        }
    }
}
