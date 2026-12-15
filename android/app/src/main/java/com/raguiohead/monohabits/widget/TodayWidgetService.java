package com.raguiohead.monohabits.widget;

import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.os.Binder;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import androidx.core.content.ContextCompat;
import com.raguiohead.monohabits.R;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * RemoteViewsService que alimenta a lista de hábitos do widget nativo.
 * Cada item tem altura mínima de 44dp e usa fillInIntent para check-in sem abrir o app.
 */
public class TodayWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TodayRemoteViewsFactory(getApplicationContext());
    }

    private static final class HabitRow {
        final String id;
        final String title;
        final String icon;
        final boolean done;
        final boolean hidden;
        final String time;

        HabitRow(String id, String title, String icon, boolean done, boolean hidden, String time) {
            this.id = id;
            this.title = title;
            this.icon = icon;
            this.done = done;
            this.hidden = hidden;
            this.time = time;
        }
    }

    private static final class TodayRemoteViewsFactory implements RemoteViewsFactory {

        private final Context context;
        private final List<HabitRow> rows = new ArrayList<>();
        private String currentDateKey = "";

        TodayRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            // Dados carregados em onDataSetChanged()
        }

        @Override
        public void onDataSetChanged() {
            long identityToken = Binder.clearCallingIdentity();
            try {
                rows.clear();
                currentDateKey = WidgetStore.todayDateKey();
                JSONObject snapshot = WidgetStore.getSnapshot(context);
                if (snapshot == null || snapshot.optBoolean("private", false)) {
                    return;
                }
                JSONObject days = snapshot.optJSONObject("days");
                if (days == null) return;
                JSONObject day = days.optJSONObject(currentDateKey);
                if (day == null) return;
                JSONArray items = day.optJSONArray("items");
                if (items == null) return;

                String hiddenLabel = context.getString(R.string.widget_hidden_habit);
                for (int i = 0; i < items.length(); i++) {
                    JSONObject obj = items.optJSONObject(i);
                    if (obj == null) continue;
                    String id = obj.optString("id", "");
                    if (id.isEmpty()) continue;
                    boolean hidden = obj.optBoolean("hidden", false);
                    String title = hidden ? hiddenLabel : obj.optString("title", "");
                    String icon = obj.optString("icon", "target");
                    boolean done = obj.optBoolean("done", false);
                    String time = obj.optString("time", "");
                    rows.add(new HabitRow(id, title, icon, done, hidden, time));
                }
            } finally {
                Binder.restoreCallingIdentity(identityToken);
            }
        }

        @Override
        public void onDestroy() {
            rows.clear();
        }

        @Override
        public int getCount() {
            return rows.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= rows.size()) {
                return null;
            }
            HabitRow item = rows.get(position);
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_item);

            views.setImageViewResource(R.id.widget_item_icon, WidgetStore.resolveIconResId(item.icon));
            views.setTextViewText(R.id.widget_item_title, item.title);

            if (item.time != null && !item.time.isEmpty()) {
                views.setTextViewText(R.id.widget_item_time, item.time);
                views.setViewVisibility(R.id.widget_item_time, View.VISIBLE);
            } else {
                views.setViewVisibility(R.id.widget_item_time, View.GONE);
            }

            if (item.done) {
                // Concluído: checkbox preenchido com check + título riscado + tom atenuado (nunca só cor)
                views.setImageViewResource(R.id.widget_item_checkbox, R.drawable.widget_checkbox_checked);
                views.setTextColor(
                    R.id.widget_item_title,
                    ContextCompat.getColor(context, R.color.widget_text_done)
                );
                views.setInt(
                    R.id.widget_item_title,
                    "setPaintFlags",
                    Paint.STRIKE_THRU_TEXT_FLAG | Paint.ANTI_ALIAS_FLAG
                );
                views.setInt(
                    R.id.widget_item_icon,
                    "setColorFilter",
                    ContextCompat.getColor(context, R.color.widget_icon_done)
                );
                views.setContentDescription(R.id.widget_item_row, "Concluído: " + item.title);
                // Sem extras: tocar num item concluído não desmarca
                views.setOnClickFillInIntent(R.id.widget_item_row, new Intent());
            } else {
                views.setImageViewResource(R.id.widget_item_checkbox, R.drawable.widget_checkbox_unchecked);
                views.setTextColor(
                    R.id.widget_item_title,
                    ContextCompat.getColor(context, R.color.widget_text_primary)
                );
                views.setInt(R.id.widget_item_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG);
                views.setInt(
                    R.id.widget_item_icon,
                    "setColorFilter",
                    ContextCompat.getColor(context, R.color.widget_icon)
                );
                views.setContentDescription(R.id.widget_item_row, "Marcar como feito: " + item.title);

                Intent fillInIntent = new Intent();
                fillInIntent.putExtra(TodayWidgetProvider.EXTRA_HABIT_ID, item.id);
                fillInIntent.putExtra(TodayWidgetProvider.EXTRA_DATE_KEY, currentDateKey);
                views.setOnClickFillInIntent(R.id.widget_item_row, fillInIntent);
            }

            return views;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            if (position < 0 || position >= rows.size()) {
                return position;
            }
            return rows.get(position).id.hashCode();
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
