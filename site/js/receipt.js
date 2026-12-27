// سجل القَطة أو الفواتير كملف PDF: تُرسم الصفحات على canvas (فيشكّل المتصفح الحروف العربية بنفسه) ثم تُحفظ كصور داخل PDF.
import { L, num, cur, dateTime, dateOnly, reasonText, transfers } from './util.js';

const W = 1240, H = 1754, M = 90, GREEN = '#0B5C3A', INK = '#17211C', MUT = '#5F6F67', LINE = '#D9E2DD', RED = '#B3261E';

export async function drawPages(q, me) {
  await Promise.all(['400', '500', '700'].map((w) => document.fonts.load(`${w} 30px Tajawal`, 'كاتب abc 123')));
  const logo = new Image(); logo.src = 'assets/logo-green.png'; await logo.decode();
  const rtl = document.documentElement.dir === 'rtl', pages = [];
  let c, y;
  const X = (x) => (rtl ? W - x : x); // x يقاس من بداية السطر
  const text = (s, x, { size = 28, w = 400, color = INK, end = false, max, ltr = false } = {}) => {
    c.font = `${w} ${size}px Tajawal, sans-serif`; c.fillStyle = color; c.direction = ltr ? 'ltr' : rtl ? 'rtl' : 'ltr';
    c.textAlign = end === rtl ? 'left' : 'right';
    if (ltr) s = '\u2066' + s + '\u2069';
    if (max) while (c.measureText(s).width > max && s.length > 2) s = s.slice(0, -2).trimEnd() + '…';
    c.fillText(s, X(x), y);
  };
  const rule = (color = LINE) => { c.fillStyle = color; c.fillRect(M, y, W - 2 * M, 2); };
  const add = () => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; pages.push(cv);
    c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    const h = 120, w = h * logo.width / logo.height; c.drawImage(logo, rtl ? W - M - w : M, 60, w, h);
    y = 110; text(q.bills ? L('سجل الفواتير', 'Bills record') : L('سجل القَطة', 'Qatta record'), W - M, { size: 34, w: 700, color: GREEN, end: true });
    y = 152; text(dateTime(Date.now()), W - M, { size: 24, color: MUT, end: true });
    y = 210; rule(GREEN); y = 270;
  };
  const room = (h) => { if (y + h > H - 120) add(); };
  const head = (s) => { room(150); y += 26; text(s, M, { size: 32, w: 700, color: GREEN }); y += 22; rule(); y += 44; };
  const name = (id, n) => (id === me.id ? `${me.first} ${me.last}` : n);

  add();
  text(q.name, M, { size: 46, w: 700, max: 700 });
  const finish = () => { pages.forEach((p, i) => { c = p.getContext('2d'); y = H - 60; text(L('صدر من كاتب', 'Issued by Katib'), M, { size: 22, color: MUT }); text(`${i + 1} / ${pages.length}`, W - M, { size: 22, color: MUT, end: true, ltr: true }); }); return pages; };
  if (q.bills) {
    text(`${L('المجموع', 'Total')} ${num(q.bills.reduce((a, b) => a + b.total, 0))} ${cur()}`, W - M, { size: 36, w: 700, end: true }); y += 44;
    text(`${me.first} ${me.last}`, M, { size: 24, color: MUT }); y += 24;
    for (const b of q.bills) {
      head(b.name); y -= 66; text(`${num(b.total)} ${cur()}`, W - M, { size: 30, w: 700, end: true, color: GREEN }); y += 66;
      for (const s of b.spends) { room(50); text(dateTime(s.at), M, { size: 25, color: MUT }); text(`${num(s.amount)} ${cur()}`, W - M, { size: 26, end: true }); y += 46; }
    }
    return finish();
  }
  const live = q.entries.filter((e) => !e.voided), total = live.reduce((a, e) => a + e.amount, 0);
  text(`${L('المجموع', 'Total')} ${num(total)} ${cur()}`, W - M, { size: 36, w: 700, end: true }); y += 44;
  text(`${L('أُنشئت في', 'Created')} ${dateOnly(q.at)}${q.closed ? L(' · مغلقة', ' · Closed') : ''}`, M, { size: 24, color: MUT }); y += 24;

  head(L('المشتركون', 'Members'));
  const cols = [M, 600, 780, 960];
  [L('الاسم', 'Name'), L('المدفوع', 'Paid'), L('القَطة', 'Share')].forEach((t, i) => text(t, cols[i], { size: 23, color: MUT })); text(L('الرصيد', 'Balance'), W - M, { size: 23, color: MUT, end: true }); y += 46;
  for (const m of q.members) {
    if (m.status === 'invited') continue;
    room(56); text(name(m.user, m.name) || m.username, cols[0], { w: 500, max: 440 }); text(num(m.paid), cols[1], { ltr: true }); text(num(m.share), cols[2], { ltr: true });
    text(num(m.net, true), W - M, { w: 700, color: m.net > 0 ? GREEN : m.net < 0 ? RED : INK, end: true, ltr: true }); y += 50;
  }
  const tr = transfers(q.members);
  if (tr.length) {
    head(L('من يحوّل لمن', 'Who pays whom'));
    for (const t of tr) { room(56); text(L(`من ${name(t.from.user, t.from.name)} إلى ${name(t.to.user, t.to.name)}`, `${name(t.from.user, t.from.name)} to ${name(t.to.user, t.to.name)}`), M, { max: 800 }); text(`${num(t.amount)} ${cur()}`, W - M, { w: 700, end: true }); y += 50; }
  }
  head(L('التسجيلات', 'Entries'));
  if (!q.entries.length) { text(L('لا تسجيلات.', 'No entries.'), M, { color: MUT }); y += 50; }
  for (const e of q.entries) {
    room(100); text(reasonText(e) + (e.voided ? L(' (ملغاة)', ' (voided)') : ''), M, { w: 500, max: 760, color: e.voided ? MUT : INK }); text(`${num(e.amount)} ${cur()}`, W - M, { w: 700, end: true, color: e.voided ? MUT : INK }); y += 36;
    text(`${dateTime(e.at)} · ${L('دفعها', 'Paid by')} ${name(e.payer, e.payer_name)} · ${L('على', 'For')} ${e.shares.map((s) => name(s.user, s.name)).join(L('، ', ', '))}`, M, { size: 22, color: MUT, max: W - 2 * M }); y += 26; rule(); y += 44;
  }
  const done = q.settlements.filter((s) => s.status === 'confirmed');
  if (done.length) {
    head(L('تحويلات مؤكدة', 'Confirmed transfers'));
    for (const s of done) { room(56); text(`${dateOnly(s.at)} · ${L('من', 'From')} ${name(s.from, s.from_name)} ${L('إلى', 'to')} ${name(s.to, s.to_name)}`, M, { size: 25, max: 800 }); text(`${num(s.amount)} ${cur()}`, W - M, { w: 700, end: true }); y += 50; }
  }
  return finish();
}

export function toPdf(jpegs) {
  const enc = new TextEncoder(), parts = [], at = []; let len = 0;
  const w = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, ...body) => { at[n] = len; w(`${n} 0 obj\n`); body.forEach(w); w('\nendobj\n'); };
  w('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${jpegs.length} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  jpegs.forEach((j, i) => {
    const n = 3 + i * 3, s = 'q 595 0 0 842 0 0 cm /I Do Q';
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`, j, '\nendstream');
    obj(n + 2, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
  });
  const xref = len, count = at.length;
  w(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export async function downloadReceipt(q, me) {
  const pages = await drawPages(q, me);
  const jpegs = await Promise.all(pages.map((p) => new Promise((ok) => p.toBlob(async (b) => ok(new Uint8Array(await b.arrayBuffer())), 'image/jpeg', 0.92))));
  const blob = toPdf(jpegs), file = new File([blob], `كاتب - ${q.name}.pdf`, { type: blob.type });
  // تطبيق الشاشة الرئيسية في آيفون لا ينزّل الملفات، فنفتح نافذة المشاركة والحفظ.
  if (navigator.standalone && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { return false; /* أُغلقت */ } return true; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
