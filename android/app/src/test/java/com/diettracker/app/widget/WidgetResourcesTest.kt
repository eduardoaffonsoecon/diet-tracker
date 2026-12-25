package com.diettracker.app.widget

import com.diettracker.app.AppFiles
import com.diettracker.app.android
import com.diettracker.app.elements
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/**
 * Os widgets como o Android os lê: o que o manifesto e os arquivos de res/ declaram. Um widget com um
 * erro aqui compila, instala e só falha na tela inicial ("Não foi possível carregar o widget").
 */
class WidgetResourcesTest {
    private val providers = mapOf(
        ".widget.TodayWidgetProvider" to "@xml/today_widget_info",
        ".widget.WeekWidgetProvider" to "@xml/week_widget_info",
    )

    /** As únicas views que um widget pode usar (RemoteViews), mais as etiquetas de inclusão. */
    private val remoteViews = setOf(
        "FrameLayout", "LinearLayout", "RelativeLayout", "GridLayout", "TextView", "ImageView", "ImageButton",
        "Button", "ProgressBar", "Chronometer", "TextClock", "AnalogClock", "ViewFlipper", "ListView", "GridView",
        "StackView", "AdapterViewFlipper", "ViewStub", "include", "merge",
    )

    private fun info(reference: String): Element =
        AppFiles.res("${reference.removePrefix("@")}.xml").documentElement

    private fun layout(name: String) = AppFiles.res("layout/$name.xml")

    private fun ids(name: String): List<String> =
        layout(name).elements("*").mapNotNull { it.android("id") }.map { it.substringAfter('/') }

    @Test
    fun theManifestDeclaresTheTwoWidgets() {
        val receivers = AppFiles.manifest().elements("receiver")
        for ((name, resource) in providers) {
            val receiver = receivers.single { it.android("name") == name }
            assertTrue(receiver.elements("action").any { it.android("name") == "android.appwidget.action.APPWIDGET_UPDATE" })
            val meta = receiver.elements("meta-data").single { it.android("name") == "android.appwidget.provider" }
            assertEquals(resource, meta.android("resource"))
            assertTrue("nome do widget ausente", receiver.android("label").orEmpty().startsWith("@string/"))
            Class.forName("com.diettracker.app$name")
        }
        assertEquals("Hoje", AppFiles.string("widget_name"))
        assertEquals("Semana", AppFiles.string("widget_week_name"))
    }

    @Test
    fun everyWidgetInfoPointsToLayoutsThatExist() {
        for (resource in providers.values) {
            val info = info(resource)
            assertEquals("appwidget-provider", info.tagName)
            for (attribute in listOf("initialLayout", "previewLayout")) {
                val reference = info.android(attribute).orEmpty()
                assertTrue("$resource: $attribute ausente ($reference)", AppFiles.hasResource(reference))
            }
            assertTrue(info.android("description").orEmpty().startsWith("@string/"))
            assertEquals("home_screen", info.android("widgetCategory"))
            // O sistema não atualiza um widget mais de uma vez a cada 30 minutos.
            assertTrue(info.android("updatePeriodMillis")!!.toLong() >= 1_800_000L)
        }
    }

    @Test
    fun theWeekWidgetIsAStripFourCellsWideThatStretchesSideways() {
        val info = info("@xml/week_widget_info")
        assertEquals("4", info.android("targetCellWidth"))
        assertEquals("1", info.android("targetCellHeight"))
        assertEquals("horizontal", info.android("resizeMode"))
        // Os tamanhos mínimos são os que WeekWidgetLogic usa para escolher o desenho.
        assertEquals("${WeekWidgetLogic.MIN_WIDTH_DP}dp", info.android("minResizeWidth"))
        assertEquals("${WeekWidgetLogic.MIN_HEIGHT_DP}dp", info.android("minHeight"))
        assertEquals("${WeekWidgetLogic.MIN_HEIGHT_DP}dp", info.android("minResizeHeight"))
        assertEquals("@layout/widget_week", info.android("initialLayout"))
    }

    @Test
    fun widgetLayoutsOnlyUseViewsThatAWidgetAccepts() {
        val layouts = AppFiles.resFiles("layout", "widget_")
        assertTrue(layouts.size >= 7)
        for (file in layouts) {
            val tags = AppFiles.parse(file).elements("*").map { it.tagName }.toSet()
            assertEquals("${file.name} usa views que um widget não aceita", emptySet<String>(), tags - remoteViews)
        }
    }

    @Test
    fun theWeekHasSevenDaysEachWithLetterAndMark() {
        val expected = (0 until WeekWidgetLogic.DAYS_IN_WEEK).flatMap { listOf("widget_day_${it}_letter", "widget_day_${it}_mark") }
        assertEquals(expected, ids("widget_week_days"))
        val letters = layout("widget_week_days").elements("TextView").map { it.android("text") }
        assertEquals("DSTQQSS", letters.joinToString("") { AppFiles.string(it!!.removePrefix("@string/")).orEmpty() })
    }

    @Test
    fun bothWeekLayoutsShowTheDaysTheStreakAndTheSteps() {
        for (name in listOf("widget_week", "widget_week_row")) {
            val layout = layout(name)
            assertEquals("@android:id/background", layout.documentElement.android("id"))
            assertEquals("@drawable/widget_background", layout.documentElement.android("background"))
            assertEquals(
                listOf("@layout/widget_week_days"),
                layout.elements("include").map { it.getAttribute("layout") },
            )
            assertTrue(ids(name).containsAll(listOf("widget_week_streak", "widget_week_steps")))
        }
        assertTrue("widget_week_steps_icon" in ids("widget_week"))
        assertTrue("widget_week_side" in ids("widget_week_row"))
        assertTrue(AppFiles.hasResource("@drawable/widget_steps_icon"))
    }

    @Test
    fun everyDayMarkHasItsDrawing() {
        val marks = listOf("met", "missed", "empty", "future", "met_today", "missed_today", "empty_today")
        for (mark in marks) assertTrue("marca ausente: $mark", AppFiles.hasResource("@drawable/widget_day_$mark"))
    }
}
