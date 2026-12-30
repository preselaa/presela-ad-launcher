// Reads and saves rows for the queue. Uses the service key, so every query names the user on purpose.
import { fakeMeta } from './fake-meta.js';
import { makeMeta } from './meta.js';
import { runQueue } from './queue.js';
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
export const b64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32766) s += btoa(String.fromCharCode(...b.subarray(i, i + 32766))); return s; };

export function makeStore(db) {
  return {
    settings: async (u) => must(await db.from('settings').select('*').eq('user_id', u).maybeSingle()),
    saveSettings: async (u, p) => { must(await db.from('settings').update(p).eq('user_id', u)); },
    // The oldest launch that is due. A real one only moves while its own ad account is in real mode, whichever account is open on the screen.
    nextLaunch: async (u, t) => {
      const open = must(await db.from('launches').select('id,mode,ad_account_id,next_at').eq('user_id', u).eq('status', 'running').order('created_at').limit(200)).filter((l) => !l.next_at || Date.parse(l.next_at) <= t); if (!open.length) return null;
      const on = new Set(open.some((l) => l.mode === 'live') ? must(await db.from('accounts').select('ad_account_id').eq('user_id', u).eq('mode', 'live')).map((a) => a.ad_account_id) : []), l = open.find((x) => x.mode === 'practice' || on.has(x.ad_account_id));
      return l ? must(await db.from('launches').select('*').eq('id', l.id).single()) : null;
    },
    // Only a launch that is still running can be moved on, so a Stop click is never undone by a step that was already on its way.
    saveLaunch: async (id, p) => { let q = db.from('launches').update(p).eq('id', id); if (p.status) q = q.eq('status', 'running'); must(await q); },
    nextAd: async (l, t) => { const open = must(await db.from('ads').select('id,next_at').eq('launch_id', l).in('status', ['waiting', 'uploading', 'made']).order('position')), due = open.find((a) => !a.next_at || Date.parse(a.next_at) <= t); return { ad: due ? must(await db.from('ads').select('*').eq('id', due.id).single()) : null, left: open.length, wait: open.length ? Math.min(...open.map((a) => Date.parse(a.next_at || 0))) : 0 }; },
    saveAd: async (id, p) => { must(await db.from('ads').update(p).eq('id', id)); },
    file: async (id) => must(await db.from('files').select('*').eq('id', id).maybeSingle()),
    saveFile: async (id, p) => { must(await db.from('files').update(p).eq('id', id)); },
    bytes: async (f) => { const r = await db.storage.from('creatives').download(f.path); if (r.error) throw Object.assign(new Error('The image could not be opened. Add it again.'), { name: 'FileError' }); return b64(new Uint8Array(await r.data.arrayBuffer())); },
    link: async (f) => { const r = await db.storage.from('creatives').createSignedUrl(f.path, 6 * 3600); if (r.error) throw Object.assign(new Error('The video could not be opened. Add it again.'), { name: 'FileError' }); return r.data.signedUrl; },
    recentPoints: async (u, from) => must(await db.from('api_log').select('points,created_at').eq('user_id', u).eq('mode', 'live').gt('points', 0).gt('created_at', new Date(from).toISOString()).order('created_at').limit(1000)).map((r) => ({ at: Date.parse(r.created_at), points: r.points })),
    lastWrite: async (u) => { const r = must(await db.from('api_log').select('created_at').eq('user_id', u).eq('mode', 'live').eq('method', 'POST').eq('blocked', false).order('id', { ascending: false }).limit(1).maybeSingle()); return r ? Date.parse(r.created_at) : 0; },
    log: async (r) => { must(await db.from('api_log').insert({ user_id: r.user_id, launch_id: r.launch_id || null, ad: r.ad || null, mode: r.mode, action: r.action, method: r.method, path: r.path, ok: r.ok, blocked: r.blocked, http: r.http, points: r.points, ms: r.ms, error: r.error })); },
    madeSince: async (u, from) => { const r = await db.from('ads').select('id, launches!inner(mode)', { count: 'exact', head: true }).eq('user_id', u).eq('launches.mode', 'live').gt('made_at', new Date(from).toISOString()); if (r.error) throw new Error(r.error.message); return r.count || 0; },
    knownIds: async (u, except) => new Set(must(await db.from('launches').select('campaign_id,adset_id,sets').eq('user_id', u).neq('id', except)).flatMap((l) => [l.campaign_id, l.adset_id, ...(l.sets || []).map((x) => x.id)]).filter(Boolean)),
    ours: async (u, account) => new Set(must(await db.from('launches').select('campaign_id,adset_id,sets,made_campaign,made_adset').eq('user_id', u).eq('ad_account_id', account)).flatMap((l) => [l.made_campaign && l.campaign_id, l.made_adset && l.adset_id, ...(l.sets || []).map((x) => x.id)]).filter(Boolean)),
  };
}
/** Where the pretend Meta server keeps what it "made", one box per user. */
const practiceStore = (db, u) => ({
  get: async (id) => { const r = must(await db.from('practice_objects').select('*').eq('user_id', u).eq('id', String(id)).maybeSingle()); return r; },
  put: async (o) => { must(await db.from('practice_objects').upsert({ id: String(o.id), user_id: u, kind: o.kind, parent: o.parent, data: o.data })); },
  list: async (kind, parent) => { let q = db.from('practice_objects').select('*').eq('user_id', u).eq('kind', kind); if (parent != null) q = q.eq('parent', String(parent)); return must(await q.order('created_at', { ascending: false }).limit(200)); },
  drop: async (id) => { must(await db.from('practice_objects').delete().eq('user_id', u).eq('id', String(id))); },
});
// Practice mode needs no Facebook at all. Whatever is not filled in yet gets a pretend one, so a new person can try everything first.
const PRETEND = { ad_account: ['100000000000001', 'Practice ad account'], page: ['100000000000002', 'Practice Page'], instagram: ['100000000000003', 'practice_instagram'], pixel: ['100000000000004', 'Practice Pixel'] };
export const withPretend = (s) => { const out = { ...s }; for (const [k, [id, name]] of Object.entries(PRETEND)) if (!out[`${k}_id`]) { out[`${k}_id`] = id; out[`${k}_name`] = name; } return out; };
/** One client for one user. Real mode needs that user's own token. Practice mode never leaves this server. */
export async function connectFor({ db, store, user, s, mode, token, target, hooks = {} }) {
  if (mode !== 'live') s = withPretend(s);
  const account = s.ad_account_id, ours = await store.ours(user, account), common = { account, ours, existing: target !== undefined && target !== 'new_campaign' && s.allow_existing === true, ...hooks };
  if (mode === 'live') return token ? makeMeta({ ...common, token }) : null;
  return makeMeta({ ...common, token: 'practice', send: fakeMeta(practiceStore(db, user), { names: { account: s.ad_account_name, page: s.page_name, page_id: s.page_id, instagram: s.instagram_name, instagram_id: s.instagram_id, pixel: s.pixel_name, pixel_id: s.pixel_id } }).send });
}
/** The key for one ad account: its own from the Vault, or the owner's META_TOKEN secret. */
export const keyFor = async (db, user, account, fallback = null) => (account && must(await db.rpc('srv_token', { p_user: user, p_account: account }))) || fallback || null;
/** All rows, not only the first 1,000 that Supabase sends at once. */
export async function every(make) { const out = []; for (let i = 0; ; i += 1000) { const part = must(await make().range(i, i + 999)); out.push(...part); if (part.length < 1000) return out; } }
/** Runs one user's queue for a short while. Only one worker at a time per user. */
export async function workFor({ db, user, fallback, seconds = 45 }) {
  const holder = crypto.randomUUID(), got = must(await db.rpc('srv_lease', { p_user: user, p_holder: holder, p_seconds: seconds + 130 })); if (!got) return 'busy';
  const store = makeStore(db);
  try { return await runQueue({ user, store, deadline: Date.now() + seconds * 1000, connect: async (l, s, hooks) => connectFor({ db, store, user, s: { ...s, ...(l.setup.who || {}), ad_account_id: l.ad_account_id }, mode: l.mode, token: l.mode === 'live' ? await keyFor(db, user, l.setup.who?.account_id || s.account_id, fallback) : null, target: l.target, hooks }) }); }
  finally { await db.rpc('srv_unlease', { p_user: user, p_holder: holder }); }
}
