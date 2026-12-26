// إرسال رسالة واحدة عبر المزوّد المختار في SMS_PROVIDER: taqnyat أو twilio.
type Env = (key: string) => string | undefined;

export async function sendSms(phone: string, body: string, env: Env, http: typeof fetch = fetch): Promise<void> {
  const need = (k: string) => { const v = env(k); if (!v) throw new Error(`missing ${k}`); return v; };
  let res: Response;
  if (env('SMS_PROVIDER') === 'twilio') {
    const sid = need('TWILIO_ACCOUNT_SID');
    res = await http(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Basic ' + btoa(`${sid}:${need('TWILIO_AUTH_TOKEN')}`), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: '+' + phone, From: need('SMS_SENDER'), Body: body }),
    });
  } else {
    res = await http('https://api.taqnyat.sa/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + need('TAQNYAT_TOKEN'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipients: [Number(phone)], body, sender: need('SMS_SENDER') }),
    });
  }
  if (!res.ok) throw new Error(`provider ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function sameSecret(a: string, b: string): Promise<boolean> {
  const h = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}
