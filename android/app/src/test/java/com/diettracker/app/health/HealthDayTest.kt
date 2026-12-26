package com.diettracker.app.health

import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.SleepSessionRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

class HealthDayTest {
    private val saoPaulo = ZoneId.of("America/Sao_Paulo")

    // Terça-feira, 22/12/2026.
    private val day = LocalDate.of(2026, 12, 22)

    private fun at(date: LocalDate, hour: Int, minute: Int = 0): Instant = date.atTime(hour, minute).atZone(saoPaulo).toInstant()

    private fun local(instant: Instant): LocalDateTime = LocalDateTime.ofInstant(instant, saoPaulo)

    private fun sleep(start: Instant, end: Instant, vararg stages: HealthDay.Stage) =
        HealthDay.SleepSession(start, end, local(end), stages.toList())

    private fun exercise(start: Instant, end: Instant, type: Int) = HealthDay.ExerciseSession(start, end, local(start), type)

    @Test
    fun sleepWindowIsTheNightEndingOnTheDayUntil18h() {
        assertTrue(HealthDay.endsInSleepWindow(day.atTime(0, 0), day))
        assertTrue(HealthDay.endsInSleepWindow(day.atTime(7, 12), day))
        assertTrue(HealthDay.endsInSleepWindow(day.atTime(18, 0), day))
        assertFalse(HealthDay.endsInSleepWindow(day.atTime(18, 1), day))
        // Acordou antes da meia-noite e voltou a dormir: os dois trechos são da mesma noite.
        assertTrue(HealthDay.endsInSleepWindow(day.minusDays(1).atTime(23, 30), day))
        assertFalse(HealthDay.endsInSleepWindow(day.minusDays(1).atTime(23, 30), day.minusDays(1)))
        assertFalse(HealthDay.endsInSleepWindow(day.minusDays(1).atTime(18, 0), day))
    }

    @Test
    fun sleepCountsTheSessionMinusAwakeStages() {
        val yesterday = day.minusDays(1)
        val night = sleep(
            at(yesterday, 23),
            at(day, 7),
            HealthDay.Stage(at(yesterday, 23), at(day, 2), SleepSessionRecord.STAGE_TYPE_LIGHT),
            HealthDay.Stage(at(day, 2), at(day, 2, 20), SleepSessionRecord.STAGE_TYPE_AWAKE),
            HealthDay.Stage(at(day, 2, 20), at(day, 6, 50), SleepSessionRecord.STAGE_TYPE_DEEP),
            HealthDay.Stage(at(day, 6, 50), at(day, 7), SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED),
        )
        // 8 h menos 20 min e 10 min acordado.
        assertEquals(450L, HealthDay.sleepMinutes(listOf(night), day))
    }

    @Test
    fun sleepWithoutStagesCountsTheWholeSession() {
        val night = sleep(at(day.minusDays(1), 23, 30), at(day, 6, 42))
        assertEquals(432L, HealthDay.sleepMinutes(listOf(night), day))
    }

    @Test
    fun overlappingSessionsCountOnceAndNapsAdd() {
        val yesterday = day.minusDays(1)
        val watch = sleep(at(yesterday, 23), at(day, 7))
        val phone = sleep(at(yesterday, 23, 30), at(day, 6, 30))
        val nap = sleep(at(day, 14), at(day, 14, 30))
        // O sono que começa à noite do dia é da noite seguinte.
        val tonight = sleep(at(day, 22), at(day.plusDays(1), 6))
        assertEquals(510L, HealthDay.sleepMinutes(listOf(watch, phone, nap, tonight), day))
        assertNull(HealthDay.sleepMinutes(listOf(tonight), day))
        assertNull(HealthDay.sleepMinutes(emptyList(), day))
    }

    @Test
    fun nightHasTheMainSleepAndItsStages() {
        val yesterday = day.minusDays(1)
        val first = sleep(
            at(yesterday, 23, 40),
            at(day, 3),
            HealthDay.Stage(at(yesterday, 23, 40), at(day, 1), SleepSessionRecord.STAGE_TYPE_LIGHT),
            HealthDay.Stage(at(day, 1), at(day, 2, 30), SleepSessionRecord.STAGE_TYPE_DEEP),
            HealthDay.Stage(at(day, 2, 30), at(day, 3), SleepSessionRecord.STAGE_TYPE_REM),
        )
        // Levantou e voltou a dormir: é a mesma noite. O cochilo da tarde conta nos minutos, não no horário.
        val second = sleep(at(day, 3, 30), at(day, 7, 5))
        val nap = sleep(at(day, 14), at(day, 14, 30))
        val night = HealthDay.night(listOf(nap, second, first), day)!!
        assertEquals(200L + 215L + 30L, night.minutes)
        assertEquals(LocalTime.of(23, 40), night.from)
        assertEquals(LocalTime.of(7, 5), night.to)
        assertEquals(mapOf("deep" to 90L, "rem" to 30L, "light" to 80L), night.stages)
        assertNull(HealthDay.night(emptyList(), day))
    }

    @Test
    fun mapsExerciseTypesToAppKeys() {
        assertEquals("walking", HealthDay.exerciseKey(ExerciseSessionRecord.EXERCISE_TYPE_WALKING))
        assertEquals("strength_training", HealthDay.exerciseKey(ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING))
        assertEquals("swimming", HealthDay.exerciseKey(ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL))
        assertEquals("swimming", HealthDay.exerciseKey(ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER))
        assertEquals("hiit", HealthDay.exerciseKey(ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING))
        assertEquals("other", HealthDay.exerciseKey(ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT))
        assertEquals("other", HealthDay.exerciseKey(9999))
    }

    @Test
    fun exerciseMinutesAreSummedByTypeOnTheDayTheyStart() {
        val walk = ExerciseSessionRecord.EXERCISE_TYPE_WALKING
        val strength = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
        val sessions = listOf(
            exercise(at(day, 7), at(day, 7, 35), walk),
            // A mesma caminhada gravada pelo celular: não conta duas vezes.
            exercise(at(day, 7, 5), at(day, 7, 30), walk),
            exercise(at(day, 18), at(day, 18, 50), strength),
            exercise(at(day.minusDays(1), 23, 50), at(day, 0, 20), walk),
        )
        val minutes = HealthDay.exerciseMinutesByKey(sessions, day)
        assertEquals(mapOf("strength_training" to 50L, "walking" to 35L), minutes)
        assertEquals(listOf("strength_training", "walking"), minutes.keys.toList())
    }

    @Test
    fun latestWeighingOfTheDay() {
        val weighings = listOf(
            HealthDay.Weighing(day.atTime(8, 0), 82.4),
            HealthDay.Weighing(day.atTime(20, 0), 82.1),
            HealthDay.Weighing(day.minusDays(1).atTime(21, 0), 83.0),
            HealthDay.Weighing(day.atTime(21, 0), Double.NaN),
        )
        assertEquals(82.1, HealthDay.latestWeightKg(weighings, day)!!, 0.0001)
        assertNull(HealthDay.latestWeightKg(weighings, day.plusDays(1)))
    }

    @Test
    fun unionMinutesRoundsToTheNearestMinute() {
        val start = at(day, 10)
        assertEquals(2L, HealthDay.unionMinutes(listOf(HealthDay.Interval(start, start.plusSeconds(90)))))
        assertEquals(1L, HealthDay.unionMinutes(listOf(HealthDay.Interval(start, start.plusSeconds(89)))))
        assertEquals(0L, HealthDay.unionMinutes(listOf(HealthDay.Interval(start, start))))
        // Trechos separados somam; encostados não se repetem.
        val parts = listOf(
            HealthDay.Interval(start, start.plusSeconds(600)),
            HealthDay.Interval(start.plusSeconds(600), start.plusSeconds(1200)),
            HealthDay.Interval(start.plusSeconds(3600), start.plusSeconds(4200)),
        )
        assertEquals(30L, HealthDay.unionMinutes(parts))
    }

    @Test
    fun permissionTypesMatchTheJavaScriptContract() {
        assertEquals(listOf("steps", "sleep", "exercise", "weight", "heart"), HealthDay.TYPES.keys.toList())
        assertEquals("android.permission.health.READ_SLEEP", HealthDay.READ_SLEEP)
        assertEquals("android.permission.health.READ_EXERCISE", HealthDay.READ_EXERCISE)
        assertEquals("android.permission.health.READ_WEIGHT", HealthDay.READ_WEIGHT)
        assertEquals("android.permission.health.READ_HEART_RATE", HealthDay.TYPES["heart"])
    }
}
