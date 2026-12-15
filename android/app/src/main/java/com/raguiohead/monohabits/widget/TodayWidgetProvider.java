package com.raguiohead.monohabits.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.ArrayMap;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import com.raguiohead.monohabits.MainActivity;
import com.raguiohead.monohabits.R;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Provedor do widget da tela inicial do MONO // HABITS.
 * Monta os RemoteViews (com variante compacta 2x2 e padrão 4x2+ na API 31+ e fallback único na API 24-30),
 * trata o check-in instantâneo em onReceive e atualiza a exibição na virada do dia.
 */
public class TodayWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_WIDGET_COMPLETE = "com.raguiohead.monohabits.WIDGET_COMPLETE";
    public static final String EXTRA_HABIT_ID = "habitId";
    public static final String EXTRA_DATE_KEY = "dateKey";

    private static final class DayState {
        final boolean hasToday;
        final boolean isPrivate;
        final int done;
        final int total;
        final int itemCount;

        DayState(boolean hasToday, boolean isPrivate, int done, int total, int itemCount) {
            this.hasToday = hasToday;
            this.isPrivate = isPrivate;
            this.done = done;
            this.total = total;
            this.itemCount = itemCount;
        }

        int progressPercent() {
            if (!hasToday || total <= 0) return 0;
            return Math.min(100, Math.max(0, Math.round((done * 100f) / total)));
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId);
        }
        appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_list);
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        updateWidget(context, appWidgetManager, appWidgetId);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;

        String action = intent.getAction();
        if (ACTION_WIDGET_COMPLETE.equals(action)) {
            String habitId = intent.getStringExtra(EXTRA_HABIT_ID);
            String dateKey = intent.getStringExtra(EXTRA_DATE_KEY);
            if (habitId != null && !habitId.isEmpty() && dateKey != null && !dateKey.isEmpty()) {
                if (WidgetStore.completeItemInSnapshotAndEnqueue(context, habitId, dateKey)) {
                    refreshAllWidgets(context);
                }
            }
        } else if (
            Intent.ACTION_DATE_CHANGED.equals(action) ||
            Intent.ACTION_TIMEZONE_CHANGED.equals(action) ||
            Intent.ACTION_TIME_CHANGED.equals(action)
        ) {
            refreshAllWidgets(context);
        }
    }

    /** Atualiza todos os widgets ativos na tela inicial e força recarga da lista. */
    public static void refreshAllWidgets(Context context) {
        Context appContext = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
        ComponentName provider = new ComponentName(appContext, TodayWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(provider);
        if (ids == null || ids.length == 0) {
            return;
        }
        for (int appWidgetId : ids) {
            updateWidget(appContext, manager, appWidgetId);
        }
        manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }

    private static DayState readTodayState(Context context) {
        JSONObject snapshot = WidgetStore.getSnapshot(context);
        if (snapshot == null) {
            return new DayState(false, false, 0, 0, 0);
        }
        boolean isPrivate = snapshot.optBoolean("private", false);
        JSONObject days = snapshot.optJSONObject("days");
        if (days == null) {
            return new DayState(false, isPrivate, 0, 0, 0);
        }
        String todayKey = WidgetStore.todayDateKey();
        JSONObject day = days.optJSONObject(todayKey);
        if (day == null) {
            return new DayState(false, isPrivate, 0, 0, 0);
        }
        int done = Math.max(0, day.optInt("done", 0));
        int total = Math.max(0, day.optInt("total", 0));
        JSONArray items = day.optJSONArray("items");
        int itemCount = (!isPrivate && items != null) ? items.length() : 0;
        return new DayState(true, isPrivate, done, total, itemCount);
    }

    private static void updateWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        DayState state = readTodayState(context);
        RemoteViews mediumViews = buildMediumViews(context, appWidgetId, state);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            RemoteViews smallViews = buildSmallViews(context, state);
            Map<SizeF, RemoteViews> viewMapping = new ArrayMap<>();
            viewMapping.put(new SizeF(110f, 110f), smallViews);
            viewMapping.put(new SizeF(220f, 110f), mediumViews);
            appWidgetManager.updateAppWidget(appWidgetId, new RemoteViews(viewMapping));
        } else {
            appWidgetManager.updateAppWidget(appWidgetId, mediumViews);
        }
    }

    private static PendingIntent createOpenAppPendingIntent(Context context) {
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, 0, launchIntent, flags);
    }

    private static PendingIntent createCompleteTemplatePendingIntent(Context context, int appWidgetId) {
        // Intent explícita obrigatória para FLAG_MUTABLE no Android 14+ (targetSdk 36)
        Intent intent = new Intent(context, TodayWidgetProvider.class);
        intent.setAction(ACTION_WIDGET_COMPLETE);
        intent.setData(Uri.parse("monohabits://widget/complete/" + appWidgetId));
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getBroadcast(context, appWidgetId, intent, flags);
    }

    private static RemoteViews buildMediumViews(Context context, int appWidgetId, DayState state) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today);
        PendingIntent openApp = createOpenAppPendingIntent(context);

        views.setOnClickPendingIntent(R.id.widget_header, openApp);
        views.setOnClickPendingIntent(R.id.widget_private_container, openApp);
        views.setOnClickPendingIntent(R.id.widget_empty_container, openApp);

        views.setProgressBar(R.id.widget_progress, 100, state.progressPercent(), false);

        if (!state.hasToday) {
            views.setTextViewText(R.id.widget_counter, "—");
            views.setViewVisibility(R.id.widget_list, View.GONE);
            views.setViewVisibility(R.id.widget_private_container, View.GONE);
            views.setViewVisibility(R.id.widget_empty_container, View.VISIBLE);
            views.setTextViewText(R.id.widget_empty_text, context.getString(R.string.widget_empty_stale));
            return views;
        }

        if (state.isPrivate) {
            String progressOf = context.getString(R.string.widget_progress_of, state.done, state.total);
            views.setTextViewText(R.id.widget_counter, progressOf);
            views.setTextViewText(R.id.widget_private_progress, progressOf);
            views.setViewVisibility(R.id.widget_list, View.GONE);
            views.setViewVisibility(R.id.widget_empty_container, View.GONE);
            views.setViewVisibility(R.id.widget_private_container, View.VISIBLE);
            return views;
        }

        views.setTextViewText(
            R.id.widget_counter,
            context.getString(R.string.widget_progress_slash, state.done, state.total)
        );
        views.setViewVisibility(R.id.widget_private_container, View.GONE);

        if (state.itemCount == 0) {
            views.setViewVisibility(R.id.widget_list, View.GONE);
            views.setViewVisibility(R.id.widget_empty_container, View.VISIBLE);
            int emptyRes = state.total == 0 ? R.string.widget_empty_no_habits : R.string.widget_empty_open_app;
            views.setTextViewText(R.id.widget_empty_text, context.getString(emptyRes));
            return views;
        }

        views.setViewVisibility(R.id.widget_empty_container, View.GONE);
        views.setViewVisibility(R.id.widget_list, View.VISIBLE);

        Intent serviceIntent = new Intent(context, TodayWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_list, serviceIntent);
        views.setPendingIntentTemplate(R.id.widget_list, createCompleteTemplatePendingIntent(context, appWidgetId));

        return views;
    }

    private static RemoteViews buildSmallViews(Context context, DayState state) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_small);
        views.setOnClickPendingIntent(R.id.widget_small_root, createOpenAppPendingIntent(context));
        views.setProgressBar(R.id.widget_small_progress, 100, state.progressPercent(), false);
        views.setViewVisibility(R.id.widget_small_lock, state.isPrivate ? View.VISIBLE : View.GONE);

        if (!state.hasToday) {
            views.setTextViewText(R.id.widget_small_counter, "—");
            views.setTextViewText(R.id.widget_small_subtitle, context.getString(R.string.widget_empty_stale));
            return views;
        }

        if (state.isPrivate) {
            views.setTextViewText(
                R.id.widget_small_counter,
                context.getString(R.string.widget_progress_of, state.done, state.total)
            );
            views.setTextViewText(R.id.widget_small_subtitle, context.getString(R.string.widget_private_subtitle));
            return views;
        }

        views.setTextViewText(
            R.id.widget_small_counter,
            context.getString(R.string.widget_progress_slash, state.done, state.total)
        );
        if (state.total == 0) {
            views.setTextViewText(R.id.widget_small_subtitle, context.getString(R.string.widget_empty_no_habits));
        } else if (state.done >= state.total) {
            views.setTextViewText(R.id.widget_small_subtitle, context.getString(R.string.widget_all_done));
        } else {
            int remaining = state.total - state.done;
            String subtitle = remaining == 1
                ? context.getString(R.string.widget_pending_one)
                : context.getString(R.string.widget_pending_many, remaining);
            views.setTextViewText(R.id.widget_small_subtitle, subtitle);
        }
        return views;
    }
}
