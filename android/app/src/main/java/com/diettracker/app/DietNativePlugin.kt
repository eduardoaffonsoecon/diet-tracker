package com.diettracker.app

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.net.toUri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import com.diettracker.app.auth.CloudAuth
import com.diettracker.app.auth.CloudSession
import com.diettracker.app.drive.DriveAuth
import com.diettracker.app.drive.DriveAuthLogic
import com.diettracker.app.haptics.HapticKind
import com.diettracker.app.haptics.Haptics
import com.diettracker.app.health.HealthDay
import com.diettracker.app.health.HealthHeart
import com.diettracker.app.health.HealthLink
import com.diettracker.app.health.HealthSteps
import com.diettracker.app.lock.AppLock
import com.diettracker.app.log.LogNotifier
import com.diettracker.app.log.LogPlan
import com.diettracker.app.log.LogReminderStore
import com.diettracker.app.log.LogReminders
import com.diettracker.app.log.SyncTarget
import com.diettracker.app.shortcuts.AppShortcuts
import com.diettracker.app.update.AppSignature
import com.diettracker.app.update.ExternalLinks
import com.diettracker.app.widget.TodayWidget
import com.diettracker.app.widget.TodayWidgetStore
import com.diettracker.app.widget.WeekWidgetLogic
import com.diettracker.app.widget.WidgetData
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
import com.google.android.gms.common.api.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeParseException

/**
 * Ponte nativa do Áureo, usada por src/native/index.js (registerPlugin('DietNative')):
 * passos, sono, exercício, peso e batimentos do Health Connect, permissão de notificações, lembretes de
 * caminhada, o lembrete de registro (com o evento "openRegister" ao tocar nele), o bloqueio do app
 * (digital, rosto ou bloqueio de tela do celular, em lock/AppLock.kt), o apoio ao aviso de
 * atualização (assinatura do app instalado e abertura do download no navegador), a autorização do
 * Google Drive para o backup (drive/DriveAuth.kt), os dados dos widgets (widget/TodayWidget.kt e
 * widget/WeekWidget.kt), os atalhos do ícone do app (o evento "appShortcut", shortcuts/AppShortcuts.kt)
 * e o retorno tátil (haptics/Haptics.kt).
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
        LogNotifier.ensureChannel(context)
        LogReminders.apply(context, LogReminderStore.loadPlan(context), catchUp = true)
        // O app foi aberto pelo lembrete de registro, pelo widget ou por um atalho do ícone: o JavaScript
        // recebe o evento quando começar a ouvir.
        activity?.intent?.let(::forwardLaunch)
        // Bloqueio do app com "ocultar nos apps recentes": a janela já nasce protegida.
        activity?.let { screen -> screen.runOnUiThread { AppLock.restoreSecureScreen(screen) } }
        // A tela de permissão do Google (backup no Drive) devolve o resultado por aqui. O registro precisa
        // acontecer antes de a activity começar, por isso é feito já, e não no primeiro pedido.
        driveConsent = bridge.registerForActivityResult(
            ActivityResultContracts.StartIntentSenderForResult(),
            ::onDriveConsentResult,
        )
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        forwardLaunch(intent)
    }

    /**
     * O que o toque que abriu o app (ou o trouxe de volta) pede: o dia do lembrete de registro ou do widget
     * ("openRegister") e o destino de um atalho do ícone ("appShortcut", shortcuts/AppShortcuts.kt).
     */
    private fun forwardLaunch(intent: Intent) {
        val date = intent.getStringExtra(LogReminders.EXTRA_OPEN_REGISTER)
        val shortcut = AppShortcuts.Target.of(intent.getStringExtra(AppShortcuts.EXTRA_TARGET))
        // Tirados do intent para não repetir quando a tela for recriada (rotação, tema).
        intent.removeExtra(LogReminders.EXTRA_OPEN_REGISTER)
        intent.removeExtra(AppShortcuts.EXTRA_TARGET)
        // Reaberto pela lista de apps recentes: o sistema devolve o intent de um toque que já foi atendido.
        if (AppShortcuts.isFromRecents(intent.flags)) return
        if (date != null) notifyListeners(OPEN_REGISTER, JSObject().put("date", date), true)
        if (shortcut != null) notifyListeners(AppShortcuts.EVENT, JSObject().put("target", shortcut.js), true)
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

    // ---- Sono, exercício, peso e batimentos (pedido incremental, só quando a pessoa pede) --------

    @PluginMethod
    fun getHealthPermissions(call: PluginCall) {
        launch(call) { call.resolve(permissionsResult(grantedHealthPermissions())) }
    }

    @PluginMethod
    fun requestHealthPermissions(call: PluginCall) {
        val array = call.getArray("types")
        val types = (0 until (array?.length() ?: 0)).mapNotNull { array?.optString(it) }
        val wanted = types.mapNotNull { HealthDay.TYPES[it] }.toSet()
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            if (client == null || wanted.isEmpty()) {
                call.resolve(permissionsResult(grantedHealthPermissions()))
                return@launch
            }
            val granted = client.permissionController.getGrantedPermissions()
            val missing = wanted - granted
            if (missing.isEmpty()) {
                call.resolve(permissionsResult(granted))
                return@launch
            }
            // Só o que falta: o que já foi concedido (os passos) continua como está.
            val intent = PermissionController.createRequestPermissionResultContract(HealthSteps.PROVIDER_PACKAGE)
                .createIntent(context, missing)
            startActivityForResult(call, intent, "onHealthPermissionsResult")
        }
    }

    @ActivityCallback
    fun onHealthPermissionsResult(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        if (call == null) return
        // Concessão parcial é normal (sono sim, peso não): devolve o que está permitido agora.
        launch(call) {
            try {
                call.resolve(permissionsResult(grantedHealthPermissions()))
            } finally {
                bridge.releaseCall(call)
            }
        }
    }

    @PluginMethod
    fun readDaySummary(call: PluginCall) {
        val date = parseDate(call.getString("date"))
        if (date == null) {
            call.reject("Data inválida: use AAAA-MM-DD.", "INVALID_DATE")
            return
        }
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            if (client == null) {
                call.resolve(HealthDay.Summary.EMPTY.toJs())
                return@launch
            }
            val granted = client.permissionController.getGrantedPermissions()
            call.resolve(HealthDay.read(client, date, ZoneId.systemDefault(), granted).toJs())
        }
    }

    /** Para cada tipo, se o app pode ler e de quando é o último dado que chegou (health/HealthLink.kt). */
    @PluginMethod
    fun getHealthLink(call: PluginCall) {
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            val types = client?.let { HealthLink.read(it, grantedHealthPermissions(), Instant.now()) } ?: JSObject()
            call.resolve(
                JSObject().put("samsungHealth", HealthLink.isSamsungHealthInstalled(context)).put("types", types),
            )
        }
    }

    @PluginMethod
    fun openSamsungHealth(call: PluginCall) {
        if (startFirst(HealthLink.openIntents(context))) {
            call.resolve()
        } else {
            call.reject("Não foi possível abrir o Samsung Health.", "UNAVAILABLE")
        }
    }

    private suspend fun grantedHealthPermissions(): Set<String> =
        HealthSteps.clientOrNull(context)?.permissionController?.getGrantedPermissions() ?: emptySet()

    private fun permissionsResult(granted: Set<String>): JSObject {
        val result = JSObject()
        HealthDay.TYPES.forEach { (type, permission) -> result.put(type, permission in granted) }
        return result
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
                    // Android 14+: direto nas permissões do Áureo dentro do Health Connect ou, com
                    // app = "samsung", nas do Samsung Health (quem grava os dados do relógio).
                    val target = if (call.getString("app") == "samsung") HealthLink.SAMSUNG_HEALTH else context.packageName
                    add(
                        Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS")
                            .putExtra(Intent.EXTRA_PACKAGE_NAME, target),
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
            TodayWidget.update(context) // o app leu os passos agora: o widget acompanha
        }
    }

    @PluginMethod
    fun readDailyHeartRate(call: PluginCall) {
        val start = parseDate(call.getString("start"))
        val end = parseDate(call.getString("end"))
        if (start == null || end == null || end.isBefore(start)) {
            call.reject("Período inválido: use datas AAAA-MM-DD, com o início antes do fim.", "INVALID_RANGE")
            return
        }
        launch(call) {
            val days = JSObject()
            // Permissão opcional: sem ela (ou sem o Health Connect), devolve vazio, sem erro.
            val client = HealthSteps.clientOrNull(context)
            if (client != null && HealthHeart.READ_HEART_RATE in client.permissionController.getGrantedPermissions()) {
                HealthHeart.readDaily(client, start, end).forEach { (date, day) -> days.put(date, day.toJs()) }
            }
            call.resolve(JSObject().put("days", days))
        }
    }

    @PluginMethod
    fun readSleepNights(call: PluginCall) {
        val start = parseDate(call.getString("start"))
        val end = parseDate(call.getString("end"))
        if (start == null || end == null || end.isBefore(start)) {
            call.reject("Período inválido: use datas AAAA-MM-DD, com o início antes do fim.", "INVALID_RANGE")
            return
        }
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            val nights = if (client != null && HealthDay.READ_SLEEP in client.permissionController.getGrantedPermissions()) {
                HealthDay.readNights(client, start, end, ZoneId.systemDefault())
            } else {
                JSObject()
            }
            call.resolve(JSObject().put("nights", nights))
        }
    }

    @PluginMethod
    fun readHeartDetails(call: PluginCall) {
        val array = call.getArray("dates")
        val dates = (0 until (array?.length() ?: 0)).mapNotNull { parseDate(array?.optString(it)) }.distinct()
        launch(call) {
            val client = HealthSteps.clientOrNull(context)
            val granted = client?.permissionController?.getGrantedPermissions().orEmpty()
            val days = if (client != null && HealthHeart.READ_HEART_RATE in granted) {
                HealthHeart.readDetails(client, dates, exercises = HealthDay.READ_EXERCISE in granted)
            } else {
                JSObject()
            }
            call.resolve(JSObject().put("days", days))
        }
    }

    // ---- Notificações ---------------------------------------------------------------------------

    @PluginMethod
    fun getNotificationStatus(call: PluginCall) {
        call.resolve(statusResult(notificationStatus(channelOf(call))))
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
        val channel = channelOf(call)
        if (notificationStatus(channel) == "denied") startFirst(listOf(notificationSettingsIntent(channel), appDetailsIntent()))
        call.resolve(statusResult(notificationStatus(channelOf(call))))
    }

    @PermissionCallback
    fun onNotificationPermissionResult(call: PluginCall) {
        call.resolve(statusResult(notificationStatus(channelOf(call))))
    }

    /** O canal da pergunta: o do lembrete de registro ("log") ou, sem nada, o da caminhada. */
    private fun channelOf(call: PluginCall) =
        if (call.getString("channel") == "log") LogNotifier.CHANNEL_ID else WalkNotifier.CHANNEL_ID

    private fun notificationStatus(channel: String): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            when (getPermissionState(NOTIFICATIONS)) {
                PermissionState.GRANTED -> Unit
                PermissionState.DENIED -> return "denied"
                else -> return "prompt"
            }
        }
        return if (WalkNotifier.canPost(context) && !WalkNotifier.isChannelBlocked(context, channel)) "granted" else "denied"
    }

    // ---- Aviso de atualização --------------------------------------------------------------------

    @PluginMethod
    fun getSigningDigest(call: PluginCall) {
        // Sem a chave "sha256" quando o sistema não informa a assinatura: a interface trata como desconhecida.
        call.resolve(JSObject().put("sha256", AppSignature.sha256(context)))
    }

    @PluginMethod
    fun openUrl(call: PluginCall) {
        val url = ExternalLinks.httpsUrl(call.getString("url"))
        if (url == null) {
            call.reject("Endereço inválido: só links https podem ser abertos.", "INVALID_URL")
            return
        }
        if (startFirst(ExternalLinks.browserIntents(url.toUri()))) {
            call.resolve()
        } else {
            call.reject("Não foi possível abrir o navegador.", "UNAVAILABLE")
        }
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

    // ---- Lembrete de registro --------------------------------------------------------------------

    @PluginMethod
    fun scheduleLogReminder(call: PluginCall) {
        val plan = LogPlan.fromJson(call.data)
        if (plan == null) {
            call.reject("Lembrete inválido: o horário deve estar no formato HH:MM.", "INVALID_PLAN")
            return
        }
        val previous = LogReminderStore.loadPlan(context)
        LogReminderStore.savePlan(context, plan)
        LogNotifier.ensureChannel(context)
        val scheduled = LogReminders.apply(context, plan, catchUp = plan.sameAlarm(previous))
        call.resolve(JSObject().put("scheduled", scheduled))
    }

    @PluginMethod
    fun setLoggedDays(call: PluginCall) {
        val array = call.getArray("dates")
        val dates = (0 until (array?.length() ?: 0)).mapNotNull { array?.optString(it) }
        LogReminderStore.saveLoggedDays(context, dates)
        TodayWidget.update(context)
        call.resolve()
    }

    // ---- Widgets da tela inicial (widget/TodayWidget.kt e widget/WeekWidget.kt) ---------------------

    @PluginMethod
    fun setWidgetData(call: PluginCall) {
        // Os dias da semana do widget Semana: um app antigo não manda, e o widget mostra a semana vazia.
        val days = call.getObject("dietDays")
        val dietDays = WeekWidgetLogic.dietDays(days?.keys()?.asSequence()?.associateWith { days.opt(it) })
        val data = WidgetData.of(call.getString("date"), call.getInt("streak"), call.getInt("stepGoal"), dietDays)
        if (data == null) {
            call.reject("Dados do widget inválidos.", "INVALID_WIDGET_DATA")
            return
        }
        TodayWidgetStore.saveData(context, data)
        TodayWidget.update(context)
        call.resolve()
    }

    @PluginMethod
    fun setSyncTarget(call: PluginCall) {
        val target = SyncTarget.of(call.getString("databaseUrl"), call.getString("userId"))
        if (target == null) {
            call.reject("Destino inválido: databaseUrl deve começar com http(s):// e userId não pode ser vazio.", "INVALID_TARGET")
            return
        }
        LogReminderStore.saveSyncTarget(context, target)
        call.resolve()
    }

    // ---- Bloqueio do app (lock/AppLock.kt) --------------------------------------------------------

    private val lockPrompter = AppLock.Prompter()

    @PluginMethod
    fun getDeviceLockStatus(call: PluginCall) {
        call.resolve(AppLock.status(context).toJs())
    }

    @PluginMethod
    fun authenticateWithDevice(call: PluginCall) {
        // O aviso do sistema precisa da activity e da thread principal.
        activity.runOnUiThread {
            lockPrompter.authenticate(activity, call.getString("title"), call.getString("subtitle")) { outcome ->
                call.resolve(outcome.toJs())
            }
        }
    }

    @PluginMethod
    fun setSecureScreen(call: PluginCall) {
        val on = call.getBoolean("enabled", false) == true
        activity.runOnUiThread {
            AppLock.setSecureScreen(activity, on)
            call.resolve()
        }
    }

    // ---- Login -----------------------------------------------------------------------------------

    /** Sessão do login vinda do app (`{ session: { apiKey, tokenUrl, refreshToken } }`), ou `session: null` ao sair. */
    @PluginMethod
    fun setCloudAuth(call: PluginCall) {
        CloudAuth.setSession(context, CloudSession.fromJson(call.data.optJSONObject("session")))
        call.resolve()
    }

    // ---- Backup no Google Drive (drive/DriveAuth.kt) ----------------------------------------------

    private var driveConsent: ActivityResultLauncher<IntentSenderRequest>? = null

    /** O pedido que espera a tela de permissão do Google: a chamada e o canal por onde o token vai. */
    private var pendingDriveConsent: Pair<PluginCall, String>? = null

    /** O último token entregue, só na memória: é o que clearDriveToken tira do Google Play services. */
    private var lastDriveToken: String? = null

    /**
     * `{ interactive, channel }` → `{ status }`. O token de acesso nunca vai no resultado: é entregue à
     * interface pela função de uso único `channel` (src/native/drive.js). A tela do Google só abre com
     * `interactive` true. Nunca rejeita por falha do Google: o motivo vem em `status`.
     */
    @PluginMethod
    fun authorizeDrive(call: PluginCall) {
        val interactive = call.getBoolean("interactive", false) == true
        val channel = call.getString("channel")
        if (channel == null || !DriveAuthLogic.isChannel(channel)) {
            call.reject("Canal inválido.", "INVALID_CHANNEL")
            return
        }
        val screen = activity
        if (screen == null || !DriveAuth.playServicesAvailable(context)) {
            call.resolve(statusResult(DriveAuthLogic.UNAVAILABLE))
            return
        }
        try {
            DriveAuth.client(screen).authorize(DriveAuth.request())
                .addOnSuccessListener { result ->
                    val step = DriveAuthLogic.afterAuthorize(result.hasResolution(), result.accessToken, interactive)
                    finishDriveStep(call, channel, step, result.pendingIntent)
                }
                .addOnFailureListener { error -> call.resolve(statusResult(driveFailure(error))) }
        } catch (error: RuntimeException) {
            call.resolve(statusResult(driveFailure(error)))
        }
    }

    private fun finishDriveStep(call: PluginCall, channel: String, step: DriveAuthLogic.Step, consent: PendingIntent?) {
        when (step) {
            is DriveAuthLogic.Step.Deliver -> deliverDriveToken(call, channel, step.token)
            is DriveAuthLogic.Step.Finish -> call.resolve(statusResult(step.status))
            DriveAuthLogic.Step.AskConsent -> openDriveConsent(call, channel, consent)
        }
    }

    private fun openDriveConsent(call: PluginCall, channel: String, consent: PendingIntent?) {
        val launcher = driveConsent
        if (consent == null || launcher == null) {
            call.resolve(statusResult(DriveAuthLogic.ERROR))
            return
        }
        // Uma tela por vez: um pedido anterior ainda aberto termina como fechado.
        pendingDriveConsent?.first?.resolve(statusResult(DriveAuthLogic.CANCELLED))
        pendingDriveConsent = call to channel
        try {
            launcher.launch(IntentSenderRequest.Builder(consent.intentSender).build())
        } catch (_: ActivityNotFoundException) {
            failDriveConsent(call)
        } catch (_: IntentSender.SendIntentException) {
            failDriveConsent(call)
        } catch (_: IllegalStateException) {
            failDriveConsent(call)
        }
    }

    private fun failDriveConsent(call: PluginCall) {
        pendingDriveConsent = null
        call.resolve(statusResult(DriveAuthLogic.ERROR))
    }

    private fun onDriveConsentResult(result: ActivityResult) {
        val (call, channel) = pendingDriveConsent ?: return
        pendingDriveConsent = null
        val screen = activity
        val data = result.data
        try {
            val completed = result.resultCode == Activity.RESULT_OK && data != null && screen != null
            val token = if (completed) DriveAuth.client(screen!!).getAuthorizationResultFromIntent(data).accessToken else null
            finishDriveStep(call, channel, DriveAuthLogic.afterConsent(completed, token), null)
        } catch (error: RuntimeException) {
            call.resolve(statusResult(driveFailure(error)))
        } catch (error: ApiException) {
            call.resolve(statusResult(driveFailure(error)))
        }
    }

    // Só o status sai daqui: nem a mensagem do erro nem o token vão para o log ou para a interface.
    private fun driveFailure(error: Exception): String = DriveAuthLogic.failureStatus((error as? ApiException)?.statusCode)

    private fun deliverDriveToken(call: PluginCall, channel: String, token: String) {
        val script = DriveAuthLogic.deliveryScript(channel, token)
        if (script == null) {
            call.resolve(statusResult(DriveAuthLogic.ERROR))
            return
        }
        lastDriveToken = token
        // Primeiro o token chega ao canal; só então a chamada responde, e a interface o recolhe.
        bridge.eval(script) { call.resolve(statusResult(DriveAuthLogic.GRANTED)) }
    }

    /** Depois de um 401 do Drive, ou ao desconectar: o Google Play services esquece o token guardado. */
    @PluginMethod
    fun clearDriveToken(call: PluginCall) {
        val token = lastDriveToken
        lastDriveToken = null
        val screen = activity
        if (token == null || screen == null || !DriveAuth.playServicesAvailable(context)) {
            call.resolve()
            return
        }
        try {
            DriveAuth.client(screen).clearToken(DriveAuth.clearRequest(token)).addOnCompleteListener { call.resolve() }
        } catch (_: RuntimeException) {
            call.resolve()
        }
    }

    // ---- Retorno tátil (haptics/Haptics.kt) -------------------------------------------------------

    /**
     * `{ kind }` → `{ performed }`. O retorno tátil do toque, pela própria tela: sem a permissão VIBRATE e
     * de acordo com o ajuste de vibração do sistema. `performed` diz só que o pedido chegou ao sistema.
     */
    @PluginMethod
    fun haptic(call: PluginCall) {
        val kind = HapticKind.of(call.getString("kind"))
        if (kind == null) {
            call.reject("Tipo de retorno tátil inválido.", "INVALID_HAPTIC")
            return
        }
        // A tela só responde na thread principal.
        activity.runOnUiThread {
            val view = bridge?.webView ?: activity?.window?.decorView
            call.resolve(JSObject().put("performed", view != null && Haptics.perform(view, kind)))
        }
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

    private fun notificationSettingsIntent(channel: String) =
        if (WalkNotifier.isChannelBlocked(context, channel)) {
            Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                .putExtra(Settings.EXTRA_CHANNEL_ID, channel)
        } else {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        }

    companion object {
        const val NOTIFICATIONS = "notifications"
        const val OPEN_REGISTER = "openRegister"
    }
}
