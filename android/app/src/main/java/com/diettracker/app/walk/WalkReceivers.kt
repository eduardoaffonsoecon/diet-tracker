package com.diettracker.app.walk

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.diettracker.app.health.HealthSteps
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.time.ZonedDateTime

/**
 * Disparo de um lembrete: agenda o da semana seguinte, lê os passos de hoje (quando o Health Connect
 * permite ler com o app fechado) e mostra a notificação, a não ser que a meta já tenha sido batida
 * e o plano peça para avisar só abaixo da meta.
 */
class WalkReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != WalkReminders.ACTION_REMIND) return
        val day = intent.getIntExtra(WalkReminders.EXTRA_DAY, -1)
        val plan = WalkPlanStore.load(context)
        // Alarme de um plano antigo (o atual não tem esse dia): não avisa nem reagenda.
        if (!plan.isActive || day !in plan.days) return

        // Um minuto à frente, para nunca reagendar o mesmo horário que acabou de disparar.
        val now = ZonedDateTime.now()
        val due = WalkSchedule.dueDay(intent.getStringExtra(WalkReminders.EXTRA_DATE), now.toLocalDate())
        WalkPlanStore.markFired(context, day, due)
        WalkReminders.schedule(context, plan, day, now.plusMinutes(1))
        // Chegou depois da meia-noite: o dia de caminhar já passou, e os passos lidos seriam os do dia novo.
        if (due != now.toLocalDate()) return

        val pending = goAsync()
        scope.launch {
            try {
                val steps = withTimeoutOrNull(READ_TIMEOUT_MS) { HealthSteps.readTodayOrNull(context.applicationContext) }
                if (WalkSchedule.shouldNotify(plan, steps)) WalkNotifier.show(context.applicationContext, plan, steps)
            } finally {
                pending.finish()
            }
        }
    }

    private companion object {
        // Um receiver tem ~10 s antes de o sistema considerar o app travado; a leitura não pode passar disso.
        const val READ_TIMEOUT_MS = 7_000L
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    }
}

/**
 * Reagenda os lembretes salvos quando o sistema apaga ou desloca os alarmes: ao ligar o aparelho,
 * ao atualizar o app, ao mudar o fuso ou a hora e quando a permissão de alarmes exatos muda.
 */
class WalkRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED,
            -> WalkReminders.apply(context, WalkPlanStore.load(context), catchUp = true)
        }
    }
}
