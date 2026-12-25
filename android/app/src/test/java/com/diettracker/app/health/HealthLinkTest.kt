package com.diettracker.app.health

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

class HealthLinkTest {
    private val morning = Instant.parse("2026-12-25T10:00:00Z")
    private val afternoon = Instant.parse("2026-12-25T17:02:00Z")
    private val endOfDay = Instant.parse("2026-12-26T02:59:59Z")

    @Test
    fun `uma medida vale pela hora em que foi feita, mesmo chegando depois`() {
        assertEquals(morning, HealthLink.momentOf(end = morning, saved = afternoon))
    }

    @Test
    fun `um registro do dia inteiro vale pela hora em que foi gravado, nunca pelo futuro`() {
        assertEquals(afternoon, HealthLink.momentOf(end = endOfDay, saved = afternoon))
    }

    @Test
    fun `sem a hora da gravacao, vale o fim do registro`() {
        assertEquals(morning, HealthLink.momentOf(end = morning, saved = Instant.EPOCH))
    }
}
