package com.diettracker.app.log

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.diettracker.app.R
import com.diettracker.app.walk.WalkNotifier
import com.diettracker.app.walk.WalkReminders
import java.time.LocalDate
import java.time.ZonedDateTime

/**
 * Agenda o lembrete de registro no AlarmManager (um alarme diário). Ao disparar, LogReminderReceiver
 * agenda o do dia seguinte. Mesmo jeito dos lembretes de caminhada (WalkReminders): horário exato
 * quando "Alarmes e lembretes" está permitido; senão, aproximado, também com o celular parado.
 */
object LogReminders {
    const val ACTION_REMIND = "com.diettracker.app.action.LOG_REMINDER"

    /** Extra do toque na notificação: o dia (AAAA-MM-DD) a abrir no Registrar, ou [OPEN_TODAY] (widget). */
    const val EXTRA_OPEN_REGISTER = "com.diettracker.app.extra.OPEN_REGISTER"
    const val OPEN_TODAY = "today"

    /** Extra do alarme: o dia para o qual ele foi marcado (um alarme aproximado pode chegar depois da meia-noite). */
    const val EXTRA_DATE = "date"

    private const val REQUEST_CODE = 4300

    /** Substitui o alarme pelo do plano. Com [catchUp], um lembrete de agora há pouco não se perde. */
    fun apply(context: Context, plan: LogPlan, catchUp: Boolean = false): Boolean {
        cancel(context)
        if (!plan.enabled) return false
        val now = ZonedDateTime.now()
        val trigger = if (catchUp) {
            LogSchedule.catchUpTrigger(now, plan.hour, plan.minute, LogReminderStore.lastFired(context))
        } else {
            LogSchedule.nextTrigger(now, plan.hour, plan.minute)
        }
        scheduleAt(context, trigger)
        return true
    }

    /** Agenda o próximo lembrete depois de [after]. */
    fun schedule(context: Context, plan: LogPlan, after: ZonedDateTime) {
        scheduleAt(context, LogSchedule.nextTrigger(after, plan.hour, plan.minute))
    }

    private fun scheduleAt(context: Context, trigger: ZonedDateTime) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        val triggerAt = trigger.toInstant().toEpochMilli()
        val intent = pendingIntent(context, create = true, date = trigger.toLocalDate()) ?: return
        if (WalkReminders.canScheduleExact(alarmManager)) {
            try {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, intent)
                return
            } catch (_: SecurityException) {
                // Permissão retirada entre a verificação e o agendamento: segue sem horário exato.
            }
        }
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, intent)
    }

    fun cancel(context: Context) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        pendingIntent(context, create = false)?.let {
            alarmManager.cancel(it)
            it.cancel()
        }
    }

    private fun pendingIntent(context: Context, create: Boolean, date: LocalDate? = null): PendingIntent? {
        val intent = Intent(context, LogReminderReceiver::class.java).setAction(ACTION_REMIND)
        date?.let { intent.putExtra(EXTRA_DATE, it.toString()) }
        val flags = PendingIntent.FLAG_IMMUTABLE or if (create) PendingIntent.FLAG_UPDATE_CURRENT else PendingIntent.FLAG_NO_CREATE
        return PendingIntent.getBroadcast(context, REQUEST_CODE, intent, flags)
    }
}

/** Canal e notificação do lembrete de registro (separados dos de caminhada). */
object LogNotifier {
    const val CHANNEL_ID = "log_reminders"
    private const val NOTIFICATION_ID = 4301
    private const val CONTENT_REQUEST_CODE = 4302
    private const val GOLD = 0xFFD4A017.toInt()

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(CHANNEL_ID, "Lembrete de registro", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Aviso diário para registrar o dia, só quando ele ainda não tem registro."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 250, 150, 250)
            setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableLights(true)
            lightColor = GOLD
        }
        manager.createNotificationChannel(channel)
    }

    @SuppressLint("MissingPermission") // verificada em WalkNotifier.canPost
    fun show(context: Context, plan: LogPlan, today: LocalDate) {
        ensureChannel(context)
        if (!WalkNotifier.canPost(context)) return
        // Tocar abre o app no Registrar desse dia (DietNativePlugin repassa ao JavaScript: "openRegister").
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(LogReminders.EXTRA_OPEN_REGISTER, today.toString())
        }
        val contentIntent = launch?.let {
            PendingIntent.getActivity(
                context,
                CONTENT_REQUEST_CODE,
                it,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        }
        val text = LogSchedule.message(today, plan.weighInDay, plan.photosFrom)
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_log)
            .setColor(GOLD)
            .setContentTitle(LogSchedule.TITLE)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
        } catch (_: SecurityException) {
            // Permissão retirada no meio do caminho: não há o que mostrar.
        }
    }
}
