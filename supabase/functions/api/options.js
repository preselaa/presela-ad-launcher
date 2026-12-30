// Every choice for a launch, in one place. The screen shows these lists, and the engine cleans what the screen sends with the same lists. No network.
// Checked on Dec 30, 2026 against Meta's v27.0 pages for ad sets, bidding, Advantage+ audience and the EU ad rules.
export const EVENTS = [['PURCHASE', 'Purchase'], ['INITIATED_CHECKOUT', 'Checkout started'], ['ADD_PAYMENT_INFO', 'Payment details added'], ['ADD_TO_CART', 'Added to cart'], ['CONTENT_VIEW', 'Product page viewed'], ['LEAD', 'Lead'], ['COMPLETE_REGISTRATION', 'Sign-up finished'], ['SUBSCRIBE', 'Subscribed'], ['START_TRIAL', 'Trial started']];
export const BIDS = [['auto', 'Highest volume (normal)'], ['cost', 'Cost per result goal'], ['bid', 'Bid cap'], ['roas', 'ROAS goal']];
export const STRATEGY = { auto: 'LOWEST_COST_WITHOUT_CAP', cost: 'COST_CAP', bid: 'LOWEST_COST_WITH_BID_CAP', roas: 'LOWEST_COST_WITH_MIN_ROAS' };
export const bidOf = (strategy) => Object.keys(STRATEGY).find((k) => STRATEGY[k] === strategy) || 'auto';
// The normal one is not sent, so Meta uses its own default: 7-day click, 1-day engage and 1-day view.
const W = (type, days) => ({ event_type: type, window_days: days });
export const WINDOWS = [['normal', '7-day click, 1-day view (normal)', null], ['7c', '7-day click only', [W('CLICK_THROUGH', 7)]], ['1c1v', '1-day click, 1-day view', [W('CLICK_THROUGH', 1), W('VIEW_THROUGH', 1)]], ['1c', '1-day click only', [W('CLICK_THROUGH', 1)]]];
export const BUTTONS = [['SHOP_NOW', 'Shop now'], ['LEARN_MORE', 'Learn more'], ['ORDER_NOW', 'Order now'], ['BUY_NOW', 'Buy now'], ['GET_OFFER', 'Get offer'], ['SIGN_UP', 'Sign up'], ['SUBSCRIBE', 'Subscribe'], ['GET_QUOTE', 'Get quote'], ['CONTACT_US', 'Contact us'], ['DOWNLOAD', 'Download'], ['BOOK_TRAVEL', 'Book now'], ['APPLY_NOW', 'Apply now']];
export const GENDERS = [['all', 'Everyone'], ['women', 'Women'], ['men', 'Men']], DEVICES = [['all', 'Phones and computers'], ['mobile', 'Only phones and tablets'], ['desktop', 'Only computers']];
export const SPLITS = [['one', 'All ads in one ad set'], ['each', 'Every ad in its own ad set'], ['groups', 'Groups of ads per ad set']];
export const labelOf = (list, id) => list.find((x) => x[0] === id)?.[1] || '';
// EU countries and the places that belong to them. Meta refuses these without the name of who the ad is for and who pays.
export const EU = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE AX GF GP MQ RE YT MF'.split(' ');
// Meta wants a verified advertiser id here. This app can't send one.
export const VERIFIED = 'TW SG TH BR AU MY IN'.split(' ');
/** The kinds of interests Meta takes in one group. */
export const KINDS = ['interests', 'behaviors', 'life_events', 'industries', 'income', 'family_statuses', 'work_positions', 'work_employers', 'education_majors', 'education_schools'];

const one = (list, v, d) => (list.some((x) => x[0] === v) ? v : d), text = (v, n) => String(v ?? '').trim().slice(0, n), rows = (v, max, make) => { const out = [], seen = new Set(); for (const x of Array.isArray(v) ? v : []) { const r = x && typeof x === 'object' ? make(x) : null; if (r && !seen.has(r.key ?? r.id)) { seen.add(r.key ?? r.id); out.push(r); } } return out.slice(0, max); };
const place = (x) => (['region', 'city', 'zip'].includes(x.type) && /^[\w:.\- ]{1,40}$/.test(String(x.key ?? '')) && /^[A-Z]{2}$/.test(x.country) ? { type: x.type, key: String(x.key), name: text(x.name, 120), country: x.country } : null);
const time = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isNaN(t) ? null : new Date(t).toISOString(); }, money = (v) => Math.round((Number(v) || 0) * 100) / 100;
/** The new choices, cleaned. Anything unknown falls back to the normal choice. */
export function cleanSetup(x = {}) {
  const bid = one(BIDS, x.bid, 'auto');
  return {
    budget_kind: x.budget_kind === 'lifetime' ? 'lifetime' : 'daily', end_time: time(x.end_time), bid, bid_amount: bid === 'auto' ? 0 : money(x.bid_amount),
    // Going for the most money only works with purchases, because only they carry an amount.
    event: x.goal === 'value' || bid === 'roas' ? 'PURCHASE' : one(EVENTS, x.event, 'PURCHASE'), goal: x.goal === 'value' || bid === 'roas' ? 'value' : 'number', window: one(WINDOWS, x.window, 'normal'),
    gender: one(GENDERS, x.gender, 'all'), device: one(DEVICES, x.device, 'all'), wide: x.wide === true, split: one(SPLITS, x.split, 'one'), split_size: Math.min(50, Math.max(1, Math.round(Number(x.split_size) || 5))),
    places_in: rows(x.places_in, 200, place), places_out: rows(x.places_out, 200, place),
    languages: rows(x.languages, 30, (l) => (/^\d{1,5}$/.test(String(l.key ?? '')) ? { key: Number(l.key), name: text(l.name, 80) } : null)),
    interests: rows(x.interests, 100, (i) => (/^\d{5,25}$/.test(String(i.id ?? '')) && KINDS.includes(i.type) ? { id: String(i.id), name: text(i.name, 120), type: i.type } : null)),
    aud_in: rows(x.aud_in, 50, aud), aud_out: rows(x.aud_out, 50, aud),
  };
}
const aud = (a) => (/^\d{5,25}$/.test(String(a.id ?? '')) ? { id: String(a.id), name: text(a.name, 120), acct: text(a.acct, 30) } : null);

/** Which ad set each ad goes into. Gives { sets: [{ n, name }], of: [set number for each ad] }. */
export function planSets(setup, names) {
  const n = names.length, base = setup.adset_name || 'Broad', size = setup.split === 'each' ? 1 : setup.split === 'groups' ? setup.split_size : Infinity;
  if (size === Infinity || n <= size) return { sets: [{ n: 1, name: base }], of: names.map(() => 1) };
  const count = Math.ceil(n / size), used = new Map(), make = (i) => { let t = (size === 1 ? `${base} | ${names[i]}` : `${base} ${i + 1}`).slice(0, 190); const k = used.get(t) || 0; used.set(t, k + 1); return k ? `${t} (${k + 1})` : t; };
  return { sets: Array.from({ length: count }, (_, i) => ({ n: i + 1, name: make(i) })), of: names.map((_, i) => Math.floor(i / size) + 1) };
}
/** Days between start and end, at least 1. For comparing a lifetime budget with the daily limit. */
export const daysOf = (setup, now = Date.now()) => { const a = Math.max(now, Date.parse(setup.start_time || '') || 0), b = Date.parse(setup.end_time || ''); return b > a ? Math.max(1, (b - a) / 864e5) : 1; };
/** Everywhere the ads can show: the countries, plus the country of each picked state, city or zip. */
export const countriesOf = (setup) => [...new Set([...(setup.countries || []), ...(setup.places_in || []).map((p) => p.country)])];

/** A post that is already up, from its number or its link. Gives "page_post", or null. pfbid links can't be read by anyone but Facebook. */
export function readPost(t, page) {
  const s = String(t || '').trim(); let m = s.match(/^(\d{5,25})_(\d{5,25})$/); if (m) return `${m[1]}_${m[2]}`; if (/^\d{8,25}$/.test(s) && page) return `${page}_${s}`;
  let u; try { u = new URL(/^https?:/i.test(s) ? s : `https://${s}`); } catch { return null; } if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return null;
  const post = u.searchParams.get('story_fbid') || u.searchParams.get('fbid') || u.searchParams.get('v') || u.pathname.match(/\/(?:posts|videos|reel|photos)\/(?:[^/]+\/)?(\d{8,25})/)?.[1], own = u.searchParams.get('id') || page;
  return /^\d{8,25}$/.test(post || '') && /^\d{5,25}$/.test(own || '') ? `${own}_${post}` : null;
}
