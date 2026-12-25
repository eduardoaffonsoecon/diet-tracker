package com.diettracker.app.haptics

import android.view.HapticFeedbackConstants
import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HapticsTest {
    /** Uma tela que só anota a constante pedida. */
    private class RecordingView(private val accepts: Boolean = true) : View(null) {
        val performed = mutableListOf<Int>()

        override fun performHapticFeedback(feedbackConstant: Int): Boolean {
            performed += feedbackConstant
            return accepts
        }
    }

    @Test
    fun theNamesOfTheInterfaceBecomeTheAndroidKinds() {
        assertEquals(HapticKind.TAP, HapticKind.of("tap"))
        assertEquals(HapticKind.TOGGLE_ON, HapticKind.of("toggleOn"))
        assertEquals(HapticKind.TOGGLE_OFF, HapticKind.of("toggleOff"))
        assertEquals(HapticKind.CONFIRM, HapticKind.of("confirm"))
        assertEquals(HapticKind.REJECT, HapticKind.of("reject"))
        assertNull(HapticKind.of("Tap"))
        assertNull(HapticKind.of(""))
        assertNull(HapticKind.of(null))
    }

    // Os mesmos nomes de HAPTIC_KINDS, em src/native/index.js.
    @Test
    fun theNamesAreTheOnesOfTheContract() {
        assertEquals(listOf("tap", "toggleOn", "toggleOff", "confirm", "reject"), HapticKind.entries.map { it.js })
    }

    @Test
    fun eachKindUsesTheConstantThatSaysWhatTheTouchMeans() {
        assertEquals(HapticFeedbackConstants.CONTEXT_CLICK, HapticKind.TAP.constant)
        assertEquals(HapticFeedbackConstants.TOGGLE_ON, HapticKind.TOGGLE_ON.constant)
        assertEquals(HapticFeedbackConstants.TOGGLE_OFF, HapticKind.TOGGLE_OFF.constant)
        assertEquals(HapticFeedbackConstants.CONFIRM, HapticKind.CONFIRM.constant)
        assertEquals(HapticFeedbackConstants.REJECT, HapticKind.REJECT.constant)
        assertEquals(HapticKind.entries.size, HapticKind.entries.map { it.constant }.toSet().size)
    }

    // Nos testes da JVM a versão do Android é 0, mais antiga que qualquer aparelho: é o caso em que
    // nenhuma das constantes novas existe, e todas precisam cair em uma que existe desde sempre.
    @Test
    fun onAnAndroidWithoutTheNewConstantsEachKindFallsBackToAnOldOne() {
        val view = RecordingView()
        HapticKind.entries.forEach { assertTrue(Haptics.perform(view, it)) }
        assertEquals(
            listOf(
                HapticFeedbackConstants.CONTEXT_CLICK, // tap
                HapticFeedbackConstants.CONTEXT_CLICK, // toggleOn
                HapticFeedbackConstants.CLOCK_TICK, // toggleOff
                HapticFeedbackConstants.VIRTUAL_KEY, // confirm
                HapticFeedbackConstants.LONG_PRESS, // reject
            ),
            view.performed,
        )
    }

    @Test
    fun returnsWhatTheViewAnswered() {
        val view = RecordingView(accepts = false)
        assertFalse(Haptics.perform(view, HapticKind.CONFIRM))
        assertEquals(1, view.performed.size)
    }
}
