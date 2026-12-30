// Google Drive import. Works with a folder shared as "Anyone with the link". Read-only, no Google login.
// With a GOOGLE_API_KEY secret it uses Google's official API. Without one it reads the folder's public page.
import { open } from './shop.js';
const ID = /^[A-Za-z0-9_-]{10,80}$/, ent = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
export function driveFolderId(u) { try { const x = new URL(String(u).trim()); if (x.hostname !== 'drive.google.com') return null; const id = x.pathname.match(/\/folders\/([^/]+)/)?.[1] || x.searchParams.get('id'); return ID.test(id || '') ? id : null; } catch { return null; } }
export const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', mov: 'video/quicktime' };
export const typeOf = (name) => TYPES[String(name).split('.').pop().toLowerCase()] || null;
export function parseDriveFolder(html) {
  const out = []; for (const block of html.split(/<div class="flip-entry"/).slice(1)) { const id = block.match(/id="entry-([A-Za-z0-9_-]{10,80})"/)?.[1], name = block.match(/flip-entry-title">([^<]*)</)?.[1]; if (id && name && !/drive\/folders\//.test(block.split('flip-entry-title')[0])) out.push({ id, name: ent(name) }); } return out;
}
export async function listFolder(url, key) {
  const id = driveFolderId(url); if (!id) throw new Error('Paste a Google Drive folder link.');
  let files;
  if (key) { const q = new URLSearchParams({ q: `'${id}' in parents and trashed = false`, fields: 'files(id,name,mimeType,size)', pageSize: '200', orderBy: 'name', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' }), r = await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) }), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Google would not open that folder. Share it as “Anyone with the link”.'); files = d.files || []; }
  else { const r = await open(`https://drive.google.com/embeddedfolderview?id=${id}`); if (!r.ok || !/flip-/.test(r.text)) throw new Error('Google would not open that folder. Share it as “Anyone with the link”.'); files = parseDriveFolder(r.text); }
  return files.filter((f) => typeOf(f.name)).slice(0, 200).map((f) => ({ id: f.id, name: f.name, size: Number(f.size) || null, kind: typeOf(f.name).split('/')[0] }));
}
export async function download(id, key, max) {
  if (!ID.test(id || '')) throw new Error('That file does not look right.');
  const go = (u, h = {}) => fetch(u, { headers: h, signal: AbortSignal.timeout(90000) });
  let r = key ? await go(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, { 'x-goog-api-key': key }) : await go(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
  if (!r.ok || /text\/html/.test(r.headers.get('content-type') || '')) throw new Error('Google would not hand over this file.');
  if (Number(r.headers.get('content-length') || 0) > max) { await r.body?.cancel(); throw new Error('This file is over 50 MB.'); }
  const b = new Uint8Array(await r.arrayBuffer()); if (b.length > max) throw new Error('This file is over 50 MB.'); return b;
}
/** The real type, from the first bytes. A file name can lie. */
export function sniff(b) { const s = String.fromCharCode(...b.subarray(4, 12)); if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'; if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e) return 'image/png'; if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp'; if (s.startsWith('ftypqt')) return 'video/quicktime'; if (s.startsWith('ftyp')) return 'video/mp4'; return null; }
