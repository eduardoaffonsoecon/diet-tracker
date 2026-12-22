package com.diettracker.app.walk

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.diettracker.app.R
import java.time.LocalDate
import java.time.ZonedDateTime

/**
 * Agenda os lembretes de caminhada no AlarmManager: um alarme por dia da semana escolhido. Cada alarme,
 * ao disparar, agenda o da semana seguinte (WalkReminderReceiver).
 */
object WalkReminders {
    const val ACTION_REMIND = "com.diettracker.app.action.WALK_REMINDER"
    const val EXTRA_DAY = "day"

    /** O dia (AAAA-MM-DD) para o qual o alarme foi marcado: um alarme aproximado pode chegar depois da meia-noite. */
    const val EXTRA_DATE = "date"

    private const val REQUEST_CODE_BASE = 4200

    /**
     * Substitui os alarmes pelos do plano. Devolve quantos foram agendados. Com [catchUp] (o plano é o
     * mesmo de antes: o app abriu, o aparelho ligou), um lembrete de hoje que o sistema ainda não
     * entregou não se perde: veja [WalkSchedule.catchUpTrigger].
     */
    fun apply(context: Context, plan: WalkPlan, catchUp: Boolean = false): Int {
        cancelAll(context)
        if (!plan.isActive) return 0
        val now = ZonedDateTime.now()
        plan.days.forEach { day ->
            val trigger = if (catchUp) {
                WalkSchedule.catchUpTrigger(now, day, plan.hour, plan.minute, WalkPlanStore.lastFired(context, day))
            } else {
                WalkSchedule.nextTrigger(now, day, plan.hour, plan.minute)
            }
            scheduleAt(context, day, trigger)
        }
        return plan.days.size
    }

    /** Agenda o próximo lembrete de [jsDay] depois de [after]. */
    fun schedule(context: Context, plan: WalkPlan, jsDay: Int, after: ZonedDateTime) {
        scheduleAt(context, jsDay, WalkSchedule.nextTrigger(after, jsDay, plan.hour, plan.minute))
    }

    private fun scheduleAt(context: Context, jsDay: Int, trigger: ZonedDateTime) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        val triggerAt = trigger.toInstant().toEpochMilli()
        val intent = pendingIntent(context, jsDay, create = true, date = trigger.toLocalDate()) ?: return
        if (canScheduleExact(alarmManager)) {
            try {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, intent)
                return
            } catch (_: SecurityException) {
                // A permissão foi retirada entre a verificação e o agendamento: segue sem horário exato.
            }
        }
        // Sem "Alarmes e lembretes": aproximado, mas também com o celular parado (modo de economia).
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, intent)
    }

    fun cancelAll(context: Context) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        for (day in 0..6) {
            pendingIntent(context, day, create = false)?.let {
                alarmManager.cancel(it)
                it.cancel()
            }
        }
    }

    fun canScheduleExact(alarmManager: AlarmManager): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms()

    private fun pendingIntent(context: Context, jsDay: Int, create: Boolean, date: LocalDate? = null): PendingIntent? {
        val intent = Intent(context, WalkReminderReceiver::class.java)
            .setAction(ACTION_REMIND)
            .putExtra(EXTRA_DAY, jsDay)
        date?.let { intent.putExtra(EXTRA_DATE, it.toString()) }
        val flags = PendingIntent.FLAG_IMMUTABLE or if (create) PendingIntent.FLAG_UPDATE_CURRENT else PendingIntent.FLAG_NO_CREATE
        return PendingIntent.getBroadcast(context, REQUEST_CODE_BASE + jsDay, intent, flags)
    }
}

/** Canal e notificação dos lembretes. */
object WalkNotifier {
    const val CHANNEL_ID = "walk_reminders"
    private const val NOTIFICATION_ID = 4201
    private const val GOLD = 0xFFD4A017.toInt()

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(CHANNEL_ID, "Lembretes de caminhada", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Avisos nos dias e no horário escolhidos para caminhar."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 300, 200, 300)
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

    /** O canal (o de caminhada ou o do lembrete de registro) foi bloqueado nos ajustes do Android? */
    fun isChannelBlocked(context: Context, channel: String): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return false
        return manager.getNotificationChannel(channel)?.importance == NotificationManager.IMPORTANCE_NONE
    }

    fun canPost(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    @SuppressLint("MissingPermission") // verificada em canPost
    fun show(context: Context, plan: WalkPlan, stepsToday: Long?) {
        ensureChannel(context)
        if (!canPost(context)) return
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val contentIntent = launch?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        val text = WalkSchedule.message(stepsToday, plan.stepGoal)
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_walk)
            .setColor(GOLD)
            .setContentTitle(WalkSchedule.TITLE)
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
