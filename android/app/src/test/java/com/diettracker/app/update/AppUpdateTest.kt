package com.diettracker.app.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AppUpdateTest {
    @Test
    fun fingerprintIsTheLowercaseHexSha256ThatApksignerPrints() {
        // SHA-256 de uma entrada vazia e de "abc" (vetores do FIPS 180-2).
        assertEquals(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            AppSignature.fingerprint(ByteArray(0)),
        )
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            AppSignature.fingerprint("abc".toByteArray()),
        )
        assertEquals(64, AppSignature.fingerprint(byteArrayOf(0x00, 0x0f, 0x7f, -1)).length)
    }

    @Test
    fun onlyHttpsLinksWithAHostLeaveTheApp() {
        val apk = "https://github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v57/diet-tracker.apk"
        assertEquals(apk, ExternalLinks.httpsUrl(apk))
        assertEquals(apk, ExternalLinks.httpsUrl("  $apk "))
        assertEquals("HTTPS://github.com/a", ExternalLinks.httpsUrl("HTTPS://github.com/a"))
        // As páginas do Firebase que Ajustes → Conta abre.
        val rules = "https://console.firebase.google.com/project/projeto-teste/database/projeto-teste-default-rtdb/rules"
        assertEquals(rules, ExternalLinks.httpsUrl(rules))

        assertNull(ExternalLinks.httpsUrl(null))
        assertNull(ExternalLinks.httpsUrl(""))
        assertNull(ExternalLinks.httpsUrl("http://github.com/a.apk"))
        assertNull(ExternalLinks.httpsUrl("file:///sdcard/Download/a.apk"))
        assertNull(ExternalLinks.httpsUrl("content://downloads/1"))
        assertNull(ExternalLinks.httpsUrl("intent://scan/#Intent;scheme=zxing;end"))
        assertNull(ExternalLinks.httpsUrl("javascript:alert(1)"))
        assertNull(ExternalLinks.httpsUrl("https:///sem-dominio"))
        assertNull(ExternalLinks.httpsUrl("https://usuario:senha@github.com/a.apk"))
        assertNull(ExternalLinks.httpsUrl("https://github.com/com espaço"))
    }
}
