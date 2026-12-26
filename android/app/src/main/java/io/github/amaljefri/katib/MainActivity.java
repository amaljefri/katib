package io.github.amaljefri.katib;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** يستقبل الربط من الموقع (katib://link?t=...) ثم يضيف النافذة إلى الشاشة. */
public class MainActivity extends Activity {
  private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

  @Override protected void onCreate(Bundle b) { super.onCreate(b); handle(getIntent()); }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); handle(i); }
  @Override protected void onResume() { super.onResume(); show(); }

  private void handle(Intent i) {
    Uri u = i.getData();
    String t = u != null && "katib".equals(u.getScheme()) && u.isHierarchical() ? u.getQueryParameter("t") : null;
    if (t == null || !t.matches("[0-9a-f]{64}")) return;
    i.setData(null);
    KatibWidget.prefs(this).edit().putString("token", t).remove("data").apply();
    KatibWidget.paint(this);
    new Thread(() -> { KatibWidget.fetch(getApplicationContext()); KatibWidget.paint(getApplicationContext()); }).start();
  }

  private TextView text(String s, int size, int color) {
    TextView t = new TextView(this);
    t.setText(s); t.setTextSize(size); t.setTextColor(getColor(color)); t.setGravity(Gravity.CENTER); t.setLineSpacing(0, 1.3f);
    return t;
  }
  private void button(LinearLayout l, String s, boolean main, View.OnClickListener f) {
    TextView t = text(s, 17, main ? R.color.on : R.color.ink);
    if (main) t.setBackgroundResource(R.drawable.button);
    t.setOnClickListener(f);
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(52)); p.topMargin = dp(12);
    l.addView(t, p);
  }
  private void show() {
    boolean linked = KatibWidget.prefs(this).contains("token"), placed = KatibWidget.ids(this).length > 0;
    AppWidgetManager m = AppWidgetManager.getInstance(this);
    boolean pin = Build.VERSION.SDK_INT >= 26 && m.isRequestPinAppWidgetSupported();
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setPadding(dp(28), dp(28), dp(28), dp(28)); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
    ImageView logo = new ImageView(this); logo.setImageResource(R.mipmap.icon); l.addView(logo, dp(84), dp(84));
    TextView t = text(!linked ? "اربط النافذة بحسابك" : placed ? "النافذة على شاشتك" : "تم الربط", 24, R.color.ink); t.setPadding(0, dp(20), 0, dp(6)); l.addView(t);
    l.addView(text(!linked ? "افتح كاتب ثم المزيد ثم Widgets، واضغط ربط التطبيق." : placed ? "تتحدث كل نصف ساعة تقريباً. لتغيير ما تعرضه افتح Widgets في كاتب."
      : pin ? "بقي أن تضيف النافذة إلى شاشتك." : "اضغط مطولاً على شاشتك الرئيسية، ثم الأدوات، ثم كاتب.", 16, R.color.mut));
    if (linked && pin) button(l, placed ? "إضافة نافذة أخرى" : "إضافة النافذة إلى الشاشة", !placed, v -> m.requestPinAppWidget(new ComponentName(this, KatibWidget.class), null, null));
    button(l, "افتح كاتب", !linked, v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(KatibWidget.SITE + "#/widgets"))));
    setContentView(l);
  }
}
