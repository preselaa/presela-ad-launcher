// Matching files, naming ads, and reading pasted spreadsheets. The screen and the tests both use this. No network.
const STORY = /(?:^|[^a-z0-9])(9\s?[x:_-]\s?16|1080\s?x\s?1920|story|stories|reels?|vertical)(?=[^a-z0-9]|$)/gi;
const FEED = /(?:^|[^a-z0-9])(4\s?[x:_-]\s?5|1\s?[x:_-]\s?1|1080\s?x\s?1350|1080\s?x\s?1080|feed|square)(?=[^a-z0-9]|$)/gi;
const has = (re, s) => { re.lastIndex = 0; return re.test(s); };
export const baseName = (name) => String(name).replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '');
/** Real size wins. The file name is only used when the size is not known. */
export function slotFor(f) { if (f.width && f.height) return f.height / f.width >= 1.6 ? 'story' : 'feed'; const n = baseName(f.name); return has(STORY, n) ? 'story' : 'feed'; }
export const ratioTag = (f) => { if (!f?.width || !f?.height) return ''; const r = f.width / f.height; for (const [t, v] of [['9:16', 9 / 16], ['4:5', 0.8], ['1:1', 1], ['16:9', 16 / 9], ['2:3', 2 / 3], ['3:4', 0.75], ['1.91:1', 1.91]]) if (Math.abs(r - v) / v < 0.03) return t; return `${f.width}×${f.height}`; };
export const pairKey = (name) => baseName(name).toLowerCase().replace(STORY, ' ').replace(FEED, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** rows: [{ feed, story, ... }]. Joins a feed-only row and a story-only row when their names match and both are the same type. */
export function pairByName(rows, fileOf) {
  const out = [], open = new Map();
  for (const r of rows) {
    const f = fileOf(r.feed), s = fileOf(r.story), one = f && !s ? 'feed' : s && !f ? 'story' : null, k = one && `${(f || s).kind}|${pairKey((f || s).name)}`;
    if (!one || k.endsWith('|')) { out.push(r); continue; }
    const other = open.get(k);
    if (other && other.need === one) { const t = other.row; t[one] = r[one]; for (const x of ['name', 'primary', 'headline', 'description', 'link', 'concept', 'creator', 'product']) if (!t[x] && r[x]) t[x] = r[x]; open.delete(k); continue; }
    const row = { ...r }; out.push(row); if (!other) open.set(k, { row, need: one === 'feed' ? 'story' : 'feed' });
  }
  return out;
}
/** First feed file with first story file, second with second, and so on. */
export function pairInOrder(rows, fileOf) {
  const feeds = rows.filter((r) => fileOf(r.feed) && !r.story), stories = rows.filter((r) => fileOf(r.story) && !r.feed), gone = new Set(), add = new Map();
  for (const f of feeds) { const s = stories.find((x) => !gone.has(x) && fileOf(x.story).kind === fileOf(f.feed).kind); if (s) { gone.add(s); add.set(f, s.story); } }
  return rows.filter((r) => !gone.has(r)).map((r) => (add.has(r) ? { ...r, story: add.get(r) } : r));
}
export const splitRows = (rows, newId) => rows.flatMap((r) => (r.feed && r.story ? [{ ...r, story: null }, { ...r, id: newId(), feed: null }] : [r]));

/** "{product} | {format} {number} | {concept} | {date}" with empty parts and their dividers left out. */
export function buildName(pattern, v) {
  const parts = String(pattern).split('|').map((p) => {
    const keys = [...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), text = p.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? '')).replace(/\s+/g, ' ').trim();
    return keys.length && keys.every((k) => k === 'number' || !String(v[k] ?? '').trim()) && !(keys.length === 1 && keys[0] === 'number') ? '' : text;
  });
  return parts.filter(Boolean).join(' | ').slice(0, 250);
}
/** Static 1, Static 2, Video 1 ... in table order. */
export function numberRows(rows, kindOf) { const n = { Static: 0, Video: 0 }; return rows.map((r) => { const format = kindOf(r) === 'video' ? 'Video' : 'Static'; return { format, number: ++n[format] }; }); }

/** Reads cells copied from Excel or Google Sheets (tabs, quotes, line breaks inside a cell). */
export function parseSheet(text) {
  const rows = [[]]; let cell = '', q = false, start = true; const s = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const end = () => { rows.at(-1).push(cell); cell = ''; start = true; };
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && start) { q = true; start = false; } else if (c === '\t') end(); else if (c === '\n') { end(); rows.push([]); } else { cell += c; start = false; } }
  end(); return rows;
}
const HEAD = { name: /^(ad )?name$/i, primary: /^(primary( text)?|body|text|copy)$/i, headline: /^(headline|title)$/i, description: /^desc(ription)?$/i, link: /^(link|url|website|destination( url)?)$/i };
/** Pasted rows with or without a heading row. Without one the order is name, primary text, headline, description, link. */
export function sheetToRows(text) {
  const g = parseSheet(text).filter((r) => r.some((c) => c.trim())); if (!g.length) return [];
  const cols = g[0].map((h) => Object.keys(HEAD).find((k) => HEAD[k].test(h.trim())) || null), headed = cols.filter(Boolean).length >= Math.min(2, g[0].length), order = headed ? cols : ['name', 'primary', 'headline', 'description', 'link'];
  return g.slice(headed ? 1 : 0).map((r) => Object.fromEntries(order.map((k, i) => [k, (r[i] || '').trim()]).filter(([k, v]) => k && v)));
}
