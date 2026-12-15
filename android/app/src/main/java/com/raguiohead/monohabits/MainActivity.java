package com.raguiohead.monohabits;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleTasksAuthPlugin.class);
        registerPlugin(QuickCapturePlugin.class);
        super.onCreate(savedInstanceState);
    }
}

