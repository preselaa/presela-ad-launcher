// Where ads may show. Each user picks what is off in Settings > Placements. The list of what is off is sent on every new ad set.
// Meta has no "all except these", so the ones that are on are sent. To add a placement: put it here and run the tests.
// Values checked on Dec 30, 2026. Left out on purpose: Instagram Explore feed (naming it is an error since v26.0), Messenger Stories (gone),
// sponsored messages (can't be mixed with anything) and WhatsApp Status (needs its own setup).
const P = (id, where, label, note = '') => { const [platform, position] = id.split(':'); return { id, platform, position, where, label, note }; };
export const PLACES = [
  { ...P('facebook:feed', 'Facebook', 'Facebook feed', 'Always on. Most of the others need it'), locked: true },
  P('facebook:facebook_reels', 'Facebook', 'Facebook Reels'),
  P('facebook:story', 'Facebook', 'Facebook Stories'),
  P('facebook:right_hand_column', 'Facebook', 'Right column', 'The small ads on a computer'),
  P('facebook:search', 'Facebook', 'Facebook search results'),
  P('facebook:profile_feed', 'Facebook', 'Facebook profile feed'),
  P('facebook:notification', 'Facebook', 'Facebook notifications'),
  P('facebook:marketplace', 'Facebook', 'Facebook Marketplace'),
  P('facebook:instream_video', 'Facebook', 'In-stream videos', 'Ads inside other people’s videos'),
  P('facebook:facebook_reels_overlay', 'Facebook', 'Ads on Facebook Reels', 'A banner on top of someone else’s reel'),
  P('instagram:stream', 'Instagram', 'Instagram feed'),
  P('instagram:reels', 'Instagram', 'Instagram Reels'),
  P('instagram:story', 'Instagram', 'Instagram Stories'),
  P('instagram:explore_home', 'Instagram', 'Instagram Explore home'),
  P('instagram:profile_feed', 'Instagram', 'Instagram profile feed'),
  P('instagram:ig_search', 'Instagram', 'Instagram search results'),
  P('threads:threads_stream', 'Threads, apps and sites', 'Threads', 'Only works when Instagram feed is on'),
  P('audience_network:classic', 'Threads, apps and sites', 'Apps and sites', 'Meta calls this Audience Network'),
  P('audience_network:rewarded_video', 'Threads, apps and sites', 'Rewarded videos in apps', 'People watch it to win something in a game'),
];
export const DEFAULT_OFF = ['facebook:marketplace', 'facebook:instream_video', 'facebook:facebook_reels_overlay', 'threads:threads_stream', 'audience_network:classic', 'audience_network:rewarded_video'];

/** Only real placements that may be off. Threads goes off together with Instagram feed, because Meta refuses it alone. */
export function cleanOff(list) {
  const off = new Set((Array.isArray(list) ? list : []).filter((id) => PLACES.some((p) => p.id === id && !p.locked)));
  if (off.has('instagram:stream')) off.add('threads:threads_stream');
  return PLACES.map((p) => p.id).filter((id) => off.has(id));
}
export const labels = (ids) => PLACES.filter((p) => ids.includes(p.id)).map((p) => p.label);
const group = (on) => { const t = { publisher_platforms: [...new Set(on.map((p) => p.platform))] }; for (const p of on) (t[`${p.platform}_positions`] ??= []).push(p.position); return t; };
// Some spots only exist on one kind of device, and Meta refuses a list that mixes them up.
const DESK = ['facebook:feed', 'facebook:right_hand_column', 'facebook:marketplace', 'facebook:search', 'facebook:instream_video'], fits = (id, device) => (device === 'desktop' ? DESK.includes(id) : device === 'mobile' ? id !== 'facebook:right_hand_column' : true);
/** What goes into the ad set. Nothing off = nothing sent, and Meta uses every placement. */
export function placementSpec(list, device = 'all') { const off = cleanOff(list); return off.length || device === 'desktop' ? group(PLACES.filter((p) => !off.includes(p.id) && fits(p.id, device))) : {}; }

const TALL = ['facebook:story', 'facebook:facebook_reels', 'instagram:story', 'instagram:reels'];
/** The spots that show the tall (9:16) file, without the ones that are off. null = all of them are off. */
export function tallSpec(list) { const off = cleanOff(list), on = TALL.filter((id) => !off.includes(id)).map((id) => PLACES.find((p) => p.id === id)); return on.length ? group(on) : null; }

/** Reads an ad set back. Gives the placements that should be off but are on. No list at all means Meta uses every one. */
export function stillOn(targeting, list) {
  const t = targeting || {}, get = (k) => t[`effective_${k}`] || t[k], platforms = get('publisher_platforms');
  return cleanOff(list).filter((id) => { const [platform, position] = id.split(':'); if (platforms && !platforms.includes(platform)) return false; const at = get(`${platform}_positions`); return !at || at.includes(position); });
}
