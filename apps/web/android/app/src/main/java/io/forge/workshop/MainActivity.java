package io.forge.workshop;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileSaverPlugin.class);
        super.onCreate(savedInstanceState);
        // The page decides what Back does: close a panel, go back a page, or (false) leave the app.
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    getBridge()
                        .getWebView()
                        .evaluateJavascript("!!(window.forgeBack && window.forgeBack())", (handled) -> {
                            if ("true".equals(handled)) return;
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        });
                }
            }
        );
    }
}
