package io.github.amaljefri.katib;

import android.app.Activity;
import android.os.Bundle;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

/** للاختبار فقط: يعرض النافذة بمقاسات واختيارات مختلفة، وليس في النسخة المنشورة. */
public class PreviewActivity extends Activity {
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    float d = getResources().getDisplayMetrics().density;
    LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setPadding(20, 80, 20, 20);
    String debts = "\"owe\":30050,\"owed\":1250000,\"debts\":[{\"name\":\"سارة الحربي\",\"mine\":true,\"left\":20050},{\"name\":\"خالد بن عبدالرحمن القحطاني\",\"mine\":false,\"left\":1250000},{\"name\":\"Reem\",\"mine\":true,\"left\":10000}]";
    String[] data = { "{\"ok\":true,\"show\":[\"debts\",\"qatta\",\"add\"]," + debts + ",\"qatta\":-4525}", "{\"ok\":true,\"show\":[\"debts\",\"qatta\",\"add\"]," + debts + ",\"qatta\":7500}",
      "{\"ok\":true,\"show\":[\"add\"]}", "{\"ok\":true,\"show\":[\"debts\"]," + debts + "}", "{\"ok\":false,\"error\":\"unlinked\"}" };
    int[][] size = { { 340, 250 }, { 300, 110 }, { 180, 70 }, { 260, 150 }, { 200, 110 } };
    for (int i = 0; i < data.length; i++) {
      FrameLayout f = new FrameLayout(this);
      f.addView(KatibWidget.view(this, size[i][1], data[i]).apply(getApplicationContext(), f));
      LinearLayout.LayoutParams p = new LinearLayout.LayoutParams((int) (size[i][0] * d), (int) (size[i][1] * d)); p.bottomMargin = (int) (8 * d);
      l.addView(f, p);
    }
    setContentView(l);
  }
}
