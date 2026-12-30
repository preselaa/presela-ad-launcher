import test from 'node:test';
import assert from 'node:assert/strict';
import { batchNames, buildName, fileLabel, numberRows, readCountries, pairByName, pairInOrder, pairKey, parseSheet, ratioTag, sheetToRows, slotFor, splitRows } from '../supabase/functions/api/names.js';
import { canLaunch, priceMatches, pricesIn, runChecks } from '../supabase/functions/api/checks.js';
import { driveFolderId, parseDriveFolder } from '../supabase/functions/api/drive.js';
import { onChannel, privateAddress, productOf, readProduct, safeUrl } from '../supabase/functions/api/shop.js';

const F = { a: { name: 'bolt_4x5.jpg', kind: 'image', width: 1080, height: 1350 }, b: { name: 'bolt_9x16.jpg', kind: 'image', width: 1080, height: 1920 }, c: { name: 'Bolt feed.mp4', kind: 'video' }, d: { name: 'other-story.jpg', kind: 'image' }, e: { name: 'IMG_0001.jpg', kind: 'image', width: 1080, height: 1080 } }, of = (id) => F[id];
test('feed and story files pair by name', () => {
  assert.equal(pairKey('bolt_4x5.jpg'), pairKey('bolt_9x16.jpg')); assert.equal(pairKey('Hook 2 - Story.png'), pairKey('hook_2_feed.png')); assert.notEqual(pairKey('IMG_0001.jpg'), pairKey('IMG_0002.jpg')); assert.equal(pairKey('restory 1.jpg'), 'restory 1');
  const rows = pairByName([{ id: 1, feed: 'a' }, { id: 2, feed: 'e' }, { id: 3, story: 'b', headline: 'kept' }, { id: 4, feed: 'c' }, { id: 5, story: 'd' }], of); assert.equal(rows.length, 4); assert.deepEqual(rows[0], { id: 1, feed: 'a', story: 'b', headline: 'kept' });
  assert.equal(slotFor(F.b), 'story'); assert.equal(slotFor(F.d), 'story'); assert.equal(slotFor(F.e), 'feed'); assert.equal(ratioTag(F.a), '4:5'); assert.equal(ratioTag(F.b), '9:16');
  assert.equal(pairInOrder([{ id: 1, feed: 'e' }, { id: 2, story: 'd' }], of).length, 1); assert.equal(splitRows([{ id: 1, feed: 'a', story: 'b' }], () => 9).length, 2);
});
test('two different feed files with the same name stay two ads', () => { assert.equal(pairByName([{ id: 1, feed: 'a' }, { id: 2, feed: 'a' }, { id: 3, story: 'b' }], of).length, 2); });
test('names', () => {
  const p = '{product} | {format} {number} | {concept} | {creator} | {date}'; assert.equal(buildName(p, { product: 'Pickup Tool', format: 'Static', number: 17, concept: 'Lost bolt', date: '2026-12-30' }), 'Pickup Tool | Static 17 | Lost bolt | 2026-12-30');
  assert.deepEqual(numberRows([1, 2, 3], (x) => (x === 2 ? 'video' : 'image')), [{ format: 'Static', number: 1 }, { format: 'Video', number: 1 }, { format: 'Static', number: 2 }]);
});
test('paste from a spreadsheet', () => {
  assert.deepEqual(parseSheet('a\t"two\nlines, ""quoted"""\nb\t'), [['a', 'two\nlines, "quoted"'], ['b', '']]);
  assert.deepEqual(sheetToRows('Headline\tPrimary text\nStop\tHello'), [{ headline: 'Stop', primary: 'Hello' }]); assert.deepEqual(sheetToRows('Ad 1\tHello\tStop'), [{ name: 'Ad 1', primary: 'Hello', headline: 'Stop' }]);
});
test('prices', () => {
  assert.deepEqual(pricesIn('Was $29.95, now $9! 2 for $1,017.95').map((p) => p.value), [29.95, 9, 1017.95]); const one = (t) => pricesIn(t)[0];
  assert.ok(priceMatches(one('$9'), [9.95])); assert.ok(priceMatches(one('$9.95'), [9.95])); assert.ok(!priceMatches(one('$9.50'), [9.95])); assert.ok(!priceMatches(one('$10'), [9.95])); assert.ok(!priceMatches(one('$14'), [9.95]));
});
const base = () => ({ ads: [{ name: 'A', link: 'L', feed_file: 'a', story_file: null, product_id: 'p', copy_hash: 'h', copy: { primaries: ['Lost a bolt? Grab it for $9.'], headlines: ['Stop Losing Bolts. $9.'], descriptions: ['Free returns'] } }], files: { a: { name: 'a.jpg', kind: 'image', mime: 'image/jpeg', size: 1e6, width: 1080, height: 1350, sha256: 's' } }, setup: { budget: 50 }, target: 'new_campaign', settings: { mode: 'practice', ad_account_id: '1', page_id: '1', pixel_id: '1', daily_budget_limit: 50, copy_rules: { no_price_first: true, no_open_with: ['today only'], never_say: ['launch price', 'tap Shop Now'], no_price_in_description: true } }, stores: { L: { ok: true, shop: 'shopify', prices: [9.95, 29.95], in_stock: true, channel: 'on' } }, products: [{ id: 'p', on_channel_at: 'x' }] });
const level = (c, id) => c.find((x) => x.id === id)?.level;
test('a good launch passes every check', () => { const c = runChecks(base()); assert.ok(canLaunch(c), JSON.stringify(c.filter((x) => x.level !== 'ok'))); assert.ok(c.every((x) => x.level === 'ok')); });
for (const [what, id, change] of [
  ['bad price', 'price', (b) => { b.ads[0].copy.headlines = ['Now $7']; }], ['dead link', 'link', (b) => { b.stores.L = { ok: false, why: 'The link does not open (404)' }; }], ['sold out', 'link', (b) => { b.stores.L.in_stock = false; }], ['not on the sales channel', 'channel', (b) => { b.stores.L.channel = 'off'; }],
  ['wrong file type', 'files', (b) => { b.files.a.mime = 'image/webp'; }], ['tiny image', 'files', (b) => { b.files.a.width = 300; }], ['no file', 'files', (b) => { b.ads[0].feed_file = null; }], ['budget over the limit', 'budget', (b) => { b.setup.budget = 51; }], ['no budget', 'budget', (b) => { b.setup.budget = ''; }], ['no headline', 'words', (b) => { b.ads[0].copy.headlines = []; }],
  ['101 ads', 'count', (b) => { b.ads = Array(101).fill(b.ads[0]); }], ['locked existing campaign', 'existing', (b) => { b.target = 'existing_adset'; b.unlocked = false; }], ['first real launch with 2 ads', 'first', (b) => { b.settings.mode = 'live'; b.ads.push(b.ads[0]); }], ['not connected', 'connect', (b) => { b.connected = false; }],
]) test(`red and refused: ${what}`, () => { const b = base(); change(b); const c = runChecks(b); assert.ok(c.some((x) => x.id === id && x.level === 'stop'), JSON.stringify(c)); assert.ok(!canLaunch(c)); });
for (const [what, id, change] of [['sales channel without keys', 'channel', (b) => { b.stores.L.channel = 'nokeys'; }], ['used image', 'again', (b) => { b.usedFiles = new Set(['s']); }], ['used copy', 'again', (b) => { b.usedCopy = new Set(['h']); }], ['opens with price', 'open', (b) => { b.ads[0].copy.primaries = ['🔥 $9 for the tool']; }], ['opens with today only', 'open', (b) => { b.ads[0].copy.primaries = ['TODAY ONLY get it']; }], ['banned words', 'banned', (b) => { b.ads[0].copy.primaries = ['Now tap shop now!']; }], ['price in description', 'desc', (b) => { b.ads[0].copy.descriptions = ['Only $9']; }]])
  test(`yellow, still allowed: ${what}`, () => { const b = base(); change(b); const c = runChecks(b); assert.equal(level(c, id), 'warn', JSON.stringify(c)); assert.ok(canLaunch(c)); });
test('new accounts have no copy rules, and bundle prices can be allowed', () => { const b = base(); b.settings.copy_rules = {}; b.ads[0].copy.descriptions = ['launch price $9']; assert.ok(!runChecks(b).some((x) => ['open', 'banned', 'desc'].includes(x.id))); b.ads[0].copy.descriptions = ['2 for $17.95']; assert.ok(!canLaunch(runChecks(b))); b.products[0].other_prices = '17.95, $4.95'; assert.ok(canLaunch(runChecks(b))); });

test('links to private addresses are refused', () => { for (const u of ['http://localhost/x', 'http://127.0.0.1', 'https://10.0.0.1/a', 'https://[::1]/', 'https://metadata.internal/', 'file:///etc/passwd', 'https://a:b@shop.com', 'https://shop.com:8080/', 'https://2130706433/', 'nope']) assert.throws(() => safeUrl(u), undefined, u); safeUrl('https://shop.example.com/products/x'); for (const ip of ['10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '0.0.0.0']) assert.ok(privateAddress(ip), ip); assert.ok(!privateAddress('23.227.38.65')); });
const web = (map) => async (u) => { const r = map[new URL(u).pathname]; return r ? new Response(typeof r === 'string' ? r : JSON.stringify(r), { status: 200, headers: { 'content-type': typeof r === 'string' ? 'text/html' : 'application/json' } }) : new Response('no', { status: 404 }); };
test('reads a Shopify product, a normal page, and dead links', async () => {
  const look = (u, m) => readProduct(u, { fetch: web(m), resolve: async () => ['23.227.38.65'] });
  assert.deepEqual(await look('https://s.example.com/products/tool?x=1', { '/products/tool': '<html>', '/products/tool.js': { handle: 'tool', title: 'Tool', available: true, variants: [{ price: 995, compare_at_price: 2995, available: true }, { price: 1795, available: false }] } }), { ok: true, shop: 'shopify', host: 's.example.com', title: 'Tool', handle: 'tool', prices: [9.95, 29.95, 17.95], in_stock: true });
  const page = await look('https://s.example.com/p', { '/p': '<title>Hat</title><script type="application/ld+json">{"@type":"Product","name":"Hat","offers":{"price":"12.50","availability":"https://schema.org/OutOfStock"}}</script>' }); assert.deepEqual([page.ok, page.prices, page.in_stock], [true, [12.5], false]);
  const dead = await look('https://s.example.com/products/gone', {}); assert.equal(dead.ok, false); assert.match(dead.why, /404/); assert.equal((await readProduct('https://s.example.com/x', { fetch: web({ '/x': 'hi' }), resolve: async () => ['10.0.0.5'] })).ok, false);
});
test('Google Drive folder', () => {
  assert.equal(driveFolderId('https://drive.google.com/drive/folders/1sT84vPG7xWmDMu1lVU_9vet?usp=sharing'), '1sT84vPG7xWmDMu1lVU_9vet'); assert.equal(driveFolderId('https://evil.com/drive/folders/1sT84vPG7xWmDMu1lVU_9vet'), null);
  const html = '<div class="flip-entry" id="entry-1AbcDefGhIjKlMnOpQrSt" tabindex="0"><div class="flip-entry-info"><a href="https://drive.google.com/file/d/1AbcDefGhIjKlMnOpQrSt/view?usp=drive_web" target="_blank"><div class="flip-entry-title">bolt &amp; nut_4x5.jpg</div></a></div></div><div class="flip-entry" id="entry-2AbcDefGhIjKlMnOpQrSt"><a href="https://drive.google.com/drive/folders/2AbcDefGhIjKlMnOpQrSt"><div class="flip-entry-title">sub</div></a></div>';
  assert.deepEqual(parseDriveFolder(html), [{ id: '1AbcDefGhIjKlMnOpQrSt', name: 'bolt & nut_4x5.jpg' }]);
});

test('pairing keeps typed text and leaves split files alone', () => { const r = pairByName([{ id: 1, feed: 'a', primaries: [''], link: '' }, { id: 2, story: 'b', primaries: ['Mine', 'Two'], link: 'x.com', product_id: 'p' }], of); assert.equal(r.length, 1); assert.deepEqual([r[0].primaries, r[0].link, r[0].product_id], [['Mine', 'Two'], 'x.com', 'p']); assert.equal(pairByName(splitRows(r, () => 9), of).length, 2); });
test('several columns of one kind in a pasted sheet', () => { assert.deepEqual(sheetToRows('Headline 1\tHeadline 2\tPrimary text\nA\tB\tC'), [{ headline: 'A', more: { headline: ['B'] }, primary: 'C' }]); });
test('countries', () => { assert.deepEqual(readCountries('US, Canada; united kingdom'), { codes: ['US', 'CA', 'GB'], bad: [] }); assert.deepEqual(readCountries('us ca'), { codes: ['US', 'CA'], bad: [] }); assert.deepEqual(readCountries('UK,Narnia'), { codes: ['GB'], bad: ['Narnia'] }); assert.deepEqual(readCountries(''), { codes: [], bad: [] }); });
for (const [what, id, lvl, change] of [['a file that never finished uploading', 'files', 'stop', (b) => { b.ads[0].story_file = 'gone'; }], ['unknown country', 'country', 'stop', (b) => { b.setup.bad_countries = ['Narnia']; }], ['two descriptions on a paired ad', 'onedesc', 'warn', (b) => { b.files.b = { ...b.files.a, name: 'b.jpg', sha256: 't' }; b.ads[0].story_file = 'b'; b.ads[0].copy.descriptions = ['x', 'y']; }], ['a file saved from another brand', 'spy', 'warn', (b) => { b.files.a.name = 'adverthunt-meta-ad-1.mp4'; }]])
  test(`check: ${what}`, () => { const b = base(); change(b); const c = runChecks(b); assert.equal(level(c, id), lvl, JSON.stringify(c)); });

test('names without a product: no second number, and never two the same', () => {
  const p = '{product} | {format} {number} | {concept} | {creator} | {date}', r = (file, number, product = '') => ({ pattern: p, product, file, format: 'Static', number, date: 'D' });
  assert.deepEqual(batchNames([r('pickup1.jpg', 1), r('dad.jpg', 2), r('hook2_4x5.mp4', 3), r('clip (1).mp4', 4)]), ['pickup1 | Static | D', 'dad | Static 2 | D', 'hook2 | Static | D', 'clip (1) | Static | D']);
  assert.deepEqual(batchNames([r('a1.jpg', 1), r('a1.jpg', 2)]), ['a1 | Static 1 | D', 'a1 | Static 2 | D']); assert.deepEqual(batchNames([r('pickup1.jpg', 1, 'Tool')]), ['Tool | Static 1 | D']); assert.equal(fileLabel('4x5.jpg'), '4x5'); assert.equal(fileLabel('my hook_9x16.mp4'), 'my hook');
});
test('sales channel: every answer from Shopify', async () => {
  assert.deepEqual(productOf('https://a.com/collections/x/products/tool?variant=1'), { host: 'a.com', handle: 'tool' }); assert.equal(productOf('https://a.com/pages/x'), null);
  const env = (o) => (k) => ({ SHOPIFY_STORE: 'https://s.myshopify.com/', SHOPIFY_CLIENT_ID: 'i', SHOPIFY_CLIENT_SECRET: 's', ...o })[k] || '', ask = (body, o = {}, status = 200) => onChannel({ host: 'www.shop.com', handle: 'tool' }, env(o), async (u) => (/access_token/.test(u) ? new Response('{"access_token":"t","expires_in":600}') : new Response(JSON.stringify(body), { status })));
  const data = (titles, host = 'shop.com', p = true) => ({ data: { shop: { myshopifyDomain: 's.myshopify.com', primaryDomain: { host } }, productByIdentifier: p ? { handle: 'tool', resourcePublicationsV2: { nodes: titles.map(([t, isPublished]) => ({ isPublished, publication: { catalog: { title: t } } })) } } : null } });
  const FB = 'Channel Catalog 1 for Facebook & Instagram'; assert.equal(await ask(data([['Channel Catalog 2 for Online Store', true], [FB, true]])), 'on'); assert.equal(await ask(data([[FB, false]])), 'off'); assert.equal(await ask(data([])), 'off'); assert.equal(await ask(data([[FB, true]], 'other.com')), 'other'); assert.equal(await ask(data([], 'shop.com', false)), 'gone');
  assert.equal(await ask({ errors: [{ extensions: { code: 'ACCESS_DENIED' } }] }), 'noscope'); assert.equal(await ask({}, {}, 401), 'badkeys'); assert.equal(await ask({}, {}, 500), 'failed'); assert.equal(await ask({}, { SHOPIFY_CLIENT_SECRET: '' }), 'nokeys'); assert.equal(await ask({}, { SHOPIFY_STORE: 'shop.com' }), 'badkeys');
});
