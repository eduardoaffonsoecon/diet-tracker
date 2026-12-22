package com.diettracker.app.log

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.diettracker.app.auth.CloudAuth
import com.diettracker.app.walk.WalkSchedule
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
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
        // O dia do lembrete, mesmo que ele chegue atrasado, já depois da meia-noite.
        val today = WalkSchedule.dueDay(intent.getStringExtra(LogReminders.EXTRA_DATE), now.toLocalDate())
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
                        // A consulta roda à parte: se a rede demorar, o lembrete não espera por ela
                        // (uma leitura bloqueante não é interrompida pelo limite de tempo).
                        val request = scope.async { fetchCloud(app, target, today) }
                        withTimeoutOrNull(CLOUD_TIMEOUT_MS) { request.await() }
                    }
                }
                if (LogSchedule.shouldNotify(today, logged, cloud)) LogNotifier.show(app, plan, today)
            } finally {
                pending.finish()
            }
        }
    }

    /**
     * O dia tem registro na nuvem? `null` quando não dá para saber (sem rede, banco fechado).
     * Com o login ligado, o banco só responde a quem manda o token da conta: [CloudAuth] põe o
     * `auth` no endereço (sem sessão, o endereço volta igual). Token recusado: pede outro, uma vez.
     */
    private suspend fun fetchCloud(context: Context, target: SyncTarget, today: LocalDate): Boolean? =
        withContext(Dispatchers.IO) {
            val url = target.entriesUrl(today)
            var response = get(CloudAuth.authorizedUrl(context, url))
            if (response?.status == HttpURLConnection.HTTP_UNAUTHORIZED && CloudAuth.hasSession(context)) {
                CloudAuth.invalidateToken()
                response = get(CloudAuth.authorizedUrl(context, url))
            }
            response?.body?.let { LogSchedule.cloudLogged(it, today) }
        }

    private class Response(val status: Int, val body: String?)

    /** GET ao banco; `null` quando a rede falha. O corpo só vem com resposta 2xx. */
    private fun get(url: String): Response? {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = HTTP_TIMEOUT_MS
                readTimeout = HTTP_TIMEOUT_MS
                setRequestProperty("Accept", "application/json")
            }
            val status = connection.responseCode
            val body = if (status in 200..299) connection.inputStream.bufferedReader().use { it.readText() } else null
            Response(status, body)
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
