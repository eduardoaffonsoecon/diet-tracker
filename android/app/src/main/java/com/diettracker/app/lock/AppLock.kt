package com.diettracker.app.lock

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.view.WindowManager
import androidx.annotation.MainThread
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.fragment.app.FragmentActivity
import com.getcapacitor.JSObject
import org.json.JSONObject

/**
 * Bloqueio do app: a pessoa confirma quem é com a digital, o rosto ou o bloqueio de tela do celular
 * (PIN, padrão ou senha) antes de ver o conteúdo.
 *
 * Quem confere é o Android (BiometricPrompt): o app só recebe "deu certo", "cancelou" ou "falhou" e
 * nunca vê nem guarda digitais, rostos ou senhas. As regras de quando bloquear ficam na interface
 * (src/lib/app-lock.js); aqui estão só as três peças nativas: a situação do aparelho, o pedido de
 * confirmação e a tela protegida (FLAG_SECURE).
 *
 * Nada do bloqueio depende de chave guardada no aparelho: depois de trocar de celular (ou de trocar
 * a digital pelo PIN), a confirmação continua funcionando com o que o aparelho tiver cadastrado.
 */
object AppLock {
    /**
     * Digital ou rosto (classes 2 e 3) e, como alternativa, o PIN, o padrão ou a senha do celular.
     *
     * É a única combinação com a credencial do aparelho aceita em todas as versões que o app atende
     * (API 26 a 37): BIOMETRIC_STRONG | DEVICE_CREDENTIAL não funciona nas APIs 28 e 29, e
     * DEVICE_CREDENTIAL sozinho só existe a partir da 30. Com a credencial permitida, o aviso não
     * pode ter botão negativo (setNegativeButtonText lançaria erro): o sistema põe o dele.
     */
    const val AUTHENTICATORS = Authenticators.BIOMETRIC_WEAK or Authenticators.DEVICE_CREDENTIAL

    private const val PREFS = "app_lock"
    private const val KEY_SECURE_SCREEN = "secure_screen"

    /**
     * Erros mais novos do aviso do sistema (android.hardware.biometrics.BiometricPrompt): sensor
     * desligado pela privacidade do aparelho e biometria desativada para apps. A biblioteca ainda
     * não os oferece como API pública, então os valores ficam aqui.
     */
    const val ERROR_SENSOR_PRIVACY_ENABLED = 18
    const val ERROR_NOT_ENABLED_FOR_APPS = 21

    const val DEFAULT_TITLE = "Desbloquear o Diet Tracker"
    const val DEFAULT_SUBTITLE = "Use sua digital, seu rosto ou o bloqueio de tela do celular"

    /** O aparelho consegue confirmar a identidade? `reason` diz por que não (contrato em src/native/index.js). */
    enum class Availability(val available: Boolean, val reason: String?) {
        AVAILABLE(true, null),

        /** Sem PIN, padrão ou senha (e, por isso, sem digital ou rosto): basta configurar um bloqueio de tela. */
        NO_SCREEN_LOCK(false, "no_screen_lock"),

        /** O Android diz que este aparelho ou esta versão não oferece esse tipo de confirmação. */
        UNSUPPORTED(false, "unsupported"),

        /** Há bloqueio de tela, mas a confirmação não está disponível agora (sensor ocupado, atualização pendente…). */
        UNAVAILABLE(false, "unavailable"),
        ;

        fun toJs(): JSObject = JSObject().put("available", available).put("reason", reason ?: JSONObject.NULL)
    }

    /** Resultado de um pedido de confirmação. `reason` detalha "failed" (e "cancelled", quando não houve aviso). */
    data class Outcome(val result: String, val reason: String? = null) {
        fun toJs(): JSObject = JSObject().put("result", result).put("reason", reason ?: JSONObject.NULL)

        companion object {
            val SUCCESS = Outcome("success")
            val CANCELLED = Outcome("cancelled")

            /** O app não estava na tela: o Android não mostraria o aviso (e não avisaria o app). */
            val BACKGROUND = Outcome("cancelled", "background")

            fun failed(reason: String) = Outcome("failed", reason)
        }
    }

    /**
     * Situação do aparelho a partir do código de BiometricManager.canAuthenticate(AUTHENTICATORS) e de
     * KeyguardManager.isDeviceSecure (há PIN, padrão ou senha?).
     *
     * Sem bloqueio de tela, o código varia conforme o Android e os sensores (NONE_ENROLLED, NO_HARDWARE,
     * HW_UNAVAILABLE…): o que decide é o aparelho não estar protegido, e o remédio é sempre o mesmo.
     */
    fun availability(canAuthenticate: Int, deviceSecure: Boolean): Availability =
        when {
            canAuthenticate == BiometricManager.BIOMETRIC_SUCCESS -> Availability.AVAILABLE
            canAuthenticate == BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED -> Availability.UNSUPPORTED
            !deviceSecure -> Availability.NO_SCREEN_LOCK
            else -> Availability.UNAVAILABLE
        }

    /** Resultado para um erro final do aviso (BiometricPrompt.AuthenticationCallback.onAuthenticationError). */
    fun outcomeOfError(errorCode: Int): Outcome =
        when (errorCode) {
            // A pessoa fechou o aviso, ou o sistema o fechou (app saiu da tela, outra confirmação começou).
            BiometricPrompt.ERROR_USER_CANCELED,
            BiometricPrompt.ERROR_NEGATIVE_BUTTON,
            BiometricPrompt.ERROR_CANCELED,
            -> Outcome.CANCELLED

            BiometricPrompt.ERROR_TIMEOUT -> Outcome.failed("timeout")
            BiometricPrompt.ERROR_LOCKOUT -> Outcome.failed("lockout")
            BiometricPrompt.ERROR_LOCKOUT_PERMANENT -> Outcome.failed("lockout_permanent")

            // Nada cadastrado: sem bloqueio de tela (a interface confere a situação do aparelho e desliga o bloqueio).
            BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL,
            BiometricPrompt.ERROR_NO_BIOMETRICS,
            -> Outcome.failed("no_screen_lock")

            BiometricPrompt.ERROR_HW_UNAVAILABLE,
            BiometricPrompt.ERROR_HW_NOT_PRESENT,
            BiometricPrompt.ERROR_SECURITY_UPDATE_REQUIRED,
            ERROR_SENSOR_PRIVACY_ENABLED,
            ERROR_NOT_ENABLED_FOR_APPS,
            -> Outcome.failed("unavailable")

            // ERROR_UNABLE_TO_PROCESS, ERROR_NO_SPACE, ERROR_VENDOR e códigos de versões futuras.
            else -> Outcome.failed("error")
        }

    fun status(context: Context): Availability {
        val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        return availability(
            BiometricManager.from(context).canAuthenticate(AUTHENTICATORS),
            keyguard?.isDeviceSecure == true,
        )
    }

    /**
     * Liga ou desliga FLAG_SECURE na janela: com ela, o Android esconde o conteúdo na lista de apps
     * recentes e bloqueia capturas e gravações de tela. A escolha fica guardada para
     * [restoreSecureScreen].
     */
    @MainThread
    fun setSecureScreen(activity: Activity, on: Boolean) {
        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putBoolean(KEY_SECURE_SCREEN, on) }
        applySecureScreen(activity, on)
    }

    /**
     * Ao criar a tela: repõe a proteção escolhida antes de o primeiro quadro aparecer. A interface só
     * consegue pedir depois de carregar, e até lá a janela ficaria sem a proteção.
     */
    @MainThread
    fun restoreSecureScreen(activity: Activity) {
        if (activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_SECURE_SCREEN, false)) {
            applySecureScreen(activity, true)
        }
    }

    private fun applySecureScreen(activity: Activity, on: Boolean) {
        if (on) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    /**
     * Um pedido de confirmação por vez, com a activity como dona do aviso.
     *
     * Todo pedido termina com um resultado: se chegar outro com o aviso ainda aberto, o anterior
     * termina como cancelado e a resposta do aviso vai para o novo (o AndroidX não abre um segundo
     * aviso, só troca quem recebe a resposta). Assim, uma resposta perdida nunca trava os pedidos seguintes.
     */
    class Prompter {
        private var pending: ((Outcome) -> Unit)? = null

        @MainThread
        fun authenticate(activity: FragmentActivity, title: String?, subtitle: String?, onResult: (Outcome) -> Unit) {
            pending?.let { superseded ->
                pending = null
                superseded(Outcome.CANCELLED)
            }
            // Depois de onStop, BiometricPrompt.authenticate só registra um erro no log e não chama ninguém.
            if (activity.isFinishing || activity.isDestroyed || activity.supportFragmentManager.isStateSaved) {
                onResult(Outcome.BACKGROUND)
                return
            }
            val finish = { outcome: Outcome ->
                if (pending === onResult) {
                    pending = null
                    onResult(outcome)
                }
            }
            pending = onResult
            try {
                val callback = object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = finish(Outcome.SUCCESS)

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = finish(outcomeOfError(errorCode))

                    // onAuthenticationFailed (digital não reconhecida) não encerra nada: o aviso continua aberto.
                }
                val info = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title?.takeIf { it.isNotBlank() } ?: DEFAULT_TITLE)
                    .setSubtitle(subtitle?.takeIf { it.isNotBlank() } ?: DEFAULT_SUBTITLE)
                    .setAllowedAuthenticators(AUTHENTICATORS)
                    // Rosto reconhecido já desbloqueia, sem um toque a mais em "Confirmar".
                    .setConfirmationRequired(false)
                    .build()
                BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback).authenticate(info)
            } catch (_: RuntimeException) {
                // Opções recusadas pelo AndroidX nesta versão do Android, ou a tela foi destruída no meio.
                finish(Outcome.failed("error"))
            }
        }
    }
}
