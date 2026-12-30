// The checks before a launch. Plain functions. The engine gathers the facts, this file judges them.
// level: stop = red, the launch is refused. warn = yellow. ok = green.
import { cleanOn, enhLabels } from './enhancements.js';
import { BIDS, EU, VERIFIED, countriesOf, daysOf, labelOf, planSets } from './options.js';
import { cleanOff, labels, tallSpec } from './placements.js';
import { CHANNEL } from './shop.js';
export const LIMITS = { image: { types: ['image/jpeg', 'image/png'], bytes: 20 * 1024 * 1024, side: 500 }, video: { types: ['video/mp4', 'video/quicktime'], bytes: 50 * 1024 * 1024, min: 1, max: 14400 } };
export const pricesIn = (t) => [...String(t || '').matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?!\d)/g)].map((m) => ({ text: m[0].replace(/\s/g, ''), value: Number(m[1].replace(/,/g, '') + (m[2] || '')), whole: !m[2] }));
/** $9 counts as $9.95. $9.50 does not. */
export const priceMatches = (p, allowed) => allowed.some((a) => Math.abs(a - p.value) < 0.005 || (p.whole && Math.floor(a) === p.value));
const SPY = /adverthunt|foreplay|ad_?spy|bigspy|minea|pipiads|snaptik|ssstik|savefrom|ad[-_ ]?library/i;
const allText = (ad) => [...ad.copy.primaries, ...ad.copy.headlines, ...ad.copy.descriptions, ...(ad.cards || []).flatMap((c) => [c.headline, c.description])].filter(Boolean);
/** Every link and every file of one ad, cards included. */
export const linksOf = (a) => [...new Set([a.link, ...(a.cards || []).map((c) => c.link)].filter(Boolean))];
export const filesOf = (a) => [a.feed_file, a.story_file, ...(a.cards || []).map((c) => c.file)].filter(Boolean);
const host = (u) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').split('.').slice(-2).join('.').toLowerCase(); } catch { return ''; } };
const list = (n, max = 6) => (n.length > max ? `ads ${n.slice(0, max).join(', ')} and ${n.length - max} more` : `ad${n.length > 1 ? 's' : ''} ${n.join(', ')}`);
const SAMPLE = /^https?:\/\/(www\.)?example\.(com|org|net)(\/|$)/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** facts: { ads, files, setup, settings, stores: {link: {ok, why, prices, in_stock, shop, channel}}, usedFiles:Set, usedCopy:Set, budget, left_today, connected } */
export function runChecks({ ads, files, setup, settings: s, stores, products = [], usedFiles = new Set(), usedCopy = new Set(), left_today = Infinity, connected = true, target, unlocked = true, pretend = false }) {
  const out = [], add = (id, level, title, text, rows) => out.push({ id, level, title, text, rows: rows || [] });
  const group = (id, title, good, test, level = 'stop') => { const bad = new Map(); ads.forEach((a, i) => { for (const why of [].concat(test(a, i) || [])) bad.set(why, [...(bad.get(why) || []), i + 1]); }); if (!bad.size) return add(id, 'ok', title, good); for (const [why, n] of bad) add(id, level, title, `${why} (${list([...new Set(n)])})`, [...new Set(n)]); };
  if (!ads.length) { add('count', 'stop', 'Ads in this batch', 'Add at least one image or video.'); return out; }
  add('count', ads.length > 100 ? 'stop' : 'ok', 'Ads in this batch', ads.length > 100 ? 'The most in one launch is 100.' : `${ads.length} ${ads.length === 1 ? 'ad' : 'ads'}, all made as paused.`);
  if (!connected) add('connect', 'stop', 'Facebook connection', 'Facebook is not connected yet. Finish Settings first, or stay in practice mode.');
  if (pretend) add('pretend', 'ok', 'Account details', 'Practice mode is using a pretend ad account, because you have not added yours yet.');
  const need = [['ad_account_id', 'ad account'], ['page_id', 'Page'], ['pixel_id', 'pixel']].filter(([k]) => !s[k]).map(([, n]) => n);
  if (need.length) add('ids', 'stop', 'Account details', `Settings is missing the ${need.join(', ')}.`);
  if (target !== 'new_campaign') add('existing', unlocked ? 'warn' : 'stop', 'Existing campaign', unlocked ? 'New ads can disturb a campaign that is already running. The new ones are still made as paused.' : 'Existing campaigns are locked. Unlock them in Settings first.');
  if (s.mode === 'live' && !s.first_live_done && ads.length > 1) add('first', 'stop', 'First real launch', 'Your very first real launch must be 1 ad, so you can check it in Ads Manager. Remove the others, or stay in practice mode.');

  const joins = target === 'existing_adset', sets = joins ? 1 : planSets(setup, ads.map((a) => a.name)).sets.length, fresh = sets > 1 ? `${sets} new ad sets` : `a new ad set “${setup.adset_name}”`;
  const place = joins ? `The ad set “${setup.adset_name}” you already have, in the campaign “${setup.campaign_name}”` : target === 'new_adset' ? `${fresh[0].toUpperCase()}${fresh.slice(1)}, in the campaign “${setup.campaign_name}” you already have` : `A new campaign “${setup.campaign_name}” with ${fresh}`;
  if (setup.campaign_name && (target === 'new_campaign' || unlocked)) add('where', 'ok', 'Where they go', `${place}${s.ad_account_name ? `, in ${s.ad_account_name}` : ''}.`);
  if (target !== 'existing_adset' && (setup.bad_countries?.length || (setup.countries && !setup.countries.length && !setup.places_in?.length))) add('country', 'stop', 'Countries', setup.bad_countries?.length ? `“${setup.bad_countries.join('”, “')}” is not a country this app knows. Use names or two letters, like US, CA.` : 'Type at least one country.');

  if (!joins) audienceChecks({ add, setup, s });

  group('words', 'Text on every ad', 'Every ad has primary text and a headline.', (a) => (a.post_id ? [!a.name.trim() && 'No name'] : [!a.copy.primaries.length && 'No primary text', !a.copy.headlines.length && !(a.cards?.length && a.cards.every((c) => c.headline)) && 'No headline', !a.name.trim() && 'No name', a.copy.primaries.some((t) => t.length > 1024) && 'A primary text is over 1,024 letters', [...a.copy.headlines, ...a.copy.descriptions].some((t) => t.length > 255) && 'A headline or description is over 255 letters', a.cards?.some((c) => c.headline.length > 255 || c.description.length > 255) && 'A card’s text is over 255 letters']).filter(Boolean));
  group('link', 'Product link opens and is in stock', 'Every link opens, and the product is in stock.', (a) => (!a.link && !a.post_id ? 'No link. Every ad needs one' : linksOf(a).map((l) => { const x = stores[l]; return SAMPLE.test(l) ? 'This is a sample link, not your product' : !x ? 'The link was not checked' : !x.ok ? x.why : x.in_stock === false ? 'The product is sold out' : null; }).filter(Boolean)));
  if (ads.some((a) => a.copy.shown)) group('shown', 'Shown link', 'The shown link is on the same website as the real one.', (a) => a.copy.shown && host(a.copy.shown) !== host(a.link) && `The shown link “${a.copy.shown}” is a different website. Meta refuses that`);
  group('price', 'Prices match the store', 'Every price in the copy matches.', (a) => {
    const all = linksOf(a).map((l) => stores[l]).filter(Boolean), x = all.length ? { ok: all.every((y) => y.ok), prices: all.flatMap((y) => y.prices || []) } : null, extra = pricesIn((products.find((p) => p.id === a.product_id)?.other_prices || '').replace(/(^|[\s,])(?=\d)/g, '$1$')).map((p) => p.value), found = allText(a).flatMap(pricesIn); if (!found.length || (x && !x.ok)) return null;
    const allowed = [...(x?.prices || []), ...extra]; if (!allowed.length) return 'The copy has a price, but the store’s price could not be read';
    const bad = [...new Set(found.filter((p) => !priceMatches(p, allowed)).map((p) => p.text))]; return bad.length ? `${bad.join(', ')} is not a price on the product page` : null;
  });
  // Shopify is asked directly. "off" stops the launch. When it can't be asked, that is a warning, because the ads are paused anyway.
  const chan = (a) => { const x = a.link && stores[a.link]; return !x?.ok ? null : x.shop === 'shopify' ? x.channel || 'user' : 'notshop'; }, C = 'On the Facebook & Instagram sales channel';
  if (ads.some((a) => chan(a) === 'off')) group('channel', C, '', (a) => chan(a) === 'off' && CHANNEL.off);
  const vague = (a) => chan(a) && !['on', 'off'].includes(chan(a)); if (ads.some(vague)) group('channel', C, '', (a) => vague(a) && CHANNEL[chan(a)], 'warn');
  if (ads.every((a) => chan(a) === 'on' || (a.post_id && !a.link))  && ads.some((a) => a.link)) add('channel', 'ok', C, 'Every product is on the channel.');
  group('files', 'Files Meta accepts', 'Every image and video is the right type and size.', (a) => {
    if (a.post_id) return a.post_id.split('_')[0] !== String(s.page_id) ? 'That post is from a different Facebook Page than the one in Settings' : null; const cards = (a.cards || []).map((c) => files[c.file]); if (cards.length) { if (cards.length < 2 || cards.length > 10) return 'A carousel needs 2 to 10 cards'; if (cards.some((c) => !c)) return 'A card has no picture, or it did not finish uploading'; }
    const f = files[a.feed_file], t = files[a.story_file]; if ((a.feed_file && !f) || (a.story_file && !t)) return 'A file did not finish uploading. Remove it and add it again'; if (!f && !t && !cards.length) return 'No image or video'; const why = [];
    for (const x of [f, t, ...cards].filter(Boolean)) { const l = LIMITS[x.kind]; if (x.cleared_at) why.push('The file was cleared to save space. Add it again'); if (!l || !l.types.includes(x.mime)) why.push(`${x.name}: use JPG, PNG, MP4 or MOV`); else if (x.size > l.bytes) why.push(`${x.name}: over ${l.bytes / 1048576} MB`); if (x.kind === 'image' && x.width && Math.min(x.width, x.height) < l.side) why.push(`${x.name}: too small, at least 500 pixels each way`); if (x.kind === 'video' && x.seconds && (x.seconds < l.min || x.seconds > l.max)) why.push(`${x.name}: wrong length`); }
    if (f && t && f.kind !== t.kind) why.push('The feed and story files must both be images or both be videos'); return why;
  });
  const off = cleanOff(s.placements_off);
  if (target === 'existing_adset') add('places', 'ok', 'Placements', 'The ad set you picked keeps its own placements.');
  else {
    add('places', 'ok', 'Placements', off.length ? `Off: ${labels(off).join(', ')}.` : 'Every placement is on.');
    if ((!tallSpec(off) || setup.device === 'desktop') && ads.some((a) => a.feed_file && a.story_file)) group('tall', 'Story files', '', (a) => a.feed_file && a.story_file && (setup.device === 'desktop' ? 'The ads only show on computers, so the story file would never show. Remove it, or show the ads on phones too' : 'Stories and Reels are all off, so the story file would never show. Turn one on in Settings, Placements, or remove the story file'));
  }
  const same = new Map(); for (const a of ads) same.set(a.name.trim().toLowerCase(), (same.get(a.name.trim().toLowerCase()) || 0) + 1);
  if (ads.some((a) => a.name.trim() && same.get(a.name.trim().toLowerCase()) > 1)) group('twins', 'Names', '', (a) => a.name.trim() && same.get(a.name.trim().toLowerCase()) > 1 && `More than one ad is called “${a.name.trim()}”, so you can’t tell them apart in Ads Manager`, 'warn');
  // Meta takes only one description when an ad has a feed file and a story file.
  if (ads.some((a) => a.feed_file && a.story_file && a.copy.descriptions.length > 1)) group('onedesc', 'One description on paired ads', '', (a) => a.feed_file && a.story_file && a.copy.descriptions.length > 1 && 'Meta allows one description when an ad has a feed file and a story file. Only the first one is used', 'warn');
  if (ads.some((a) => a.cards?.length && (a.copy.primaries.length > 1 || a.copy.headlines.length > 1))) group('onecard', 'One text on carousels', '', (a) => a.cards?.length && (a.copy.primaries.length > 1 || a.copy.headlines.length > 1) && 'A carousel shows one primary text and one headline per card. Only the first ones are used', 'warn');
  const on = cleanOn(s.enh_on); add('enh', on.length ? 'warn' : 'ok', 'AI enhancements', on.length ? `You turned these on, so Meta may change how your ads look: ${enhLabels(on).join(', ')}.` : 'All off. Meta shows your ads the way you made them.');
  if (ads.some((a) => filesOf(a).some((i) => SPY.test(files[i]?.name || '')))) group('spy', 'Files from other brands', '', (a) => filesOf(a).some((i) => SPY.test(files[i]?.name || '')) && 'The file name looks like an ad saved from another brand. Using it without their OK can get ads taken down and accounts restricted', 'warn');
  const b = Number(setup.budget), cur = s.currency === 'USD' || !s.currency ? '$' : `${s.currency} `;
  const long = setup.budget_kind === 'lifetime', each = setup.budget_on === 'adset' || target === 'new_adset' ? sets : 1, daily = Math.round((long ? b / daysOf(setup) : b) * each * 100) / 100, limit = Number(s.daily_budget_limit), T = long ? 'Budget' : 'Daily budget', of = each > 1 ? ` for each of ${each} ad sets` : '';
  if (joins) add('budget', 'ok', 'Daily budget', 'No new budget. The ads share what the ad set already has.');
  else if (setup.uses_campaign_budget) add('budget', 'ok', 'Daily budget', `No new budget. The ad set${sets > 1 ? 's share' : ' shares'} the campaign’s budget.`);
  else if (!(b >= 1)) add('budget', 'stop', T, long ? 'Type a budget.' : 'Type a daily budget.');
  else if (!long && each === 1) add('budget', b > limit ? 'stop' : 'ok', T, b > limit ? `${cur}${b} a day is over your limit of ${cur}${limit}.` : `${cur}${b} a day in total. Your limit is ${cur}${limit}.`);
  else add('budget', daily > limit ? 'stop' : 'ok', T, `${cur}${b}${long ? ' in total' : ' a day'}${of} comes to about ${cur}${daily} a day. ${daily > limit ? `That is over your limit of ${cur}${limit} a day` : `Your limit is ${cur}${limit} a day`}.`);
  if (!joins) {
    const end = Date.parse(setup.end_time || ''), from = Math.max(Date.now(), Date.parse(setup.start_time || '') || 0);
    if (end && end <= from) add('end', 'stop', 'End time', end < Date.now() ? 'The end time is in the past.' : 'The end time is before the start time.');
    else if (end && !long && end - from < 864e5) add('end', 'stop', 'End time', 'With a daily budget the ads must run at least 24 hours. Pick a later end.');
    else if (!end && (long || setup.campaign_lifetime)) add('end', 'stop', 'End time', long ? 'Pick an end date. A budget for the whole time needs one.' : 'That campaign has a budget for its whole time, so the new ad set needs an end date.');
    else if (end) add('end', 'ok', 'End time', 'The ads stop by themselves at the end time.');
    if (setup.bid !== 'auto' && setup.bid) add('bid', setup.bid_amount > 0 ? 'ok' : 'stop', 'Bidding', setup.bid_amount > 0 ? `${labelOf(BIDS, setup.bid)}: ${setup.bid === 'roas' ? setup.bid_amount : `${cur}${setup.bid_amount}`}. Your ads may spend slowly or not at all if Meta can’t reach it.` : setup.uses_campaign_budget ? `That campaign uses “${labelOf(BIDS, setup.bid)}”. Type the amount under Bidding.` : `Type the amount for “${labelOf(BIDS, setup.bid)}”.`);
  }
  if (setup.start_time && Date.parse(setup.start_time) < Date.now()) add('start', 'stop', 'Start time', 'The start time is in the past.');
  if (s.mode === 'live' && Number.isFinite(left_today) && ads.length > left_today) add('daily', 'warn', 'Daily ad limit', left_today > 0 ? `${left_today} can be made today. The other ${ads.length - left_today} wait and carry on by themselves.` : `Today’s limit of ${s.daily_ad_limit} is used up. These wait and carry on by themselves.`);

  group('again', 'Not used before', 'No image or copy was used before.', (a) => (a.post_id ? [] : [filesOf(a).some((id) => usedFiles.has(files[id]?.sha256)) && 'This image or video was launched before', usedCopy.has(a.copy_hash) && 'This copy was launched before']).filter(Boolean), 'warn');
  // The copy rules below are each user's own settings. New accounts start with none.
  const r = s.copy_rules || {}, openers = r.no_open_with || [], banned = r.never_say || [];
  if (r.no_price_first || openers.length) group('open', 'How the primary text opens', 'No text opens with the price or a banned opener.', (a) => a.copy.primaries.flatMap((t) => { const first = t.trim().replace(/^[^\p{L}\p{N}$]+/u, ''); return [r.no_price_first && /^(only |just |now )?\$\s?\d/i.test(first) && 'Opens with the price', ...openers.map((o) => o && new RegExp(`^${esc(o)}`, 'i').test(first) && `Opens with “${o}”`)].filter(Boolean); }), 'warn');
  if (banned.length) group('banned', 'Words you never use', 'None of your banned words are in the copy.', (a) => banned.filter((w) => w && allText(a).some((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}(?=[^\\p{L}\\p{N}]|$)`, 'iu').test(t))).map((w) => `Says “${w}”`), 'warn');
  if (r.no_price_in_description) group('desc', 'Descriptions', 'No description mentions a price.', (a) => a.copy.descriptions.some((t) => pricesIn(t).length) && 'The description mentions a price', 'warn');
  return out;
}
/** Who sees the ads: things Meta refuses, said before anything is made. */
function audienceChecks({ add, setup, s }) {
  const all = countriesOf(setup), eu = all.filter((c) => EU.includes(c)), hard = all.filter((c) => VERIFIED.includes(c)), picked = [...(setup.interests || []), ...(setup.aud_in || []), ...(setup.aud_out || []), ...(setup.places_in || []), ...(setup.places_out || []), ...(setup.languages || [])];
  if (eu.length) add('eu', s.dsa_beneficiary ? 'ok' : 'stop', 'Ads in the EU', s.dsa_beneficiary ? `The EU makes every ad say who it is for. Yours says ${s.dsa_beneficiary}.` : 'The EU makes every ad say who it is for and who pays. Type that name in Settings, Ad accounts, under “Ads in the EU”.');
  if (hard.length) add('verified', 'warn', 'Countries with extra rules', `For some ads in ${hard.join(', ')}, Meta wants an advertiser it has verified. This app can’t send that. If Meta refuses the ad set, make that one in Ads Manager.`);
  if (s.mode === 'live' && picked.some((x) => /\(practice\)$/.test(x.name))) add('picked', 'stop', 'Audience', 'Some of your picks came from practice mode, so they are not real. Take them out and pick them again.');
  const other = [...(setup.aud_in || []), ...(setup.aud_out || [])].filter((a) => a.acct && a.acct !== s.ad_account_id); if (other.length) add('audiences', 'stop', 'Your audiences', `“${other[0].name}” is from a different ad account. Take it out, or switch back to that account.`);
  const out = new Set((setup.aud_out || []).map((a) => a.id)); if ((setup.aud_in || []).some((a) => out.has(a.id))) add('both', 'stop', 'Your audiences', 'The same audience is picked to show the ads to and to leave out.');
}
export const canLaunch = (checks) => checks.length > 0 && checks.every((c) => c.level !== 'stop');
