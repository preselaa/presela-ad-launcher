// The checks before a launch. Plain functions. The engine gathers the facts, this file judges them.
// level: stop = red, the launch is refused. warn = yellow. ok = green.
import { cleanOff, labels, tallSpec } from './placements.js';
import { CHANNEL } from './shop.js';
export const LIMITS = { image: { types: ['image/jpeg', 'image/png'], bytes: 20 * 1024 * 1024, side: 500 }, video: { types: ['video/mp4', 'video/quicktime'], bytes: 50 * 1024 * 1024, min: 1, max: 14400 } };
export const pricesIn = (t) => [...String(t || '').matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?!\d)/g)].map((m) => ({ text: m[0].replace(/\s/g, ''), value: Number(m[1].replace(/,/g, '') + (m[2] || '')), whole: !m[2] }));
/** $9 counts as $9.95. $9.50 does not. */
export const priceMatches = (p, allowed) => allowed.some((a) => Math.abs(a - p.value) < 0.005 || (p.whole && Math.floor(a) === p.value));
const SPY = /adverthunt|foreplay|ad_?spy|bigspy|minea|pipiads|snaptik|ssstik|savefrom|ad[-_ ]?library/i;
const allText = (ad) => [...ad.copy.primaries, ...ad.copy.headlines, ...ad.copy.descriptions];
const list = (n, max = 6) => (n.length > max ? `ads ${n.slice(0, max).join(', ')} and ${n.length - max} more` : `ad${n.length > 1 ? 's' : ''} ${n.join(', ')}`);
const SAMPLE = /^https?:\/\/(www\.)?example\.(com|org|net)(\/|$)/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** facts: { ads, files, setup, settings, stores: {link: {ok, why, prices, in_stock, shop, channel}}, usedFiles:Set, usedCopy:Set, budget, left_today, connected } */
export function runChecks({ ads, files, setup, settings: s, stores, products = [], usedFiles = new Set(), usedCopy = new Set(), left_today = Infinity, connected = true, target, unlocked = true }) {
  const out = [], add = (id, level, title, text, rows) => out.push({ id, level, title, text, rows: rows || [] });
  const group = (id, title, good, test, level = 'stop') => { const bad = new Map(); ads.forEach((a, i) => { for (const why of [].concat(test(a, i) || [])) bad.set(why, [...(bad.get(why) || []), i + 1]); }); if (!bad.size) return add(id, 'ok', title, good); for (const [why, n] of bad) add(id, level, title, `${why} (${list([...new Set(n)])})`, [...new Set(n)]); };
  if (!ads.length) { add('count', 'stop', 'Ads in this batch', 'Add at least one image or video.'); return out; }
  add('count', ads.length > 100 ? 'stop' : 'ok', 'Ads in this batch', ads.length > 100 ? 'The most in one launch is 100.' : `${ads.length} ${ads.length === 1 ? 'ad' : 'ads'}, all made as paused.`);
  if (!connected) add('connect', 'stop', 'Facebook connection', 'Facebook is not connected yet. Finish Settings first, or stay in practice mode.');
  const need = [['ad_account_id', 'ad account'], ['page_id', 'Page'], ['pixel_id', 'pixel']].filter(([k]) => !s[k]).map(([, n]) => n);
  if (need.length) add('ids', 'stop', 'Account details', `Settings is missing the ${need.join(', ')}.`);
  if (target !== 'new_campaign') add('existing', unlocked ? 'warn' : 'stop', 'Existing campaign', unlocked ? 'New ads can disturb a campaign that is already running. The new ones are still made as paused.' : 'Existing campaigns are locked. Unlock them in Settings first.');
  if (s.mode === 'live' && !s.first_live_done && ads.length > 1) add('first', 'stop', 'First real launch', 'Your very first real launch must be 1 ad, so you can check it in Ads Manager. Remove the others, or stay in practice mode.');

  const place = target === 'existing_adset' ? `The ad set “${setup.adset_name}” you already have, in the campaign “${setup.campaign_name}”` : target === 'new_adset' ? `A new ad set “${setup.adset_name}”, in the campaign “${setup.campaign_name}” you already have` : `A new campaign “${setup.campaign_name}” with a new ad set “${setup.adset_name}”`;
  if (setup.campaign_name && (target === 'new_campaign' || unlocked)) add('where', 'ok', 'Where they go', `${place}${s.ad_account_name ? `, in ${s.ad_account_name}` : ''}.`);
  if (target !== 'existing_adset' && (setup.bad_countries?.length || (setup.countries && !setup.countries.length))) add('country', 'stop', 'Countries', setup.bad_countries?.length ? `“${setup.bad_countries.join('”, “')}” is not a country this app knows. Use names or two letters, like US, CA.` : 'Type at least one country.');

  group('words', 'Text on every ad', 'Every ad has primary text and a headline.', (a) => [!a.copy.primaries.length && 'No primary text', !a.copy.headlines.length && 'No headline', !a.name.trim() && 'No name', a.copy.primaries.some((t) => t.length > 1024) && 'A primary text is over 1,024 letters', [...a.copy.headlines, ...a.copy.descriptions].some((t) => t.length > 255) && 'A headline or description is over 255 letters'].filter(Boolean));
  group('link', 'Product link opens and is in stock', 'Every link opens, and the product is in stock.', (a) => { const x = stores[a.link]; return !a.link ? 'No link. Every ad needs one' : SAMPLE.test(a.link) ? 'This is a sample link, not your product' : !x ? 'The link was not checked' : !x.ok ? x.why : x.in_stock === false ? 'The product is sold out' : null; });
  group('price', 'Prices match the store', 'Every price in the copy matches.', (a) => {
    const x = stores[a.link], extra = pricesIn((products.find((p) => p.id === a.product_id)?.other_prices || '').replace(/(^|[\s,])(?=\d)/g, '$1$')).map((p) => p.value), found = allText(a).flatMap(pricesIn); if (!found.length || (x && !x.ok)) return null;
    const allowed = [...(x?.prices || []), ...extra]; if (!allowed.length) return 'The copy has a price, but the store’s price could not be read';
    const bad = [...new Set(found.filter((p) => !priceMatches(p, allowed)).map((p) => p.text))]; return bad.length ? `${bad.join(', ')} is not a price on the product page` : null;
  });
  // Shopify is asked directly. "off" stops the launch. When it can't be asked, that is a warning, because the ads are paused anyway.
  const chan = (a) => { const x = stores[a.link]; return !x?.ok ? null : x.shop === 'shopify' ? x.channel || 'user' : 'notshop'; }, C = 'On the Facebook & Instagram sales channel';
  if (ads.some((a) => chan(a) === 'off')) group('channel', C, '', (a) => chan(a) === 'off' && CHANNEL.off);
  const vague = (a) => chan(a) && !['on', 'off'].includes(chan(a)); if (ads.some(vague)) group('channel', C, '', (a) => vague(a) && CHANNEL[chan(a)], 'warn');
  if (ads.every((a) => chan(a) === 'on')) add('channel', 'ok', C, 'Every product is on the channel.');
  group('files', 'Files Meta accepts', 'Every image and video is the right type and size.', (a) => {
    const f = files[a.feed_file], t = files[a.story_file]; if ((a.feed_file && !f) || (a.story_file && !t)) return 'A file did not finish uploading. Remove it and add it again'; if (!f && !t) return 'No image or video'; const why = [];
    for (const x of [f, t].filter(Boolean)) { const l = LIMITS[x.kind]; if (x.cleared_at) why.push('The file was cleared to save space. Add it again'); if (!l || !l.types.includes(x.mime)) why.push(`${x.name}: use JPG, PNG, MP4 or MOV`); else if (x.size > l.bytes) why.push(`${x.name}: over ${l.bytes / 1048576} MB`); if (x.kind === 'image' && x.width && Math.min(x.width, x.height) < l.side) why.push(`${x.name}: too small, at least 500 pixels each way`); if (x.kind === 'video' && x.seconds && (x.seconds < l.min || x.seconds > l.max)) why.push(`${x.name}: wrong length`); }
    if (f && t && f.kind !== t.kind) why.push('The feed and story files must both be images or both be videos'); return why;
  });
  const off = cleanOff(s.placements_off);
  if (target === 'existing_adset') add('places', 'ok', 'Placements', 'The ad set you picked keeps its own placements.');
  else {
    add('places', 'ok', 'Placements', off.length ? `Off: ${labels(off).join(', ')}.` : 'Every placement is on.');
    if (!tallSpec(off) && ads.some((a) => a.feed_file && a.story_file)) group('tall', 'Story files', '', (a) => a.feed_file && a.story_file && 'Stories and Reels are all off, so the story file would never show. Turn one on in Settings, Placements, or remove the story file');
  }
  const same = new Map(); for (const a of ads) same.set(a.name.trim().toLowerCase(), (same.get(a.name.trim().toLowerCase()) || 0) + 1);
  if (ads.some((a) => a.name.trim() && same.get(a.name.trim().toLowerCase()) > 1)) group('twins', 'Names', '', (a) => a.name.trim() && same.get(a.name.trim().toLowerCase()) > 1 && `More than one ad is called “${a.name.trim()}”, so you can’t tell them apart in Ads Manager`, 'warn');
  // Meta takes only one description when an ad has a feed file and a story file.
  if (ads.some((a) => a.feed_file && a.story_file && a.copy.descriptions.length > 1)) group('onedesc', 'One description on paired ads', '', (a) => a.feed_file && a.story_file && a.copy.descriptions.length > 1 && 'Meta allows one description when an ad has a feed file and a story file. Only the first one is used', 'warn');
  if (ads.some((a) => [a.feed_file, a.story_file].some((i) => SPY.test(files[i]?.name || '')))) group('spy', 'Files from other brands', '', (a) => [a.feed_file, a.story_file].some((i) => SPY.test(files[i]?.name || '')) && 'The file name looks like an ad saved from another brand. Using it without their OK can get ads taken down and accounts restricted', 'warn');
  const b = Number(setup.budget), cur = s.currency === 'USD' || !s.currency ? '$' : `${s.currency} `;
  if (target === 'existing_adset') add('budget', 'ok', 'Daily budget', 'No new budget. The ads share what the ad set already has.');
  else if (setup.uses_campaign_budget) add('budget', 'ok', 'Daily budget', 'No new budget. The ad set shares the campaign’s budget.');
  else if (!(b >= 1)) add('budget', 'stop', 'Daily budget', 'Type a daily budget.');
  else add('budget', b > Number(s.daily_budget_limit) ? 'stop' : 'ok', 'Daily budget', b > Number(s.daily_budget_limit) ? `${cur}${b} a day is over your limit of ${cur}${Number(s.daily_budget_limit)}.` : `${cur}${b} a day in total. Your limit is ${cur}${Number(s.daily_budget_limit)}.`);
  if (setup.start_time && Date.parse(setup.start_time) < Date.now()) add('start', 'stop', 'Start time', 'The start time is in the past.');
  if (s.mode === 'live' && Number.isFinite(left_today) && ads.length > left_today) add('daily', 'warn', 'Daily ad limit', left_today > 0 ? `${left_today} can be made today. The other ${ads.length - left_today} wait and carry on by themselves.` : `Today’s limit of ${s.daily_ad_limit} is used up. These wait and carry on by themselves.`);

  group('again', 'Not used before', 'No image or copy was used before.', (a) => [[a.feed_file, a.story_file].some((id) => id && usedFiles.has(files[id]?.sha256)) && 'This image or video was launched before', usedCopy.has(a.copy_hash) && 'This copy was launched before'].filter(Boolean), 'warn');
  // The copy rules below are each user's own settings. New accounts start with none.
  const r = s.copy_rules || {}, openers = r.no_open_with || [], banned = r.never_say || [];
  if (r.no_price_first || openers.length) group('open', 'How the primary text opens', 'No text opens with the price or a banned opener.', (a) => a.copy.primaries.flatMap((t) => { const first = t.trim().replace(/^[^\p{L}\p{N}$]+/u, ''); return [r.no_price_first && /^(only |just |now )?\$\s?\d/i.test(first) && 'Opens with the price', ...openers.map((o) => o && new RegExp(`^${esc(o)}`, 'i').test(first) && `Opens with “${o}”`)].filter(Boolean); }), 'warn');
  if (banned.length) group('banned', 'Words you never use', 'None of your banned words are in the copy.', (a) => banned.filter((w) => w && allText(a).some((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}(?=[^\\p{L}\\p{N}]|$)`, 'iu').test(t))).map((w) => `Says “${w}”`), 'warn');
  if (r.no_price_in_description) group('desc', 'Descriptions', 'No description mentions a price.', (a) => a.copy.descriptions.some((t) => pricesIn(t).length) && 'The description mentions a price', 'warn');
  return out;
}
export const canLaunch = (checks) => checks.length > 0 && checks.every((c) => c.level !== 'stop');
