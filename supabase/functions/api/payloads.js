// Builds exactly what is sent to Meta. Plain functions, no network. Everything that can run is PAUSED.
import { allOff } from './enhancements.js';
import { EU, STRATEGY, WINDOWS, countriesOf } from './options.js';
import { placementSpec, tallSpec } from './placements.js';
const ZERO_DECIMAL = ['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'];
export const minor = (amount, currency = 'USD') => Math.round(Number(amount) * (ZERO_DECIMAL.includes(currency) ? 1 : 100));
export const major = (amount, currency = 'USD') => Number(amount || 0) / (ZERO_DECIMAL.includes(currency) ? 1 : 100);
const budget = (setup, currency) => ({ [setup.budget_kind === 'lifetime' ? 'lifetime_budget' : 'daily_budget']: minor(setup.budget, currency), bid_strategy: STRATEGY[setup.bid] || STRATEGY.auto });

export function campaign(setup, currency) {
  const p = { name: setup.campaign_name, objective: 'OUTCOME_SALES', status: 'PAUSED', special_ad_categories: [], buying_type: 'AUCTION' };
  return setup.budget_on === 'adset' ? { ...p, is_adset_budget_sharing_enabled: false } : { ...p, ...budget(setup, currency) };
}

/** Who sees the ads. A picked state, city or zip replaces its whole country, because Meta refuses both together. */
export function targeting(setup, s) {
  const inside = setup.places_in || [], own = new Set(inside.map((p) => p.country)), whole = (setup.countries || []).filter((c) => !own.has(c)), group = (l) => { const g = {}; for (const p of l) (g[{ region: 'regions', city: 'cities', zip: 'zips' }[p.type]] ??= []).push({ key: p.key }); return g; };
  const t = { geo_locations: { ...(whole.length ? { countries: whole } : {}), ...group(inside) } }, min = setup.age_min ?? 18, max = setup.age_max ?? 65, people = setup.interests || [], ids = (l) => l.map((a) => ({ id: a.id }));
  if (setup.places_out?.length) t.excluded_geo_locations = group(setup.places_out);
  // Exact: Meta keeps to these ages. Wider: Meta only takes 18 to 25 as the lowest age, and the rest becomes a hint.
  if (setup.wide) { t.age_min = Math.min(25, min); t.age_max = 65; if (min > 25 || max < 65) t.age_range = [min, max]; } else { t.age_min = min; t.age_max = max; }
  t.targeting_automation = { advantage_audience: setup.wide ? 1 : 0 };
  if (setup.gender === 'men' || setup.gender === 'women') t.genders = [setup.gender === 'men' ? 1 : 2];
  if (setup.languages?.length) t.locales = setup.languages.map((l) => l.key);
  if (people.length) { const g = {}; for (const i of people) (g[i.type] ??= []).push({ id: i.id, name: i.name }); t.flexible_spec = [g]; }
  if (setup.aud_in?.length) t.custom_audiences = ids(setup.aud_in); if (setup.aud_out?.length) t.excluded_custom_audiences = ids(setup.aud_out);
  if (setup.device === 'mobile' || setup.device === 'desktop') t.device_platforms = [setup.device];
  return { ...t, ...placementSpec(s.placements_off, setup.device) };
}
export function adset(setup, s, campaignId, needsBudget, name = setup.adset_name) {
  const bid = setup.bid || 'auto', p = {
    name, campaign_id: String(campaignId), status: 'PAUSED', billing_event: 'IMPRESSIONS', optimization_goal: setup.goal === 'value' ? 'VALUE' : 'OFFSITE_CONVERSIONS',
    promoted_object: { pixel_id: String(s.pixel_id), custom_event_type: setup.event || 'PURCHASE' }, is_dynamic_creative: false, targeting: targeting(setup, s),
  };
  if (needsBudget) Object.assign(p, budget(setup, s.currency));
  if (bid === 'cost' || bid === 'bid') p.bid_amount = minor(setup.bid_amount, s.currency);
  if (bid === 'roas') p.bid_constraints = { roas_average_floor: Math.round(Number(setup.bid_amount) * 10000) }; // 10000 is a ROAS of 1.0
  const w = WINDOWS.find((x) => x[0] === setup.window)?.[2]; if (w) p.attribution_spec = w;
  if (setup.start_time) p.start_time = setup.start_time;
  if (setup.end_time) p.end_time = setup.end_time;
  if (countriesOf(setup).some((c) => EU.includes(c)) && s.dsa_beneficiary) { p.dsa_beneficiary = s.dsa_beneficiary; p.dsa_payor = s.dsa_payor || s.dsa_beneficiary; }
  return p;
}

const texts = (list, max) => [...new Set((list || []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, max);
/**
 * media: { kind: 'image'|'video', feed: { hash } or { video_id, thumb, cover_hash }, story: same or null, cards: [same] }
 * A post that is already up = only its number. Cards = a carousel. One file and one of each text = a plain ad. More texts = text options. Feed and story files = placement rules.
 */
export function creative(ad, media, s, tag) {
  const bodies = texts(ad.copy.primaries, 5), titles = texts(ad.copy.headlines, 5), descriptions = texts(ad.copy.descriptions, 5), cta = ad.copy.cta || 'SHOP_NOW', shown = ad.copy.shown || '', video = media.kind === 'video';
  const p = { name: `${ad.name} [${tag}]`, degrees_of_freedom_spec: allOff(s.enh_on), contextual_multi_ads: { enroll_status: (s.enh_on || []).includes('contextual_multi_ads') ? 'OPT_IN' : 'OPT_OUT' } };
  if (s.link_tags) p.url_tags = s.link_tags;
  if (ad.post_id) return { ...p, object_story_id: ad.post_id, ...(s.instagram_id ? { instagram_user_id: String(s.instagram_id) } : {}) };
  const who = { page_id: String(s.page_id) }; if (s.instagram_id) who.instagram_user_id = String(s.instagram_id);
  const cover = (m, hash, url) => (m.cover_hash ? { [hash]: m.cover_hash } : { [url]: m.thumb }), button = (link) => ({ type: cta, value: { link, ...(shown && video ? { link_caption: shown } : {}) } });

  if (media.cards?.length) {
    // Meta must keep the order of the cards and not add one of its own.
    p.object_story_spec = { ...who, link_data: {
      link: ad.link, message: bodies[0], ...(shown ? { caption: shown } : {}), multi_share_optimized: false, multi_share_end_card: false, call_to_action: { type: cta, value: { link: ad.link } },
      child_attachments: ad.cards.map((c, i) => { const m = media.cards[i], link = c.link || ad.link; return { link, name: c.headline || titles[0], ...(c.description || descriptions[0] ? { description: c.description || descriptions[0] } : {}), ...(m.video_id ? { video_id: m.video_id, ...cover(m, 'image_hash', 'picture') } : { image_hash: m.hash }), call_to_action: { type: cta, value: { link } } }; }),
    } };
    return p;
  }
  if (media.story) {
    // Rule 1 sends the tall file to stories and reels, but only the ones that are on. Rule 2 has no limits, so the feed file goes everywhere else.
    const both = [{ name: 'feed' }, { name: 'story' }], key = video ? 'video_label' : 'image_label';
    const asset = (m, name) => (video ? { video_id: m.video_id, ...cover(m, 'thumbnail_hash', 'thumbnail_url'), adlabels: [{ name }] } : { hash: m.hash, adlabels: [{ name }] });
    const rule = (name, spec, priority) => ({ customization_spec: spec, [key]: { name: `${name}_media` }, body_label: { name }, title_label: { name }, priority });
    p.object_story_spec = who;
    p.asset_feed_spec = {
      optimization_type: 'PLACEMENT', ad_formats: [video ? 'SINGLE_VIDEO' : 'SINGLE_IMAGE'], call_to_action_types: [cta], link_urls: [{ website_url: ad.link, ...(shown ? { display_url: shown } : {}) }],
      [video ? 'videos' : 'images']: [asset(media.feed, 'feed_media'), asset(media.story, 'story_media')],
      bodies: bodies.map((text) => ({ text, adlabels: both })), titles: titles.map((text) => ({ text, adlabels: both })), descriptions: [{ text: descriptions[0] || ' ' }],
      asset_customization_rules: [
        rule('story', tallSpec(s.placements_off) || tallSpec([]), 1),
        rule('feed', {}, 2),
      ],
    };
    if (!video) p.asset_feed_spec.audios = [];
    return p;
  }
  p.object_story_spec = video
    ? { ...who, video_data: { video_id: media.feed.video_id, ...cover(media.feed, 'image_hash', 'image_url'), message: bodies[0], title: titles[0], ...(descriptions[0] ? { link_description: descriptions[0] } : {}), call_to_action: button(ad.link) } }
    : { ...who, link_data: { link: ad.link, image_hash: media.feed.hash, message: bodies[0], name: titles[0], ...(descriptions[0] ? { description: descriptions[0] } : {}), ...(shown ? { caption: shown } : {}), call_to_action: button(ad.link) } };
  if (bodies.length > 1 || titles.length > 1 || descriptions.length > 1) {
    p.asset_feed_spec = { optimization_type: 'DEGREES_OF_FREEDOM', bodies: bodies.map((text) => ({ text })), titles: titles.map((text) => ({ text })), ...(descriptions.length ? { descriptions: descriptions.map((text) => ({ text })) } : {}) };
  }
  if (!video) p.asset_feed_spec = { ...p.asset_feed_spec, audios: [] };
  return p;
}
export const ad = (name, adsetId, creativeId) => ({ name, adset_id: String(adsetId), creative: { creative_id: String(creativeId) }, status: 'PAUSED' });
