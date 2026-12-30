// THE ONLY FILE THAT TALKS TO META.
// It can read, upload, and create things as PAUSED. It has no way to edit, pause, turn on or delete anything.
// guard() checks every single call before it leaves. Anything not on the short list below is refused and logged.
export const VERSION = 'v27.0';
export const HOST = 'https://graph.facebook.com';

export class Blocked extends Error { constructor(why) { super(why); this.name = 'Blocked'; } }
/** An error answer from Meta. lost = we never got a clear answer, so it may or may not have worked. */
export class MetaError extends Error {
  constructor(e = {}, http = 0, lost = false) { super(e.error_user_msg || e.message || 'Meta did not answer.'); this.name = 'MetaError'; Object.assign(this, { code: e.code ?? null, subcode: e.error_subcode ?? null, title: e.error_user_title || '', raw: e.message || '', userMsg: e.error_user_msg || '', http, lost, transient: !!e.is_transient }); }
}

// What can be created, and the only fields that may be sent. "PAUSED" is required where a thing can run.
const CREATE = {
  adimages: { fields: ['bytes', 'filename'], paused: false },
  advideos: { fields: ['file_url', 'title', 'name'], paused: false },
  campaigns: { fields: ['name', 'objective', 'status', 'special_ad_categories', 'buying_type', 'daily_budget', 'lifetime_budget', 'bid_strategy', 'is_adset_budget_sharing_enabled'], paused: true },
  adsets: { fields: ['name', 'campaign_id', 'status', 'daily_budget', 'lifetime_budget', 'bid_strategy', 'bid_amount', 'bid_constraints', 'billing_event', 'optimization_goal', 'promoted_object', 'targeting', 'start_time', 'end_time', 'attribution_spec', 'is_dynamic_creative', 'dsa_beneficiary', 'dsa_payor'], paused: true },
  adcreatives: { fields: ['name', 'object_story_id', 'instagram_user_id', 'object_story_spec', 'asset_feed_spec', 'degrees_of_freedom_spec', 'contextual_multi_ads', 'url_tags'], paused: false },
  ads: { fields: ['name', 'adset_id', 'creative', 'status'], paused: true },
};
const READ = [/^act_\d+$/, /^act_\d+\/(connected_instagram_accounts|adspixels|promote_pages|campaigns|advideos|ads|insights|customaudiences|targetingsearch)$/, /^search$/, /^\d+$/, /^\d+\/(ads|adsets)$/, /^me\/(permissions|adaccounts)$/];
export const NEEDS = ['ads_management', 'ads_read', 'pages_show_list', 'pages_read_engagement', 'pages_manage_ads', 'instagram_basic', 'business_management'];
const READ_FIELDS = ['fields', 'limit', 'after', 'effective_status', 'q', 'type', 'location_types', 'level', 'breakdowns', 'date_preset', 'time_range'];

/** The lock. ctx = { account, ours: Set of campaign and ad set ids this app made, existing: true only when the user unlocked it for this launch } */
export function guard(method, path, params, ctx) {
  const no = (why) => { throw new Blocked(why); };
  if (typeof path !== 'string' || !/^[a-z0-9_/]+$/.test(path)) no('That address is not allowed.');
  if (!params || typeof params !== 'object' || Array.isArray(params)) no('Bad request.');
  // Meta lets a normal call pretend to be a delete with a "method" field. Never allow that, at any level.
  for (const k of Object.keys(params)) if (/^_?method$|^batch$|^access_token$|^execution_options$/i.test(k)) no(`"${k}" is not allowed.`);
  if (method === 'GET') {
    if (!READ.some((r) => r.test(path))) no('That read is not on the list.');
    if (path.startsWith('act_') && path.split('/')[0] !== `act_${ctx.account}`) no('That is a different ad account.');
    if (path === 'search' && !['adgeolocation', 'adlocale'].includes(params.type)) no('That search is not on the list.');
    for (const k of Object.keys(params)) if (!READ_FIELDS.includes(k)) no(`"${k}" is not allowed on a read.`);
    return;
  }
  if (method !== 'POST') no('This app can only read and create. It can never edit or delete.');
  const m = path.match(/^act_(\d+)\/([a-z]+)$/);
  if (!m || !Object.hasOwn(CREATE, m[2])) no('This app can only create new things. It can never change something that already exists.');
  if (m[1] !== String(ctx.account)) no('That is a different ad account.');
  const rule = CREATE[m[2]];
  for (const k of Object.keys(params)) if (!rule.fields.includes(k)) no(`"${k}" is not allowed when making ${m[2]}.`);
  if (rule.paused && params.status !== 'PAUSED') no('New things must be made as PAUSED.');
  const parent = m[2] === 'adsets' ? params.campaign_id : m[2] === 'ads' ? params.adset_id : null;
  if (m[2] === 'adsets' || m[2] === 'ads') {
    if (!/^\d+$/.test(String(parent || ''))) no('Missing where it goes.');
    if (!ctx.ours.has(String(parent)) && ctx.existing !== true) no('Existing campaigns are locked. Unlock them in Settings first.');
  }
  if (m[2] === 'ads' && !(params.creative && Object.keys(params.creative).length === 1 && /^\d+$/.test(String(params.creative.creative_id || '')))) no('An ad can only use a creative this app made.');
}

const cut = (s, token) => { let t = String(s || ''); if (token) t = t.split(token).join('[token]'); return t.replace(/EAA[A-Za-z0-9]{20,}/g, '[token]').replace(/access_token=[^&\s"]+/g, 'access_token=[token]').slice(0, 500); };
export const POINTS = { GET: 1, POST: 3 };
const AD_FIELDS = 'id,name,effective_status,created_time,creative{id,effective_object_story_id,thumbnail_url,title,body}';

/**
 * send: a fetch-like function. The real one is fetch, practice mode uses the pretend server in fake-meta.js. Both go through guard().
 * log(row): called for every call, refused ones too. The token is never in it.
 * wait(): waits for the gap between writes.
 */
export function makeMeta({ token, account, ours = new Set(), existing = false, send = fetch, log = async () => {}, wait = async () => {}, usage = () => {} }) {
  const ctx = { account: String(account || ''), ours, existing };
  async function call(action, method, path, params = {}, timeout = 60000) {
    const row = { action, method: String(method).slice(0, 10), path: String(path).slice(0, 200), ok: false, blocked: false, points: 0, http: null, ms: 0, error: null };
    try { guard(method, path, params, ctx); } catch (e) { row.blocked = true; row.error = e.message; await log(row); throw e; }
    if (!token) throw new Blocked('Facebook is not connected yet.');
    if (method === 'POST') await wait();
    const t0 = Date.now(); row.points = POINTS[method]; let r, d;
    try {
      const url = new URL(`${HOST}/${VERSION}/${path}`), init = { method, headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeout) };
      if (method === 'GET') for (const [k, v] of Object.entries(params)) url.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
      else { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(params); }
      r = await send(url.href, init); d = await r.json();
    } catch (e) { row.ms = Date.now() - t0; row.error = cut(`No answer: ${e.message}`, token); row.http = r?.status ?? null; await log(row); throw new MetaError({ message: 'Meta did not answer in time.' }, r?.status || 0, true); }
    row.ms = Date.now() - t0; row.http = r.status; usage(readUsage(r.headers));
    if (!r.ok || d?.error) {
      const e = new MetaError({ ...d?.error, message: cut(d?.error?.message, token), error_user_msg: cut(d?.error?.error_user_msg, token) }, r.status, r.status >= 500 || [1, 2].includes(d?.error?.code));
      row.error = cut([e.code, e.subcode, e.title, e.message].filter((x) => x !== null && x !== '').join(' · '), token); await log(row); throw e;
    }
    row.ok = true; await log(row); return d;
  }
  const act = `act_${ctx.account}`, id = (d) => { if (!/^\d+$/.test(String(d?.id || ''))) throw new MetaError({ message: 'Meta did not send back an id.' }, 200, true); return String(d.id); };
  return Object.freeze({
    // reads
    account: () => call('read_account', 'GET', act, { fields: 'name,account_status,disable_reason,currency,timezone_name' }),
    pages: () => call('read_pages', 'GET', `${act}/promote_pages`, { fields: 'id,name', limit: 100 }),
    // Ads need the Instagram user id. Meta's older /instagram_accounts list does not give it (it can come back empty),
    // so ask for the accounts connected to the ad account, and also for the one linked to the chosen Page.
    instagrams: async (pageId) => {
      let list = [], failed = null;
      try { list = (await call('read_instagram', 'GET', `${act}/connected_instagram_accounts`, { fields: 'id,username', limit: 100 })).data || []; } catch (e) { failed = e; }
      if (pageId) try {
        const ig = (await call('read_page_instagram', 'GET', String(pageId), { fields: 'instagram_business_account{id,username}' }))?.instagram_business_account;
        if (ig?.id && !list.some((x) => String(x.id) === String(ig.id))) list = [...list, ig];
      } catch (e) { failed ||= e; }
      if (!list.length && failed) throw failed;
      return { data: list };
    },
    // The ad accounts this key can open, so nobody has to type a number.
    adAccounts: () => call('read_ad_accounts', 'GET', 'me/adaccounts', { fields: 'account_id,name,account_status,currency', limit: 200 }),
    // Which of the permissions the app needs are not on the token.
    missing: async () => { const d = await call('read_permissions', 'GET', 'me/permissions', {}), on = (d.data || []).filter((x) => x.status === 'granted').map((x) => x.permission); return NEEDS.filter((x) => !on.includes(x)); },
    pixels: () => call('read_pixels', 'GET', `${act}/adspixels`, { fields: 'id,name', limit: 100 }),
    campaigns: () => call('read_campaigns', 'GET', `${act}/campaigns`, { fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,bid_strategy,created_time', limit: 100 }),
    campaign: (cid) => call('read_campaign', 'GET', String(cid), { fields: 'id,name,status,objective,daily_budget,lifetime_budget,bid_strategy,account_id' }),
    adsets: (cid) => call('read_adsets', 'GET', `${cid}/adsets`, { fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,created_time', limit: 200 }),
    adset: (sid) => call('read_adset', 'GET', String(sid), { fields: 'id,name,status,campaign_id,account_id,is_dynamic_creative' }),
    // Which placements an ad set really has, to compare with what was asked.
    adsetPlaces: (sid) => call('check_placements', 'GET', String(sid), { fields: 'id,status,targeting' }),
    adsIn: (sid) => call('find_ad', 'GET', `${sid}/ads`, { fields: 'id,name,creative{id}', limit: 200 }),
    videos: () => call('find_video', 'GET', `${act}/advideos`, { fields: 'id,title', limit: 50 }),
    video: (vid) => call('read_video', 'GET', String(vid), { fields: 'status,picture,thumbnails{uri,is_preferred}' }),
    ad: (aid) => call('check_ad', 'GET', String(aid), { fields: 'id,status,effective_status,creative{id,degrees_of_freedom_spec,contextual_multi_ads,asset_feed_spec}' }),
    // Searches for the audience boxes, the results page and "use an ad I already have". They only read.
    places: (q) => call('find_places', 'GET', 'search', { type: 'adgeolocation', location_types: ['region', 'city', 'zip'], q, limit: 25 }),
    languages: (q) => call('find_languages', 'GET', 'search', { type: 'adlocale', q, limit: 25 }),
    interests: (q) => call('find_interests', 'GET', `${act}/targetingsearch`, { q, limit: 40 }),
    audiences: () => call('read_audiences', 'GET', `${act}/customaudiences`, { fields: 'id,name,subtype,approximate_count_lower_bound', limit: 200 }),
    insights: (p) => call('read_results', 'GET', `${act}/insights`, p),
    myAds: (after) => call('read_ads', 'GET', `${act}/ads`, { fields: AD_FIELDS, limit: 100, ...(after ? { after } : {}) }),
    oneAd: (aid) => call('read_ad', 'GET', String(aid), { fields: `${AD_FIELDS},account_id` }),
    // uploads
    uploadImage: async (b64, filename) => { const d = await call('upload_image', 'POST', `${act}/adimages`, { bytes: b64, filename }, 90000); const h = Object.values(d?.images || {})[0]?.hash; if (!h) throw new MetaError({ message: 'Meta did not send back the image.' }, 200, true); return h; },
    uploadVideo: async (url, title) => id(await call('upload_video', 'POST', `${act}/advideos`, { file_url: url, title, name: title }, 90000)),
    // creates, always paused
    createCampaign: async (p) => { const x = id(await call('create_campaign', 'POST', `${act}/campaigns`, p)); ours.add(x); return x; },
    createAdset: async (p) => { const x = id(await call('create_adset', 'POST', `${act}/adsets`, p)); ours.add(x); return x; },
    createCreative: async (p) => id(await call('create_creative', 'POST', `${act}/adcreatives`, p)),
    createAd: async (p) => id(await call('create_ad', 'POST', `${act}/ads`, p)),
    // Remembers a campaign or ad set that this app made, when the answer from Meta got lost. Sends nothing.
    adopt: (x) => { ours.add(String(x)); },
    // Only used by the tests, to prove that a direct attempt is refused too.
    attempt: (method, path, params) => call('attempt', method, path, params),
  });
}

/** How close the ad account is to Meta's limit, from the answer's headers. */
export function readUsage(h) {
  let pct = 0, reset = 0; const get = (k) => { try { return JSON.parse(h?.get?.(k) || 'null'); } catch { return null; } };
  const a = get('x-ad-account-usage'); if (a) { pct = Math.max(pct, +a.acc_id_util_pct || 0); reset = Math.max(reset, +a.reset_time_duration || 0); }
  const b = get('x-business-use-case-usage'); for (const list of Object.values(b || {})) for (const x of [].concat(list)) { pct = Math.max(pct, +x.call_count || 0, +x.total_cputime || 0, +x.total_time || 0); reset = Math.max(reset, (+x.estimated_time_to_regain_access || 0) * 60); }
  const c = get('x-app-usage'); if (c) pct = Math.max(pct, +c.call_count || 0, +c.total_cputime || 0, +c.total_time || 0);
  return { pct, reset };
}
