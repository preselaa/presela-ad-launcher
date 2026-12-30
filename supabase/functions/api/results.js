// Turns Meta's results into plain rows. Plain functions, no network. Reading results never changes anything.
export const LEVELS = [['campaign', 'Campaigns'], ['adset', 'Ad sets'], ['ad', 'Ads'], ['placement', 'Where they showed']];
export const SPANS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['last_3d', 'Last 3 days'], ['last_7d', 'Last 7 days'], ['last_14d', 'Last 14 days'], ['last_30d', 'Last 30 days'], ['this_month', 'This month'], ['maximum', 'All time']];
const FIELDS = 'spend,impressions,inline_link_clicks,actions,action_values', NAMES = { campaign: 'campaign_id,campaign_name', adset: 'campaign_name,adset_id,adset_name', ad: 'campaign_name,adset_name,ad_id,ad_name', placement: '' };
/** What to ask Meta. span = one of SPANS, or { since, until } as YYYY-MM-DD. */
export function ask(level, span) {
  const p = { level: level === 'placement' ? 'account' : level, fields: [NAMES[level], FIELDS].filter(Boolean).join(','), limit: 500 }; if (level === 'placement') p.breakdowns = 'publisher_platform,platform_position';
  return typeof span === 'string' ? { ...p, date_preset: span } : { ...p, time_range: { since: span.since, until: span.until } };
}
// Meta names the same sale in several ways. The first one that is there is used, so a sale is never counted twice.
const pick = (list, name) => { for (const k of [`omni_${name}`, name, `offsite_conversion.fb_pixel_${name}`]) { const x = (list || []).find((a) => a.action_type === k); if (x) return Number(x.value) || 0; } return 0; };
const SPOTS = { feed: 'feed', facebook_reels: 'Reels', facebook_reels_overlay: 'ads on Reels', facebook_stories: 'Stories', right_hand_column: 'right column', instream_video: 'in-stream videos', search: 'search results', marketplace: 'Marketplace', instagram_reels: 'Reels', instagram_stories: 'Stories', instagram_explore: 'Explore', instagram_explore_grid_home: 'Explore home', instagram_profile_feed: 'profile feed', facebook_profile_feed: 'profile feed', instagram_search: 'search results', an_classic: 'apps and sites', rewarded_video: 'rewarded videos', threads_feed: 'feed', facebook_notification: 'notifications' };
const WHERE = { facebook: 'Facebook', instagram: 'Instagram', audience_network: 'Audience Network', messenger: 'Messenger', threads: 'Threads', whatsapp: 'WhatsApp' };
const rates = (r) => ({ ...r, roas: r.spend ? r.value / r.spend : null, cpa: r.sales ? r.spend / r.sales : null, ctr: r.views ? (r.clicks / r.views) * 100 : null, cpm: r.views ? (r.spend / r.views) * 1000 : null, cpc: r.clicks ? r.spend / r.clicks : null });
export function readRows(data, level) {
  return (data || []).map((x) => rates({
    id: x[`${level}_id`] || null, name: level === 'placement' ? `${WHERE[x.publisher_platform] || x.publisher_platform} ${SPOTS[x.platform_position] || String(x.platform_position || '').replace(/_/g, ' ')}`.trim() : x[`${level}_name`] || '(no name)', under: level === 'ad' ? `${x.campaign_name} › ${x.adset_name}` : level === 'adset' ? x.campaign_name : '',
    spend: Number(x.spend) || 0, views: Number(x.impressions) || 0, clicks: Number(x.inline_link_clicks) || 0, carts: pick(x.actions, 'add_to_cart'), sales: pick(x.actions, 'purchase'), value: pick(x.action_values, 'purchase'),
  })).sort((a, b) => b.spend - a.spend);
}
export const total = (rows) => rates(rows.reduce((t, r) => { for (const k of ['spend', 'views', 'clicks', 'carts', 'sales', 'value']) t[k] += r[k]; return t; }, { spend: 0, views: 0, clicks: 0, carts: 0, sales: 0, value: 0 }));
