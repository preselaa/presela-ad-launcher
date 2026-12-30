// The queue. Does one small step at a time, saves after every step, and can be stopped at any moment without making a second copy.
// It never talks to Meta itself. Every call goes through meta.js.
import { classify, plain } from './errors.js';
import { readBack } from './enhancements.js';
import * as build from './payloads.js';
import { cleanOff, labels, stillOn } from './placements.js';

/** The ad sets of a launch. Old launches, and ads that join an ad set that already exists, have just one. */
export const setsOf = (l) => (l.sets?.length ? l.sets : [{ n: 1, name: l.setup.adset_name, id: l.adset_id || null, placed: l.setup.placed || null }]);
/** What an ad needs uploaded: its cards, or its feed and story file. A post that is already up needs nothing. */
const slotsOf = (ad) => (ad.post_id ? [] : ad.cards?.length ? ad.cards.map((c, i) => [`c${i}`, c.file]) : [['feed', ad.feed_file || ad.story_file], ['story', ad.feed_file && ad.story_file]].filter((x) => x[1]));
const WINDOW = 5 * 60000, tag = (id) => String(id).replace(/-/g, '').slice(0, 8);
class Stop extends Error {}

/**
 * store: reads and saves rows (store.js in the real app, a small in-memory one in the tests).
 * connect(launch, settings, hooks): gives back a meta.js client, real or practice.
 * Returns why it ended: 'empty', 'time', 'speed', 'stopped' or 'busy'.
 */
export async function runQueue({ user, store, connect, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), deadline }) {
  const s = await store.settings(user); if (!s || s.queue_stopped) return 'stopped';
  const recent = { live: null, practice: null }; let lastWrite = 0;
  const stopAll = async (why) => { s.queue_stopped = true; await store.saveSettings(user, { queue_stopped: true, queue_reason: why }); throw new Stop(why); };

  for (;;) {
    if (now() >= deadline) return 'time';
    const l = await store.nextLaunch(user, now(), s.mode === 'live'); if (!l) return 'empty';
    const live = l.mode === 'live', pts = (recent[l.mode] ??= live ? await store.recentPoints(user, now() - WINDOW) : []);
    // Practice mode has no speed limit. Real mode stays under 85% of Meta's score, with a gap between writes.
    const room = () => { while (pts.length && pts[0].at <= now() - WINDOW) pts.shift(); return Math.floor(s.points_limit * 0.85) - pts.reduce((a, p) => a + p.points, 0); };
    if (live && room() < 4 && pts.length && pts[0].at + WINDOW < deadline) { await sleep(pts[0].at + WINDOW - now() + 50); continue; }
    if (live && room() < 4) { await store.saveLaunch(l.id, { note: 'Going slow on purpose, to keep your ad account safe.' }); return 'speed'; }
    if (live && !lastWrite) lastWrite = (await store.lastWrite(user)) || 0;
    // The Page, Instagram, pixel, currency and tags this launch was approved with. Switching to another ad account later never changes them.
    const who = { ...s, ...(l.setup.who || {}) }; if (l.target === 'existing_adset') who.placements_off = [];
    let slow = 0, currentAd = null;
    const meta = await connect(l, s, {
      wait: async () => { if (!live) return; const left = lastWrite + s.pace_seconds * 1000 - now(); if (left > 0) await sleep(left); lastWrite = now(); },
      log: async (row) => { if (row.points) pts.push({ at: now(), points: row.points }); await store.log({ ...row, user_id: user, launch_id: l.id, ad: currentAd, mode: l.mode }); },
      usage: (u) => { if (u.pct >= 92) slow = Math.max(60, Math.min(u.reset || 300, 3600)); },
    });
    try {
      if (!meta) { await store.saveLaunch(l.id, { status: 'failed', last_error: 'Facebook is not connected yet. Finish Settings, then press Retry.' }); continue; }
      if (!l.campaign_id || setsOf(l).some((x) => !x.id)) await launchStep(l, who, meta);
      else if (l.made_adset && !l.setup.placed && cleanOff(who.placements_off).length) await placeStep(l, who, meta);
      else {
        const { ad, wait, left } = await store.nextAd(l.id, now());
        if (!ad) { await store.saveLaunch(l.id, left ? { next_at: new Date(wait).toISOString() } : { status: 'done', note: null, finished_at: new Date(now()).toISOString() }); continue; }
        if (live && !ad.ad_id && (await store.madeSince(user, now() - 24 * 3600000)) >= s.daily_ad_limit) { await store.saveLaunch(l.id, { note: `Your limit of ${s.daily_ad_limit} ads in 24 hours is reached. The rest carry on by themselves.`, next_at: new Date(now() + 10 * 60000).toISOString() }); continue; }
        currentAd = ad.id; if (l.note) await store.saveLaunch(l.id, { note: null });
        await adStep(l, s, who, ad, meta);
      }
    } catch (e) { if (e instanceof Stop) return 'stopped'; throw e; }
    if (live && slow) { await store.saveLaunch(l.id, { note: 'Meta asked us to slow down. Carrying on soon.', next_at: new Date(now() + slow * 1000).toISOString() }); return 'speed'; }
  }

  /** Reads the new ad set back once. Meta is taking placement choices away from some ad accounts, so "sent" does not mean "done". Everything is paused, so this only tells the user. */
  async function placeStep(l, s, meta) {
    const sets = setsOf(l), set = sets.find((x) => !x.placed); let left = null;
    try { left = stillOn((await meta.adsetPlaces(set.id)).targeting, s.placements_off); } catch (e) {
      if (!['MetaError', 'Blocked'].includes(e.name)) throw e; const k = classify(e);
      if (['rate', 'permission', 'restricted'].includes(k)) { await store.saveLaunch(l.id, { last_error: plain(e) }); await stopAll(plain(e)); }
      if (k === 'lost' && l.tries < 2) return store.saveLaunch(l.id, { tries: l.tries + 1, next_at: new Date(now() + 60000 * (l.tries + 1)).toISOString() });
    }
    const said = !left ? 'unsure' : left.length ? 'left_on' : 'ok', next = sets.map((x) => (x.n === set.n ? { ...x, placed: said, left_on: labels(left || []) } : x)), any = (v) => next.some((x) => x.placed === v);
    await store.saveLaunch(l.id, { ...(l.sets?.length ? { sets: next } : {}), ...(next.every((x) => x.placed) ? { setup: { ...l.setup, placed: any('left_on') ? 'left_on' : any('unsure') ? 'unsure' : 'ok', left_on: [...new Set(next.flatMap((x) => x.left_on || []))] } } : {}), tries: 0, next_at: null });
  }

  /** Makes the campaign, then each ad set. If an answer got lost, it looks for the thing first instead of making another. */
  async function launchStep(l, s, meta) {
    const sets = setsOf(l), set = sets.find((x) => !x.id), kind = !l.campaign_id ? 'campaign' : 'adset', mark = kind === 'adset' && set.n > 1 ? `adset:${set.n}` : kind, label = kind === 'campaign' ? l.setup.campaign_name : set.name;
    try {
      let id = null;
      if (l.pending === mark) {
        const from = Date.parse(l.approved_at) - 120000;
        const list = (kind === 'campaign' ? await meta.campaigns() : await meta.adsets(l.campaign_id)).data || [];
        const taken = await store.knownIds(user, l.id); for (const x of sets) if (x.id) taken.add(x.id); id = list.find((x) => x.name === label && Date.parse(x.created_time) >= from && !taken.has(x.id))?.id || null;
        if (id) meta.adopt(id);
      } else await store.saveLaunch(l.id, { pending: mark });
      if (!id) id = kind === 'campaign' ? await meta.createCampaign(build.campaign(l.setup, s.currency)) : await meta.createAdset(build.adset(l.setup, s, l.campaign_id, l.target === 'new_campaign' ? l.setup.budget_on === 'adset' : !l.setup.uses_campaign_budget, set.name));
      await store.saveLaunch(l.id, kind === 'campaign' ? { campaign_id: id, made_campaign: true, pending: null, tries: 0, next_at: null } : { ...(set.n === 1 ? { adset_id: id } : {}), ...(l.sets?.length ? { sets: sets.map((x) => (x.n === set.n ? { ...x, id } : x)) } : {}), made_adset: true, pending: null, tries: 0, next_at: null });
    } catch (e) {
      const k = classify(e); if (!e.name || !['MetaError', 'Blocked'].includes(e.name)) throw e;
      if (['rate', 'permission', 'restricted'].includes(k)) { await store.saveLaunch(l.id, { pending: null, last_error: plain(e) }); await stopAll(plain(e)); }
      if (k === 'lost' && l.tries < 2) return store.saveLaunch(l.id, { tries: l.tries + 1, next_at: new Date(now() + 60000 * (l.tries + 1)).toISOString() });
      const spot = kind === 'adset' && cleanOff(s.placements_off).length && /placement|publisher_platform|_positions/i.test(`${e.title} ${e.raw} ${e.userMsg}`) ? ' This is about placements. If Meta no longer lets this ad account pick them, turn them all on in Settings, Placements. Then press Copy This Launch and launch again.' : '';
      await store.saveLaunch(l.id, { status: 'failed', pending: k === 'lost' ? mark : null, last_error: plain(e) + spot, tries: 0 });
    }
  }

  async function adStep(l, s, who, ad, meta) {
    const save = async (p) => { Object.assign(ad, p); await store.saveAd(ad.id, p); };
    try {
      if (!ad.creative_id) {
        for (const [slot, fid] of slotsOf(ad)) if (!ad.meta[slot]?.ready) return await upload(l, ad, slot, fid, meta, save);
        const media = ad.post_id ? { kind: 'post' } : ad.cards?.length ? { kind: 'cards', cards: ad.cards.map((_, i) => ad.meta[`c${i}`]) } : { kind: ad.meta.feed.hash ? 'image' : 'video', feed: ad.meta.feed, story: ad.meta.story || null };
        await save({ status: 'uploading' });
        return await save({ creative_id: await meta.createCreative(build.creative(ad, media, who, tag(ad.id))), tries: 0, next_at: null });
      }
      if (!ad.ad_id) {
        let id = null; const setId = setsOf(l).find((x) => x.n === (ad.set_no || 1))?.id || l.adset_id;
        // Every ad has its own creative, so an ad that already uses this creative is this ad.
        if (ad.pending === 'ad') id = ((await meta.adsIn(setId)).data || []).find((x) => x.creative?.id === ad.creative_id)?.id || null; else await save({ pending: 'ad' });
        if (!id) id = await meta.createAd(build.ad(ad.name, setId, ad.creative_id));
        return await save({ ad_id: id, status: 'made', made_at: new Date(now()).toISOString(), pending: null, tries: 0, next_at: null });
      }
      const seen = await meta.ad(ad.ad_id), { on, unsure } = readBack(seen.creative, who.enh_on);
      if (seen.status !== 'PAUSED') { await save({ status: 'failed', last_error: `Meta shows this ad as ${seen.status}, not paused. Check it in Ads Manager now.` }); await stopAll('An ad did not come back as paused. Check it in Ads Manager before you go on.'); }
      if (on.length) { await save({ status: 'failed', last_error: `Meta turned on: ${on.join(', ')}. The ad is paused. Turn it off in Ads Manager, then press Retry to check again.` }); return await countFail(); }
      await save({ status: 'checked', checked_at: new Date(now()).toISOString(), last_error: null, error_detail: unsure.length ? `Meta did not confirm these are off: ${unsure.join(', ')}` : null, tries: 0, next_at: null });
      if (s.fails_in_row || (l.mode === 'live' && !s.first_live_done)) { s.fails_in_row = 0; if (l.mode === 'live') s.first_live_done = true; await store.saveSettings(user, { fails_in_row: 0, ...(l.mode === 'live' ? { first_live_done: true } : {}) }); }
    } catch (e) {
      if (e instanceof Stop) throw e;
      const ours = ['MetaError', 'Blocked', 'FileError'].includes(e.name), k = !ours ? 'app' : e.name === 'FileError' ? 'rejected' : classify(e);
      // A problem on our side (like the database being away). Keep the "pending" mark, so the next try looks before it makes anything.
      if (k === 'app') { console.error('ad step', String(e.message || e).slice(0, 300)); return void await store.saveAd(ad.id, ad.tries < 2 ? { tries: ad.tries + 1, next_at: new Date(now() + 60000).toISOString() } : { status: 'failed', tries: ad.tries + 1, last_error: 'Something went wrong in the app. Press Retry.' }); }
      const said = e.name === 'FileError' ? e.message : plain(e);
      const detail = [e.code, e.subcode, e.title].filter(Boolean).join(' · ') || null;
      if (['rate', 'permission', 'restricted'].includes(k)) { await save({ pending: null, last_error: said, error_detail: detail }); await stopAll(said); }
      if (k === 'lost' && ad.tries < 2) return save({ tries: ad.tries + 1, last_error: said, next_at: new Date(now() + 60000 * (ad.tries + 1)).toISOString() });
      await save({ status: 'failed', last_error: said, error_detail: detail, pending: k === 'lost' ? ad.pending : null, next_at: null, tries: ad.tries + 1 });
      await countFail();
    }
  }
  async function countFail() { s.fails_in_row++; await store.saveSettings(user, { fails_in_row: s.fails_in_row }); if (s.fails_in_row >= 3) await stopAll('Three ads in a row failed, so the queue is stopped. Fix the reason shown on the ads, then press Resume.'); }

  /** One upload step. A file that is already in this ad account is reused, never sent twice. */
  async function upload(l, ad, slot, fid, meta, save) {
    const f = await store.file(fid), key = `${l.mode}:${l.ad_account_id}`; if (!f) throw Object.assign(new Error('The image or video is gone. Add it again.'), { name: 'FileError' });
    const put = async (m) => { await save({ status: 'uploading', meta: { ...ad.meta, [slot]: m }, pending: null, next_at: null, tries: 0 }); }, keep = async (m) => { await store.saveFile(f.id, { meta: { ...f.meta, [key]: m } }); await put(m); };
    const known = f.meta?.[key], same = (m) => (m?.cover || null) === (f.kind === 'video' && f.cover_id ? f.cover_id : null); if (known?.ready && same(known)) return put(known);
    // The user's own cover picture for a video. It is uploaded once, like any picture.
    const covered = async (m) => { const { cover, cover_hash, ...rest } = m; if (!f.cover_id) return rest; const c = await store.file(f.cover_id); if (!c || c.kind !== 'image' || c.user_id !== f.user_id || c.cleared_at) return rest; let hash = c.meta?.[key]?.hash; if (!hash) { hash = await meta.uploadImage(await store.bytes(c), c.name); await store.saveFile(c.id, { meta: { ...c.meta, [key]: { hash, ready: true } } }); } return { ...rest, cover: c.id, cover_hash: hash }; };
    if (known?.ready) return keep(await covered(known));
    if (f.kind === 'image') { await save({ status: 'uploading' }); return keep({ hash: await meta.uploadImage(await store.bytes(f), f.name), ready: true }); }
    const title = `${f.name.slice(0, 120)} [${tag(f.id)}]`; let v = ad.meta[slot]?.video_id || known?.video_id;
    if (!v) {
      if (ad.pending === `video_${slot}`) v = ((await meta.videos()).data || []).find((x) => String(x.title || '').includes(`[${tag(f.id)}]`))?.id; else await save({ status: 'uploading', pending: `video_${slot}` });
      if (!v) v = await meta.uploadVideo(await store.link(f), title);
      return keep({ video_id: String(v), since: now() });
    }
    const d = await meta.video(v), st = d?.status?.video_status, m = known?.video_id ? known : ad.meta[slot];
    if (st === 'ready') { const t = d.thumbnails?.data || [], thumb = (t.find((x) => x.is_preferred) || t[0])?.uri || d.picture; if (thumb || f.cover_id) return keep(await covered({ video_id: String(v), ...(thumb ? { thumb } : {}), ready: true })); }
    if (st === 'error') { await store.saveFile(f.id, { meta: { ...f.meta, [key]: undefined } }); await save({ meta: { ...ad.meta, [slot]: undefined } }); throw Object.assign(new Error('Meta could not read this video. Save it again as MP4 and add it as a new ad.'), { name: 'FileError' }); }
    if (now() - (m?.since || now()) > 40 * 60000) throw Object.assign(new Error('Meta is taking too long with this video. Press Retry later.'), { name: 'FileError' });
    await save({ status: 'uploading', meta: { ...ad.meta, [slot]: { ...m, video_id: String(v), since: m?.since || now() } }, next_at: new Date(now() + (l.mode === 'live' ? 20000 : 0)).toISOString() });
  }
}
