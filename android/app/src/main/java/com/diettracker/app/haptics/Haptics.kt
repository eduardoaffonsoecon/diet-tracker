package com.diettracker.app.haptics

import android.view.View
import androidx.core.view.HapticFeedbackConstantsCompat
import androidx.core.view.ViewCompat

/**
 * Os retornos táteis que a interface pede (src/lib/haptics.js), cada um com a constante do Android
 * que diz o que o toque significa. O aparelho escolhe a vibração de cada uma.
 *
 * @property js o nome usado pela interface.
 * @property constant a constante de HapticFeedbackConstants (API 23 a 34, conforme o caso).
 */
enum class HapticKind(val js: String, val constant: Int) {
    /** Toque leve: excluir, desfazer, disparar a câmera. */
    TAP("tap", HapticFeedbackConstantsCompat.CONTEXT_CLICK),

    /** Um interruptor ou um botão de escolha ligou. */
    TOGGLE_ON("toggleOn", HapticFeedbackConstantsCompat.TOGGLE_ON),

    /** Um interruptor ou um botão de escolha desligou. */
    TOGGLE_OFF("toggleOff", HapticFeedbackConstantsCompat.TOGGLE_OFF),

    /** Deu certo: o registro foi salvo. */
    CONFIRM("confirm", HapticFeedbackConstantsCompat.CONFIRM),

    /** Não deu certo: o servidor recusou a gravação. */
    REJECT("reject", HapticFeedbackConstantsCompat.REJECT),
    ;

    companion object {
        fun of(js: String?): HapticKind? = entries.firstOrNull { it.js == js }
    }
}

/**
 * Retorno tátil pela própria tela (View.performHapticFeedback): não pede a permissão VIBRATE e segue o
 * ajuste de vibração de toque do sistema, que o app não tem como contornar. É o caminho que o Android
 * recomenda para responder a um toque.
 */
object Haptics {
    /**
     * Pede o retorno tátil de [kind] em [view], que precisa estar na tela. Nas versões do Android sem a
     * constante (CONFIRM e REJECT são da API 30; TOGGLE_ON e TOGGLE_OFF, da 34), o ViewCompat troca por
     * uma mais antiga e parecida.
     *
     * @return true se o pedido chegou ao sistema. Não garante a vibração: com a vibração de toque
     * desligada no aparelho, o sistema recebe o pedido e não vibra.
     */
    fun perform(view: View, kind: HapticKind): Boolean = ViewCompat.performHapticFeedback(view, kind.constant)
}
