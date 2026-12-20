package com.diettracker.app.health

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.Button
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.diettracker.app.R

/**
 * Política de privacidade mostrada pelo Health Connect quando a pessoa toca em "Política de privacidade"
 * na tela de permissões. É exigida: sem ela, o Health Connect não mostra o pedido de permissão.
 * Responde a dois intents (ver AndroidManifest.xml): ACTION_SHOW_PERMISSIONS_RATIONALE (Android 13 ou
 * anterior) e VIEW_PERMISSION_USAGE com a categoria HEALTH_PERMISSIONS (Android 14+).
 */
class PrivacyPolicyActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_privacy)

        ViewCompat.setAccessibilityHeading(findViewById(R.id.privacy_title), true)
        val root = findViewById<View>(R.id.privacy_root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }
        findViewById<Button>(R.id.privacy_close).setOnClickListener { finish() }
    }
}
