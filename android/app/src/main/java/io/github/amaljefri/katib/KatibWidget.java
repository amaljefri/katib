package io.github.amaljefri.katib;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** نافذة الشاشة: تقرأ ما اختاره المستخدم في كاتب وتعرضه. لا تسجّل شيئاً، وأزرارها تفتح الموقع. */
public class KatibWidget extends AppWidgetProvider {
  static final String SITE = "https://amaljefri.github.io/katib/";
  private static final String API = "https://hzchlgtiyaiifqdqrptv.supabase.co/rest/v1/rpc/kt_widget";
  // المفتاح العام نفسه المنشور في الموقع، ولا يمنح صلاحية بذاته
  private static final String KEY = "sb_publishable_0cPEgHvrHUiSAC6v5t5lkw_haVDHH5M";
  private static final String REFRESH = "io.github.amaljefri.katib.REFRESH";

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("katib", Context.MODE_PRIVATE); }

  @Override public void onReceive(Context c, Intent i) {
    if (REFRESH.equals(i.getAction())) load(c); else super.onReceive(c, i);
  }
  @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { paint(c); load(c); }
  @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { paint(c); }

  private void load(Context c) {
    PendingResult done = goAsync();
    new Thread(() -> { try { fetch(c); paint(c); } finally { done.finish(); } }).start();
  }

  /** يحدّث النسخة المحفوظة. عند انقطاع الإنترنت تبقى آخر أرقام. */
  static void fetch(Context c) {
    String token = prefs(c).getString("token", null);
    if (token == null) return;
    HttpURLConnection h = null;
    try {
      h = (HttpURLConnection) new URL(API).openConnection();
      h.setConnectTimeout(4000); h.setReadTimeout(4000); h.setDoOutput(true);
      h.setRequestProperty("Content-Type", "application/json"); h.setRequestProperty("apikey", KEY);
      h.getOutputStream().write(new JSONObject().put("p_token", token).toString().getBytes(StandardCharsets.UTF_8));
      if (h.getResponseCode() != 200) return;
      ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] b = new byte[4096]; int n;
      try (InputStream in = h.getInputStream()) { while ((n = in.read(b)) > 0) out.write(b, 0, n); }
      String s = out.toString("UTF-8");
      new JSONObject(s).getBoolean("ok");
      if (token.equals(prefs(c).getString("token", null))) prefs(c).edit().putString("data", s).commit();
    } catch (Exception e) { /* تبقى آخر نسخة */ } finally { if (h != null) h.disconnect(); }
  }

  static int[] ids(Context c) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, KatibWidget.class)); }

  static void paint(Context c) {
    AppWidgetManager m = AppWidgetManager.getInstance(c);
    for (int id : ids(c)) m.updateAppWidget(id, view(c, m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 160), prefs(c).getString("data", null)));
  }

  private static PendingIntent open(Context c, String hash) {
    return PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + "#/" + hash)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }
  static String num(long halalas, boolean sign) {
    return (halalas < 0 ? "-" : sign && halalas > 0 ? "+" : "") + new DecimalFormat(halalas % 100 == 0 ? "#,##0" : "#,##0.00", DecimalFormatSymbols.getInstance(Locale.US)).format(Math.abs(halalas) / 100.0);
  }
  private static void value(Context c, RemoteViews v, int id, long n, boolean sign) {
    v.setTextViewText(id, "\u200E" + num(n, sign));
    v.setTextColor(id, c.getColor(n == 0 ? R.color.ink : (id == R.id.owe || n < 0) ? R.color.neg : R.color.acc));
  }

  static RemoteViews view(Context c, int height, String data) {
    RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
    v.setOnClickPendingIntent(android.R.id.background, open(c, "home"));
    v.setOnClickPendingIntent(R.id.qatta_tile, open(c, "qattas"));
    v.setOnClickPendingIntent(R.id.add, open(c, "new"));
    v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 0, new Intent(c, KatibWidget.class).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE));
    v.removeAllViews(R.id.rows);
    JSONObject j = null;
    Set<String> show = new HashSet<>();
    try {
      j = new JSONObject(data);
      JSONArray a = j.getJSONArray("show");
      for (int i = 0; i < a.length(); i++) show.add(a.getString(i));
    } catch (Exception e) { /* لم يُربط بعد، أو أوقف الربط من الموقع */ }
    boolean debts = show.contains("debts"), qatta = show.contains("qatta"), linked = !show.isEmpty(), add = !linked || show.contains("add");
    String note = linked ? null : data == null && prefs(c).contains("token") ? "لحظة…" : "افتح كاتب ثم المزيد ثم Widgets لربط النافذة";
    v.setViewVisibility(R.id.note, note == null ? View.GONE : View.VISIBLE);
    if (note != null) { v.setTextViewText(R.id.note, note); v.setOnClickPendingIntent(R.id.note, open(c, "widgets")); }
    v.setViewVisibility(R.id.add, linked && add ? View.VISIBLE : View.GONE);
    v.setViewVisibility(R.id.tiles, debts || qatta ? View.VISIBLE : View.GONE);
    v.setViewVisibility(R.id.owe_tile, debts ? View.VISIBLE : View.GONE);
    v.setViewVisibility(R.id.owed_tile, debts ? View.VISIBLE : View.GONE);
    v.setViewVisibility(R.id.qatta_tile, qatta ? View.VISIBLE : View.GONE);
    // الارتفاع الصغير يستغني عن العنوان، والكبير يعرض أقرب الديون
    boolean head = height >= 140;
    v.setViewVisibility(R.id.head, head ? View.VISIBLE : View.GONE);
    if (debts) {
      value(c, v, R.id.owe, j.optLong("owe"), false);
      value(c, v, R.id.owed, j.optLong("owed"), false);
      JSONArray d = j.optJSONArray("debts");
      int room = Math.max(0, (height - 24 - 28 - 48 - (add ? 48 : 0)) / 28);
      for (int i = 0; d != null && head && i < Math.min(room, d.length()); i++) {
        JSONObject x = d.optJSONObject(i);
        boolean mine = x.optBoolean("mine");
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.row);
        r.setTextViewText(R.id.name, (mine ? "عليّ لـ " : "لي عند ") + x.optString("name"));
        r.setTextViewText(R.id.amount, num(x.optLong("left"), false));
        r.setTextColor(R.id.amount, c.getColor(mine ? R.color.neg : R.color.acc));
        v.addView(R.id.rows, r);
      }
    }
    if (qatta) value(c, v, R.id.qatta, j.optLong("qatta"), true);
    return v;
  }
}
