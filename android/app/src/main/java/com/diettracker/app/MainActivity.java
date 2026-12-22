package com.diettracker.app;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.diettracker.app.log.LogReminders;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin próprio do app (passos do Health Connect e lembretes de caminhada).
        registerPlugin(DietNativePlugin.class);
        // Tela recriada (o sistema encerrou o app em segundo plano): o Android devolve o intent original, e um
        // toque antigo no widget ou no lembrete abriria de novo o Registrar daquele dia.
        if (savedInstanceState != null) getIntent().removeExtra(LogReminders.EXTRA_OPEN_REGISTER);
        super.onCreate(savedInstanceState);
        // Barras do sistema transparentes sobre o fundo do app, com ícones claros até a página carregar; depois
        // o tema escolhido manda (setSystemBars, src/native). A página respeita env(safe-area-inset-*).
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
    }
}
