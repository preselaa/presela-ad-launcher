// A small in-memory copy of store.js, plus a pretend clock, for the tests.
import { makeMeta } from '../supabase/functions/api/meta.js';
import { runQueue } from '../supabase/functions/api/queue.js';
export const ACCOUNT = '111222333444555';
export function world({ ads, mode = 'live', files = {}, settings = {}, setup = {}, target = 'new_campaign', launch = {}, send }) {
  const w = { t: Date.parse('2027-01-02T12:00:00Z'), log: [], waits: 0 };
  w.settings = { mode, page_id: '222', instagram_id: '333', pixel_id: '444', currency: 'USD', daily_ad_limit: 100, pace_seconds: 8, points_limit: 60, queue_stopped: false, fails_in_row: 0, first_live_done: true, allow_existing: false, link_tags: 'utm_source=facebook', ...settings };
  w.launch = { id: 'l1', user_id: 'u1', status: 'running', mode, target, ad_account_id: ACCOUNT, campaign_id: null, adset_id: null, pending: null, tries: 0, next_at: null, approved_at: new Date(w.t).toISOString(), setup: { campaign_name: 'Test', adset_name: 'Broad', budget: 50, budget_on: 'campaign', countries: ['US'], age_min: 18, age_max: 65, ...setup }, ...launch };
  w.files = files; w.ads = ads.map((a, i) => ({ id: `${String(i).padStart(8, '0')}-aaaa`, position: i + 1, name: `Ad ${i + 1}`, link: 'https://shop.example.com/products/x', copy: { primaries: ['Hello'], headlines: ['Hi'], descriptions: ['There'] }, status: 'waiting', pending: null, meta: {}, creative_id: null, ad_id: null, tries: 0, next_at: null, story_file: null, ...a }));
  for (const a of w.ads) if (!w.files[a.feed_file]) w.files[a.feed_file] = { id: a.feed_file, kind: 'image', name: `${a.feed_file}.jpg`, meta: {} };
  const c = structuredClone, due = (x) => !x.next_at || Date.parse(x.next_at) <= w.t;
  const store = {
    settings: async () => c(w.settings), saveSettings: async (_, p) => { Object.assign(w.settings, p); },
    nextLaunch: async (_, t, live) => (w.launch.status === 'running' && due(w.launch) && (w.launch.mode === 'practice' || live) ? c(w.launch) : null), saveLaunch: async (_, p) => { Object.assign(w.launch, p); },
    nextAd: async () => { const open = w.ads.filter((a) => !['checked', 'failed'].includes(a.status)), ad = open.find(due); return { ad: ad && c(ad), left: open.length, wait: Math.min(...open.map((a) => Date.parse(a.next_at || 0))) }; },
    saveAd: async (id, p) => { if (w.dead) throw new Error('worker was killed'); if (w.dieOn?.(p)) { w.dieOn = null; w.dead = w.reallyDead = !w.reallyDead; throw new Error('worker was killed'); } // every second time it stays dead for the rest of the run
      Object.assign(w.ads.find((a) => a.id === id), c(p)); },
    file: async (id) => c(w.files[id] || null), saveFile: async (id, p) => { Object.assign(w.files[id], c(p)); }, bytes: async (f) => btoa(f.id), link: async (f) => `https://files.example.com/${f.id}`,
    recentPoints: async (_, from) => w.log.filter((r) => r.points && r.at > from).map((r) => ({ at: r.at, points: r.points })), lastWrite: async () => w.log.findLast((r) => r.method === 'POST' && !r.blocked)?.at || 0,
    log: async (r) => { w.log.push({ ...r, at: w.t }); }, madeSince: async (_, from) => w.ads.filter((a) => a.made_at && Date.parse(a.made_at) > from).length, knownIds: async () => new Set(),
  };
  w.run = (seconds = 50) => runQueue({ user: 'u1', store, now: () => w.t, sleep: async (ms) => { w.t += ms; w.waits++; }, deadline: w.t + seconds * 1000, connect: (l, s, h) => makeMeta({ token: 'test-token', account: ACCOUNT, ours: new Set([l.campaign_id, l.adset_id, ...(l.sets || []).map((x) => x.id)].filter((x) => x && (w.oursExisting ?? l.target === 'new_campaign'))), existing: l.target !== 'new_campaign' && s.allow_existing, send: async (...a) => { w.t += 400; return send(...a); }, ...h }) });
  // Same as the real timer: one short run every minute.
  w.runAll = async (max = 600) => { let n = 0, why; while (w.launch.status === 'running' && !w.settings.queue_stopped && n++ < max) { const t0 = w.t; w.dead = false; try { why = await w.run(); } catch (e) { if (e.message !== 'worker was killed') throw e; } w.t = Math.max(w.t, t0 + 60000); } return { runs: n, why }; };
  return w;
}
