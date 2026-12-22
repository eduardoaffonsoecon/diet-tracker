package com.diettracker.app.lock

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators
import androidx.biometric.BiometricPrompt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppLockTest {
    @Test
    fun authenticatorsAreWeakBiometricsOrTheDeviceCredential() {
        // A combinação aceita da API 26 à 37 (STRONG | DEVICE_CREDENTIAL falha nas APIs 28 e 29).
        assertEquals(Authenticators.BIOMETRIC_WEAK or Authenticators.DEVICE_CREDENTIAL, AppLock.AUTHENTICATORS)
        assertEquals(0x80FF, AppLock.AUTHENTICATORS)
    }

    @Test
    fun successMeansTheDeviceCanAuthenticate() {
        for (secure in listOf(true, false)) {
            val status = AppLock.availability(BiometricManager.BIOMETRIC_SUCCESS, secure)
            assertEquals(AppLock.Availability.AVAILABLE, status)
            assertTrue(status.available)
            assertNull(status.reason)
        }
    }

    @Test
    fun withoutAScreenLockEveryOtherCodeAsksForOne() {
        // Sem PIN, padrão ou senha, o código depende do Android e dos sensores do aparelho.
        val codes = listOf(
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED,
            BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE,
            BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE,
            BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED,
            BiometricManager.BIOMETRIC_ERROR_LOCKOUT,
            BiometricManager.BIOMETRIC_ERROR_NOT_ENABLED_FOR_APPS,
            BiometricManager.BIOMETRIC_ERROR_IDENTITY_CHECK_NOT_ACTIVE,
            BiometricManager.BIOMETRIC_STATUS_UNKNOWN,
            999,
        )
        for (code in codes) {
            val status = AppLock.availability(code, deviceSecure = false)
            assertEquals("código $code", AppLock.Availability.NO_SCREEN_LOCK, status)
            assertFalse(status.available)
            assertEquals("no_screen_lock", status.reason)
        }
    }

    @Test
    fun withAScreenLockAFailingCodeIsTemporary() {
        val codes = listOf(
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED,
            BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE,
            BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE,
            BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED,
            BiometricManager.BIOMETRIC_STATUS_UNKNOWN,
        )
        for (code in codes) {
            val status = AppLock.availability(code, deviceSecure = true)
            assertEquals("código $code", AppLock.Availability.UNAVAILABLE, status)
            assertFalse(status.available)
            assertEquals("unavailable", status.reason)
        }
    }

    @Test
    fun unsupportedOptionsAreReportedAsUnsupported() {
        for (secure in listOf(true, false)) {
            val status = AppLock.availability(BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED, secure)
            assertEquals(AppLock.Availability.UNSUPPORTED, status)
            assertEquals("unsupported", status.reason)
        }
    }

    @Test
    fun closingThePromptIsACancelNotAFailure() {
        val cancelled = listOf(
            BiometricPrompt.ERROR_USER_CANCELED,
            BiometricPrompt.ERROR_NEGATIVE_BUTTON,
            BiometricPrompt.ERROR_CANCELED,
        )
        for (code in cancelled) {
            assertEquals("código $code", AppLock.Outcome.CANCELLED, AppLock.outcomeOfError(code))
        }
        assertEquals("cancelled", AppLock.Outcome.CANCELLED.result)
        assertNull(AppLock.Outcome.CANCELLED.reason)
    }

    @Test
    fun promptErrorsBecomeFailuresWithAReason() {
        val expected = mapOf(
            BiometricPrompt.ERROR_TIMEOUT to "timeout",
            BiometricPrompt.ERROR_LOCKOUT to "lockout",
            BiometricPrompt.ERROR_LOCKOUT_PERMANENT to "lockout_permanent",
            BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL to "no_screen_lock",
            BiometricPrompt.ERROR_NO_BIOMETRICS to "no_screen_lock",
            BiometricPrompt.ERROR_HW_UNAVAILABLE to "unavailable",
            BiometricPrompt.ERROR_HW_NOT_PRESENT to "unavailable",
            BiometricPrompt.ERROR_SECURITY_UPDATE_REQUIRED to "unavailable",
            BiometricPrompt.ERROR_SENSOR_PRIVACY_ENABLED to "unavailable",
            BiometricPrompt.ERROR_NOT_ENABLED_FOR_APPS to "unavailable",
            BiometricPrompt.ERROR_UNABLE_TO_PROCESS to "error",
            BiometricPrompt.ERROR_NO_SPACE to "error",
            BiometricPrompt.ERROR_VENDOR to "error",
            // Códigos que o app não conhece (versões futuras do Android) também falham, sem travar.
            0 to "error",
            6 to "error",
            999 to "error",
        )
        for ((code, reason) in expected) {
            val outcome = AppLock.outcomeOfError(code)
            assertEquals("código $code", "failed", outcome.result)
            assertEquals("código $code", reason, outcome.reason)
        }
    }

    @Test
    fun outcomesUseTheBridgeVocabulary() {
        assertEquals(AppLock.Outcome("success", null), AppLock.Outcome.SUCCESS)
        assertEquals(AppLock.Outcome("cancelled", "background"), AppLock.Outcome.BACKGROUND)
        assertEquals(AppLock.Outcome("failed", "lockout"), AppLock.Outcome.failed("lockout"))
    }
}
