import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeMeta, fakeError, memoryStore } from '../supabase/functions/api/fake-meta.js';
import { guard, makeMeta, Blocked } from '../supabase/functions/api/meta.js';
import { FEATURES, readBack } from '../supabase/functions/api/enhancements.js';
import { creative } from '../supabase/functions/api/payloads.js';
import { classify } from '../supabase/functions/api/errors.js';
import { cleanOff, DEFAULT_OFF, PLACES, placementSpec, stillOn, tallSpec } from '../supabase/functions/api/placements.js';
import { ACCOUNT, world } from './memory.js';

const some = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => ({ feed_file: `file${i}`, ...f(i) }));
const kinds = async (store) => ({ campaigns: (await store.list('campaign')).length, adsets: (await store.list('adset')).length, ads: await store.list('ad') });

test('edit, pause, turn on and delete are all blocked, and nothing reaches Meta', async () => {
  const store = memoryStore(), fake = fakeMeta(store), log = [];
  await store.put({ id: '9001', kind: 'campaign', parent: ACCOUNT, data: { name: 'Already running', status: 'ACTIVE' } });
  const meta = makeMeta({ token: 't', account: ACCOUNT, send: fake.send, log: async (r) => log.push(r) });
  const tries = { edit: ['POST', '9001', { name: 'Changed' }], pause: ['POST', '9001', { status: 'PAUSED' }], 'turn on': ['POST', '9001', { status: 'ACTIVE' }], delete: ['DELETE', '9001', {}], 'hidden delete': ['POST', `act_${ACCOUNT}/ads`, { method: 'delete', status: 'PAUSED' }], 'delete by GET': ['GET', '9001', { method: 'delete' }], put: ['PUT', '9001', {}], batch: ['POST', '', { batch: [] }], copy: ['POST', '9001/copies', {}], 'other account': ['POST', 'act_999/campaigns', { status: 'PAUSED' }], 'query trick': ['POST', `act_${ACCOUNT}/ads?method=delete`, { status: 'PAUSED' }], 'path trick': ['POST', `act_${ACCOUNT}/ads/../../9001`, { status: 'PAUSED' }] };
  for (const [what, a] of Object.entries(tries)) await assert.rejects(meta.attempt(...a), Blocked, what);
  assert.equal(fake.stats.calls.length, 0); assert.deepEqual((await store.get('9001')).data, { name: 'Already running', status: 'ACTIVE' });
  assert.equal(log.length, Object.keys(tries).length); assert.ok(log.every((r) => r.blocked && !r.ok));
  // Proof that the pretend server really would have done it without the lock.
  await fake.send('https://graph.facebook.com/v27.0/9001', { method: 'POST', headers: { authorization: 'Bearer t' }, body: '{"status":"PAUSED"}' }); assert.equal(fake.stats.edits, 1);
});
test('nothing can be created as active, and existing campaigns are locked', () => {
  const ctx = { account: ACCOUNT, ours: new Set(['5']), existing: false }, go = (path, p, c = ctx) => guard('POST', `act_${ACCOUNT}/${path}`, p, c);
  for (const s of ['ACTIVE', undefined, 'paused', ['PAUSED']]) assert.throws(() => go('campaigns', { name: 'x', status: s }), Blocked);
  assert.throws(() => go('adsets', { campaign_id: '77', status: 'PAUSED' }), /locked/); assert.throws(() => go('ads', { adset_id: '77', status: 'PAUSED', creative: { creative_id: '1' } }), /locked/);
  go('adsets', { campaign_id: '5', status: 'PAUSED' }); go('adsets', { campaign_id: '77', status: 'PAUSED' }, { ...ctx, existing: true });
  assert.throws(() => go('ads', { adset_id: '5', status: 'PAUSED', creative: { creative_id: '1' }, adset_spec: {} }), /adset_spec/);
});
test('the client has no edit, pause, turn on or delete function', () => {
  const names = Object.keys(makeMeta({ token: 't', account: ACCOUNT })); assert.ok(!names.some((n) => /edit|update|pause|activ|delete|remove|resume|enable/i.test(n)), names.join());
});
test('the token never lands in the log', async () => {
  const log = [], meta = makeMeta({ token: 'EAAsecretsecretsecretsecretsecret', account: ACCOUNT, log: async (r) => log.push(r), send: async () => new Response(JSON.stringify({ error: { code: 100, message: 'bad EAAsecretsecretsecretsecretsecret access_token=abc123' } }), { status: 400 }) });
  await assert.rejects(meta.account(), (e) => !JSON.stringify([e.message, e.raw, e.userMsg]).includes('secretsecret')); assert.ok(!JSON.stringify(log).includes('secretsecret')); assert.ok(!JSON.stringify(log).includes('abc123'));
});

test('100 ads run with no duplicates, all paused, all enhancements off, inside the speed limit', async () => {
  const store = memoryStore(); let clock; const fake = fakeMeta(store, { maxPoints: 60, now: () => clock.t });
  const w = world({ ads: some(100), send: fake.send }); clock = w; const { runs } = await w.runAll();
  assert.equal(w.launch.status, 'done'); assert.ok(w.ads.every((a) => a.status === 'checked'), JSON.stringify(w.ads.find((a) => a.status !== 'checked')));
  const k = await kinds(store); assert.equal(k.campaigns, 1); assert.equal(k.adsets, 1); assert.equal(k.ads.length, 100); assert.equal(new Set(k.ads.map((a) => a.data.name)).size, 100);
  for (const kind of ['campaign', 'adset', 'ad']) assert.ok((await store.list(kind)).every((o) => o.data.status === 'PAUSED'));
  for (const c of await store.list('creative')) for (const f of FEATURES) assert.equal(c.data.degrees_of_freedom_spec.creative_features_spec[f.id].enroll_status, 'OPT_OUT');
  assert.equal(fake.stats.edits + fake.stats.deletes, 0); assert.ok(w.log.every((r) => r.ok), 'no failed calls');
  const posts = fake.stats.calls.filter((c) => c.method === 'POST'); for (let i = 1; i < posts.length; i++) assert.ok(posts[i].at - posts[i - 1].at >= 8000, 'gap between writes');
  console.log(`   100 ads: ${runs} minutes of queue time, ${w.log.length} calls`);
});
test('lost answers and a killed worker never make a second copy', async () => {
  const store = memoryStore(); let clock, r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const fake = fakeMeta(store, { now: () => clock.t, fault: ({ method }) => (method === 'POST' && rnd() < 0.2 ? 'lost' : null) });
  const w = world({ ads: some(100, (i) => (i % 4 ? {} : { feed_file: `vid${i}` })), files: Object.fromEntries(some(25).map((_, i) => [`vid${i * 4}`, { id: `vid${i * 4}000`, kind: 'video', name: 'v.mp4', meta: {} }])), send: fake.send, settings: { points_limit: 9000, pace_seconds: 5 } }); clock = w;
  for (const [k, f] of Object.entries(w.files)) f.id = k;
  let kills = 0; const arm = () => { w.dieOn = (p) => (p.ad_id || p.creative_id) && rnd() < 0.15 && ++kills; }; arm();
  for (let i = 0; i < 900 && w.launch.status === 'running'; i++) { if (!w.dieOn) arm(); if (w.settings.queue_stopped) Object.assign(w.settings, { queue_stopped: false, fails_in_row: 0 }); await w.runAll(1); }
  // Anything that gave up after three lost answers is retried by hand, like James would.
  for (let i = 0; i < 5 && w.ads.some((a) => a.status === 'failed'); i++) { for (const a of w.ads) if (a.status === 'failed') Object.assign(a, { status: 'waiting', tries: 0, next_at: null }); w.launch.status = 'running'; Object.assign(w.settings, { queue_stopped: false, fails_in_row: 0 }); w.dieOn = null; await w.runAll(200); }
  const k = await kinds(store); assert.equal(k.campaigns, 1); assert.equal(k.adsets, 1); assert.equal(k.ads.length, 100); assert.equal(new Set(k.ads.map((a) => a.data.creative.id)).size, 100);
  assert.deepEqual(new Set(k.ads.map((a) => a.id)), new Set(w.ads.map((a) => a.ad_id))); assert.equal((await store.list('video')).length, 25, 'each video uploaded once'); assert.ok(kills > 5, `kills ${kills}`);
});
test('one failure does not stop the others, never resends by itself, and Retry works', async () => {
  const store = memoryStore(); let clock; const fake = fakeMeta(store, { now: () => clock.t });
  const w = world({ ads: some(10, (i) => (i === 4 ? { name: 'Five [fail once]' } : {})), send: fake.send }); clock = w; await w.runAll();
  assert.equal(w.ads.filter((a) => a.status === 'checked').length, 9); const bad = w.ads[4]; assert.equal(bad.status, 'failed'); assert.match(bad.last_error, /press Retry/);
  assert.equal(fake.stats.calls.filter((c) => c.q.name === bad.name && c.path.endsWith('/ads')).length, 1, 'sent once'); const before = bad.creative_id;
  Object.assign(bad, { status: 'waiting', tries: 0, last_error: null }); w.launch.status = 'running'; await w.runAll();
  assert.equal(bad.status, 'checked'); assert.equal(bad.creative_id, before, 'picked up at the step that failed'); assert.equal((await kinds(store)).ads.length, 10);
});
for (const [what, code, extra] of [['rate limit', 613, {}], ['permission error', 200, {}], ['dead token', 190, {}], ['account restriction', 368, {}], ['app in development mode', 100, { error_subcode: 1885183 }]]) test(`the whole queue stops on: ${what}`, async () => {
  const fake = fakeMeta(memoryStore(), { fault: ({ path }) => (path.endsWith('/ads') ? fakeError(code, 'x', extra) : null) }), w = world({ ads: some(5), send: fake.send }); await w.runAll();
  assert.equal(w.settings.queue_stopped, true); assert.ok(w.settings.queue_reason); assert.equal(fake.stats.calls.filter((c) => c.path.endsWith('/ads')).length, 1); const n = fake.stats.calls.length; await w.run(); assert.equal(fake.stats.calls.length, n, 'stays stopped');
});
test('the queue stops after three failures in a row, not before', async () => {
  const names = ['a [fail]', 'b [fail]', 'c', 'd [fail]', 'e [fail]', 'f [fail]', 'g', 'h'], fake = fakeMeta(memoryStore()), w = world({ ads: some(8, (i) => ({ name: names[i] })), send: fake.send }); await w.runAll();
  assert.equal(w.settings.queue_stopped, true); assert.deepEqual(w.ads.map((a) => a.status), ['failed', 'failed', 'checked', 'failed', 'failed', 'failed', 'waiting', 'waiting']);
});
test('an enhancement that Meta turned on is marked red', async () => {
  const w = world({ ads: some(2, (i) => (i ? {} : { name: 'x [stuck]' })), send: fakeMeta(memoryStore()).send }); await w.runAll(); assert.equal(w.ads[0].status, 'failed'); assert.match(w.ads[0].last_error, /Visual touch-ups/); assert.equal(w.ads[1].status, 'checked');
  assert.deepEqual(readBack({ degrees_of_freedom_spec: { creative_features_spec: { brand_new_thing: { enroll_status: 'OPT_IN' } } } }).on, ['brand new thing']);
});
test('the daily ad limit holds the rest back', async () => {
  const w = world({ ads: some(6), settings: { daily_ad_limit: 4 }, send: fakeMeta(memoryStore()).send }); await w.runAll(60); assert.equal(w.ads.filter((a) => a.ad_id).length, 4); assert.match(w.launch.note, /limit of 4/); w.t += 24 * 3600000; await w.runAll(60); assert.equal(w.ads.filter((a) => a.status === 'checked').length, 6);
});
test('launching into an existing ad set only works when unlocked', async () => {
  const mk = (allow) => { const store = memoryStore(); store.put({ id: '700', kind: 'campaign', parent: ACCOUNT, data: { daily_budget: 100 } }); store.put({ id: '800', kind: 'adset', parent: '700', data: { name: 'Old', status: 'ACTIVE' } }); const fake = fakeMeta(store); return { store, fake, w: world({ ads: some(2), target: 'existing_adset', launch: { campaign_id: '700', adset_id: '800' }, settings: { allow_existing: allow }, send: fake.send }) }; };
  const a = mk(false); await a.w.runAll(); assert.ok(a.w.ads.every((x) => x.status === 'failed')); assert.match(a.w.ads[0].last_error, /locked/); assert.equal((await a.store.list('ad')).length, 0);
  const b = mk(true); await b.w.runAll(); assert.ok(b.w.ads.every((x) => x.status === 'checked')); assert.equal((await b.store.get('800')).data.status, 'ACTIVE'); assert.equal(b.fake.stats.edits, 0);
});

test('feed and story files go to the right places', async () => {
  for (const kind of ['image', 'video']) {
    const store = memoryStore(), files = { f: { id: 'feedfile', kind, name: 'bolt_4x5', meta: {} }, s: { id: 'storyfile', kind, name: 'bolt_9x16', meta: {} } }; files.f.id = 'f'; files.s.id = 's';
    const w = world({ ads: [{ feed_file: 'f', story_file: 's', copy: { primaries: ['a', 'b', 'c'], headlines: ['x', 'y'], descriptions: ['d'] } }], files, send: fakeMeta(store).send }); await w.runAll(); assert.equal(w.ads[0].status, 'checked', w.ads[0].last_error);
    const a = (await store.list('creative'))[0].data.asset_feed_spec, list = a[`${kind}s`], id = kind === 'image' ? 'hash' : 'video_id', by = (label) => list.find((x) => x.adlabels[0].name === label)[id], [story, feed] = a.asset_customization_rules;
    assert.deepEqual(story.customization_spec.instagram_positions, ['story', 'reels']); assert.equal(by(story[`${kind}_label`].name), w.ads[0].meta.story[id]); assert.equal(by(feed[`${kind}_label`].name), w.ads[0].meta.feed[id]); assert.deepEqual(feed.customization_spec, {}); assert.notEqual(by('feed_media'), by('story_media')); assert.equal(a.bodies.length, 3);
  }
});
test('a file used in two ads is uploaded once', async () => {
  const store = memoryStore(), fake = fakeMeta(store), w = world({ ads: [{ feed_file: 'same' }, { feed_file: 'same' }], send: fake.send }); await w.runAll(); assert.equal(fake.stats.calls.filter((c) => c.path.endsWith('adimages')).length, 1); assert.equal((await store.list('ad')).length, 2);
});
test('creative has the link tags, one text or many', () => {
  const s = { page_id: '1', instagram_id: '2', link_tags: 'utm_source=facebook' }, m = { kind: 'image', feed: { hash: 'h' }, story: null }, ad = { name: 'n', link: 'https://x.y', copy: { primaries: ['a'], headlines: ['b'], descriptions: [] } };
  const one = creative(ad, m, s, 't'); assert.equal(one.url_tags, 'utm_source=facebook'); assert.equal(one.object_story_spec.link_data.message, 'a'); assert.deepEqual(one.asset_feed_spec, { audios: [] }); assert.equal(one.object_story_spec.link_data.call_to_action.type, 'SHOP_NOW');
  const many = creative({ ...ad, copy: { primaries: ['a', 'a', 'c'], headlines: ['b'], descriptions: ['d', 'e'] } }, m, s, 't'); assert.equal(many.asset_feed_spec.optimization_type, 'DEGREES_OF_FREEDOM'); assert.equal(many.asset_feed_spec.bodies.length, 2);
});
test('restricted accounts are recognized by words too', () => { assert.equal(classify({ name: 'MetaError', code: 100, raw: 'Your ad account has been disabled' }), 'restricted'); assert.equal(classify({ name: 'MetaError', code: 100, raw: 'Invalid parameter' }), 'rejected'); });

test('the Instagram account is found on the ad account or on the Page, by its user id', async () => {
  const page = { id: '555', instagram_business_account: { id: '17840000000000001', username: 'shop' } };
  const look = async (connected, onPage, pageFails) => {
    const asked = [];
    const send = async (url) => {
      const path = new URL(url).pathname.replace('/v27.0/', ''); asked.push(path);
      const body = path.endsWith('connected_instagram_accounts') ? { data: connected } : pageFails ? { error: { code: 100, message: 'no' } } : onPage;
      return new Response(JSON.stringify(body), { status: body.error ? 400 : 200 });
    };
    return { asked, found: (await makeMeta({ token: 't', account: ACCOUNT, send }).instagrams('555')).data.map((x) => x.id) };
  };
  const only = await look([], page);
  assert.deepEqual(only.found, ['17840000000000001']); assert.deepEqual(only.asked, [`act_${ACCOUNT}/connected_instagram_accounts`, '555']);
  assert.deepEqual((await look([page.instagram_business_account], page)).found, ['17840000000000001']);
  assert.deepEqual((await look([{ id: '2', username: 'a' }], { id: '555' }, true)).found, ['2']);
  await assert.rejects(look([], {}, true));
});

test('the connection test can name the permissions a token is missing', async () => {
  const send = async () => new Response(JSON.stringify({ data: [{ permission: 'ads_management', status: 'granted' }, { permission: 'ads_read', status: 'granted' }, { permission: 'pages_show_list', status: 'granted' }, { permission: 'pages_read_engagement', status: 'granted' }, { permission: 'pages_manage_ads', status: 'granted' }, { permission: 'business_management', status: 'granted' }, { permission: 'instagram_basic', status: 'declined' }] }), { status: 200 });
  const m = makeMeta({ token: 't', account: ACCOUNT, send });
  assert.deepEqual(await m.missing(), ['instagram_basic']);
  for (const p of ['me', 'me/accounts']) await assert.rejects(m.attempt('GET', p, {}), Blocked);
  await assert.rejects(m.attempt('POST', 'me/permissions', {}), Blocked); await assert.rejects(m.attempt('DELETE', 'me/permissions', {}), Blocked);
});

// ---------- placements ----------
const OFF = DEFAULT_OFF, inMode = (mode) => ({ mode, ads: some(2), settings: { placements_off: OFF } });
test('placements that are off are not sent, and with nothing off no list is sent', () => {
  const s = placementSpec(OFF); assert.deepEqual(s.publisher_platforms, ['facebook', 'instagram']); for (const x of ['marketplace', 'instream_video', 'facebook_reels_overlay']) assert.ok(!s.facebook_positions.includes(x)); assert.ok(s.facebook_positions.includes('right_hand_column')); assert.ok(!s.threads_positions && !s.audience_network_positions && !JSON.stringify(s).includes('explore"'));
  assert.deepEqual(placementSpec([]), {}); assert.deepEqual(placementSpec(['nonsense', 'facebook:feed']), {}, 'Facebook feed can never be off'); assert.deepEqual(cleanOff(['instagram:stream']), ['instagram:stream', 'threads:threads_stream']); assert.deepEqual(cleanOff(null), []);
});
test('every way to switch placements makes something Meta takes', async () => {
  const free = PLACES.filter((p) => !p.locked).map((p) => p.id), sets = [free, ...free.map((x) => [x]), ...free.map((x) => free.filter((y) => y !== x))];
  for (const off of sets) { const store = memoryStore(), w = world({ ads: [{ feed_file: 'a' }], mode: 'practice', settings: { placements_off: off }, send: fakeMeta(store).send }); await w.runAll(); assert.equal(w.launch.status, 'done', `${off}: ${w.launch.last_error}`); assert.equal(w.launch.setup.placed, 'ok', String(off)); }
});
test('the ad set is read back once: right, left on, and no answer', async () => {
  for (const mode of ['live', 'practice']) { const store = memoryStore(), w = world({ ...inMode(mode), send: fakeMeta(store).send }); await w.runAll(); assert.equal(w.launch.status, 'done'); assert.equal(w.launch.setup.placed, 'ok'); assert.equal(w.log.filter((r) => r.action === 'check_placements').length, 1); }
  const kept = world({ ...inMode('live'), setup: { adset_name: 'x [keeps placements]' }, send: fakeMeta(memoryStore()).send }); await kept.runAll(); assert.equal(kept.launch.status, 'done'); assert.equal(kept.launch.setup.placed, 'left_on'); assert.equal(kept.launch.setup.left_on.length, OFF.length);
  const deaf = fakeMeta(memoryStore(), { fault: ({ method, q }) => (method === 'GET' && q.fields === 'id,status,targeting' ? 'lost' : null) }), w = world({ ...inMode('live'), send: deaf.send }); await w.runAll(); assert.equal(w.launch.status, 'done'); assert.equal(w.launch.setup.placed, 'unsure'); assert.ok(w.ads.every((a) => a.status === 'checked'));
});
test('Meta refusing placements stops the launch and says what to do', async () => { const store = memoryStore(), w = world({ ...inMode('live'), setup: { adset_name: 'x [no placements]' }, send: fakeMeta(store).send }); await w.runAll(); assert.equal(w.launch.status, 'failed'); assert.match(w.launch.last_error, /Settings, Placements/); assert.equal((await store.list('ad')).length, 0); });
test('a running launch keeps the placements it was approved with', async () => { const store = memoryStore(), w = world({ ...inMode('live'), setup: { who: { placements_off: ['facebook:search'] } }, send: fakeMeta(store).send }); await w.runAll(); const t = (await store.list('adset'))[0].data.targeting; assert.ok(t.facebook_positions.includes('marketplace') && !t.facebook_positions.includes('search')); });
test('the tall file only goes to spots that are on', () => { const ad = { name: 'x', link: 'https://a.co/x', copy: { primaries: ['a'], headlines: ['b'], descriptions: [] } }, m = { kind: 'image', feed: { hash: '1' }, story: { hash: '2' } }, rule = (off) => creative(ad, m, { page_id: '1', placements_off: off }, 't').asset_feed_spec.asset_customization_rules[0].customization_spec; assert.deepEqual(rule(['facebook:facebook_reels']), { publisher_platforms: ['facebook', 'instagram'], facebook_positions: ['story'], instagram_positions: ['reels', 'story'].sort().reverse() }); assert.deepEqual(rule(['instagram:reels', 'instagram:story']).publisher_platforms, ['facebook']); assert.equal(tallSpec(PLACES.map((p) => p.id)), null); });
test('reading placements back uses what Meta really shows', () => { assert.deepEqual(stillOn({}, OFF), cleanOff(OFF)); assert.deepEqual(stillOn({ publisher_platforms: ['facebook', 'instagram', 'whatsapp'], facebook_positions: ['feed', 'biz_disco_feed'] }, OFF), []); assert.deepEqual(stillOn({ publisher_platforms: ['facebook'], facebook_positions: ['feed'], effective_facebook_positions: ['feed', 'marketplace'] }, OFF), ['facebook:marketplace']); });
