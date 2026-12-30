// Builds exactly what is sent to Meta. Plain functions, no network. Everything that can run is PAUSED.
import { allOff } from './enhancements.js';
import { placementSpec, tallSpec } from './placements.js';
const ZERO_DECIMAL = ['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'];
export const minor = (amount, currency = 'USD') => Math.round(Number(amount) * (ZERO_DECIMAL.includes(currency) ? 1 : 100));
export const major = (amount, currency = 'USD') => Number(amount || 0) / (ZERO_DECIMAL.includes(currency) ? 1 : 100);

export function campaign(setup, currency) {
  const p = { name: setup.campaign_name, objective: 'OUTCOME_SALES', status: 'PAUSED', special_ad_categories: [], buying_type: 'AUCTION' };
  if (setup.budget_on === 'adset') p.is_adset_budget_sharing_enabled = false;
  else { p.daily_budget = minor(setup.budget, currency); p.bid_strategy = 'LOWEST_COST_WITHOUT_CAP'; }
  return p;
}
export function adset(setup, s, campaignId, needsBudget) {
  const p = {
    name: setup.adset_name, campaign_id: String(campaignId), status: 'PAUSED', billing_event: 'IMPRESSIONS', optimization_goal: 'OFFSITE_CONVERSIONS',
    promoted_object: { pixel_id: String(s.pixel_id), custom_event_type: 'PURCHASE' }, is_dynamic_creative: false,
    // advantage_audience 0 keeps the exact ages and countries. placementSpec sends the placements that are on. With nothing off it sends no list, and Meta uses all of them.
    targeting: { geo_locations: { countries: setup.countries }, age_min: setup.age_min, age_max: setup.age_max, targeting_automation: { advantage_audience: 0 }, ...placementSpec(s.placements_off) },
  };
  if (needsBudget) { p.daily_budget = minor(setup.budget, s.currency); p.bid_strategy = 'LOWEST_COST_WITHOUT_CAP'; }
  if (setup.start_time) p.start_time = setup.start_time;
  return p;
}

const texts = (list, max) => [...new Set((list || []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, max);
/**
 * media: { kind: 'image'|'video', feed: { hash } or { video_id, thumb }, story: same or null }
 * One file and one of each text = a plain ad. More texts = text options. Feed and story files = placement rules.
 */
export function creative(ad, media, s, tag) {
  const bodies = texts(ad.copy.primaries, 5), titles = texts(ad.copy.headlines, 5), descriptions = texts(ad.copy.descriptions, 5), cta = ad.copy.cta || 'SHOP_NOW', video = media.kind === 'video';
  const p = { name: `${ad.name} [${tag}]`, degrees_of_freedom_spec: allOff(), contextual_multi_ads: { enroll_status: 'OPT_OUT' } };
  if (s.link_tags) p.url_tags = s.link_tags;
  const who = { page_id: String(s.page_id) }; if (s.instagram_id) who.instagram_user_id = String(s.instagram_id);

  if (media.story) {
    // Rule 1 sends the tall file to stories and reels, but only the ones that are on. Rule 2 has no limits, so the feed file goes everywhere else.
    const both = [{ name: 'feed' }, { name: 'story' }], key = video ? 'video_label' : 'image_label';
    const asset = (m, name) => (video ? { video_id: m.video_id, thumbnail_url: m.thumb, adlabels: [{ name }] } : { hash: m.hash, adlabels: [{ name }] });
    const rule = (name, spec, priority) => ({ customization_spec: spec, [key]: { name: `${name}_media` }, body_label: { name }, title_label: { name }, priority });
    p.object_story_spec = who;
    p.asset_feed_spec = {
      optimization_type: 'PLACEMENT', ad_formats: [video ? 'SINGLE_VIDEO' : 'SINGLE_IMAGE'], call_to_action_types: [cta], link_urls: [{ website_url: ad.link }],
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
  const button = { type: cta, value: { link: ad.link } };
  p.object_story_spec = video
    ? { ...who, video_data: { video_id: media.feed.video_id, image_url: media.feed.thumb, message: bodies[0], title: titles[0], ...(descriptions[0] ? { link_description: descriptions[0] } : {}), call_to_action: button } }
    : { ...who, link_data: { link: ad.link, image_hash: media.feed.hash, message: bodies[0], name: titles[0], ...(descriptions[0] ? { description: descriptions[0] } : {}), call_to_action: button } };
  if (bodies.length > 1 || titles.length > 1 || descriptions.length > 1) {
    p.asset_feed_spec = { optimization_type: 'DEGREES_OF_FREEDOM', bodies: bodies.map((text) => ({ text })), titles: titles.map((text) => ({ text })), ...(descriptions.length ? { descriptions: descriptions.map((text) => ({ text })) } : {}) };
  }
  if (!video) p.asset_feed_spec = { ...p.asset_feed_spec, audios: [] };
  return p;
}
export const ad = (name, adsetId, creativeId) => ({ name, adset_id: String(adsetId), creative: { creative_id: String(creativeId) }, status: 'PAUSED' });
