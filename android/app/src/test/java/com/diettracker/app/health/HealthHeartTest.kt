package com.diettracker.app.health

import androidx.health.connect.client.records.ExerciseSessionRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset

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

    private fun minutes(vararg samples: Pair<Long, String>) =
        HealthHeart.Minutes().apply { samples.forEach { (bpm, time) -> add(bpm, LocalTime.parse(time)) } }

    @Test
    fun peakTimeIsTheFirstHighestSample() {
        assertEquals("18:42", minutes(72L to "08:00", 141L to "18:42:30", 90L to "19:00").peakTime())
        // Empate: vale a primeira vez no dia, mesmo que as medidas cheguem fora de ordem.
        assertEquals("07:05", minutes(120L to "20:10", 120L to "07:05").peakTime())
        // Uma medida absurda do relógio não vira o pico.
        assertEquals("08:00", minutes(72L to "08:00", 250L to "09:00").peakTime())
        assertNull(minutes().peakTime())
        assertNull(minutes(0L to "08:00").peakTime())
    }

    @Test
    fun hoursKeepOnePositionPerHourAndEveryMinuteWeighsTheSame() {
        // Um minuto de treino com muitas medidas não puxa a média da hora: (60 + 120) / 2.
        val day = minutes(60L to "07:00", 118L to "07:30:01", 120L to "07:30:02", 122L to "07:30:03", 80L to "23:59")
        val hours = day.hours()!!.split(",")
        assertEquals(24, hours.size)
        assertEquals("90/60/122", hours[7])
        assertEquals("80/80/80", hours[23])
        assertEquals(22, hours.count { it.isEmpty() })
        assertNull(minutes().hours())
    }

    @Test
    fun aWorkoutHasItsOwnAverageAndPeak() {
        val day = minutes(150L to "17:59", 100L to "18:00", 140L to "18:20", 160L to "18:45")
        assertEquals(HealthHeart.Day(avg = 120, min = 100, max = 140), day.day(18 * 60, 18 * 60 + 45))
        assertEquals("18:20", day.peakTime(18 * 60, 18 * 60 + 45))
        assertNull(day.day(6 * 60, 7 * 60))
        // Um treino que passa da meia-noite continua no dia seguinte, que não entra nos números do dia.
        val late = minutes(120L to "23:50").apply { add(165, LocalTime.of(0, 20), nextDay = true) }
        assertEquals(165L, late.day(23 * 60 + 30, 24 * 60 + 30)!!.max)
        assertEquals("00:20", late.peakTime(23 * 60 + 30, 24 * 60 + 30))
        assertEquals(120L, late.day()!!.max)
    }

    @Test
    fun workoutsStartOnTheDayAndOverlappingOnesOfTheSameTypeMerge() {
        val date = LocalDate.parse("2026-12-25")
        val session = { type: Int, start: String, end: String ->
            val (from, to) = LocalDateTime.parse(start) to LocalDateTime.parse(end)
            HealthDay.ExerciseSession(from.toInstant(ZoneOffset.UTC), to.toInstant(ZoneOffset.UTC), from, type)
        }
        val walk = ExerciseSessionRecord.EXERCISE_TYPE_WALKING
        val gym = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
        val workouts = HealthHeart.workoutsOf(
            listOf(
                session(gym, "2026-12-25T19:00", "2026-12-25T19:50"),
                session(walk, "2026-12-25T07:20", "2026-12-25T07:45"), // o celular também viu a caminhada
                session(walk, "2026-12-25T07:00", "2026-12-25T07:30"),
                session(walk, "2026-12-25T18:00", "2026-12-25T18:30"),
                session(walk, "2026-12-24T23:50", "2026-12-25T00:20"), // é da véspera
            ),
            date,
        )
        assertEquals(
            listOf(
                HealthHeart.Workout("walking", LocalTime.of(7, 0), 45, 7 * 60 + 45),
                HealthHeart.Workout("walking", LocalTime.of(18, 0), 30, 18 * 60 + 30),
                HealthHeart.Workout("strength_training", LocalTime.of(19, 0), 50, 19 * 60 + 50),
            ),
            workouts,
        )
        // O último minuto conta inteiro: o pico da arrancada final é do treino.
        val sprint = HealthHeart.workoutsOf(listOf(session(walk, "2026-12-25T18:00:45", "2026-12-25T18:31:05")), date).single()
        assertEquals(30, sprint.minutes)
        assertEquals(18 * 60 + 32, sprint.until)
        val overnight = HealthHeart.workoutsOf(listOf(session(walk, "2026-12-25T23:30", "2026-12-26T00:30")), date).single()
        assertEquals(24 * 60 + 30, overnight.until)
    }

    @Test
    fun dayOutOfRangeOrInconsistentIsDropped() {
        assertNull(HealthHeart.dayOrNull(72, 29, 138))
        assertNull(HealthHeart.dayOrNull(72, 51, 231))
        assertNull(HealthHeart.dayOrNull(50, 51, 138))
        assertNull(HealthHeart.dayOrNull(139, 51, 138))
    }
}
