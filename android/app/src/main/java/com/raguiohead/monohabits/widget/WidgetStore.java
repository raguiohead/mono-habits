package com.raguiohead.monohabits.widget;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.DrawableRes;
import androidx.annotation.Nullable;
import com.raguiohead.monohabits.R;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Armazenamento compartilhado entre o plugin Capacitor (JS) e o widget nativo (AppWidgetProvider / RemoteViewsService).
 * Todas as leituras e gravações usam o mesmo monitor para evitar corrida entre toque no widget e drenagem pelo app.
 */
public final class WidgetStore {

    public static final String PREFS_NAME = "mono_habits_widget";
    private static final String KEY_SNAPSHOT = "snapshot_json";
    private static final String KEY_QUEUE = "pending_completions";

    private static final Object LOCK = new Object();

    private WidgetStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    /** Chave da data local atual no formato YYYY-MM-DD (idêntica ao toDateKey do JS). */
    public static String todayDateKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    public static void saveSnapshot(Context context, String json) {
        synchronized (LOCK) {
            prefs(context).edit().putString(KEY_SNAPSHOT, json).commit();
        }
    }

    @Nullable
    public static JSONObject getSnapshot(Context context) {
        synchronized (LOCK) {
            String raw = prefs(context).getString(KEY_SNAPSHOT, null);
            if (raw == null || raw.isEmpty()) {
                return null;
            }
            try {
                return new JSONObject(raw);
            } catch (JSONException e) {
                return null;
            }
        }
    }

    /**
     * Marca o hábito como feito na foto local do widget e registra o check-in na fila pendente.
     * Não desmarca hábitos já concluídos e ignora toques quando o snapshot está em modo privado.
     */
    public static boolean completeItemInSnapshotAndEnqueue(Context context, String habitId, String dateKey) {
        if (habitId == null || habitId.isEmpty() || dateKey == null || dateKey.isEmpty()) {
            return false;
        }
        synchronized (LOCK) {
            SharedPreferences sp = prefs(context);
            String rawSnapshot = sp.getString(KEY_SNAPSHOT, null);
            if (rawSnapshot == null || rawSnapshot.isEmpty()) {
                return false;
            }

            try {
                JSONObject snapshot = new JSONObject(rawSnapshot);
                if (snapshot.optBoolean("private", false)) {
                    return false;
                }
                JSONObject days = snapshot.optJSONObject("days");
                if (days == null) {
                    return false;
                }
                JSONObject day = days.optJSONObject(dateKey);
                if (day == null) {
                    return false;
                }
                JSONArray items = day.optJSONArray("items");
                if (items == null) {
                    return false;
                }

                boolean updated = false;
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    if (habitId.equals(item.optString("id"))) {
                        if (item.optBoolean("done", false)) {
                            // Desmarcar pelo widget está fora de escopo (idempotente)
                            return false;
                        }
                        item.put("done", true);
                        updated = true;
                        break;
                    }
                }

                if (!updated) {
                    return false;
                }

                int done = day.optInt("done", 0);
                int total = day.optInt("total", 0);
                int nextDone = total > 0 ? Math.min(total, done + 1) : done + 1;
                day.put("done", nextDone);

                JSONArray queue = readQueueLocked(sp);
                if (!containsCompletion(queue, habitId, dateKey)) {
                    JSONObject entry = new JSONObject();
                    entry.put("habitId", habitId);
                    entry.put("dateKey", dateKey);
                    entry.put("at", System.currentTimeMillis());
                    queue.put(entry);
                }

                sp.edit()
                    .putString(KEY_SNAPSHOT, snapshot.toString())
                    .putString(KEY_QUEUE, queue.toString())
                    .commit();
                return true;
            } catch (JSONException e) {
                return false;
            }
        }
    }

    /** Devolve todos os check-ins pendentes feitos pelo widget e esvazia a fila atomicamente. */
    public static JSONArray drainCompletions(Context context) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(context);
            JSONArray queue = readQueueLocked(sp);
            sp.edit().putString(KEY_QUEUE, "[]").commit();
            return queue;
        }
    }

    private static JSONArray readQueueLocked(SharedPreferences sp) {
        String raw = sp.getString(KEY_QUEUE, "[]");
        if (raw == null || raw.isEmpty()) {
            return new JSONArray();
        }
        try {
            return new JSONArray(raw);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static boolean containsCompletion(JSONArray queue, String habitId, String dateKey) {
        for (int i = 0; i < queue.length(); i++) {
            JSONObject entry = queue.optJSONObject(i);
            if (entry == null) continue;
            if (habitId.equals(entry.optString("habitId")) && dateKey.equals(entry.optString("dateKey"))) {
                return true;
            }
        }
        return false;
    }

    /** Mapeamento 1:1 com HABIT_ICONS de src/components/HabitIcon.tsx. */
    @DrawableRes
    public static int resolveIconResId(@Nullable String iconKey) {
        if (iconKey == null) {
            return R.drawable.ic_habit_target;
        }
        switch (iconKey) {
            case "book":
                return R.drawable.ic_habit_book;
            case "dumbbell":
                return R.drawable.ic_habit_dumbbell;
            case "droplets":
                return R.drawable.ic_habit_droplets;
            case "brain":
                return R.drawable.ic_habit_brain;
            case "zap":
                return R.drawable.ic_habit_zap;
            case "code":
                return R.drawable.ic_habit_code;
            case "pen":
                return R.drawable.ic_habit_pen;
            case "coffee":
                return R.drawable.ic_habit_coffee;
            case "heart":
                return R.drawable.ic_habit_heart;
            case "clock":
                return R.drawable.ic_habit_clock;
            case "briefcase":
                return R.drawable.ic_habit_briefcase;
            case "music":
                return R.drawable.ic_habit_music;
            case "feather":
                return R.drawable.ic_habit_feather;
            case "activity":
                return R.drawable.ic_habit_activity;
            case "award":
                return R.drawable.ic_habit_award;
            case "target":
            default:
                return R.drawable.ic_habit_target;
        }
    }
}
