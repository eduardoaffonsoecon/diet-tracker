package com.diettracker.app

import org.w3c.dom.Document
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/**
 * Os arquivos do app (manifesto e recursos) lidos direto do código-fonte, para os testes que conferem
 * o que só o Android leria no aparelho: um atalho ou um widget declarado errado falha calado, sem erro
 * de compilação. Os testes da JVM rodam com a pasta do módulo (android/app) como pasta atual.
 */
object AppFiles {
    const val ANDROID = "http://schemas.android.com/apk/res/android"

    private val main = File("src/main")

    fun manifest(): Document = parse(File(main, "AndroidManifest.xml"))

    /** Um arquivo de res/, por exemplo `res("xml/shortcuts.xml")`. */
    fun res(path: String): Document = parse(resFile(path))

    fun resFile(path: String): File = File(main, "res/$path")

    /** Os arquivos de uma pasta de res/ cujo nome começa com [prefix]. */
    fun resFiles(folder: String, prefix: String): List<File> =
        File(main, "res/$folder").listFiles { file -> file.name.startsWith(prefix) }.orEmpty().sortedBy { it.name }

    fun parse(file: File): Document {
        check(file.isFile) { "Arquivo não encontrado: ${file.absolutePath}" }
        val factory = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
        return factory.newDocumentBuilder().parse(file)
    }

    /** O valor de um texto de res/values/strings.xml, ou null se não existir. */
    fun string(name: String): String? =
        res("values/strings.xml").elements("string").firstOrNull { it.getAttribute("name") == name }?.textContent

    /** O arquivo de `@tipo/nome` existe em res/tipo/? (para xml, layout e drawable). */
    fun hasResource(reference: String): Boolean {
        val (type, name) = reference.removePrefix("@").split('/').takeIf { it.size == 2 } ?: return false
        return resFile("$type/$name.xml").isFile
    }

    /** O `applicationId` do app, lido de build.gradle. */
    fun applicationId(): String {
        val match = Regex("""applicationId\s+"([^"]+)"""").find(File("build.gradle").readText())
        return checkNotNull(match) { "applicationId não encontrado em build.gradle" }.groupValues[1]
    }
}

/** Todos os elementos com a etiqueta [tag], em ordem de documento. */
fun Document.elements(tag: String): List<Element> = documentElement.elements(tag, includeSelf = true)

fun Element.elements(tag: String, includeSelf: Boolean = false): List<Element> {
    val nodes = getElementsByTagName(tag)
    val found = (0 until nodes.length).map { nodes.item(it) as Element }
    return if (includeSelf && tagName == tag) listOf(this) + found else found
}

/** O atributo `android:[name]`, ou null se não foi declarado. */
fun Element.android(name: String): String? =
    if (hasAttributeNS(AppFiles.ANDROID, name)) getAttributeNS(AppFiles.ANDROID, name) else null
