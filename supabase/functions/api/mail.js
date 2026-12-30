// Sends the login code. Uses Resend, because Supabase's own emails can't carry a custom code. Needs the RESEND_API_KEY secret.
// MAIL_FROM is optional. Without it the test sender is used, which only reaches the email the Resend account belongs to.
export const mailReady = (env) => !!env('RESEND_API_KEY');
export async function sendCode(env, to, code) {
  const text = `Your Ad Launcher login code is ${code}\n\nIt works once and stops working after 10 minutes. If you did not try to log in, change your password.`;
  const r = await fetch(env('MAIL_URL') || 'https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env('RESEND_API_KEY')}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ from: env('MAIL_FROM') || 'Ad Launcher <onboarding@resend.dev>', to: [to], subject: `${code} is your login code`, text, html: `<div style="font:17px/1.5 Arial,sans-serif;color:#14171f;max-width:460px"><p>Your Ad Launcher login code:</p><p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:12px 0">${code}</p><p>It works once and stops working after 10 minutes.</p><p>If you did not try to log in, change your password.</p></div>` }) });
  if (!r.ok) { console.error('mail', r.status); return false; } return true;
}
export function newCode() { const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= 4294000000); return String(a[0] % 1000000).padStart(6, '0'); }
/** The code itself is never saved, only this. It is tied to the user, this login and the server's own key. */
export async function hashCode(secret, user, session, code) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${user}|${session}|${code}`)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
