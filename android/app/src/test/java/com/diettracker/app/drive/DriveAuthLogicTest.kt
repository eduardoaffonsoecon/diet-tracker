package com.diettracker.app.drive

import com.diettracker.app.drive.DriveAuthLogic.Step
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.api.CommonStatusCodes
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class DriveAuthLogicTest {
    private val channel = "__dietDriveToken_0123456789abcdef0123456789abcdef"

    @Test
    fun onlyTheHiddenAppFolderScopeIsRequested() {
        assertEquals("https://www.googleapis.com/auth/drive.appdata", DriveAuthLogic.SCOPE)
    }

    @Test
    fun aTokenWithoutAScreenIsDelivered() {
        for (interactive in listOf(true, false)) {
            val step = DriveAuthLogic.afterAuthorize(hasResolution = false, accessToken = "ya29.token", interactive = interactive)
            assertEquals("ya29.token", (step as Step.Deliver).token)
        }
    }

    @Test
    fun theGoogleScreenOnlyOpensWhenThePersonAsked() {
        assertSame(Step.AskConsent, DriveAuthLogic.afterAuthorize(hasResolution = true, accessToken = null, interactive = true))
        assertEquals(
            Step.Finish("needs_consent"),
            DriveAuthLogic.afterAuthorize(hasResolution = true, accessToken = null, interactive = false),
        )
        // Mesmo que viesse um token junto, com uma tela pendente a permissão ainda não está completa.
        assertEquals(
            Step.Finish("needs_consent"),
            DriveAuthLogic.afterAuthorize(hasResolution = true, accessToken = "ya29.token", interactive = false),
        )
    }

    @Test
    fun noScreenAndNoTokenIsAnError() {
        assertEquals(Step.Finish("error"), DriveAuthLogic.afterAuthorize(false, null, true))
        assertEquals(Step.Finish("error"), DriveAuthLogic.afterAuthorize(false, "", false))
    }

    @Test
    fun closingTheGoogleScreenIsCancelled() {
        assertEquals(Step.Finish("cancelled"), DriveAuthLogic.afterConsent(completed = false, accessToken = null))
        assertEquals(Step.Finish("cancelled"), DriveAuthLogic.afterConsent(completed = false, accessToken = "ya29.token"))
        assertEquals(Step.Finish("error"), DriveAuthLogic.afterConsent(completed = true, accessToken = null))
        assertEquals("ya29.token", (DriveAuthLogic.afterConsent(completed = true, accessToken = "ya29.token") as Step.Deliver).token)
    }

    @Test
    fun theTokenNeverShowsUpInAStepDescription() {
        val step = DriveAuthLogic.afterAuthorize(false, "ya29.segredo", true)
        assertFalse(step.toString().contains("ya29"))
        assertFalse(step.toString().contains("segredo"))
    }

    @Test
    fun playServicesErrorsBecomeTheStatusesTheInterfaceKnows() {
        assertEquals("cancelled", DriveAuthLogic.failureStatus(CommonStatusCodes.CANCELED))
        assertEquals("cancelled", DriveAuthLogic.failureStatus(12501))
        assertEquals("offline", DriveAuthLogic.failureStatus(CommonStatusCodes.NETWORK_ERROR))
        assertEquals("offline", DriveAuthLogic.failureStatus(CommonStatusCodes.TIMEOUT))
        assertEquals("misconfigured", DriveAuthLogic.failureStatus(CommonStatusCodes.DEVELOPER_ERROR))
        assertEquals("needs_consent", DriveAuthLogic.failureStatus(CommonStatusCodes.SIGN_IN_REQUIRED))
        assertEquals("needs_consent", DriveAuthLogic.failureStatus(CommonStatusCodes.INVALID_ACCOUNT))
        assertEquals("needs_consent", DriveAuthLogic.failureStatus(CommonStatusCodes.RESOLUTION_REQUIRED))
        assertEquals("unavailable", DriveAuthLogic.failureStatus(ConnectionResult.SERVICE_MISSING))
        assertEquals("unavailable", DriveAuthLogic.failureStatus(ConnectionResult.SERVICE_VERSION_UPDATE_REQUIRED))
        assertEquals("unavailable", DriveAuthLogic.failureStatus(ConnectionResult.SERVICE_DISABLED))
        assertEquals("unavailable", DriveAuthLogic.failureStatus(ConnectionResult.SERVICE_INVALID))
        assertEquals("unavailable", DriveAuthLogic.failureStatus(CommonStatusCodes.API_NOT_CONNECTED))
        assertEquals("error", DriveAuthLogic.failureStatus(CommonStatusCodes.INTERNAL_ERROR))
        assertEquals("error", DriveAuthLogic.failureStatus(CommonStatusCodes.ERROR))
        assertEquals("error", DriveAuthLogic.failureStatus(null))
        assertEquals("error", DriveAuthLogic.failureStatus(-999))
    }

    @Test
    fun theCodesAreTheOnesFromTheLibrary() {
        assertEquals(ConnectionResult.SERVICE_MISSING, DriveAuthLogic.SERVICE_MISSING)
        assertEquals(ConnectionResult.SERVICE_VERSION_UPDATE_REQUIRED, DriveAuthLogic.SERVICE_VERSION_UPDATE_REQUIRED)
        assertEquals(ConnectionResult.SERVICE_DISABLED, DriveAuthLogic.SERVICE_DISABLED)
        assertEquals(ConnectionResult.SERVICE_INVALID, DriveAuthLogic.SERVICE_INVALID)
        assertEquals(CommonStatusCodes.SIGN_IN_REQUIRED, DriveAuthLogic.SIGN_IN_REQUIRED)
        assertEquals(CommonStatusCodes.INVALID_ACCOUNT, DriveAuthLogic.INVALID_ACCOUNT)
        assertEquals(CommonStatusCodes.RESOLUTION_REQUIRED, DriveAuthLogic.RESOLUTION_REQUIRED)
        assertEquals(CommonStatusCodes.NETWORK_ERROR, DriveAuthLogic.NETWORK_ERROR)
        assertEquals(CommonStatusCodes.DEVELOPER_ERROR, DriveAuthLogic.DEVELOPER_ERROR)
        assertEquals(CommonStatusCodes.TIMEOUT, DriveAuthLogic.TIMEOUT)
        assertEquals(CommonStatusCodes.CANCELED, DriveAuthLogic.CANCELED)
        assertEquals(CommonStatusCodes.API_NOT_CONNECTED, DriveAuthLogic.API_NOT_CONNECTED)
    }

    @Test
    fun onlyTheAgreedChannelNameIsAccepted() {
        assertTrue(DriveAuthLogic.isChannel(channel))
        assertFalse(DriveAuthLogic.isChannel(null))
        assertFalse(DriveAuthLogic.isChannel(""))
        assertFalse(DriveAuthLogic.isChannel("alert"))
        assertFalse(DriveAuthLogic.isChannel("__dietDriveToken_"))
        assertFalse(DriveAuthLogic.isChannel("__dietDriveToken_0123456789ABCDEF0123456789abcdef"))
        assertFalse(DriveAuthLogic.isChannel("__dietDriveToken_0123456789abcdef0123456789abcde"))
        assertFalse(DriveAuthLogic.isChannel("${channel}0"))
        assertFalse(DriveAuthLogic.isChannel(" $channel"))
        assertFalse(DriveAuthLogic.isChannel("$channel\n"))
        assertFalse(DriveAuthLogic.isChannel("x$channel"))
        assertFalse(DriveAuthLogic.isChannel("$channel\"];alert(1);//"))
    }

    @Test
    fun theDeliveryScriptCallsTheChannelWithTheToken() {
        assertEquals(
            "(function(){var f=window[\"$channel\"];if(typeof f===\"function\")f(\"ya29.a0AfH6-SM_b~c+d/e=\");})()",
            DriveAuthLogic.deliveryScript(channel, "ya29.a0AfH6-SM_b~c+d/e="),
        )
    }

    @Test
    fun noScriptForAnotherChannelOrAnEmptyToken() {
        assertNull(DriveAuthLogic.deliveryScript(null, "ya29.token"))
        assertNull(DriveAuthLogic.deliveryScript("document.write", "ya29.token"))
        assertNull(DriveAuthLogic.deliveryScript("$channel\"];alert(1);//", "ya29.token"))
        assertNull(DriveAuthLogic.deliveryScript(channel, ""))
    }

    @Test
    fun noTokenCanLeaveTheQuotes() {
        val hostile = "a\"b\\c'd\ne\u2028f</script>g`h\${i}\u0000j é"
        val quoted = DriveAuthLogic.jsString(hostile)
        // Entre as aspas só há letras, números, `._~+/=-` e escapes \uXXXX.
        assertTrue(Regex("\"([A-Za-z0-9._~+/=-]|\\\\u[0-9a-f]{4})*\"").matches(quoted))
        // E o texto volta igual quando interpretado (o formato \uXXXX é o mesmo em JSON e em JavaScript).
        assertEquals(hostile, JSONTokener(quoted).nextValue())
        val script = DriveAuthLogic.deliveryScript(channel, hostile)!!
        assertTrue(script.endsWith("f($quoted);})()"))
        assertFalse(script.contains("alert"))
        assertFalse(script.contains("</script>"))
    }
}
