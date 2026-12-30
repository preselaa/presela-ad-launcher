// Matching files, naming ads, and reading pasted spreadsheets. The screen and the tests both use this. No network.
const STORY = /(?:^|[^a-z0-9])(9\s?[x:_-]\s?16|1080\s?x\s?1920|story|stories|reels?|vertical)(?=[^a-z0-9]|$)/gi;
const FEED = /(?:^|[^a-z0-9])(4\s?[x:_-]\s?5|1\s?[x:_-]\s?1|1080\s?x\s?1350|1080\s?x\s?1080|feed|square)(?=[^a-z0-9]|$)/gi;
const has = (re, s) => { re.lastIndex = 0; return re.test(s); };
export const baseName = (name) => String(name).replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '');
/** Real size wins. The file name is only used when the size is not known. */
export function slotFor(f) { if (f.width && f.height) return f.height / f.width >= 1.6 ? 'story' : 'feed'; const n = baseName(f.name); return has(STORY, n) ? 'story' : 'feed'; }
export const ratioTag = (f) => { if (!f?.width || !f?.height) return ''; const r = f.width / f.height; for (const [t, v] of [['9:16', 9 / 16], ['4:5', 0.8], ['1:1', 1], ['16:9', 16 / 9], ['2:3', 2 / 3], ['3:4', 0.75], ['1.91:1', 1.91]]) if (Math.abs(r - v) / v < 0.03) return t; return `${f.width}×${f.height}`; };
export const pairKey = (name) => baseName(name).toLowerCase().replace(STORY, ' ').replace(FEED, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

const blank = (v) => (Array.isArray(v) ? v.every((x) => !String(x ?? '').trim()) : !v);
/** rows: [{ feed, story, ... }]. A row marked solo was split on purpose and stays alone. Joins a feed-only row and a story-only row when their names match and both are the same type. */
export function pairByName(rows, fileOf) {
  const out = [], open = new Map();
  for (const r of rows) {
    const f = fileOf(r.feed), s = fileOf(r.story), one = r.solo ? null : f && !s ? 'feed' : s && !f ? 'story' : null, k = one && `${(f || s).kind}|${pairKey((f || s).name)}`;
    if (!one || k.endsWith('|')) { out.push(r); continue; }
    const other = open.get(k);
    if (other && other.need === one) { const t = other.row; t[one] = r[one]; for (const x of Object.keys(r)) if (!['id', 'feed', 'story', 'solo'].includes(x) && blank(t[x]) && !blank(r[x])) t[x] = r[x]; open.delete(k); continue; }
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
export const splitRows = (rows, newId) => rows.flatMap((r) => (r.feed && r.story ? [{ ...r, story: null, solo: true }, { ...r, id: newId(), feed: null, solo: true }] : [r]));

/** "{product} | {format} {number} | {concept} | {date}" with empty parts and their dividers left out. */
export function buildName(pattern, v) {
  const parts = String(pattern).split('|').map((p) => {
    const keys = [...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), text = p.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? '')).replace(/\s+/g, ' ').trim();
    return keys.length && keys.every((k) => k === 'number' || !String(v[k] ?? '').trim()) && !(keys.length === 1 && keys[0] === 'number') ? '' : text;
  });
  return parts.filter(Boolean).join(' | ').slice(0, 250);
}
/** Static 1, Static 2, Video 1 ... in table order. */
export function numberRows(rows, kindOf) { const n = { Static: 0, Video: 0, Carousel: 0 }; return rows.map((r) => { const k = kindOf(r), format = k === 'video' ? 'Video' : k === 'carousel' ? 'Carousel' : 'Static'; return { format, number: ++n[format] }; }); }

/** Reads cells copied from Excel or Google Sheets (tabs, quotes, line breaks inside a cell). */
export function parseSheet(text) {
  const rows = [[]]; let cell = '', q = false, start = true; const s = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const end = () => { rows.at(-1).push(cell); cell = ''; start = true; };
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && start) { q = true; start = false; } else if (c === '\t') end(); else if (c === '\n') { end(); rows.push([]); } else { cell += c; start = false; } }
  end(); return rows;
}
const HEAD = { name: /^(ad )?name$/i, primary: /^(primary( text)?|body|text|copy)( ?\d)?$/i, headline: /^(headline|title)( ?\d)?$/i, description: /^desc(ription)?( ?\d)?$/i, link: /^(link|url|website|destination( url)?)$/i };
/** Pasted rows with or without a heading row. Without one the order is name, primary text, headline, description, link. */
export function sheetToRows(text) {
  const g = parseSheet(text).filter((r) => r.some((c) => c.trim())); if (!g.length) return [];
  const cols = g[0].map((h) => Object.keys(HEAD).find((k) => HEAD[k].test(h.trim())) || null), headed = cols.filter(Boolean).length >= Math.min(2, g[0].length), order = headed ? cols : ['name', 'primary', 'headline', 'description', 'link'];
  // Several columns of the same kind (Headline 1, Headline 2) become a list in "more".
  return g.slice(headed ? 1 : 0).map((r) => { const o = {}; order.forEach((k, i) => { const v = (r[i] || '').trim(); if (!k || !v) return; if (o[k] === undefined) o[k] = v; else ((o.more ||= {})[k] ||= []).push(v); }); return o; });
}

// Countries, typed as "US, CA", "USA" or "United Kingdom". Anything not known is given back, never dropped quietly.
const CODES = 'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RW SA SB SC SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' ');
const inEnglish = new Intl.DisplayNames(['en'], { type: 'region' }), plainWord = (s) => s.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
export const countryName = (c) => { try { return inEnglish.of(c) || c; } catch { return c; } };
const BY_NAME = new Map(CODES.map((c) => [plainWord(countryName(c)), c])); for (const [n, c] of [['usa', 'US'], ['america', 'US'], ['unitedstatesofamerica', 'US'], ['uk', 'GB'], ['greatbritain', 'GB'], ['england', 'GB'], ['britain', 'GB'], ['uae', 'AE'], ['holland', 'NL'], ['turkey', 'TR'], ['czechrepublic', 'CZ']]) BY_NAME.set(n, c);
const oneCountry = (t) => (CODES.includes(t.toUpperCase()) ? t.toUpperCase() : BY_NAME.get(plainWord(t)) || null);
export function readCountries(text) {
  const codes = [], bad = []; for (const t of String(text ?? '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) { const c = oneCountry(t); if (c) { codes.push(c); continue; } const parts = t.split(/\s+/).map(oneCountry); if (parts.length > 1 && parts.every(Boolean)) codes.push(...parts); else bad.push(t.slice(0, 40)); }
  return { codes: [...new Set(codes)].slice(0, 25), bad };
}

/** A file name as people read it: no ending, and no size words like 4x5 or story. */
export const fileLabel = (name) => baseName(name).replace(STORY, ' ').replace(FEED, ' ').replace(/[\s_-]+$/, '').replace(/^[\s_-]+/, '').replace(/ {2,}/g, ' ').trim() || baseName(name);
/**
 * Names for a whole batch. rows: [{ pattern, product, file, format, number, concept, creator, date }].
 * Without a product the file name is used. If that already ends in a number, no second number is added, unless two ads would get the same name.
 */
export function batchNames(rows) {
  const make = (r, plain) => buildName(r.pattern, { ...r, product: r.product || (r.file ? fileLabel(r.file) : ''), number: plain ? '' : r.number }), ends = (r) => !r.product && r.file && /\d\)?$/.test(fileLabel(r.file)), first = rows.map((r) => make(r, ends(r))), n = new Map(); for (const x of first) n.set(x, (n.get(x) || 0) + 1);
  return rows.map((r, i) => (n.get(first[i]) > 1 ? make(r, false) : first[i]));
}
