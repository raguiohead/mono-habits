package com.raguiohead.monohabits;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "QuickCapture")
public class QuickCapturePlugin extends Plugin {

    private static final String ACTION_QUICK_CAPTURE = "com.raguiohead.monohabits.ACTION_QUICK_CAPTURE";
    private static final String EXTRA_CAPTURE = "capture";
    private static final String EVENT_QUICK_CAPTURE = "quickCapture";

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null) {
            return;
        }

        boolean isCapture = ACTION_QUICK_CAPTURE.equals(intent.getAction())
            || intent.getBooleanExtra(EXTRA_CAPTURE, false)
            || "true".equalsIgnoreCase(intent.getStringExtra(EXTRA_CAPTURE));
        if (!isCapture) {
            return;
        }

        // Consome o extra/ação para evitar reabertura indevida em recriações da Activity
        intent.removeExtra(EXTRA_CAPTURE);
        if (ACTION_QUICK_CAPTURE.equals(intent.getAction())) {
            intent.setAction(Intent.ACTION_MAIN);
        }

        JSObject data = new JSObject();
        data.put("capture", true);
        notifyListeners(EVENT_QUICK_CAPTURE, data, true);
    }
}
