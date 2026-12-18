package com.raguiohead.monohabits;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.raguiohead.monohabits.widget.HomeWidgetPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleTasksAuthPlugin.class);
        registerPlugin(HomeWidgetPlugin.class);
        registerPlugin(QuickCapturePlugin.class);
        registerPlugin(DeviceAuthPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

