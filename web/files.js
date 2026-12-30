// Reads images and videos in the browser: size, small preview, fingerprint, and folders that are dropped in.
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
export const EXT = TYPES;
const typeOf = (f) => f.type || { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime' }[f.name.split('.').pop().toLowerCase()] || '';
const blobOf = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), type, q));
const draw = (src, w, h, max) => { const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); return c; };
const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);

function image(url) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This image would not open.')); i.src = url; }); }
async function video(url) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = url;
  await limit(new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('This video would not open.')); }), 20000);
  await limit(new Promise((ok) => { v.onseeked = ok; v.currentTime = Math.min(0.6, (v.duration || 1) / 2); }), 6000).catch(() => {}); return v;
}
/** Works on a file from the computer, or on a saved file's link (after a Google Drive import). */
export async function measure(kind, url) {
  if (kind === 'image') { const i = await image(url); return { width: i.naturalWidth, height: i.naturalHeight, seconds: null, thumb: await blobOf(draw(i, i.naturalWidth, i.naturalHeight, 360), 'image/jpeg', 0.8) }; }
  const v = await video(url); let thumb = null; try { thumb = await blobOf(draw(v, v.videoWidth, v.videoHeight, 360), 'image/jpeg', 0.8); } catch { /* no preview, the video itself is fine */ }
  const out = { width: v.videoWidth || null, height: v.videoHeight || null, seconds: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null, thumb }; v.removeAttribute('src'); v.load(); return out;
}
export async function prepare(file) {
  let mime = typeOf(file), blob = file, name = file.name;
  if (mime === 'image/webp') { const u = URL.createObjectURL(file); try { const i = await image(u); blob = await blobOf(draw(i, i.naturalWidth, i.naturalHeight, 1e5), 'image/jpeg', 0.94); } finally { URL.revokeObjectURL(u); } mime = 'image/jpeg'; name = name.replace(/\.webp$/i, '.jpg'); }
  if (!TYPES[mime]) throw new Error(`${file.name}: use JPG, PNG, WebP, MP4 or MOV.`);
  const kind = mime.split('/')[0], max = kind === 'image' ? 20 : 50; if (blob.size > max * 1048576) throw new Error(`${file.name} is over ${max} MB.`); if (!blob.size) throw new Error(`${file.name} is empty.`);
  const url = URL.createObjectURL(blob); let m;
  try { m = await measure(kind, url); } catch (e) { if (kind === 'image') { URL.revokeObjectURL(url); throw new Error(`${file.name} is not a real image.`); } m = { width: null, height: null, seconds: null, thumb: null }; } // some MOV files don't play in every browser, but Meta takes them
  return { blob, name, kind, mime, size: blob.size, ...m, url };
}
export const fingerprint = async (blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Every file inside what was dropped, folders included. */
export async function dropped(dt) {
  const entries = [...(dt.items || [])].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.()).filter(Boolean); if (!entries.length) return [...dt.files]; const out = [];
  const walk = async (e) => { if (e.isFile) out.push(await new Promise((ok, no) => e.file(ok, no))); else { const r = e.createReader(); for (;;) { const part = await new Promise((ok, no) => r.readEntries(ok, no)); if (!part.length) break; for (const x of part) await walk(x); } } };
  for (const e of entries) await walk(e); return out.filter((f) => !f.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}
