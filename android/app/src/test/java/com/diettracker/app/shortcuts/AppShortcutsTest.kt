package com.diettracker.app.shortcuts

import android.content.Intent
import com.diettracker.app.AppFiles
import com.diettracker.app.android
import com.diettracker.app.elements
import com.diettracker.app.shortcuts.AppShortcuts.Target
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppShortcutsTest {
    private val shortcuts = AppFiles.res("xml/shortcuts.xml").elements("shortcut")

    @Test
    fun theThreeTargetsInTheOrderTheyAppear() {
        assertEquals(listOf("register", "photo", "report"), Target.entries.map { it.js })
        assertEquals(Target.entries.size, Target.entries.map { it.action }.toSet().size)
        assertEquals(Target.entries.size, Target.entries.map { it.id }.toSet().size)
    }

    @Test
    fun aTargetComesFromItsActionOrFromTheExtra() {
        for (target in Target.entries) {
            assertEquals(target, Target.ofAction(target.action))
            assertEquals(target, Target.of(target.js))
        }
        assertNull(Target.ofAction(Intent.ACTION_MAIN))
        assertNull(Target.ofAction(null))
        assertNull(Target.of("settings"))
        assertNull(Target.of(null))
    }

    @Test
    fun aTouchReplayedFromRecentsIsNotAnsweredAgain() {
        assertTrue(AppShortcuts.isFromRecents(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
        assertTrue(
            AppShortcuts.isFromRecents(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY),
        )
        assertFalse(AppShortcuts.isFromRecents(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        assertFalse(AppShortcuts.isFromRecents(0))
    }

    @Test
    fun shortcutsXmlDeclaresExactlyTheTargets() {
        assertEquals(Target.entries.map { it.id }, shortcuts.map { it.android("shortcutId") })
        assertEquals(
            Target.entries.map { it.action },
            shortcuts.map { it.elements("intent").single().android("action") },
        )
        assertTrue(shortcuts.all { it.android("enabled") == "true" })
    }

    @Test
    fun everyShortcutOpensTheTrampolineOfThisApp() {
        for (shortcut in shortcuts) {
            val intent = shortcut.elements("intent").single()
            assertEquals(AppFiles.applicationId(), intent.android("targetPackage"))
            assertEquals(ShortcutActivity::class.java.name, intent.android("targetClass"))
        }
    }

    @Test
    fun labelsAreStringResourcesThatFitTheLauncher() {
        // Limites que a documentação dos atalhos recomenda: 10 caracteres no rótulo curto, 25 no longo.
        val limits = mapOf("shortcutShortLabel" to 10, "shortcutLongLabel" to 25)
        for (shortcut in shortcuts) {
            for ((attribute, limit) in limits) {
                val reference = shortcut.android(attribute).orEmpty()
                assertTrue("$attribute precisa ser um recurso: $reference", reference.startsWith("@string/"))
                val text = AppFiles.string(reference.removePrefix("@string/"))
                assertNotNull("texto ausente: $reference", text)
                assertTrue("\"$text\" passa de $limit caracteres", text!!.isNotBlank() && text.length <= limit)
            }
        }
        // O menu do ícone mostra o rótulo longo; o curto fica sob o atalho fixado na tela inicial.
        val long = shortcuts.map { AppFiles.string(it.android("shortcutLongLabel")!!.removePrefix("@string/")) }
        assertEquals(listOf("Registrar hoje", "Fotos de progresso", "Relatório"), long)
    }

    @Test
    fun everyShortcutHasItsOwnAdaptiveIcon() {
        val icons = shortcuts.map { it.android("icon").orEmpty() }
        assertEquals(icons.size, icons.toSet().size)
        for (icon in icons) {
            assertTrue("ícone ausente: $icon", AppFiles.hasResource(icon))
            val layers = AppFiles.res("drawable/${icon.removePrefix("@drawable/")}.xml").documentElement
            assertEquals("adaptive-icon", layers.tagName)
            assertEquals("@color/app_background", layers.elements("background").single().android("drawable"))
            assertTrue(AppFiles.hasResource(layers.elements("foreground").single().android("drawable").orEmpty()))
        }
    }

    @Test
    fun theManifestPublishesTheShortcutsOnTheLauncherActivity() {
        val activities = AppFiles.manifest().elements("activity")
        val main = activities.single { it.android("name") == ".MainActivity" }
        assertTrue(main.elements("category").any { it.android("name") == Intent.CATEGORY_LAUNCHER })
        val meta = main.elements("meta-data").single { it.android("name") == "android.app.shortcuts" }
        assertEquals("@xml/shortcuts", meta.android("resource"))
        // Aberta por um toque no atalho, a tela que já existe recebe o destino, sem ser recriada.
        assertEquals("singleTask", main.android("launchMode"))
    }

    @Test
    fun theTrampolineLivesInAnotherTaskAndOnlyThisAppOpensIt() {
        val trampoline = AppFiles.manifest().elements("activity").single {
            it.android("name") == ".shortcuts.ShortcutActivity"
        }
        assertEquals("", trampoline.android("taskAffinity"))
        assertEquals("false", trampoline.android("exported"))
        assertEquals("true", trampoline.android("excludeFromRecents"))
        assertEquals("true", trampoline.android("noHistory"))
        assertEquals("@android:style/Theme.NoDisplay", trampoline.android("theme"))
        assertTrue(trampoline.elements("intent-filter").isEmpty())
    }
}
