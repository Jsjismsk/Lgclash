package com.liquidglassproxy.client

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

class RelayWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
    val launch = Intent.makeMainActivity(ComponentName(context, MainActivity::class.java))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
    val openApp = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE)
    val views = RemoteViews(context.packageName, R.layout.relay_widget)
    views.setOnClickPendingIntent(R.id.relay_widget, openApp)
    manager.updateAppWidget(appWidgetIds, views)
  }
}
