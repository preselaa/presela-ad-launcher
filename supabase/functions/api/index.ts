// Ad Launcher engine. Every request needs a signed-in user who passed the second step. Only this server talks to Meta.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { canLaunch, runChecks } from './checks.js';
import { download, listFolder, sniff, typeOf } from './drive.js';
import { classify, plain } from './errors.js';
import { hashCode, mailReady, newCode, sendCode } from './mail.js';
import { makeMeta, NEEDS } from './meta.js';
import { readCountries } from './names.js';
import { major } from './payloads.js';
import { cleanOff } from './placements.js';
import { CHANNEL, onChannel, productOf, readProduct, shopifyReady } from './shop.js';
import { connectFor, every, keyFor, makeStore, workFor } from './store.js';

const env = (k: string) => Deno.env.get(k) || '';
const URL_ = env('SUPABASE_URL'), SERVICE = env('SUPABASE_SERVICE_ROLE_KEY'), ANON = env('SUPABASE_ANON_KEY');
const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(URL_, SERVICE, quiet), store = makeStore(db);
// Any site may ask, but nothing answers without a login and its second step. There are no cookies to steal.
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '86400' };
class Say extends Error { constructor(m: string, public status = 400, public more: Record<string, unknown> = {}) { super(m); } }
const must = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; };
const isId = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const later = (p: Promise<unknown>) => { const safe = p.catch((e) => console.error('background', String(e?.message || e).slice(0, 300))); (globalThis as any).EdgeRuntime?.waitUntil(safe); };
const resolve = async (host: string) => { try { return [...await Deno.resolveDns(host, 'A').catch(() => []), ...await Deno.resolveDns(host, 'AAAA').catch(() => [])]; } catch { return []; } };

type Who = { id: string; email: string; session: string; aal: string; jwt: string; step: any };
async function who(req: Request): Promise<Who> {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''); if (!jwt) throw new Say('Please log in.', 401);
  const { data, error } = await db.auth.getUser(jwt); if (error || !data.user) throw new Say('Please log in.', 401);
  // getUser already proved this token is real, so its contents can be read.
  let c: any = {}; try { c = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0)))); } catch { /* not a normal token */ }
  if (!isId(c.session_id) || c.sub !== data.user.id) throw new Say('Please log in.', 401);
  const step = must(await db.rpc('srv_step', { p_user: data.user.id, p_session: c.session_id })) as any;
  if (!step.confirmed) throw new Say('Confirm your email first. Check your inbox for the link.', 401);
  return { id: data.user.id, email: data.user.email!, session: c.session_id, aal: c.aal, jwt, step };
}
const apps = async (u: Who) => must(await db.auth.admin.mfa.listFactors({ userId: u.id })).factors.filter((f: any) => f.factor_type === 'totp' && f.status === 'verified').map((f: any) => f.id as string);
// Each ad account can have its own key, saved by its user. The META_TOKEN secret belongs to the app's owner, and nobody else can use it.
const shared = (u: Who) => (u.step.owner ? env('META_TOKEN') : '') || null;
const tokenFor = (u: Who, s: any): Promise<string | null> => keyFor(db, u.id, s.account_id, shared(u) as any) as any;

// ---------- what works before the second step ----------
const LOCKED = 'Too many wrong tries. Wait 15 minutes, then ask for a new code.';
const before: Record<string, (b: any, u: Who) => Promise<unknown>> = {
  me: async (_b, u) => ({ email: u.email, passed: u.step.passed, first: u.step.first, app: u.step.apps.length > 0, email_ready: mailReady(env), locked_until: u.step.locked_until, owner: u.step.owner, shared_key: !!shared(u) }),
  send_code: async (_b, u) => {
    if (!mailReady(env)) throw new Say('Email codes are not set up yet. Use an authenticator app.');
    const code = newCode(), said = must(await db.rpc('srv_new_code', { p_user: u.id, p_session: u.session, p_hash: await hashCode(SERVICE, u.id, u.session, code) })) as string;
    if (said !== 'ok') throw new Say(said === 'locked' ? LOCKED : said === 'soon' ? 'A code was just sent. Wait 30 seconds before you ask again.' : 'Too many codes this hour. Try again later.');
    if (!(await sendCode(env, u.email, code))) throw new Say('The email could not be sent. Try again in a minute.', 502);
    return { ok: true };
  },
  check_code: async (b, u) => {
    const code = String(b.code || '').replace(/\D/g, ''); if (code.length !== 6) throw new Say('The code has 6 numbers.');
    const said = must(await db.rpc('srv_try_code', { p_user: u.id, p_session: u.session, p_hash: await hashCode(SERVICE, u.id, u.session, code) })) as string;
    if (said !== 'ok') throw new Say(said === 'locked' ? LOCKED : said === 'expired' ? 'That code is no longer good. Ask for a new one.' : 'That code is not right.');
    // An app that someone added without passing the second step is thrown out here.
    for (const id of await apps(u)) if (!u.step.apps.includes(id)) await db.auth.admin.mfa.deleteFactor({ id, userId: u.id });
    return { ok: true };
  },
  pass_app: async (_b, u) => {
    if (u.aal !== 'aal2') throw new Say('Type the code from your authenticator app first.');
    const said = must(await db.rpc('srv_pass_app', { p_user: u.id, p_session: u.session, p_apps: await apps(u) })) as string;
    if (said !== 'ok') throw new Say('This authenticator app was not approved. Use the email code instead.'); return { ok: true };
  },
};

// ---------- what needs the second step ----------
const mine = async (u: Who) => must(await db.from('settings').select('*').eq('user_id', u.id).single()) as any;
const client = async (u: Who, s: any, mode: string, target?: string) => {
  if (!s.ad_account_id) throw new Say('Pick your ad account in Settings first.');
  const m = await connectFor({ db, store, user: u.id, s, mode, token: mode === 'live' ? await tokenFor(u, s) : null, target, hooks: { log: (r: any) => store.log({ ...r, user_id: u.id, mode }) } });
  if (!m) throw new Say('Facebook is not connected yet. Open Settings, then Ad accounts, and save your Facebook key.');
  return m;
};
const tell = async <T>(p: Promise<T>) => { try { return await p; } catch (e) { if (['MetaError', 'Blocked'].includes((e as Error).name)) throw new Say(plain(e), 400, { kind: classify(e) }); throw e; } };
const hash = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const words = (v: unknown, max: number, len: number) => [...new Set((Array.isArray(v) ? v : []).map((x) => str(x, len + 1)).filter(Boolean))].slice(0, max);
const CTA = ['SHOP_NOW', 'LEARN_MORE', 'ORDER_NOW', 'BUY_NOW', 'GET_OFFER', 'SIGN_UP'];

/** Turns what the screen sent into clean rows and settings. Nothing from the browser is trusted as it is. */
async function gather(b: any, u: Who) {
  const s = await mine(u), target = ['new_campaign', 'new_adset', 'existing_adset'].includes(b.target) ? b.target : 'new_campaign', x = b.setup || {};
  if (!Array.isArray(b.ads)) throw new Say('Nothing to launch.'); if (b.ads.length > 101) b.ads.length = 101;
  const link = (v: unknown) => { let t = str(v, 1000); if (t && !/^https?:\/\//i.test(t)) t = `https://${t}`; try { return t ? new URL(t).href : ''; } catch { return t; } };
  const ads: any[] = await Promise.all((b.ads as any[]).map(async (a: any) => { const copy = { primaries: words(a.primaries, 5, 5000), headlines: words(a.headlines, 5, 500), descriptions: words(a.descriptions, 5, 500), cta: CTA.includes(a.cta) ? a.cta : 'SHOP_NOW' }; return { name: str(a.name, 250), feed_file: isId(a.feed) ? a.feed : null, story_file: isId(a.story) ? a.story : null, product_id: isId(a.product_id) ? a.product_id : null, link: link(a.link), copy, copy_hash: await hash(JSON.stringify([copy.primaries, copy.headlines])) }; }));
  const where = x.countries === undefined ? { codes: ['US'], bad: [] } : readCountries([].concat(x.countries).join(',').slice(0, 1000)), age = (v: unknown, d: number) => Math.min(65, Math.max(18, Math.round(Number(v) || d))), start = x.start_time && Date.parse(x.start_time);
  const setup: any = { campaign_name: str(x.campaign_name, 200) || 'New campaign', adset_name: str(x.adset_name, 200) || 'Broad', budget: Math.round((Number(x.budget) || 0) * 100) / 100, budget_on: x.budget_on === 'adset' ? 'adset' : 'campaign', countries: where.codes, bad_countries: where.bad, age_min: age(x.age_min, 18), age_max: age(x.age_max, 65), start_time: start ? new Date(start).toISOString() : null, click_id: str(b.click_id, 60) };
  if (setup.age_max < setup.age_min) setup.age_max = setup.age_min;
  return { s, target, ads, setup, products: must(await db.from('products').select('*').eq('user_id', u.id)) as any[] };
}
/** True when at least one real ad was made and checked in this ad account. */
const proven = async (u: Who, account: string) => { const l = (must(await db.from('launches').select('id').eq('user_id', u.id).eq('mode', 'live').eq('ad_account_id', account || '').limit(1000)) as any[]).map((x) => x.id); for (let i = 0; i < l.length; i += 50) if ((must(await db.from('ads').select('id').in('launch_id', l.slice(i, i + 50)).eq('status', 'checked').limit(1)) as any[]).length) return true; return false; };
async function judge(b: any, u: Who) {
  const g = await gather(b, u), { s, target, ads, setup, products } = g, ids = [...new Set(ads.flatMap((a) => [a.feed_file, a.story_file]).filter(Boolean))] as string[];
  const files: any = {}; if (ids.length) for (const f of must(await db.from('files').select('*').eq('user_id', u.id).in('id', ids)) as any[]) files[f.id] = f;
  // The saved size comes from the browser, so the real one is read from storage.
  await Promise.all(Object.values(files).filter((f: any) => !f.cleared_at).map(async (f: any) => { const i = await db.storage.from('creatives').info(f.path); if (i.error || !i.data) f.mime = 'missing'; else { f.size = Number((i.data as any).size) || f.size; f.mime = (i.data as any).contentType || f.mime; } }));
  const stores: any = {}, links = [...new Set(ads.map((a) => a.link).filter(Boolean))].slice(0, 20);
  await Promise.all(links.map(async (l) => { const r: any = await readProduct(l, { resolve }); if (r.ok && r.shop === 'shopify') r.channel = u.step.owner ? await onChannel(r, env) : 'user'; stores[l] = r; }));
  // "Used before" looks at this account's own launches, in the same mode.
  const shas = [...new Set(Object.values(files).map((f: any) => f.sha256).filter(Boolean))], usedFiles = new Set<string>(), usedCopy = new Set<string>();
  const old = must(await db.from('ads').select('copy_hash,feed_file,story_file,launches!inner(mode)').eq('user_id', u.id).eq('launches.mode', s.mode).not('ad_id', 'is', null).order('created_at', { ascending: false }).limit(1000)) as any[]; old.forEach((o) => usedCopy.add(o.copy_hash));
  if (shas.length && old.length) { const used = new Set(old.flatMap((o) => [o.feed_file, o.story_file]).filter(Boolean)); for (const f of must(await db.from('files').select('id,sha256').eq('user_id', u.id).in('sha256', shas)) as any[]) if (used.has(f.id)) usedFiles.add(f.sha256); }
  let campaign_id = null, adset_id = null, unlocked = s.allow_existing === true;
  if (target !== 'new_campaign' && unlocked) {
    const m = await client(u, s, s.mode); campaign_id = str(b.campaign_id, 30); adset_id = target === 'existing_adset' ? str(b.adset_id, 30) : null;
    if (!/^\d+$/.test(campaign_id)) throw new Say('Pick a campaign.'); if (target === 'existing_adset' && !/^\d+$/.test(adset_id!)) throw new Say('Pick an ad set.');
    const c: any = await tell(m.campaign(campaign_id)); if (c.account_id && String(c.account_id) !== s.ad_account_id) throw new Say('That campaign is in a different ad account.');
    setup.uses_campaign_budget = Number(c.daily_budget) > 0 || Number(c.lifetime_budget) > 0; setup.campaign_name = c.name; setup.existing_budget = major(c.daily_budget, s.currency) || null;
    if (adset_id) { const a: any = await tell(m.adset(adset_id)); if (String(a.campaign_id) !== campaign_id) throw new Say('That ad set is not in that campaign.'); if (a.is_dynamic_creative) throw new Say('That ad set only takes dynamic creative ads. Pick another one.'); setup.adset_name = a.name; }
  }
  // The one-ad rule is for each ad account: a new account has a new Page and pixel to prove.
  if (s.mode === 'live') s.first_live_done = await proven(u, s.ad_account_id);
  const left_today = s.mode === 'live' ? Math.max(0, s.daily_ad_limit - await store.madeSince(u.id, Date.now() - 24 * 3600000)) : Infinity;
  const checks = (runChecks as any)({ ads, files, setup, settings: s, stores, products, usedFiles, usedCopy, left_today, connected: s.mode === 'practice' || !!(await tokenFor(u, s)), target, unlocked });
  return { ...g, checks, campaign_id, adset_id };
}
const launchOf = async (id: unknown, u: Who) => { const l = isId(id) ? must(await db.from('launches').select('*').eq('id', id as string).eq('user_id', u.id).maybeSingle()) as any : null; if (!l) throw new Say('That launch was not found.', 404); return l; };
const go = (u: Who) => later(workFor({ db, user: u.id, fallback: shared(u) as any }));

const after: Record<string, (b: any, u: Who) => Promise<unknown>> = {
  trust_app: async (_b, u) => { const a = await apps(u); must(await db.rpc('srv_trust_apps', { p_user: u.id, p_apps: a })); return { app: a.length > 0 }; },
  drop_app: async (b, u) => { if (!u.step.apps.includes(b.id)) throw new Say('That app was not found.'); if (!mailReady(env)) throw new Say('Email codes are not set up yet, so the app is your only second step. Keep it.'); must(await db.auth.admin.mfa.deleteFactor({ id: b.id, userId: u.id })); must(await db.rpc('srv_trust_apps', { p_user: u.id, p_apps: await apps(u) })); return { ok: true }; },
  connection: async (_b, u) => {
    const s = await mine(u); if (!s.ad_account_id) throw new Say('Pick your ad account first.');
    const run = async (mode: string) => {
      const m = await client(u, s, mode), one = async (label: string, p: Promise<any>, pick: (d: any) => any) => { try { const d = await p; return { label, ...pick(d) }; } catch (e) { return { label, ok: false, text: plain(e) }; } };
      const find = (key: string, name: string, id: string) => (d: any) => { const list = (d.data || []).map((x: any) => ({ id: String(x.id), name: x[name] })), hit = list.find((x: any) => x.id === id); return { key, list, ok: !!hit, id: hit?.id, name: hit?.name, text: hit ? hit.name : list.length ? 'Pick one below.' : `None found. In Meta, give the system user access to the ${({ page: 'Page', instagram: 'Instagram account', pixel: 'pixel (it is under Datasets)' } as any)[key]}.` }; };
      const out = [await one('Ad account', m.account(), (d) => ({ key: 'ad_account', ok: d.account_status === 1, id: s.ad_account_id, name: d.name, currency: d.currency, timezone: d.timezone_name, text: d.account_status === 1 ? d.name : `${d.name}: Meta says this account is not active (status ${d.account_status}).` })), await one('Facebook Page', m.pages(), find('page', 'name', s.page_id)), await one('Instagram', m.instagrams(s.page_id), find('instagram', 'username', s.instagram_id)), await one('Pixel', m.pixels(), find('pixel', 'name', s.pixel_id))];
      const bad = out.filter((x: any) => !x.ok);
      if (mode === 'live' && bad.length) try {
        const miss: string[] = await m.missing();
        if (miss.length) for (const x of bad) x.text += ` The key is missing: ${miss.join(', ')}.`;
        else for (const x of bad) x.text += ' The key has every permission it needs.';
      } catch { /* the line above already says what is wrong */ }
      return out;
    };
    const live = !!(await tokenFor(u, s)), parts: any[] = await run(live ? 'live' : 'practice');
    if (live) { const p: any = { account_checked_at: parts.every((x) => x.ok) ? new Date().toISOString() : null }; for (const x of parts) if (x.ok) { p[`${x.key}_name`] = x.name; if (x.currency) p.currency = x.currency; if (x.timezone) p.timezone = str(x.timezone, 60); } must(await db.from('settings').update(p).eq('user_id', u.id)); }
    return { real: live, parts };
  },
  save_ids: async (b, u) => {
    const s = await mine(u), p: any = {}; for (const [k, n] of [['ad_account_id', 'ad_account_name'], ['page_id', 'page_name'], ['instagram_id', 'instagram_name'], ['pixel_id', 'pixel_name']]) if (k in b) { const v = str(b[k], 40).replace(/^act_/, ''); if (v && !/^\d{5,25}$/.test(v)) throw new Say('These are numbers only. Copy the number again.'); if ((v || null) !== s[k]) { p[k] = v || null; p[n] = null; if (k === 'ad_account_id') p.timezone = null; p.account_checked_at = null; if (s.mode === 'live') p.mode = 'practice'; } }
    if (Object.keys(p).length) { const r = await db.from('settings').update(p).eq('user_id', u.id); if (r.error?.code === '23505') throw new Say('You already saved that ad account. Switch to it in the list instead.'); must(r); } return { ok: true, back_to_practice: p.mode === 'practice' };
  },
  // The ad account's own time zone. Read from Meta once, then saved. Without a key there is none, and the screen uses the computer's.
  zone: async (_b, u) => {
    const s = await mine(u); if (s.timezone || !s.ad_account_id || !(await tokenFor(u, s))) return { timezone: s.timezone || null };
    try { const d: any = await (await client(u, s, 'live')).account(), timezone = str(d.timezone_name, 60) || null; if (timezone) must(await db.from('settings').update({ timezone }).eq('user_id', u.id).eq('ad_account_id', s.ad_account_id)); return { timezone }; } catch (e) { if (['MetaError', 'Blocked', 'Say', 'Error'].includes((e as Error).name)) return { timezone: null }; throw e; }
  },
  set_mode: async (b, u) => {
    if (b.mode === 'practice') { must(await db.from('settings').update({ mode: 'practice' }).eq('user_id', u.id)); return { ok: true }; }
    const s = await mine(u); if (b.confirm !== 'REAL') throw new Say('Type REAL to turn on real mode.'); if (!(await tokenFor(u, s))) await client(u, s, 'live');
    if (!s.account_checked_at) throw new Say('Press Test connection first. All four lines must be green.');
    must(await db.from('settings').update({ mode: 'live' }).eq('user_id', u.id)); go(u); return { ok: true };
  },
  // ---------- more than one ad account ----------
  account_new: async (b, u) => ({ id: must(await db.rpc('srv_new_account', { p_user: u.id, p_label: str(b.label, 60) || 'New ad account' })) }),
  account_use: async (b, u) => { if (!isId(b.id) || !must(await db.rpc('srv_use_account', { p_user: u.id, p_account: b.id }))) throw new Say('That ad account was not found.', 404); go(u); return { ok: true }; },
  account_name: async (b, u) => { const label = str(b.label, 60); if (!label || !isId(b.id)) throw new Say('Type a name.'); must(await db.from('accounts').update({ label }).eq('id', b.id).eq('user_id', u.id)); return { ok: true }; },
  account_del: async (b, u) => {
    const a = isId(b.id) ? must(await db.from('accounts').select('*').eq('id', b.id).eq('user_id', u.id).maybeSingle()) as any : null; if (!a) throw new Say('That ad account was not found.', 404);
    if ((await mine(u)).account_id === a.id) throw new Say('This ad account is in use. Switch to another one first.');
    if (a.ad_account_id && (must(await db.from('launches').select('id').eq('user_id', u.id).eq('ad_account_id', a.ad_account_id).in('status', ['running', 'stopped']).limit(1)) as any[]).length) throw new Say('A launch in this ad account is not finished. Let it finish first.');
    must(await db.from('accounts').delete().eq('id', a.id).eq('user_id', u.id)); return { ok: true };
  },
  // The key is tested with Meta before it is saved. It is never sent back, logged or shown.
  key_save: async (b, u) => {
    const t = String(b.token || '').replace(/\s+/g, ''); if (!/^[A-Za-z0-9_-]{30,700}$/.test(t)) throw new Say('That does not look like a Facebook key. Copy the whole key again. It usually starts with EAA.');
    let s = await mine(u); if (!s.account_id) { must(await db.rpc('srv_new_account', { p_user: u.id, p_label: 'My ad account' })); s = await mine(u); }
    const m = (makeMeta as any)({ token: t, account: s.ad_account_id || '', log: (r: any) => store.log({ ...r, user_id: u.id, mode: 'live' }) }); let miss: string[];
    try { miss = await m.missing(); } catch (e) { throw new Say(classify(e) === 'lost' ? 'Meta did not answer. Try again in a minute.' : 'Meta does not accept that key. Make a new one and copy all of it.'); }
    if (miss.length) throw new Say(`Not saved. This key is missing: ${miss.join(', ')}. Make a new key and tick all ${NEEDS.length} permissions.`);
    if (must(await db.rpc('srv_save_token', { p_user: u.id, p_account: s.account_id, p_token: t })) !== true) throw new Say('The key could not be saved. Try again.'); return { ok: true };
  },
  key_drop: async (_b, u) => { const s = await mine(u); if (!s.account_id) throw new Say('There is no saved key.'); must(await db.rpc('srv_save_token', { p_user: u.id, p_account: s.account_id, p_token: null })); if (!shared(u)) must(await db.from('settings').update({ mode: 'practice', account_checked_at: null }).eq('user_id', u.id)); return { ok: true }; },
  ad_accounts: async (_b, u) => {
    const s = await mine(u), t = await tokenFor(u, s); if (!t) throw new Say('Save your Facebook key first.');
    const d: any = await tell((makeMeta as any)({ token: t, account: s.ad_account_id || '', log: (r: any) => store.log({ ...r, user_id: u.id, mode: 'live' }) }).adAccounts());
    return { list: (d.data || []).map((a: any) => ({ id: String(a.account_id || a.id).replace(/^act_/, ''), name: a.name, active: a.account_status === 1, currency: a.currency })) };
  },
  set_existing: async (b, u) => { if (b.on && b.confirm !== true) throw new Say('Confirm the warning first.'); must(await db.from('settings').update({ allow_existing: b.on === true }).eq('user_id', u.id)); return { ok: true }; },
  campaigns: async (_b, u) => { const s = await mine(u); if (!s.allow_existing) throw new Say('Existing campaigns are locked. Unlock them in Settings first.'); const d: any = await tell((await client(u, s, s.mode)).campaigns()); return { list: (d.data || []).filter((c: any) => c.objective === 'OUTCOME_SALES' && !/DELETED|ARCHIVED/.test(c.status)).map((c: any) => ({ id: c.id, name: c.name, status: c.effective_status || c.status, budget: major(c.daily_budget, s.currency) || null })) }; },
  adsets: async (b, u) => { const s = await mine(u); if (!s.allow_existing) throw new Say('Existing campaigns are locked. Unlock them in Settings first.'); if (!/^\d+$/.test(String(b.campaign_id))) throw new Say('Pick a campaign.'); const d: any = await tell((await client(u, s, s.mode)).adsets(b.campaign_id)); return { list: (d.data || []).filter((c: any) => !/DELETED|ARCHIVED/.test(c.status)).map((c: any) => ({ id: c.id, name: c.name, status: c.effective_status || c.status, budget: major(c.daily_budget, s.currency) || null })) }; },
  look: async (b) => { const r: any = await readProduct(str(b.link, 1000).replace(/^(?!https?:\/\/)/i, 'https://'), { resolve }); if (!r.ok) throw new Say(r.why + '.'); return r; },
  // Asks Shopify about a list of product links, for the Products page and the launch page.
  channel: async (b, u) => {
    const links = [...new Set((Array.isArray(b.links) ? b.links : []).map((x: unknown) => str(x, 1000)).filter(Boolean))].slice(0, 60) as string[], out: Record<string, { state: string; text: string }> = {};
    for (let i = 0; i < links.length; i += 6) await Promise.all(links.slice(i, i + 6).map(async (l) => { const p = productOf(l); if (!p) return; const state = u.step.owner ? await onChannel(p, env) : 'user'; out[l] = { state, text: (CHANNEL as any)[state] }; }));
    return { links: out };
  },
  check: async (b, u) => { const { checks, s } = await judge(b, u); return { checks, ok: canLaunch(checks), mode: s.mode }; },
  launch: async (b, u) => {
    if (b.confirm !== true || !str(b.click_id, 60)) throw new Say('Press Launch again.');
    const j = await judge(b, u); if (b.mode !== j.s.mode) throw new Say(`The app is in ${j.s.mode === 'live' ? 'real' : 'practice'} mode now. Look at the checks again.`, 409);
    if (!canLaunch(j.checks)) throw new Say('Fix the red items first.', 409, { checks: j.checks });
    if (j.target !== 'new_campaign' && b.confirm_existing !== true) throw new Say('Confirm the warning about existing campaigns first.');
    if (j.s.queue_stopped) throw new Say('The queue is stopped. Open Launched Ads, read why, and press Resume first.');
    const id = must(await db.rpc('srv_make_launch', { p_launch: { user_id: u.id, name: str(b.name, 200) || j.setup.campaign_name, mode: j.s.mode, target: j.target, setup: { ...j.setup, who: { placements_off: cleanOff(j.s.placements_off), ...Object.fromEntries(['account_id', 'ad_account_name', 'page_id', 'page_name', 'instagram_id', 'instagram_name', 'pixel_id', 'pixel_name', 'currency', 'link_tags', 'timezone'].map((k) => [k, j.s[k]])) } }, draft: b.draft && JSON.stringify(b.draft).length < 900000 ? b.draft : {}, checks: j.checks, ad_account_id: j.s.ad_account_id, campaign_id: j.campaign_id, adset_id: j.adset_id }, p_ads: j.ads }));
    go(u); return { id };
  },
  retry: async (b, u) => {
    const l = await launchOf(b.launch_id, u); let q = db.from('ads').update({ status: 'waiting', tries: 0, last_error: null, error_detail: null, next_at: null }).eq('launch_id', l.id).eq('user_id', u.id).eq('status', 'failed'); if (b.ad_id) { if (!isId(b.ad_id)) throw new Say('That ad was not found.'); q = q.eq('id', b.ad_id); }
    const n = (must(await q.select('id')) as any[]).length; if (!n && l.status !== 'failed') throw new Say('Nothing to retry.');
    must(await db.from('launches').update({ status: 'running', last_error: null, note: null, tries: 0, next_at: null, finished_at: null }).eq('id', l.id)); must(await db.from('settings').update({ fails_in_row: 0 }).eq('user_id', u.id)); go(u); return { count: n };
  },
  stop_launch: async (b, u) => { const l = await launchOf(b.launch_id, u); if (l.status === 'running') must(await db.from('launches').update({ status: 'stopped', note: null }).eq('id', l.id)); return { ok: true }; },
  start_launch: async (b, u) => { const l = await launchOf(b.launch_id, u); if (l.status === 'stopped') { must(await db.from('launches').update({ status: 'running', next_at: null }).eq('id', l.id)); go(u); } return { ok: true }; },
  resume: async (_b, u) => { must(await db.from('settings').update({ queue_stopped: false, queue_reason: null, fails_in_row: 0 }).eq('user_id', u.id)); go(u); return { ok: true }; },
  drive_list: async (b) => { try { return { files: await listFolder(str(b.url, 500), env('GOOGLE_API_KEY')) }; } catch (e) { throw new Say((e as Error).message); } },
  drive_get: async (b, u) => {
    const name = str(b.name, 200).replace(/[\\/]/g, '_'); if (!typeOf(name)) throw new Say('Only JPG, PNG, MP4 and MOV files work.'); let bytes: Uint8Array; try { bytes = await download(str(b.id, 90), env('GOOGLE_API_KEY'), 50 * 1048576); } catch (e) { throw new Say((e as Error).message); }
    const mime = sniff(bytes); if (!mime || !['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'].includes(mime)) throw new Say(`${name} is not a real image or video.`);
    const id = crypto.randomUUID(), path = `${u.id}/${id}.${({ 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'video/quicktime': 'mov' } as Record<string, string>)[mime]}`, up = await db.storage.from('creatives').upload(path, bytes, { contentType: mime }); if (up.error) throw new Error(up.error.message);
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))].map((x) => x.toString(16).padStart(2, '0')).join('');
    return { file: must(await db.from('files').insert({ id, user_id: u.id, path, name, kind: mime.split('/')[0], mime, size: bytes.length, sha256 }).select('*').single()) };
  },
  space: async (b, u) => {
    // Frees storage. Only removes this app's own copies of files whose ads are all finished. Small previews stay, and nothing in Meta is touched.
    const files = await every(() => db.from('files').select('id,path,size').eq('user_id', u.id).is('cleared_at', null).order('id')) as any[], ads = await every(() => db.from('ads').select('feed_file,story_file,status').eq('user_id', u.id).order('id')) as any[], state = new Map<string, boolean>();
    for (const a of ads) for (const f of [a.feed_file, a.story_file]) if (f) state.set(f, (state.get(f) ?? true) && a.status === 'checked');
    const done = files.filter((f) => state.get(f.id) === true), sum = (l: any[]) => l.reduce((a, f) => a + Number(f.size), 0);
    if (b.clear === true) for (let i = 0; i < done.length; i += 100) { const part = done.slice(i, i + 100), r = await db.storage.from('creatives').remove(part.map((f) => f.path)); if (r.error) throw new Error(r.error.message); must(await db.from('files').update({ cleared_at: new Date().toISOString() }).in('id', part.map((f) => f.id))); }
    return { used: sum(files) - (b.clear ? sum(done) : 0), can_clear: b.clear ? 0 : sum(done), count: done.length };
  },
  admin: async (b, u) => {
    if (!u.step.owner) throw new Say('Only the owner can do this.', 403); const what = ['open', 'invite', 'uninvite'].includes(b.do) ? b.do : 'look'; if (/invite/.test(what) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(b.email || ''))) throw new Say('That email does not look right.');
    return { ...(must(await db.rpc('srv_admin', { p_do: what, p_email: b.email ? str(b.email, 200) : null, p_open: b.open === true })) as any), secrets: { META_TOKEN: !!env('META_TOKEN'), RESEND_API_KEY: mailReady(env), GOOGLE_API_KEY: !!env('GOOGLE_API_KEY'), SHOPIFY: shopifyReady(env) } };
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const send = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (req.method !== 'POST') return send({ error: 'Not allowed' }, 405);
  try {
    const u = await who(req), b: any = await req.json().catch(() => ({})), name = String(b?.action || '');
    if (Object.hasOwn(before, name)) return send(await before[name](b, u));
    if (!u.step.passed) return send({ error: 'Finish the second login step first.', need_step: true }, 403);
    if (!Object.hasOwn(after, name)) return send({ error: 'Unknown action' }, 400);
    return send(await after[name](b, u));
  } catch (e) {
    if (e instanceof Say) return send({ error: e.message, ...e.more }, e.status);
    console.error(String((e as Error)?.stack || e).replace(/EAA[A-Za-z0-9]{20,}/g, '[token]').slice(0, 1500)); return send({ error: 'Something went wrong. Try again.' }, 500);
  }
});
