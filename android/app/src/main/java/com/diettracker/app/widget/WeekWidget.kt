package com.diettracker.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import com.diettracker.app.R

/**
 * Widget "Semana" da tela inicial: uma faixa com os sete dias da semana corrente (dieta cumprida em
 * dourado, não cumprida em rosa, sem registro vazio, hoje com um anel), a sequência na dieta e os
 * passos de hoje. Tocar abre o Registrar. As regras e os textos estão em WeekWidgetState.kt.
 *
 * Usa os mesmos dados do widget Hoje (TodayWidget.kt), mais os dias da semana com registro e, em cada
 * um, só se a dieta foi cumprida: peso, fotos, anotações e o registro privado nunca chegam aqui. Não
 * consulta a internet. Quem lê os dados e redesenha os dois widgets, de uma vez, é TodayWidget.update.
 */
class WeekWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        refresh(context)

    /** O último widget Semana saiu da tela inicial. */
    override fun onDisabled(context: Context) = TodayWidget.onLastRemoved(context)

    private fun refresh(context: Context) {
        val pending = goAsync()
        TodayWidget.update(context.applicationContext) { pending?.finish() }
    }
}

object WeekWidget {
    private val LETTERS = intArrayOf(
        R.id.widget_day_0_letter, R.id.widget_day_1_letter, R.id.widget_day_2_letter, R.id.widget_day_3_letter,
        R.id.widget_day_4_letter, R.id.widget_day_5_letter, R.id.widget_day_6_letter,
    )
    private val MARKS = intArrayOf(
        R.id.widget_day_0_mark, R.id.widget_day_1_mark, R.id.widget_day_2_mark, R.id.widget_day_3_mark,
        R.id.widget_day_4_mark, R.id.widget_day_5_mark, R.id.widget_day_6_mark,
    )

    fun ids(context: Context): IntArray =
        AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, WeekWidgetProvider::class.java))
            ?: IntArray(0)

    /** Desenha [state] nos widgets [ids]. Chamado por TodayWidget.update, que já leu os dados. */
    fun render(context: Context, ids: IntArray, state: WeekState) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // O sistema escolhe o desenho mais próximo do tamanho do widget, entre os que cabem, e troca
            // sozinho ao redimensionar ou girar a tela.
            val sizes = WeekWidgetLogic.SIZES_DP.associate { (width, height) ->
                SizeF(width.toFloat(), height.toFloat()) to views(context, state, WeekWidgetLogic.layout(width, height))
            }
            manager.updateAppWidget(ids, RemoteViews(sizes))
            return
        }
        for (id in ids) {
            val options = manager.getAppWidgetOptions(id)
            val layout = WeekWidgetLogic.layout(
                options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
            )
            manager.updateAppWidget(id, views(context, state, layout))
        }
    }

    internal fun views(context: Context, state: WeekState, layout: WeekLayout): RemoteViews {
        val stacked = layout == WeekLayout.STACKED || layout == WeekLayout.STACKED_NARROW
        val narrow = layout == WeekLayout.STACKED_NARROW
        return RemoteViews(context.packageName, if (stacked) R.layout.widget_week else R.layout.widget_week_row).apply {
            setContentDescription(android.R.id.background, WeekWidgetText.description(state))
            TodayWidget.openRegister(context)?.let { setOnClickPendingIntent(android.R.id.background, it) }

            val primary = context.getColor(R.color.text_primary)
            val secondary = context.getColor(R.color.text_secondary)
            val gold = context.getColor(R.color.gold_light)
            state.days.take(WeekWidgetLogic.DAYS_IN_WEEK).forEachIndexed { index, day ->
                setTextViewText(LETTERS[index], WeekWidgetText.letter(day.date))
                setTextColor(LETTERS[index], if (day.today) primary else secondary)
                setImageViewResource(MARKS[index], markDrawable(day))
            }

            val hasStreak = TodayWidgetText.streak(state.streak) != null
            val streak = if (narrow) WeekWidgetText.streakShort(state.streak) else WeekWidgetText.streak(state.streak)
            setTextViewText(R.id.widget_week_streak, streak)
            setTextColor(R.id.widget_week_streak, if (hasStreak) gold else secondary)

            // Meta de passos batida: o número passa para o dourado.
            val stepsColor = if ((state.steps as? StepsState.Count)?.reached == true) gold else secondary
            val steps = if (narrow) WeekWidgetText.stepsShort(state.steps) else WeekWidgetText.steps(state.steps)
            setTextViewText(R.id.widget_week_steps, steps.orEmpty())
            setTextColor(R.id.widget_week_steps, stepsColor)
            if (stacked) {
                // Estreito, o ícone dos passos fica no lugar da palavra.
                setViewVisibility(R.id.widget_week_steps_icon, if (narrow && steps != null) View.VISIBLE else View.GONE)
                setInt(R.id.widget_week_steps_icon, "setColorFilter", stepsColor)
            } else {
                setViewVisibility(R.id.widget_week_side, if (layout == WeekLayout.SIDE) View.VISIBLE else View.GONE)
            }
        }
    }

    /** A marca do dia; hoje ganha o anel em volta (um dia futuro nunca é hoje). */
    internal fun markDrawable(day: WeekDay): Int = when (day.mark) {
        DayMark.MET -> if (day.today) R.drawable.widget_day_met_today else R.drawable.widget_day_met
        DayMark.MISSED -> if (day.today) R.drawable.widget_day_missed_today else R.drawable.widget_day_missed
        DayMark.EMPTY -> if (day.today) R.drawable.widget_day_empty_today else R.drawable.widget_day_empty
        DayMark.FUTURE -> R.drawable.widget_day_future
    }
}
