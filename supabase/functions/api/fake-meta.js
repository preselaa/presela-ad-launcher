// A pretend Meta server. Practice mode and the tests use it, so nothing reaches a real ad account.
// It checks requests the way Meta does, and unlike the app it really can edit and delete. That is how the tests prove the lock works.
import { EU } from './options.js';
export function memoryStore() {
  const m = new Map();
  return { all: m, get: async (id) => m.get(String(id)) || null, put: async (o) => { m.set(String(o.id), { ...o, at: m.get(String(o.id))?.at ?? m.size }); }, list: async (kind, parent) => [...m.values()].filter((o) => o.kind === kind && (parent == null || o.parent === String(parent))).sort((a, b) => b.at - a.at), drop: async (id) => { m.delete(String(id)); } };
}
const err = (code, message, extra = {}, http = 400) => ({ http, body: { error: { message, type: 'OAuthException', code, fbtrace_id: 'practice', ...extra } } });
const say = (msg, title = 'Invalid parameter') => err(100, 'Invalid parameter', { error_subcode: 1885316, error_user_title: title, error_user_msg: msg });
// A few pretend things to pick from. The name says so, and real mode refuses them.
const SPOTS = [['region', '3847', 'California (practice)', 'US'], ['region', '3886', 'Texas (practice)', 'US'], ['city', '2418779', 'Los Angeles (practice)', 'US'], ['zip', 'US:90210', '90210 (practice)', 'US'], ['region', '535', 'Ontario (practice)', 'CA'], ['city', '2673660', 'Berlin (practice)', 'DE']];
const LANGS = [[1001, 'English (practice)'], [1002, 'Spanish (practice)'], [1003, 'French (practice)']];
const TASTES = [['6003000000001', 'Do it yourself (practice)', 'interests'], ['6003000000002', 'Cars (practice)', 'interests'], ['6003000000003', 'Tools (practice)', 'interests'], ['6002000000001', 'Shops online often (practice)', 'behaviors']];
const digits = (n) => { let s = String(1 + Math.floor(Math.random() * 9)); while (s.length < n) s += Math.floor(Math.random() * 10); return s; };
const small = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);

/**
 * opts.fault(req): return 'lost' (does the work, then drops the answer), or an error made with fakeError(), or nothing.
 * opts.maxPoints: score limit over 5 minutes. opts.now: clock. opts.videoPolls: how many looks before a video is ready.
 * Words in an ad name also cause faults, so practice mode can show them: "[fail once]", "[fail]", "[stuck]".
 */
export function fakeMeta(store, { fault = () => null, maxPoints = Infinity, now = Date.now, videoPolls = 1, names = {} } = {}) {
  const calls = [], score = [];
  const stats = { edits: 0, deletes: 0, calls };
  async function handle(method, path, q) {
    const act = path.match(/^act_(\d+)(?:\/(\w+))?$/);
    if (method === 'GET') {
      if (path === 'search') { const has = (t) => t.toLowerCase().includes(String(q.q || '').toLowerCase()), list = q.type === 'adlocale' ? LANGS.map(([key, name]) => ({ key, name })) : SPOTS.map(([type, key, name, country_code]) => ({ type, key, name, country_code, country_name: country_code })); return { data: list.filter((x) => has(x.name)) }; }
      if (act && !act[2]) return { id: `act_${act[1]}`, name: names.account || 'Practice ad account', account_status: 1, disable_reason: 0, currency: 'USD', timezone_name: 'America/Los_Angeles' };
      if (act) {
        if (act[2] === 'promote_pages') return { data: [{ id: names.page_id || '100000000000002', name: names.page || 'Practice Page' }] };
        if (act[2] === 'connected_instagram_accounts') return { data: [{ id: names.instagram_id || '100000000000003', username: names.instagram || 'practice_instagram' }] };
        if (act[2] === 'adspixels') return { data: [{ id: names.pixel_id || '100000000000004', name: names.pixel || 'Practice Pixel' }] };
        if (act[2] === 'customaudiences') return { data: [{ id: '100000000000011', name: 'All customers (practice)', subtype: 'CUSTOM', approximate_count_lower_bound: 1200 }, { id: '100000000000012', name: 'Visited the store, 30 days (practice)', subtype: 'WEBSITE', approximate_count_lower_bound: 5400 }] };
        if (act[2] === 'targetingsearch') return { data: TASTES.filter(([, name]) => name.toLowerCase().includes(String(q.q || '').toLowerCase())).map(([id, name, type]) => ({ id, name, type, audience_size_lower_bound: 1000000, path: [type, name] })) };
        if (act[2] === 'ads') return { data: await Promise.all((await store.list('ad')).filter((x) => !q.after).map(oneAd)) };
        if (act[2] === 'insights') return { data: await numbers(q) };
        const kind = { campaigns: 'campaign', advideos: 'video' }[act[2]]; return kind ? { data: (await store.list(kind, act[1])).map((o) => ({ id: o.id, ...o.data })) } : err(100, 'Unknown path');
      }
      const [id, edge] = path.split('/');
      if (!edge && String(q.fields || '').startsWith('instagram_business_account')) return { id };
      const o = await store.get(id); if (!o) return err(100, `Unsupported get request. Object with ID '${id}' does not exist`, { error_subcode: 33 });
      if (edge === 'adsets') return { data: (await store.list('adset', id)).map((x) => ({ id: x.id, ...x.data })) };
      if (edge === 'ads') return { data: (await store.list('ad', id)).map((x) => ({ id: x.id, name: x.data.name, creative: x.data.creative })) };
      if (o.kind === 'video') { const left = o.data.left ?? 0; if (left > 0) { await store.put({ ...o, data: { ...o.data, left: left - 1 } }); return { id, status: { video_status: 'processing' } }; } return { id, status: { video_status: /\[broken\]/.test(o.data.title) ? 'error' : 'ready' }, picture: 'https://example.com/practice.jpg', thumbnails: { data: [{ uri: 'https://example.com/practice.jpg', is_preferred: true }] } }; }
      if (o.kind === 'ad' && /effective_object_story_id/.test(q.fields || '')) return { ...(await oneAd(o)), account_id: undefined };
      if (o.kind === 'ad') { const c = await store.get(o.data.creative.id); return { id, status: o.data.status, effective_status: o.data.status, creative: { id: c.id, ...c.data } }; }
      return { id, ...o.data };
    }
    if (method === 'DELETE' || q.method === 'delete') { stats.deletes++; await store.drop(path); return { success: true }; }
    if (!act) { const o = await store.get(path); if (!o) return err(100, 'No such object'); stats.edits++; await store.put({ ...o, data: { ...o.data, ...q } }); return { success: true }; }
    const [, account, edge] = act, make = async (kind, parent, data) => { const id = '9' + digits(17); await store.put({ id, kind, parent: String(parent), data: { ...data, created_time: new Date(now()).toISOString() } }); return { id }; };
    if (edge === 'adimages') { if (!q.bytes) return say('The image is empty.'); return { images: { [q.filename || 'bytes']: { hash: await small(q.bytes), url: 'https://example.com/practice.jpg' } } }; }
    if (edge === 'advideos') { if (!/^https?:/.test(q.file_url || '')) return say('The video link did not open.'); return make('video', account, { title: q.title, left: videoPolls }); }
    if (edge === 'campaigns') {
      if (!q.name || q.objective !== 'OUTCOME_SALES' || !Array.isArray(q.special_ad_categories)) return say('The campaign is missing something.');
      if (q.daily_budget !== undefined && q.lifetime_budget !== undefined) return say('Send a daily or a lifetime budget, not both.');
      if (q.daily_budget === undefined && q.lifetime_budget === undefined && q.is_adset_budget_sharing_enabled === undefined) return say('is_adset_budget_sharing_enabled is required when the budget is on the ad set.');
      return make('campaign', account, { ...q, effective_status: q.status });
    }
    if (edge === 'adsets') {
      const c = await store.get(q.campaign_id); if (c?.kind !== 'campaign') return say('That campaign does not exist.');
      const own = c.data.daily_budget !== undefined || c.data.lifetime_budget !== undefined, has = q.daily_budget !== undefined || q.lifetime_budget !== undefined; if (own === has) return say(own ? 'The budget is already on the campaign.' : 'The ad set needs a budget.');
      if ((c.data.lifetime_budget !== undefined || q.lifetime_budget !== undefined) && !q.end_time) return say('A lifetime budget needs an end time.');
      const how = own ? c.data.bid_strategy : q.bid_strategy; if (['COST_CAP', 'LOWEST_COST_WITH_BID_CAP'].includes(how) !== (q.bid_amount !== undefined)) return say(q.bid_amount === undefined ? 'bid_amount is required for this bid strategy.' : 'bid_amount is not used with this bid strategy.');
      if ((how === 'LOWEST_COST_WITH_MIN_ROAS') !== (q.bid_constraints !== undefined)) return say('A minimum ROAS needs roas_average_floor, and only then.'); if (q.bid_constraints && (q.optimization_goal !== 'VALUE' || !(q.bid_constraints.roas_average_floor >= 100))) return say('A minimum ROAS only works when the goal is value.');
      const g = q.targeting?.geo_locations || {}, inside = [...(g.regions || []), ...(g.cities || []), ...(g.zips || [])], wide = q.targeting?.targeting_automation?.advantage_audience === 1;
      const land = [...(g.countries || []), ...inside.map((x) => SPOTS.find((y) => y[1] === x.key)?.[3])]; if (inside.some((x) => (g.countries || []).includes(SPOTS.find((y) => y[1] === x.key)?.[3]))) return say('Some of your locations overlap. Try removing a location.');
      if (wide && (q.targeting.age_min > 25 || q.targeting.age_max < 65)) return say('With Advantage+ audience the lowest age can be 18 to 25, and there is no highest age.'); if (!wide && q.targeting?.age_range) return say('age_range only works with Advantage+ audience.');
      if (land.some((x) => EU.includes(x)) && !(q.dsa_beneficiary && q.dsa_payor)) return err(100, 'Invalid parameter', { error_subcode: 3858081, error_user_title: 'No beneficiary', error_user_msg: 'Ads in the EU need the name of who the ad is for and who pays.' });
      if (!q.promoted_object?.pixel_id || !(g.countries?.length || inside.length) || q.targeting.targeting_automation?.advantage_audience === undefined) return say('The ad set is missing the pixel, country or audience choice.');
      const t = q.targeting, on = t.publisher_platforms, fb = t.facebook_positions || [], ig = t.instagram_positions || [];
      if (on) {
        if (ig.includes('explore') || t.messenger_positions) return say('This placement is no longer available.');
        if (on.includes('threads') && !ig.includes('stream')) return say('Threads needs the Instagram feed placement.');
        if (on.length === 1 && on[0] === 'audience_network') return say('Audience Network can’t be the only placement.');
        if (!fb.includes('feed') && fb.some((x) => ['marketplace', 'search', 'profile_feed', 'notification'].includes(x))) return say('These placements need the Facebook feed placement.');
        if (/\[no placements\]/i.test(q.name)) return say('Placement selection is not available for this objective.');
        if (/\[keeps placements\]/i.test(q.name)) for (const k of Object.keys(t)) if (k === 'publisher_platforms' || k.endsWith('_positions')) delete t[k];
      }
      return make('adset', q.campaign_id, { ...q, account_id: account, effective_status: q.status });
    }
    if (edge === 'adcreatives') {
      if (q.object_story_id) { if (q.object_story_spec || q.asset_feed_spec) return say('A post that is already up can’t get new text or files.'); if (names.page_id && !String(q.object_story_id).startsWith(`${names.page_id}_`)) return say('That post does not belong to this Page.'); return make('creative', account, structuredClone(q)); }
      const o = q.object_story_spec, f = q.asset_feed_spec; if (!o?.page_id) return say('The ad needs a Page.');
      if (/\[reject\]/i.test(q.name)) return say('Your ad text breaks a rule: personal attributes.', 'Ad not allowed');
      const cards = o.link_data?.child_attachments; if (cards) {
        if (cards.length < 2 || cards.length > 10) return say('A carousel needs 2 to 10 cards.');
        for (const c of cards) { if (!/^https?:/.test(c.link || '')) return say('Every card needs a link.'); if (!c.image_hash && !c.picture) return say('Every card needs a picture.'); if (c.image_hash && c.picture) return say('Send image_hash or picture, not both.'); if (c.video_id && (await store.get(c.video_id))?.kind !== 'video') return say('That video does not exist.'); }
        if (f) return say('A carousel can’t have an asset feed here.');
      }
      const media = cards || o.link_data?.image_hash || o.video_data?.video_id || f?.images?.length || f?.videos?.length; if (!media) return say('The ad needs an image or video.');
      if (f?.bodies?.length > 5 || f?.titles?.length > 5 || f?.descriptions?.length > 5) return say('Too many text options.');
      if (f?.optimization_type === 'PLACEMENT') {
        if ((f.asset_customization_rules || []).length < 2) return say('Placement ads need at least two rules.');
        const labels = new Set([...(f.images || []), ...(f.videos || []), ...f.bodies, ...f.titles].flatMap((x) => (x.adlabels || []).map((l) => l.name)));
        for (const r of f.asset_customization_rules) for (const k of ['image_label', 'video_label', 'body_label', 'title_label']) if (r[k] && !labels.has(r[k].name)) return say(`No file or text has the label ${r[k].name}.`);
        if (o.link_data || o.video_data) return say('Placement ads take their files from the asset feed only.');
      }
      const vid = o.video_data?.video_id || f?.videos?.[0]?.video_id; if (vid && (await store.get(vid))?.kind !== 'video') return say('That video does not exist.');
      if (o.video_data && !!o.video_data.image_url === !!o.video_data.image_hash) return say('A video ad needs one cover picture.');
      for (const v of f?.videos || []) if (v.thumbnail_hash && v.thumbnail_url) return say('Send one cover picture, not two.');
      const data = structuredClone(q); if (/\[stuck\]/i.test(q.name)) data.degrees_of_freedom_spec.creative_features_spec.image_touchups = { enroll_status: 'OPT_IN' };
      return make('creative', account, data);
    }
    if (edge === 'ads') {
      const s = await store.get(q.adset_id), c = await store.get(q.creative?.creative_id);
      if (s?.kind !== 'adset') return say('That ad set does not exist.'); if (c?.kind !== 'creative') return say('That creative does not exist.');
      if (/\[fail\]/i.test(q.name)) return say('Practice failure: this ad always fails.');
      if (/\[fail once\]/i.test(q.name) && !(await store.get(`f${c.id}`))) { await store.put({ id: `f${c.id}`, kind: 'mark', parent: '', data: {} }); return say('Practice failure: press Retry and it works.'); }
      return make('ad', q.adset_id, { name: q.name, status: q.status, creative: { id: c.id }, adset_id: q.adset_id });
    }
    return err(100, 'Unknown path');
  }
  // An ad the way Meta lists it, with the post it made.
  async function oneAd(x) { const c = (await store.get(x.data.creative.id))?.data || {}, o = c.object_story_spec || {}, d = o.link_data || o.video_data || {}, f = c.asset_feed_spec || {}; return { id: x.id, name: x.data.name, effective_status: x.data.status, created_time: x.data.created_time, creative: { id: x.data.creative.id, effective_object_story_id: c.object_story_id || `${o.page_id || names.page_id || '100000000000002'}_1${String(x.id).slice(-15)}`, title: d.name || d.title || f.titles?.[0]?.text, body: d.message || f.bodies?.[0]?.text } }; }
  // Made-up results for practice, always the same for the same ad. The screen says that they are not real.
  async function numbers(q) {
    const days = { today: 1, yesterday: 1, last_3d: 3, last_7d: 7, last_14d: 14, last_30d: 30 }[q.date_preset] || 7, rows = [], spots = [['facebook', 'feed', 0.5], ['facebook', 'facebook_reels', 0.2], ['instagram', 'instagram_reels', 0.2], ['facebook', 'right_hand_column', 0.1]];
    for (const a of await store.list('ad')) { const s = await store.get(a.data.adset_id), c = s && await store.get(s.data.campaign_id), k = Number(String(a.id).slice(-6)) / 1e6, views = Math.round((400 + k * 1600) * days), clicks = Math.round(views * (0.008 + ((k * 7) % 1) * 0.03)), sales = Math.floor(clicks * (((k * 13) % 1) * 0.06)); rows.push({ campaign_id: c?.id, campaign_name: c?.data.name, adset_id: s?.id, adset_name: s?.data.name, ad_id: a.id, ad_name: a.data.name, spend: views * 0.018, views, clicks, carts: sales * 3, sales, value: sales * 24.9 }); }
    const sum = (list, key, base) => { const m = new Map(); for (const r of list) { const id = key(r), t = m.get(id) || { ...base(r), spend: 0, views: 0, clicks: 0, carts: 0, sales: 0, value: 0 }; for (const n of ['spend', 'views', 'clicks', 'carts', 'sales', 'value']) t[n] += r[n]; m.set(id, t); } return [...m.values()]; };
    const by = { ad: (r) => r.ad_id, adset: (r) => r.adset_id, campaign: (r) => r.campaign_id }[q.level], keep = { ad: ['campaign_name', 'adset_name', 'ad_id', 'ad_name'], adset: ['campaign_name', 'adset_id', 'adset_name'], campaign: ['campaign_id', 'campaign_name'] }[q.level] || [];
    let out = by ? sum(rows, by, (r) => Object.fromEntries(keep.map((x) => [x, r[x]]))) : sum(rows, () => 1, () => ({})); if (q.breakdowns) out = out.flatMap((r) => spots.map(([publisher_platform, platform_position, p]) => ({ publisher_platform, platform_position, spend: r.spend * p, views: Math.round(r.views * p), clicks: Math.round(r.clicks * p), carts: Math.round(r.carts * p), sales: Math.round(r.sales * p), value: Math.round(r.sales * p) * 24.9 })));
    return out.filter((r) => r.views).map(({ views, clicks, carts, sales, value, spend, ...r }) => ({ ...r, spend: spend.toFixed(2), impressions: String(views), inline_link_clicks: String(clicks), actions: [{ action_type: 'omni_add_to_cart', value: String(carts) }, { action_type: 'purchase', value: String(sales) }, { action_type: 'omni_purchase', value: String(sales) }], action_values: [{ action_type: 'omni_purchase', value: value.toFixed(2) }] }));
  }
  async function send(href, init = {}) {
    const u = new URL(href), method = init.method || 'GET', path = u.pathname.replace(/^\/v[\d.]+\//, ''), q = { ...Object.fromEntries(u.searchParams), ...(init.body ? JSON.parse(init.body) : {}) };
    calls.push({ method, path, q, at: now() });
    const t = now(); while (score.length && score[0].t < t - 300000) score.shift(); const used = score.reduce((a, x) => a + x.p, 0) + (method === 'GET' ? 1 : 3);
    const reply = ({ http, body }) => new Response(JSON.stringify(body), { status: http, headers: { 'content-type': 'application/json', 'x-ad-account-usage': JSON.stringify({ acc_id_util_pct: Number.isFinite(maxPoints) ? Math.min(100, (used / maxPoints) * 100) : 0, reset_time_duration: 300, ads_api_access_tier: 'development_access' }) } });
    if (!/^Bearer .+/.test(init.headers?.authorization || '')) return reply(err(190, 'Invalid OAuth access token.', {}, 401));
    if (used > maxPoints) return reply(err(613, 'There have been too many calls from this ad-account. Please wait a bit and try again.', { error_subcode: 1487742 }));
    score.push({ t, p: method === 'GET' ? 1 : 3 });
    const f = fault({ method, path, q, n: calls.length }); if (f && f !== 'lost') return reply(f);
    const out = await handle(method, path, q); if (f === 'lost') throw new Error('connection reset');
    return reply(out.http ? out : { http: 200, body: out });
  }
  return { send, stats };
}
export const fakeError = err;
