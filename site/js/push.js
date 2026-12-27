// إشعارات الجوال على هذا الجهاز (Web Push).
import { rpc, AppError } from './api.js';
import { L } from './util.js';

const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const current = async () => (can() ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) || null : null);
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const save = (s) => { const { endpoint, keys } = s.toJSON(); return rpc('push_on', { p_endpoint: endpoint, p_key: keys.p256dh, p_auth: keys.auth }); };

// on | off | denied | ios (يلزم إضافته للشاشة الرئيسية) | none
export async function pushState() {
  if (!can()) return apple() ? 'ios' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  return (await current()) && Notification.permission === 'granted' ? 'on' : 'off';
}
export async function pushOn(key) {
  if (await Notification.requestPermission() !== 'granted') return; // الإذن أولاً: الآيفون يشترط أن يأتي مع الضغطة نفسها
  if (!key) throw new AppError('push', L('الإشعارات غير جاهزة الآن. حاول بعد قليل.', 'Notifications are not ready yet. Try again shortly.'));
  const reg = await navigator.serviceWorker.ready;
  let s = await reg.pushManager.getSubscription();
  try { s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); }
  catch (e) { console.warn('katib', e); throw new AppError('push', L('تعذّر تفعيل الإشعارات في هذا المتصفح. جرّب Chrome أو Safari.', 'Could not turn on notifications in this browser. Try Chrome or Safari.')); }
  try { await save(s); } catch (e) { await s.unsubscribe().catch(() => {}); throw e; }
}
export async function pushOff() {
  const s = await current(); if (!s) return;
  await rpc('push_off', { p_endpoint: s.endpoint }).finally(() => s.unsubscribe());
}
// عند كل دخول: يؤكد للخادم أن الجهاز ما زال مسجلاً لصاحبه.
export async function pushSync() { const s = await current(); if (s && Notification.permission === 'granted') await save(s); }
