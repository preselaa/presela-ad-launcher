// Every Meta creative enhancement this app knows, in one place. All of them are sent as OPT_OUT, except the ones a user turned on in Enhancements.
// Meta adds new ones over time. To add one: put it here, run the tests, push, deploy. Nothing else needs to change.
// Sources: Meta "Get started with Advantage+ creative", the v27.0 release post, and Ads Uploader's list (checked Dec 30, 2026).
const F = (id, label, where) => ({ id, label, images: where.includes('i'), videos: where.includes('v'), carousel: where.includes('c') });
export const FEATURES = [
  F('inline_comment', 'Relevant comments', 'ivc'),
  F('image_touchups', 'Visual touch-ups', 'i'),
  F('video_auto_crop', 'Visual touch-ups (video crop)', 'v'),
  F('text_optimizations', 'Text improvements', 'ivc'),
  F('text_generation', 'Text written by AI', 'ivc'),
  F('image_templates', 'Add overlays', 'i'),
  F('add_text_overlay', 'Dynamic overlays', 'ic'),
  F('image_brightness_and_contrast', 'Adjust brightness and contrast', 'i'),
  F('image_animation', 'Image animation', 'i'),
  F('image_background_gen', 'AI backgrounds', 'ic'),
  F('image_uncrop', 'Expand image with AI', 'i'),
  F('video_uncrop', 'Expand video with AI', 'v'),
  F('video_filtering', 'Video effects', 'v'),
  F('product_extensions', 'Add catalog items (Product showcase)', 'iv'),
  F('enhance_cta', 'Enhance the button', 'ivc'),
  F('creative_stickers', 'Sticker button', 'iv'),
  F('reveal_details_over_time', 'Reveal details over time', 'iv'),
  F('show_destination_blurbs', 'Show spotlights', 'iv'),
  F('description_automation', 'Dynamic description', 'c'),
  F('adapt_to_placement', 'Fit media to each spot', 'ic'),
  F('pac_relaxation', 'Flex media', 'iv'),
  F('text_translation', 'Translate text', 'ivc'),
  F('image_text_translation', 'Translate words in images', 'i'),
  F('translate_voiceover', 'Translate voice-over', 'v'),
];
// These two sit outside the list, and are turned off too. Music can't be turned on here: Meta wants a song with it.
export const EXTRAS = [
  { id: 'audios', label: 'Music', images: true, videos: false, carousel: false, locked: true },
  { id: 'contextual_multi_ads', label: 'Show next to other brands’ ads', images: true, videos: true, carousel: true },
];
/** Only real switches that may be on. */
export const cleanOn = (list) => [...FEATURES, ...EXTRAS].filter((f) => !f.locked && (list || []).includes(f.id)).map((f) => f.id);
export const enhLabels = (ids) => [...new Set([...FEATURES, ...EXTRAS].filter((f) => ids.includes(f.id)).map((f) => f.label))];
export const allOff = (on = []) => ({ creative_features_spec: Object.fromEntries(FEATURES.map((f) => [f.id, { enroll_status: (on || []).includes(f.id) ? 'OPT_IN' : 'OPT_OUT' }])) });

/** Reads a creative back from Meta. wanted = the ones the user turned on. on = turned on anyway (bad). unsure = Meta did not confirm it is off. */
export function readBack(creative, wanted = []) {
  const asked = wanted || [];
  const spec = creative?.degrees_of_freedom_spec?.creative_features_spec || {}, on = [];
  const name = (id) => FEATURES.find((f) => f.id === id)?.label || id.replace(/_/g, ' ');
  for (const [id, v] of Object.entries(spec)) if (String(v?.enroll_status).toUpperCase() === 'OPT_IN' && !asked.includes(id)) on.push(name(id));
  if (String(creative?.contextual_multi_ads?.enroll_status).toUpperCase() === 'OPT_IN' && !asked.includes('contextual_multi_ads')) on.push('Show next to other brands’ ads');
  if (creative?.asset_feed_spec?.audios?.length) on.push('Music');
  // From v27.0, leaving Product showcase out means Meta may turn it on by itself, so silence is not a yes.
  const unsure = spec.product_extensions ? [] : [name('product_extensions')];
  return { on, unsure };
}
