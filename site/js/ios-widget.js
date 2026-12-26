import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// نص نافذة الآيفون. يُلصق في تطبيق Scriptable، ويقرأ فقط ما اختاره المستخدم في صفحة Widgets.
export const iosWidget = (token, site) => `// كاتب: نافذة الشاشة. لا ترسل هذا النص لأحد، ففيه رابط بياناتك.
const API = ${JSON.stringify(SUPABASE_URL + '/rest/v1/rpc/kt_widget')};
const KEY = ${JSON.stringify(SUPABASE_KEY)};
const TOKEN = ${JSON.stringify(token)};
const SITE = ${JSON.stringify(site)};
const C = { bg: "#17201C", ink: "#EDF4F0", mut: "#9AABA3", acc: "#4FD19A", on: "#04211A", neg: "#FF9088" };
const size = config.widgetFamily || "medium";
const files = FileManager.local();
const cache = files.joinPath(files.documentsDirectory(), "katib-widget.json");

async function load() {
  try {
    const r = new Request(API);
    r.method = "POST";
    r.headers = { "Content-Type": "application/json", apikey: KEY };
    r.body = JSON.stringify({ p_token: TOKEN });
    r.timeoutInterval = 10;
    const d = await r.loadJSON();
    if (typeof d.ok !== "boolean") throw new Error("bad reply");
    files.writeString(cache, JSON.stringify(d));
    return d;
  } catch (e) {
    return files.fileExists(cache) ? JSON.parse(files.readString(cache)) : null;
  }
}
const num = (h, sign) => (h < 0 ? "-" : sign && h > 0 ? "+" : "") + (Math.abs(h) / 100).toLocaleString("en-US", { minimumFractionDigits: h % 100 ? 2 : 0, maximumFractionDigits: 2 });
function text(to, s, font, color) {
  const t = to.addText(s);
  t.font = font; t.textColor = new Color(color); t.lineLimit = 1; t.minimumScaleFactor = 0.6;
  return t;
}
// في اليمين إلى اليسار: القيمة يساراً والاسم يميناً
function pair(to, label, value, color, big) {
  const r = to.addStack();
  r.centerAlignContent();
  text(r, value, big ? Font.boldSystemFont(18) : Font.semiboldSystemFont(14), color);
  r.addSpacer();
  text(r, label, Font.systemFont(14), big ? C.mut : C.ink);
}
function build(d) {
  const w = new ListWidget();
  w.backgroundColor = new Color(C.bg);
  w.setPadding(14, 14, 14, 14);
  const show = (d && d.show) || [], debts = show.includes("debts"), qatta = show.includes("qatta"), add = show.includes("add");
  w.url = SITE + (!show.length ? "#/widgets" : size === "small" && add ? "#/new" : "#/home");
  const head = w.addStack();
  head.addSpacer();
  text(head, "كاتب", Font.boldSystemFont(15), C.acc);
  w.addSpacer(6);
  if (!show.length) {
    const t = w.addText(d ? "افتح كاتب ثم المزيد ثم Widgets لربط النافذة" : "لا يوجد اتصال بالإنترنت");
    t.font = Font.systemFont(14); t.textColor = new Color(C.ink); t.rightAlignText();
    return w;
  }
  if (debts) {
    pair(w, "عليّ", num(d.owe), d.owe ? C.neg : C.ink, true);
    w.addSpacer(3);
    pair(w, "لي", num(d.owed), d.owed ? C.acc : C.ink, true);
  }
  if (qatta) { w.addSpacer(3); pair(w, "القَطة", num(d.qatta, true), d.qatta < 0 ? C.neg : d.qatta ? C.acc : C.ink, true); }
  if (debts && size === "large") {
    w.addSpacer(10);
    for (const x of d.debts) { pair(w, (x.mine ? "عليّ لـ " : "لي عند ") + x.name, num(x.left), x.mine ? C.neg : C.acc); w.addSpacer(6); }
  }
  w.addSpacer();
  if (add) {
    const b = w.addStack();
    b.backgroundColor = new Color(C.acc); b.cornerRadius = 11; b.setPadding(7, 0, 7, 0);
    if (size !== "small") b.url = SITE + "#/new";
    b.addSpacer(); text(b, "تسجيل", Font.boldSystemFont(15), C.on); b.addSpacer();
  }
  w.refreshAfterDate = new Date(Date.now() + 30 * 60000);
  return w;
}
const widget = build(await load());
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
`;
