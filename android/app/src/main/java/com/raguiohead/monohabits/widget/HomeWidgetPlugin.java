package com.raguiohead.monohabits.widget;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * Plugin Capacitor que conecta o app web ao widget nativo da tela inicial:
 * - setSnapshot({ json }): persiste a foto do dia em SharedPreferences e atualiza todos os widgets.
 * - drainCompletions(): devolve e limpa a fila de check-ins feitos pelo widget.
 */
@CapacitorPlugin(name = "HomeWidget")
public class HomeWidgetPlugin extends Plugin {

    @PluginMethod
    public void setSnapshot(PluginCall call) {
        String json = call.getString("json");
        if (json == null || json.isEmpty()) {
            call.reject("Parâmetro json ausente.");
            return;
        }
        WidgetStore.saveSnapshot(getContext(), json);
        TodayWidgetProvider.refreshAllWidgets(getContext());
        call.resolve();
    }

    @PluginMethod
    public void drainCompletions(PluginCall call) {
        JSONArray queue = WidgetStore.drainCompletions(getContext());
        JSArray items;
        try {
            items = new JSArray(queue.toString());
        } catch (JSONException e) {
            items = new JSArray();
        }
        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }
}
