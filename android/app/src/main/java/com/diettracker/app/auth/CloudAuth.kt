package com.diettracker.app.auth

import android.content.Context
import android.os.Looper
import androidx.core.content.edit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Sessão do login (Firebase Authentication) que o app entrega ao código nativo: o contrato de
 * setCloudAuth, em src/native/index.js.
 *
 * @property apiKey chave de API web do Firebase (identifica o projeto; não é segredo).
 * @property tokenUrl serviço que troca o refresh token por um ID token.
 * @property refreshToken credencial de longa duração da conta. Nunca vai para o log.
 */
data class CloudSession(val apiKey: String, val tokenUrl: String, val refreshToken: String) {
    companion object {
        /** Lê `{ apiKey, tokenUrl, refreshToken }`. Devolve null se faltar algo ou se o endereço não for https. */
        fun fromJson(json: JSONObject?): CloudSession? {
            if (json == null) return null
            val apiKey = json.optString("apiKey", "").trim()
            val tokenUrl = json.optString("tokenUrl", "").trim()
            val refreshToken = json.optString("refreshToken", "").trim()
            if (apiKey.isEmpty() || refreshToken.isEmpty() || !CloudAuthLogic.isHttps(tokenUrl)) return null
            return CloudSession(apiKey, tokenUrl, refreshToken)
        }
    }
}

/** ID token (o valor de `?auth=` nas requisições ao banco) e até quando ele vale. */
data class CloudToken(val idToken: String, val expiresAtMillis: Long)

/** O que o serviço de renovação respondeu. */
sealed interface RefreshResult {
    /** Token novo. [refreshToken] vem preenchido quando o serviço devolve um refresh token. */
    data class Success(val token: CloudToken, val refreshToken: String?) : RefreshResult

    /** O Firebase não renova mais esta sessão (senha trocada, conta desativada ou apagada). */
    data class Refused(val code: String) : RefreshResult

    /** Falha passageira (rede, resposta inesperada): vale tentar de novo depois. */
    object Failed : RefreshResult
}

/** Partes puras do login nativo: endereços, corpo e leitura das respostas (testadas em CloudAuthTest). */
object CloudAuthLogic {
    /** Renova o token quando faltar menos que isto para ele vencer (o mesmo prazo de src/lib/auth.js). */
    const val REFRESH_MARGIN_MS = 5 * 60_000L

    private const val DEFAULT_LIFETIME_SECONDS = 3600L

    /** Respostas que encerram a sessão: tentar de novo não adianta. */
    val REFUSED_CODES = setOf("TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN")

    // "TOKEN_EXPIRED" ou "USER_DISABLED : The user account…"; uma frase ("API key not valid.") não é um código.
    private val ERROR_CODE = Regex("^([A-Z][A-Z0-9_]+)(\\s*:.*)?$", RegexOption.DOT_MATCHES_ALL)

    fun isHttps(url: String): Boolean = url.startsWith("https://", ignoreCase = true) && url.length > "https://".length

    fun encode(value: String): String = URLEncoder.encode(value, "UTF-8")

    /** Endereço da renovação: o serviço de tokens com a chave de API (`?key=`). */
    fun refreshUrl(session: CloudSession): String = withParam(session.tokenUrl, "key", session.apiKey)

    /** Corpo da renovação (application/x-www-form-urlencoded). */
    fun refreshBody(session: CloudSession): String = "grant_type=refresh_token&refresh_token=${encode(session.refreshToken)}"

    /** [url] com `auth=<idToken>`: substitui um `auth` que já exista e preserva o resto e o fragmento. */
    fun withAuth(url: String, idToken: String): String = withParam(url, "auth", idToken)

    private fun withParam(url: String, name: String, value: String): String {
        val hashAt = url.indexOf('#')
        val fragment = if (hashAt >= 0) url.substring(hashAt) else ""
        val base = if (hashAt >= 0) url.substring(0, hashAt) else url
        val queryAt = base.indexOf('?')
        val path = if (queryAt >= 0) base.substring(0, queryAt) else base
        val kept =
            if (queryAt >= 0) {
                base.substring(queryAt + 1).split('&').filter { it.isNotEmpty() && it != name && !it.startsWith("$name=") }
            } else {
                emptyList()
            }
        return path + "?" + (kept + "$name=${encode(value)}").joinToString("&") + fragment
    }

    /** O token ainda serve, com folga de [REFRESH_MARGIN_MS]? */
    fun isUsable(token: CloudToken?, nowMillis: Long): Boolean =
        token != null && token.expiresAtMillis - nowMillis > REFRESH_MARGIN_MS

    /** Lê a resposta do serviço de renovação: `{ id_token, refresh_token, expires_in }` ou `{ error: { message } }`. */
    fun parseRefresh(status: Int, body: String, nowMillis: Long): RefreshResult {
        val json =
            try {
                JSONObject(body)
            } catch (_: JSONException) {
                return RefreshResult.Failed
            }
        if (status !in 200..299) {
            val code = errorCode(json)
            return if (code != null && code in REFUSED_CODES) RefreshResult.Refused(code) else RefreshResult.Failed
        }
        val idToken = json.optString("id_token", "")
        if (idToken.isEmpty()) return RefreshResult.Failed
        // Sem um número válido, vale 1 hora (o prazo padrão do Firebase).
        val seconds = json.optString("expires_in", "").toLongOrNull()?.takeIf { it > 0 } ?: DEFAULT_LIFETIME_SECONDS
        val refreshToken = json.optString("refresh_token", "").ifEmpty { null }
        return RefreshResult.Success(CloudToken(idToken, nowMillis + seconds * 1000), refreshToken)
    }

    /** Código do erro: `{ "error": { "message": "TOKEN_EXPIRED" } }`, às vezes com um complemento depois. */
    fun errorCode(json: JSONObject): String? {
        val message = json.optJSONObject("error")?.optString("message", "") ?: json.optString("error", "")
        return ERROR_CODE.find(message.trim())?.groupValues?.get(1)
    }
}

/**
 * Login para as requisições que o código nativo faz ao banco com o app fechado.
 *
 * O app entrega a sessão por setCloudAuth (ao abrir e a cada mudança do login); ela fica nas
 * preferências privadas do app. Na hora de usar, [authorizedUrl] troca o refresh token por um ID
 * token (HttpURLConnection, sem dependências), guarda-o na memória até perto do prazo e devolve o
 * endereço com `?auth=`.
 *
 * Para passar uma requisição nativa ao banco por aqui, basta trocar o endereço:
 * `val url = CloudAuth.authorizedUrl(context, url)`. Se o banco responder 401, [invalidateToken]
 * e uma nova chamada dão um token novo para repetir a requisição.
 */
object CloudAuth {
    private const val PREFS = "cloud_auth"
    private const val KEY_API_KEY = "api_key"
    private const val KEY_TOKEN_URL = "token_url"
    private const val KEY_REFRESH_TOKEN = "refresh_token"
    private const val TIMEOUT_MS = 10_000

    private val lock = Any()

    // Só na memória, como no app: um processo novo pede um token novo.
    private var cached: CloudToken? = null

    /** Guarda a sessão entregue pelo app, ou apaga tudo com null (ninguém conectado). */
    fun setSession(context: Context, session: CloudSession?) {
        synchronized(lock) {
            if (session != load(context)) cached = null
            prefs(context).edit {
                if (session == null) {
                    clear()
                } else {
                    putString(KEY_API_KEY, session.apiKey)
                    putString(KEY_TOKEN_URL, session.tokenUrl)
                    putString(KEY_REFRESH_TOKEN, session.refreshToken)
                }
            }
        }
    }

    /** Há uma sessão guardada? (o login está ligado e alguém entrou) */
    fun hasSession(context: Context): Boolean = load(context) != null

    /**
     * [url] com o token do login (`?auth=`), para requisições ao banco. Devolve [url] sem mudança
     * quando não há sessão, quando a renovação do token falha ou quando o endereço não é https
     * (o token nunca sai em texto puro).
     *
     * Pode usar a rede: chame fora da thread principal (numa corrotina, use [authorizedUrlAsync]).
     * Na thread principal só vale o token que já estiver na memória.
     */
    fun authorizedUrl(context: Context, url: String): String {
        if (!CloudAuthLogic.isHttps(url)) return url
        val token = idToken(context.applicationContext) ?: return url
        return CloudAuthLogic.withAuth(url, token)
    }

    /** [authorizedUrl] para corrotinas: faz a renovação do token fora da thread principal. */
    suspend fun authorizedUrlAsync(context: Context, url: String): String =
        withContext(Dispatchers.IO) { authorizedUrl(context, url) }

    /**
     * Esquece o ID token guardado na memória. Para quando o banco responde 401 a um endereço de
     * [authorizedUrl]: a chamada seguinte pede um token novo, e a requisição pode ser repetida uma vez.
     */
    fun invalidateToken() {
        synchronized(lock) { cached = null }
    }

    /** ID token atual (renovado quando preciso), ou null sem sessão ou sem conseguir renovar. */
    private fun idToken(context: Context): String? {
        synchronized(lock) {
            val session = load(context) ?: return null
            val current = cached
            if (current != null && CloudAuthLogic.isUsable(current, System.currentTimeMillis())) return current.idToken
            if (Looper.myLooper() == Looper.getMainLooper()) return null // nada de rede na thread principal

            return when (val result = refresh(session)) {
                is RefreshResult.Success -> {
                    cached = result.token
                    // O serviço pode devolver outro refresh token: é ele que vale daqui em diante.
                    if (result.refreshToken != null && result.refreshToken != session.refreshToken) {
                        prefs(context).edit { putString(KEY_REFRESH_TOKEN, result.refreshToken) }
                    }
                    result.token.idToken
                }
                is RefreshResult.Refused -> {
                    // A sessão acabou: esquece o que estava guardado. O app entrega outra quando alguém entrar.
                    cached = null
                    prefs(context).edit { clear() }
                    null
                }
                RefreshResult.Failed -> null
            }
        }
    }

    private fun refresh(session: CloudSession): RefreshResult {
        var connection: HttpURLConnection? = null
        return try {
            connection = URL(CloudAuthLogic.refreshUrl(session)).openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
            connection.outputStream.use { it.write(CloudAuthLogic.refreshBody(session).toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            CloudAuthLogic.parseRefresh(status, body, System.currentTimeMillis())
        } catch (_: IOException) {
            RefreshResult.Failed
        } catch (_: SecurityException) {
            RefreshResult.Failed
        } finally {
            connection?.disconnect()
        }
    }

    private fun load(context: Context): CloudSession? {
        val prefs = prefs(context)
        val apiKey = prefs.getString(KEY_API_KEY, null) ?: return null
        val tokenUrl = prefs.getString(KEY_TOKEN_URL, null) ?: return null
        val refreshToken = prefs.getString(KEY_REFRESH_TOKEN, null) ?: return null
        return CloudSession(apiKey, tokenUrl, refreshToken)
    }

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
