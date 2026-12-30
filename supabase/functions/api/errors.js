// Turns Meta's errors into plain words, and decides when the whole queue must stop.
const RATE = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);
const PERMISSION = new Set([3, 10, 102, 190, 294]);
const LIMITED = new Set([368, 1404078, 1487366]);

/** kind: rate, permission, restricted (all three stop the queue), lost (no clear answer), rejected (only this ad failed) */
export function classify(e) {
  if (e?.name === 'Blocked') return 'blocked';
  const c = Number(e?.code), sub = Number(e?.subcode), t = `${e?.title || ''} ${e?.raw || ''} ${e?.userMsg || ''}`;
  if (RATE.has(c)) return 'rate';
  if (LIMITED.has(c) || LIMITED.has(sub) || /(account|user|profile|page).{0,40}(disabled|restricted|limited|flagged|suspended)|unusual activity|suspicious|temporarily blocked|restricted from advertising/i.test(t)) return 'restricted';
  if (sub === 1885183 || PERMISSION.has(c) || (c >= 200 && c <= 299)) return 'permission';
  if (e?.lost || e?.transient) return 'lost';
  return 'rejected';
}
export function plain(e) {
  const kind = classify(e), c = Number(e?.code), sub = Number(e?.subcode), said = String(e?.userMsg || e?.raw || e?.message || '').trim();
  if (kind === 'blocked') return e.message;
  if (kind === 'rate') return 'Meta says we are going too fast. The queue is stopped so your account stays safe. Wait 10 minutes, then press Resume.';
  if (sub === 1885183) return 'Your Meta app is still in Development mode. Switch it to Live at developers.facebook.com, then press Resume.';
  if (c === 190 || c === 102) return 'Meta no longer accepts the saved key. Make a new one and save it in Settings, under Ad accounts. Then press Resume.';
  if (kind === 'permission') return `Meta says this app is missing a permission. Check that the system user has the ad account, Page, Instagram, pixel and app.${said ? ` Meta said: “${said}”` : ''}`;
  if (kind === 'restricted') return `Meta put a limit on the account. Do not launch more. Open Account Quality in Meta to see why.${said ? ` Meta said: “${said}”` : ''}`;
  if (kind === 'lost') return 'Meta did not give a clear answer. The app looked first, so it never makes the same ad twice.';
  return said ? `Meta said no: “${said}”` : 'Meta said no and gave no reason.';
}
