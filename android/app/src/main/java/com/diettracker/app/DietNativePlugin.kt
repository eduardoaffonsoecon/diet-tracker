package com.diettracker.app

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.net.toUri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import com.diettracker.app.auth.CloudAuth
import com.diettracker.app.auth.CloudSession
import com.diettracker.app.health.HealthSteps
import com.diettracker.app.walk.WalkNotifier
import com.diettracker.app.walk.WalkPlan
import com.diettracker.app.walk.WalkPlanStore
import com.diettracker.app.walk.WalkReminders
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeParseException

/**
 * Ponte nativa do Diet Tracker, usada por src/native/index.js (registerPlugin('DietNative')):
 * passos do Health Connect, permissão de notificações e lembretes de caminhada.
 */
@CapacitorPlugin(
    name = "DietNative",
    permissions = [Permission(alias = DietNativePlugin.NOTIFICATIONS, strings = [Manifest.permission.POST_NOTIFICATIONS])],
)
class DietNativePlugin : Plugin() {
    private val scope = MainScope()

    override fun load() {
        WalkNotifier.ensureChannel(context)
        // Os alarmes somem se a permissão de alarmes exatos for retirada ou se o app for forçado a parar:
        // cada abertura do app os recria a partir do plano salvo (sem perder um lembrete de agora há pouco
        // que o sistema ainda não entregou).
        WalkReminders.apply(context, WalkPlanStore.load(context), catchUp = true)
    }

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    // ---- Health Connect -------------------------------------------------------------------------

    @PluginMethod
    fun getHealthStatus(call: PluginCall) {
        launch(call) { call.resolve(statusResult(HealthSteps.status(context).js)) }
    }

    @PluginMethod
    fun requestHealthPermission(call: PluginCall) {
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            if (client == null) {
                call.resolve(statusResult(HealthSteps.status(context).js))
                return@launch
            }
            val wanted = HealthSteps.permissionsToRequest(client)
            if (client.permissionController.getGrantedPermissions().containsAll(wanted)) {
                call.resolve(statusResult(HealthSteps.Status.GRANTED.js))
                return@launch
            }
            // O contrato do Health Connect monta o pedido certo para cada versão do Android
            // (app do Health Connect até o 13; tela de permissões do sistema no 14+).
            val intent = PermissionController.createRequestPermissionResultContract(HealthSteps.PROVIDER_PACKAGE)
                .createIntent(context, wanted)
            startActivityForResult(call, intent, "onHealthPermissionResult")
        }
    }

    @ActivityCallback
    fun onHealthPermissionResult(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        if (call == null) return
        // O resultado do pedido não diz o que já estava concedido: consulta de novo.
        launch(call) {
            try {
                call.resolve(statusResult(HealthSteps.status(context).js))
            } finally {
                // startActivityForResult guardou a chamada no bridge; já respondida, ela pode ser liberada.
                bridge.releaseCall(call)
            }
        }
    }

    @PluginMethod
    fun openHealthSettings(call: PluginCall) {
        val reason = HealthSteps.unavailableReason(context)
        val intents = when (reason) {
            HealthSteps.Status.NOT_INSTALLED, HealthSteps.Status.NEEDS_UPDATE -> listOf(
                // Play Store direto na instalação/atualização do Health Connect, com a volta para o app.
                Intent(Intent.ACTION_VIEW)
                    .setPackage("com.android.vending")
                    .setData("market://details?id=${HealthSteps.PROVIDER_PACKAGE}&url=healthconnect%3A%2F%2Fonboarding".toUri())
                    .putExtra("overlay", true)
                    .putExtra("callerId", context.packageName),
                Intent(Intent.ACTION_VIEW, "https://play.google.com/store/apps/details?id=${HealthSteps.PROVIDER_PACKAGE}".toUri()),
            )
            else -> buildList {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    // Android 14+: direto nas permissões do Diet Tracker dentro do Health Connect.
                    add(
                        Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS")
                            .putExtra(Intent.EXTRA_PACKAGE_NAME, context.packageName),
                    )
                }
                add(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
                add(HealthConnectClient.getHealthConnectManageDataIntent(context, HealthSteps.PROVIDER_PACKAGE))
                add(appDetailsIntent())
            }
        }
        if (startFirst(intents)) call.resolve() else call.reject("Não foi possível abrir o Health Connect.", "UNAVAILABLE")
    }

    @PluginMethod
    fun readDailySteps(call: PluginCall) {
        val start = parseDate(call.getString("start"))
        val end = parseDate(call.getString("end"))
        if (start == null || end == null || end.isBefore(start)) {
            call.reject("Período inválido: use datas AAAA-MM-DD, com o início antes do fim.", "INVALID_RANGE")
            return
        }
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            // Sem Health Connect ou sem permissão não há o que ler: devolve vazio, sem erro.
            if (client == null || HealthSteps.status(context) != HealthSteps.Status.GRANTED) {
                call.resolve(JSObject().put("days", JSObject()))
                return@launch
            }
            val days = JSObject()
            HealthSteps.readDailySteps(client, start, end).forEach { (date, steps) -> days.put(date, steps) }
            call.resolve(JSObject().put("days", days))
        }
    }

    // ---- Notificações ---------------------------------------------------------------------------

    @PluginMethod
    fun getNotificationStatus(call: PluginCall) {
        call.resolve(statusResult(notificationStatus()))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        WalkNotifier.ensureChannel(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            when (getPermissionState(NOTIFICATIONS)) {
                PermissionState.PROMPT, PermissionState.PROMPT_WITH_RATIONALE -> {
                    requestPermissionForAlias(NOTIFICATIONS, call, "onNotificationPermissionResult")
                    return
                }
                else -> Unit
            }
        }
        // Já negada de vez, ou desligada nos ajustes: o Android não mostra mais o pedido, então abre os ajustes.
        if (notificationStatus() == "denied") startFirst(listOf(notificationSettingsIntent(), appDetailsIntent()))
        call.resolve(statusResult(notificationStatus()))
    }

    @PermissionCallback
    fun onNotificationPermissionResult(call: PluginCall) {
        call.resolve(statusResult(notificationStatus()))
    }

    private fun notificationStatus(): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            when (getPermissionState(NOTIFICATIONS)) {
                PermissionState.GRANTED -> Unit
                PermissionState.DENIED -> return "denied"
                else -> return "prompt"
            }
        }
        return if (WalkNotifier.canPost(context) && !WalkNotifier.isChannelBlocked(context)) "granted" else "denied"
    }

    // ---- Lembretes de caminhada ------------------------------------------------------------------

    @PluginMethod
    fun scheduleWalkReminders(call: PluginCall) {
        val plan = WalkPlan.fromJson(call.data)
        if (plan == null) {
            call.reject("Plano inválido: o horário deve estar no formato HH:MM.", "INVALID_PLAN")
            return
        }
        val previous = WalkPlanStore.load(context)
        WalkPlanStore.save(context, plan)
        // O app manda o plano a cada abertura e a cada mudança da meta: se os alarmes são os mesmos, um
        // lembrete de hoje ainda não entregue continua valendo.
        val scheduled = WalkReminders.apply(context, plan, catchUp = plan.sameAlarms(previous))
        launch(call) {
            call.resolve(
                JSObject()
                    .put("scheduled", scheduled)
                    .put("conditional", HealthSteps.canReadInBackground(context)),
            )
        }
    }

    // ---- Login -----------------------------------------------------------------------------------

    /** Sessão do login vinda do app (`{ session: { apiKey, tokenUrl, refreshToken } }`), ou `session: null` ao sair. */
    @PluginMethod
    fun setCloudAuth(call: PluginCall) {
        CloudAuth.setSession(context, CloudSession.fromJson(call.data.optJSONObject("session")))
        call.resolve()
    }

    // ---- Apoio ----------------------------------------------------------------------------------

    private fun launch(call: PluginCall, block: suspend CoroutineScope.() -> Unit) {
        scope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: SecurityException) {
                call.reject(e.message ?: "Permissão negada pelo Health Connect.", "NOT_ALLOWED", e)
            } catch (e: Exception) {
                call.reject(e.message ?: "Erro no app Android.", "NATIVE_ERROR", e)
            }
        }
    }

    private fun statusResult(status: String) = JSObject().put("status", status)

    private fun parseDate(value: String?): LocalDate? =
        try {
            value?.trim()?.take(10)?.let(LocalDate::parse)
        } catch (_: DateTimeParseException) {
            null
        }

    private fun startFirst(intents: List<Intent>): Boolean {
        for (intent in intents) {
            try {
                activity.startActivity(intent)
                return true
            } catch (_: ActivityNotFoundException) {
            } catch (_: SecurityException) {
            }
        }
        return false
    }

    private fun appDetailsIntent() =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))

    private fun notificationSettingsIntent() =
        if (WalkNotifier.isChannelBlocked(context)) {
            Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                .putExtra(Settings.EXTRA_CHANNEL_ID, WalkNotifier.CHANNEL_ID)
        } else {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        }

    companion object {
        const val NOTIFICATIONS = "notifications"
    }
}
