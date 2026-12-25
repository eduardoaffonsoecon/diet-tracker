package com.diettracker.app.shortcuts

import android.app.Activity
import android.app.ActivityOptions
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.window.SplashScreen
import com.diettracker.app.MainActivity

/**
 * Atalhos do ícone do app: tocar e segurar o ícone na tela inicial mostra "Registrar hoje", "Foto do
 * dia" e "Relatório". São atalhos estáticos, declarados em res/xml/shortcuts.xml: existem desde a
 * instalação, antes de o app ser aberto pela primeira vez.
 *
 * O caminho de um toque: o atalho abre a [ShortcutActivity], que abre (ou traz de volta) a tela do app
 * com o destino no extra [EXTRA_TARGET]; o DietNativePlugin tira o extra e avisa a interface com o
 * evento [EVENT] (src/native/index.js, onAppShortcut), que troca de tela. O bloqueio do app continua
 * valendo: a interface só aparece depois da confirmação.
 */
object AppShortcuts {
    /** Extra do intent da tela do app: o destino do atalho tocado ([Target.js]). */
    const val EXTRA_TARGET = "com.diettracker.app.extra.SHORTCUT"

    /** Evento do plugin para a interface, com `{ target }`. */
    const val EVENT = "appShortcut"

    /**
     * Os atalhos, na ordem em que aparecem.
     *
     * @property id o `shortcutId` em shortcuts.xml.
     * @property action a ação do intent em shortcuts.xml.
     * @property js o destino que a interface recebe.
     */
    enum class Target(val id: String, val action: String, val js: String) {
        /** Registrar hoje: o Registrar, no dia de hoje. */
        REGISTER("register", "com.diettracker.app.action.SHORTCUT_REGISTER", "register"),

        /** Fotos de progresso: o Registrar de hoje, com o cartão de fotos à vista. */
        PHOTO("photo", "com.diettracker.app.action.SHORTCUT_PHOTO", "photo"),

        /** Relatório. */
        REPORT("report", "com.diettracker.app.action.SHORTCUT_REPORT", "report"),
        ;

        companion object {
            /** O atalho de uma ação de shortcuts.xml, ou null se a ação não é de um atalho. */
            fun ofAction(action: String?): Target? = entries.firstOrNull { it.action == action }

            /** O atalho de um destino guardado em [EXTRA_TARGET], ou null. */
            fun of(js: String?): Target? = entries.firstOrNull { it.js == js }
        }
    }

    /**
     * O intent é o de um toque antigo, devolvido pelo sistema ao reabrir o app pela lista de apps
     * recentes? Nesse caso o toque já foi atendido e não se repete.
     */
    fun isFromRecents(intentFlags: Int): Boolean = intentFlags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
}

/**
 * Recebe o toque em um atalho e o repassa à tela do app. Não mostra nada e termina na hora.
 *
 * Existe porque o Android abre um atalho estático limpando a tarefa da activity de destino: apontado
 * direto para a MainActivity, o atalho recarregaria o app inteiro a cada toque, perdendo o que estava
 * sendo preenchido. Daqui, com outra tarefa (taskAffinity vazio no manifesto), a tela do app só é
 * trazida de volta e recebe o destino. É o caminho que a documentação dos atalhos indica.
 */
class ShortcutActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Recriada pelo sistema, o toque já foi repassado.
        if (savedInstanceState == null) openApp(AppShortcuts.Target.ofAction(intent?.action))
        // Uma activity sem tela (Theme.NoDisplay) precisa terminar antes de aparecer.
        finish()
    }

    /** Abre a tela do app, como o toque no ícone; com [target], leva o destino do atalho. */
    private fun openApp(target: AppShortcuts.Target?) {
        val launch = packageManager.getLaunchIntentForPackage(packageName) ?: Intent(this, MainActivity::class.java)
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        target?.let { launch.putExtra(AppShortcuts.EXTRA_TARGET, it.js) }
        try {
            startActivity(launch, splashWithIcon())
        } catch (_: ActivityNotFoundException) {
            // A tela do app não existe neste build: não há o que abrir.
        }
    }

    /**
     * No Android 13+, o sistema só mostra a marca na abertura quando o app é aberto pela tela inicial;
     * aberto por outra activity, mostra a tela vazia. Este pedido mantém a marca também pelo atalho.
     */
    private fun splashWithIcon(): Bundle? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ActivityOptions.makeBasic().setSplashScreenStyle(SplashScreen.SPLASH_SCREEN_STYLE_ICON).toBundle()
        } else {
            null
        }
}
