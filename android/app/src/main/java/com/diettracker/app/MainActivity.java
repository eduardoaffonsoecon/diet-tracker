package com.diettracker.app;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin próprio do app (passos do Health Connect e lembretes de caminhada).
        registerPlugin(DietNativePlugin.class);
        super.onCreate(savedInstanceState);
        // Barras do sistema transparentes sobre o fundo preto, sempre com ícones claros (inclusive com o
        // aparelho no tema claro). O conteúdo da página respeita env(safe-area-inset-*).
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
    }
}
