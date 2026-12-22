package com.diettracker.app.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import java.net.URI
import java.net.URISyntaxException
import java.security.MessageDigest

/**
 * Assinatura do app instalado, para o aviso de atualização (src/lib/app-update.js).
 *
 * O Android só instala um APK por cima do app se os dois forem assinados com o mesmo certificado. O release
 * publica o SHA-256 do certificado do APK novo (`apksigner verify --print-certs`, em android.yml); aqui sai o
 * mesmo número para o app instalado, e a interface avisa quando eles são diferentes.
 */
object AppSignature {
    /** SHA-256 (64 hexadecimais minúsculos) do certificado que assinou o app, ou null se não der para ler. */
    fun sha256(context: Context): String? =
        try {
            signers(context)?.firstOrNull()?.let { fingerprint(it.toByteArray()) }
        } catch (_: PackageManager.NameNotFoundException) {
            null
        } catch (_: RuntimeException) {
            null
        }

    /** SHA-256 do certificado (em DER) em hexadecimal minúsculo, como o apksigner mostra. */
    fun fingerprint(certificate: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(certificate).joinToString("") { "%02x".format(it) }

    // Quem assinou o conteúdo do APK instalado (sem as chaves antigas de uma rotação de chave).
    private fun signers(context: Context): Array<Signature>? {
        val manager = context.packageManager
        val name = context.packageName
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val flags = PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
                manager.getPackageInfo(name, flags)
            } else {
                @Suppress("DEPRECATION")
                manager.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES)
            }
            return info.signingInfo?.apkContentsSigners
        }
        // Android 8.x: a API antiga, a única que existe.
        @Suppress("DEPRECATION", "PackageManagerGetSignatures")
        return manager.getPackageInfo(name, PackageManager.GET_SIGNATURES).signatures
    }
}

/** Links abertos fora do app: o download do APK novo, no navegador do sistema. */
object ExternalLinks {
    /** O endereço, se for um https com domínio; senão, null (nada de file:, intent:, javascript: ou http:). */
    fun httpsUrl(value: String?): String? {
        val text = value?.trim().orEmpty()
        return try {
            val uri = URI(text)
            if (uri.scheme.equals("https", ignoreCase = true) && !uri.host.isNullOrEmpty() && uri.userInfo == null) text else null
        } catch (_: URISyntaxException) {
            null
        }
    }

    /**
     * Do mais ao menos específico. O primeiro usa um seletor: o Android escolhe quem abre um endereço web
     * qualquer (o navegador padrão) em vez de quem se registrou para aquele domínio, como o app do GitHub
     * para github.com, que não baixaria o arquivo. O segundo é o ACTION_VIEW comum.
     */
    fun browserIntents(uri: Uri): List<Intent> = listOf(
        Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE).apply {
            selector = Intent(Intent.ACTION_VIEW, Uri.fromParts("https", "", null)).addCategory(Intent.CATEGORY_BROWSABLE)
        },
        Intent(Intent.ACTION_VIEW, uri),
    )
}
