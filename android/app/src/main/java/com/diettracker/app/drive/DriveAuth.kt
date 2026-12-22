package com.diettracker.app.drive

import android.app.Activity
import android.content.Context
import com.google.android.gms.auth.api.identity.AuthorizationClient
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.Scope

/**
 * Autorização do Google Drive para o backup das fotos de progresso e do registro privado
 * (src/lib/drive-sync.js), pelo Google Play services.
 *
 * O app pede um único escopo, `drive.appdata`: a pasta oculta do próprio app no Drive da pessoa. Ele não
 * enxerga os outros arquivos dela. Quem identifica o app para o Google é o cliente OAuth do tipo Android
 * (pacote `com.diettracker.app` + SHA-1 da chave de assinatura), cadastrado no Google Cloud: não há ID nem
 * segredo de cliente no APK.
 *
 * O token de acesso vive na memória: não é gravado em arquivo, preferências ou log, e não passa pelo
 * resultado do plugin (o Capacitor escreve os resultados no console em builds de depuração). O plugin o
 * entrega à interface por um canal de uso único; veja [DriveAuthLogic.deliveryScript].
 */
object DriveAuth {
    /** O Google Play services existe e está em dia neste aparelho. */
    fun playServicesAvailable(context: Context): Boolean =
        try {
            GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS
        } catch (_: RuntimeException) {
            false
        }

    fun client(activity: Activity): AuthorizationClient = Identity.getAuthorizationClient(activity)

    /** Só o escopo da pasta oculta do app, sem acesso offline (nenhum código de servidor é pedido). */
    fun request(): AuthorizationRequest =
        AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(DriveAuthLogic.SCOPE))).build()

    /** Pede ao Google Play services que esqueça um token que o Drive recusou, para o próximo vir novo. */
    fun clearRequest(token: String): ClearTokenRequest = ClearTokenRequest.builder().setToken(token).build()
}

/**
 * As decisões da autorização do Drive, sem Android nem Google Play services: o que fazer com cada resposta
 * e como entregar o token à interface. Testado em DriveAuthLogicTest.
 */
object DriveAuthLogic {
    const val SCOPE = "https://www.googleapis.com/auth/drive.appdata"

    // Os status que src/native/drive.js conhece (DRIVE_AUTH_STATUSES).
    const val GRANTED = "granted"
    const val NEEDS_CONSENT = "needs_consent"
    const val CANCELLED = "cancelled"
    const val DENIED = "denied"
    const val UNAVAILABLE = "unavailable"
    const val OFFLINE = "offline"
    const val MISCONFIGURED = "misconfigured"
    const val ERROR = "error"

    // Códigos de com.google.android.gms.common.api.CommonStatusCodes e ConnectionResult (os testes conferem
    // que são os mesmos números da biblioteca) e o de "tela fechada" do GoogleSignInStatusCodes.
    const val SERVICE_MISSING = 1
    const val SERVICE_VERSION_UPDATE_REQUIRED = 2
    const val SERVICE_DISABLED = 3
    const val SIGN_IN_REQUIRED = 4
    const val INVALID_ACCOUNT = 5
    const val RESOLUTION_REQUIRED = 6
    const val NETWORK_ERROR = 7
    const val SERVICE_INVALID = 9
    const val DEVELOPER_ERROR = 10
    const val TIMEOUT = 15
    const val CANCELED = 16
    const val API_NOT_CONNECTED = 17
    const val SIGN_IN_CANCELLED = 12501

    /** O próximo passo depois da resposta do Google Play services. */
    sealed interface Step {
        /** Há um token: entregar à interface. (Sem `data class`: o token não aparece num toString.) */
        class Deliver(val token: String) : Step

        /** O Google precisa mostrar a tela dele, e a pessoa pediu: abrir. */
        data object AskConsent : Step

        /** Acabou sem token, com este status. */
        data class Finish(val status: String) : Step
    }

    /**
     * Depois de `authorize()`: com uma tela a mostrar, ela só abre quando a pessoa tocou em conectar
     * (`interactive`); sem isso, a resposta é "precisa da tela", e nada aparece sozinho.
     */
    fun afterAuthorize(hasResolution: Boolean, accessToken: String?, interactive: Boolean): Step =
        when {
            hasResolution -> if (interactive) Step.AskConsent else Step.Finish(NEEDS_CONSENT)
            accessToken.isNullOrEmpty() -> Step.Finish(ERROR)
            else -> Step.Deliver(accessToken)
        }

    /** Depois da tela do Google: fechada sem concluir é "cancelled"; concluída, vale o token que veio. */
    fun afterConsent(completed: Boolean, accessToken: String?): Step =
        when {
            !completed -> Step.Finish(CANCELLED)
            accessToken.isNullOrEmpty() -> Step.Finish(ERROR)
            else -> Step.Deliver(accessToken)
        }

    /** O status para um erro do Google Play services (`ApiException.statusCode`; null se for outro erro). */
    fun failureStatus(statusCode: Int?): String =
        when (statusCode) {
            CANCELED, SIGN_IN_CANCELLED -> CANCELLED
            NETWORK_ERROR, TIMEOUT -> OFFLINE
            // O Google não reconhece o app: falta o cliente OAuth do Android (pacote + SHA-1) no Google Cloud.
            DEVELOPER_ERROR -> MISCONFIGURED
            SIGN_IN_REQUIRED, INVALID_ACCOUNT, RESOLUTION_REQUIRED -> NEEDS_CONSENT
            SERVICE_MISSING, SERVICE_VERSION_UPDATE_REQUIRED, SERVICE_DISABLED, SERVICE_INVALID, API_NOT_CONNECTED -> UNAVAILABLE
            else -> ERROR
        }

    // O nome do canal que a interface abre (TOKEN_CHANNEL_PATTERN em src/native/drive.js).
    private val CHANNEL = Regex("__dietDriveToken_[0-9a-f]{32}")

    fun isChannel(name: String?): Boolean = name != null && CHANNEL.matches(name)

    /**
     * O JavaScript que entrega o token à interface: chama a função de uso único que ela abriu em `window`.
     * Null se o nome do canal não tiver o formato combinado (nada é executado com um nome qualquer).
     * O token vai como texto JavaScript com tudo o que não é letra, número ou `._~+/=-` escapado, então
     * nenhum valor consegue sair das aspas.
     */
    fun deliveryScript(channel: String?, token: String): String? {
        if (channel == null || !isChannel(channel) || token.isEmpty()) return null
        return "(function(){var f=window[\"$channel\"];if(typeof f===\"function\")f(${jsString(token)});})()"
    }

    internal fun jsString(value: String): String =
        buildString(value.length + 2) {
            append('"')
            for (char in value) {
                val plain = char in 'a'..'z' || char in 'A'..'Z' || char in '0'..'9' || char in "._~+/=-"
                if (plain) append(char) else append("\\u").append(char.code.toString(16).padStart(4, '0'))
            }
            append('"')
        }
}
