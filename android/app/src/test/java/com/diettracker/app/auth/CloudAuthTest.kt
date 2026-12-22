package com.diettracker.app.auth

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CloudAuthTest {
    private val session = CloudSession(
        apiKey = "AIza chave+1",
        tokenUrl = "https://securetoken.googleapis.com/v1/token",
        refreshToken = "refresh/1+2=3",
    )
    private val now = 1_800_000_000_000L

    private fun sessionJson(apiKey: String? = "chave", tokenUrl: String? = "https://token.test/v1/token", refreshToken: String? = "r1") =
        JSONObject().apply {
            apiKey?.let { put("apiKey", it) }
            tokenUrl?.let { put("tokenUrl", it) }
            refreshToken?.let { put("refreshToken", it) }
        }

    // ---- Sessão vinda do app ----

    @Test
    fun readsTheSessionSentByTheApp() {
        assertEquals(CloudSession("chave", "https://token.test/v1/token", "r1"), CloudSession.fromJson(sessionJson()))
    }

    @Test
    fun rejectsAnIncompleteSession() {
        assertNull(CloudSession.fromJson(null))
        assertNull(CloudSession.fromJson(JSONObject()))
        assertNull(CloudSession.fromJson(sessionJson(apiKey = null)))
        assertNull(CloudSession.fromJson(sessionJson(apiKey = "  ")))
        assertNull(CloudSession.fromJson(sessionJson(tokenUrl = null)))
        assertNull(CloudSession.fromJson(sessionJson(refreshToken = null)))
        assertNull(CloudSession.fromJson(sessionJson(refreshToken = "")))
    }

    @Test
    fun rejectsATokenServiceThatIsNotHttps() {
        // O refresh token nunca sai em texto puro.
        assertNull(CloudSession.fromJson(sessionJson(tokenUrl = "http://token.test/v1/token")))
        assertNull(CloudSession.fromJson(sessionJson(tokenUrl = "token.test/v1/token")))
        assertNull(CloudSession.fromJson(sessionJson(tokenUrl = "https://")))
        assertTrue(CloudAuthLogic.isHttps("HTTPS://token.test"))
        assertFalse(CloudAuthLogic.isHttps("http://localhost:9400/token"))
    }

    // ---- Requisição de renovação ----

    @Test
    fun buildsTheRefreshRequest() {
        assertEquals("https://securetoken.googleapis.com/v1/token?key=AIza+chave%2B1", CloudAuthLogic.refreshUrl(session))
        assertEquals("grant_type=refresh_token&refresh_token=refresh%2F1%2B2%3D3", CloudAuthLogic.refreshBody(session))
    }

    @Test
    fun refreshUrlKeepsOtherParametersAndReplacesAnExistingKey() {
        val custom = session.copy(apiKey = "nova", tokenUrl = "https://token.test/v1/token?alt=json&key=antiga")
        assertEquals("https://token.test/v1/token?alt=json&key=nova", CloudAuthLogic.refreshUrl(custom))
    }

    // ---- Endereço com o token ----

    @Test
    fun addsTheTokenToADatabaseUrl() {
        assertEquals(
            "https://banco.firebaseio.com/users/eu/entries/2026-12-22.json?auth=tok.en-1_2",
            CloudAuthLogic.withAuth("https://banco.firebaseio.com/users/eu/entries/2026-12-22.json", "tok.en-1_2"),
        )
    }

    @Test
    fun keepsTheQueryAndTheFragmentAndReplacesAnOldToken() {
        assertEquals(
            "https://banco.test/users/eu.json?shallow=true&auth=novo",
            CloudAuthLogic.withAuth("https://banco.test/users/eu.json?shallow=true", "novo"),
        )
        assertEquals(
            "https://banco.test/a.json?x=1&y=2&auth=novo#fim",
            CloudAuthLogic.withAuth("https://banco.test/a.json?auth=velho&x=1&auth&y=2#fim", "novo"),
        )
        // Um parâmetro que só começa com "auth" não é o token.
        assertEquals(
            "https://banco.test/a.json?author=eu&auth=novo",
            CloudAuthLogic.withAuth("https://banco.test/a.json?author=eu", "novo"),
        )
        assertEquals("https://banco.test/a.json?auth=novo", CloudAuthLogic.withAuth("https://banco.test/a.json?", "novo"))
    }

    @Test
    fun encodesTheToken() {
        assertEquals("https://banco.test/a.json?auth=a%2Bb%2Fc%3D%26d", CloudAuthLogic.withAuth("https://banco.test/a.json", "a+b/c=&d"))
    }

    // ---- Resposta da renovação ----

    @Test
    fun parsesASuccessfulRefresh() {
        val body = """{"access_token":"id-2","expires_in":"3600","token_type":"Bearer","refresh_token":"r2","id_token":"id-2","user_id":"uid"}"""
        assertEquals(
            RefreshResult.Success(CloudToken("id-2", now + 3_600_000L), "r2"),
            CloudAuthLogic.parseRefresh(200, body, now),
        )
    }

    @Test
    fun toleratesAMissingRefreshTokenAndAnInvalidLifetime() {
        // Sem prazo válido, vale 1 hora.
        for (body in listOf("""{"id_token":"id-3"}""", """{"id_token":"id-3","expires_in":"logo"}""", """{"id_token":"id-3","expires_in":"-5"}""")) {
            assertEquals(RefreshResult.Success(CloudToken("id-3", now + 3_600_000L), null), CloudAuthLogic.parseRefresh(200, body, now))
        }
        assertEquals(
            RefreshResult.Success(CloudToken("id-3", now + 120_000L), null),
            CloudAuthLogic.parseRefresh(200, """{"id_token":"id-3","expires_in":120}""", now),
        )
    }

    @Test
    fun aRefusedRefreshEndsTheSession() {
        for (code in listOf("TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN")) {
            val body = """{"error":{"code":400,"message":"$code","status":"INVALID_ARGUMENT"}}"""
            assertEquals(RefreshResult.Refused(code), CloudAuthLogic.parseRefresh(400, body, now))
        }
        // O código pode vir com um complemento.
        val detailed = """{"error":{"code":400,"message":"USER_DISABLED : The user account has been disabled."}}"""
        assertEquals(RefreshResult.Refused("USER_DISABLED"), CloudAuthLogic.parseRefresh(400, detailed, now))
    }

    @Test
    fun otherFailuresAreTemporary() {
        val failed = RefreshResult.Failed
        assertEquals(failed, CloudAuthLogic.parseRefresh(400, """{"error":{"message":"API key not valid. Please pass a valid API key."}}""", now))
        assertEquals(failed, CloudAuthLogic.parseRefresh(400, """{"error":{"message":"MISSING_REFRESH_TOKEN"}}""", now))
        assertEquals(failed, CloudAuthLogic.parseRefresh(503, """{"error":{"message":"TOKEN_EXPIRED_SOON"}}""", now))
        assertEquals(failed, CloudAuthLogic.parseRefresh(500, "<html>erro</html>", now))
        assertEquals(failed, CloudAuthLogic.parseRefresh(200, "", now))
        assertEquals(failed, CloudAuthLogic.parseRefresh(200, """{"expires_in":"3600"}""", now)) // sem o token
        // Um 200 com cara de erro não vira sessão encerrada.
        assertEquals(failed, CloudAuthLogic.parseRefresh(200, """{"error":{"message":"TOKEN_EXPIRED"}}""", now))
    }

    @Test
    fun readsTheErrorCode() {
        assertEquals("TOKEN_EXPIRED", CloudAuthLogic.errorCode(JSONObject("""{"error":{"message":"TOKEN_EXPIRED"}}""")))
        assertEquals("PERMISSION_DENIED", CloudAuthLogic.errorCode(JSONObject("""{"error":"PERMISSION_DENIED"}""")))
        assertNull(CloudAuthLogic.errorCode(JSONObject("""{"error":{"message":"API key not valid."}}""")))
        assertNull(CloudAuthLogic.errorCode(JSONObject("{}")))
    }

    // ---- Prazo ----

    @Test
    fun aTokenIsUsableUntilFiveMinutesBeforeItExpires() {
        val token = CloudToken("id", now + 3_600_000L)
        assertTrue(CloudAuthLogic.isUsable(token, now))
        assertTrue(CloudAuthLogic.isUsable(token, now + 3_600_000L - CloudAuthLogic.REFRESH_MARGIN_MS - 1))
        assertFalse(CloudAuthLogic.isUsable(token, now + 3_600_000L - CloudAuthLogic.REFRESH_MARGIN_MS))
        assertFalse(CloudAuthLogic.isUsable(token, now + 3_600_000L + 1))
        assertFalse(CloudAuthLogic.isUsable(null, now))
        assertEquals(5 * 60_000L, CloudAuthLogic.REFRESH_MARGIN_MS)
    }
}
