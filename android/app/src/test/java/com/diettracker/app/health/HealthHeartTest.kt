package com.diettracker.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HealthHeartTest {
    @Test
    fun dayKeepsTheAggregates() {
        assertEquals(HealthHeart.Day(avg = 72, min = 51, max = 138), HealthHeart.dayOrNull(72, 51, 138))
        // Uma medida só no dia: os três números são iguais.
        assertEquals(HealthHeart.Day(avg = 64, min = 64, max = 64), HealthHeart.dayOrNull(64, 64, 64))
        assertEquals(HealthHeart.Day(avg = 120, min = 30, max = 230), HealthHeart.dayOrNull(120, 30, 230))
    }

    @Test
    fun dayWithoutMeasurementsIsNotZero() {
        assertNull(HealthHeart.dayOrNull(null, null, null))
        assertNull(HealthHeart.dayOrNull(72, null, 138))
        assertNull(HealthHeart.dayOrNull(null, 51, 138))
        assertNull(HealthHeart.dayOrNull(72, 51, null))
        assertNull(HealthHeart.dayOrNull(0, 0, 0))
    }

    @Test
    fun dayOutOfRangeOrInconsistentIsDropped() {
        assertNull(HealthHeart.dayOrNull(72, 29, 138))
        assertNull(HealthHeart.dayOrNull(72, 51, 231))
        assertNull(HealthHeart.dayOrNull(50, 51, 138))
        assertNull(HealthHeart.dayOrNull(139, 51, 138))
    }
}
