package com.diettracker.app.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.edit
import androidx.core.graphics.createBitmap
import com.diettracker.app.R
import com.diettracker.app.health.HealthSteps
import com.diettracker.app.log.LogReminderStore
import com.diettracker.app.log.LogReminders
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalDate
import java.time.ZonedDateTime

/**
 * Widget "Hoje" da tela inicial: os passos de hoje em um anel, se o dia já tem registro, a sequência na
 * dieta (no tamanho largo) e o toque que abre o Registrar. As regras e os textos estão em
 * TodayWidgetState.kt. O widget "Semana" (WeekWidget.kt) usa os mesmos dados e é redesenhado junto.
 *
 * Só mostra passos, registro e sequência: peso, fotos, anotações e o registro privado nunca chegam
 * aqui. Não consulta a internet: usa o que o app mandou por último e o Health Connect.
 */
class TodayWidgetProvider : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == TodayWidget.ACTION_NEW_DAY) refresh(context) else super.onReceive(context, intent)
    }

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        refresh(context)

    /** O último widget Hoje saiu da tela inicial. */
    override fun onDisabled(context: Context) = TodayWidget.onLastRemoved(context)

    private fun refresh(context: Context) {
        val pending = goAsync()
        TodayWidget.update(context.applicationContext) { pending?.finish() }
    }
}

/** O que o widget guarda no aparelho: os dados do app e a última leitura de passos. */
object TodayWidgetStore {
    private const val PREFS = "today_widget"
    private const val KEY_DATE = "date"
    private const val KEY_STREAK = "streak"
    private const val KEY_GOAL = "step_goal"
    private const val KEY_STEPS_DATE = "steps_date"
    private const val KEY_STEPS = "steps"
    private const val KEY_DIET_DAYS = "diet_days"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun data(context: Context): WidgetData? = prefs(context).run {
        val dietDays = WeekWidgetLogic.decodeDietDays(getString(KEY_DIET_DAYS, null))
        WidgetData.of(getString(KEY_DATE, null), getInt(KEY_STREAK, 0), getInt(KEY_GOAL, 0), dietDays)
    }

    fun saveData(context: Context, data: WidgetData) = prefs(context).edit {
        putString(KEY_DATE, data.date.toString())
        putInt(KEY_STREAK, data.streak)
        putInt(KEY_GOAL, data.stepGoal)
        putString(KEY_DIET_DAYS, WeekWidgetLogic.encodeDietDays(data.dietDays))
    }

    fun steps(context: Context): DaySteps? = prefs(context).run {
        getString(KEY_STEPS_DATE, null)?.let(TodayWidgetLogic::parseDay)?.let { DaySteps(it, getLong(KEY_STEPS, 0)) }
    }

    fun saveSteps(context: Context, steps: DaySteps) = prefs(context).edit {
        putString(KEY_STEPS_DATE, steps.date.toString())
        putLong(KEY_STEPS, steps.count)
    }
}

object TodayWidget {
    const val ACTION_NEW_DAY = "com.diettracker.app.action.WIDGET_NEW_DAY"

    private const val NEW_DAY_REQUEST_CODE = 4400
    private const val OPEN_REQUEST_CODE = 4401
    private const val HEALTH_TIMEOUT_MS = 6_000L
    private const val RING_DP = 96

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    // Uma atualização por vez, cada uma lendo o estado já dentro da vez: a última sempre vale.
    private val turn = Mutex()

    private fun ids(context: Context): IntArray =
        AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, TodayWidgetProvider::class.java))
            ?: IntArray(0)

    /**
     * Redesenha os widgets que estiverem na tela inicial, o Hoje e o Semana (WeekWidget.kt), com uma só
     * leitura dos dados; sem nenhum, não faz nada. Nunca lança.
     */
    fun update(context: Context, done: () -> Unit = {}) {
        scope.launch {
            try {
                turn.withLock {
                    val ids = ids(context)
                    val weekIds = WeekWidget.ids(context)
                    if (ids.isNotEmpty() || weekIds.isNotEmpty()) {
                        val now = ZonedDateTime.now()
                        val today = now.toLocalDate()
                        val state = readState(context, today)
                        if (ids.isNotEmpty()) render(context, ids, state)
                        if (weekIds.isNotEmpty()) {
                            val week = WeekWidgetLogic.state(today, state, TodayWidgetStore.data(context))
                            WeekWidget.render(context, weekIds, week)
                        }
                        scheduleNewDay(context, now)
                    }
                }
            } catch (_: RuntimeException) {
                // A tela inicial saiu do ar ou recusou o desenho: a próxima atualização tenta de novo.
            } finally {
                done()
            }
        }
    }

    private suspend fun readState(context: Context, today: LocalDate): TodayState {
        // Sem resposta a tempo, segue com a última leitura guardada (se for de hoje).
        val connected = withTimeoutOrNull(HEALTH_TIMEOUT_MS) { isConnected(context) } ?: true
        val fresh = if (connected) withTimeoutOrNull(HEALTH_TIMEOUT_MS) { HealthSteps.readTodayOrNull(context) } else null
        // Se o dia virou durante a leitura, ela já não é de [today].
        val valid = fresh?.takeIf { LocalDate.now() == today }
        if (valid != null) TodayWidgetStore.saveSteps(context, DaySteps(today, valid))
        return TodayWidgetLogic.state(
            today = today,
            connected = connected,
            fresh = valid,
            cached = TodayWidgetStore.steps(context),
            data = TodayWidgetStore.data(context),
            loggedDays = LogReminderStore.loggedDays(context),
        )
    }

    private suspend fun isConnected(context: Context): Boolean = try {
        HealthSteps.status(context) == HealthSteps.Status.GRANTED
    } catch (e: Exception) {
        if (e is kotlinx.coroutines.CancellationException) throw e
        true // não deu para perguntar agora: não é motivo para dizer que está desconectado
    }

    private fun render(context: Context, ids: IntArray, state: TodayState) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ring = ring(context, state.steps)
        val small = views(context, state, ring, wide = false)
        val wide = views(context, state, ring, wide = true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // O sistema escolhe o maior desenho que cabe e troca sozinho ao redimensionar.
            val wideSize = SizeF(TodayWidgetLogic.WIDE_MIN_WIDTH_DP.toFloat(), TodayWidgetLogic.WIDE_MIN_HEIGHT_DP.toFloat())
            manager.updateAppWidget(ids, RemoteViews(mapOf(SizeF(110f, 110f) to small, wideSize to wide)))
            return
        }
        for (id in ids) {
            val options = manager.getAppWidgetOptions(id)
            val fits = TodayWidgetLogic.isWide(
                options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
            )
            manager.updateAppWidget(id, if (fits) wide else small)
        }
    }

    private fun views(context: Context, state: TodayState, ring: Bitmap, wide: Boolean): RemoteViews {
        val counted = state.steps is StepsState.Count
        return RemoteViews(context.packageName, if (wide) R.layout.widget_today_wide else R.layout.widget_today).apply {
            setImageViewBitmap(R.id.widget_ring, ring)
            setTextViewText(R.id.widget_steps, TodayWidgetText.steps(state.steps))
            setViewVisibility(R.id.widget_count, if (counted) View.VISIBLE else View.GONE)
            setViewVisibility(R.id.widget_mark, if (counted) View.GONE else View.VISIBLE)
            setContentDescription(android.R.id.background, TodayWidgetText.description(state, wide))
            openRegister(context)?.let { setOnClickPendingIntent(android.R.id.background, it) }
            val pending = context.getColor(R.color.gold_light)
            val done = context.getColor(R.color.text_primary)
            setTextColor(R.id.widget_status, if (state.logged) done else pending)
            if (wide) {
                val streak = TodayWidgetText.streak(state.streak)
                setTextViewText(R.id.widget_status, TodayWidgetText.statusWide(state.logged))
                setTextViewText(R.id.widget_detail, TodayWidgetText.detail(state.steps))
                setTextViewText(R.id.widget_streak, streak?.let { "$it na dieta" })
                setViewVisibility(R.id.widget_streak, if (streak == null) View.GONE else View.VISIBLE)
                setTextViewText(R.id.widget_button, TodayWidgetText.button(state.logged))
            } else {
                setTextViewText(R.id.widget_status, TodayWidgetText.status(state.logged))
            }
        }
    }

    /** O anel dos passos: a trilha inteira e, por cima, a parte da meta já andada. */
    private fun ring(context: Context, steps: StepsState): Bitmap {
        val size = (RING_DP * context.resources.displayMetrics.density).toInt().coerceIn(96, 384)
        val stroke = size * 0.1f
        val box = RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2)
        val bitmap = createBitmap(size, size)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            strokeCap = Paint.Cap.ROUND
            color = context.getColor(R.color.widget_track)
        }
        canvas.drawArc(box, 0f, 360f, false, paint)
        val sweep = TodayWidgetLogic.ringSweep(if (steps is StepsState.Count) steps.fraction else 0f)
        if (sweep > 0f) {
            paint.alpha = 255 // a trilha é translúcida, e o degradê herdaria a transparência dela
            paint.shader = LinearGradient(
                0f, 0f, size.toFloat(), size.toFloat(),
                context.getColor(R.color.gold_light), context.getColor(R.color.gold), Shader.TileMode.CLAMP,
            )
            canvas.drawArc(box, -90f, sweep, false, paint)
        }
        return bitmap
    }

    /**
     * O mesmo caminho do lembrete de registro: abre o app no Registrar (DietNativePlugin). O dia é o do toque, e
     * não o do desenho: logo depois da meia-noite o widget ainda pode mostrar a véspera.
     */
    internal fun openRegister(context: Context): PendingIntent? {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        launch.putExtra(LogReminders.EXTRA_OPEN_REGISTER, LogReminders.OPEN_TODAY)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getActivity(context, OPEN_REQUEST_CODE, launch, flags)
    }

    // ---- Virada do dia ----

    // Sem acordar o celular: o alarme espera a tela ligar, que é quando alguém pode ver o widget.
    private fun scheduleNewDay(context: Context, now: ZonedDateTime) {
        val alarm = context.getSystemService(AlarmManager::class.java) ?: return
        val intent = newDayIntent(context, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
        alarm.set(AlarmManager.RTC, TodayWidgetLogic.nextDayStart(now).toInstant().toEpochMilli(), intent)
    }

    /** O último widget de um tipo saiu da tela inicial: sem nenhum dos dois, a virada do dia não precisa mais avisar. */
    fun onLastRemoved(context: Context) {
        if (ids(context).isEmpty() && WeekWidget.ids(context).isEmpty()) cancelNewDay(context)
    }

    private fun cancelNewDay(context: Context) {
        val intent = newDayIntent(context, PendingIntent.FLAG_NO_CREATE) ?: return
        context.getSystemService(AlarmManager::class.java)?.cancel(intent)
        intent.cancel()
    }

    private fun newDayIntent(context: Context, flag: Int): PendingIntent? {
        val intent = Intent(context, TodayWidgetProvider::class.java).setAction(ACTION_NEW_DAY)
        return PendingIntent.getBroadcast(context, NEW_DAY_REQUEST_CODE, intent, PendingIntent.FLAG_IMMUTABLE or flag)
    }
}
