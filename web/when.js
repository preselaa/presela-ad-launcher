// The start date and time box. It works like the one in Ads Manager. The top half is plain functions, tested in tests/when.test.js.
// A start time is kept as the clock on the wall in the ad account's time zone: "2026-12-31T04:00".
const two = (n) => String(n).padStart(2, '0'), MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A time zone this browser knows, or the computer's own. */
export const goodZone = (z) => { try { if (z) { new Intl.DateTimeFormat('en-US', { timeZone: z }); return z; } } catch { /* not a real one */ } return Intl.DateTimeFormat().resolvedOptions().timeZone; };
/** What the clock on the wall says there. */
export function wall(ms, zone) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ms).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
/** The wall clock there, as a real moment for Meta. Gives null when it is not a full date and time. */
export function toIso(w, zone) { const want = Date.parse(`${w}:00Z`); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w || '') || Number.isNaN(want)) return null; let t = want; for (let i = 0; i < 3; i++) t = want - (Date.parse(`${wall(t, zone)}:00Z`) - t); return new Date(t).toISOString(); }
/** PST, EDT, GMT+1… on that day. */
export const zoneName = (w, zone) => new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(Date.parse(toIso(w, zone) || new Date().toISOString())).find((x) => x.type === 'timeZoneName').value;
export const plusDays = (day, n) => new Date(Date.parse(`${day}T00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const longDate = (day) => { const [y, m, d] = day.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
export const shortDate = (day) => { const [y, m, d] = day.split('-').map(Number); return `${m}/${d}/${y}`; };
const real = (y, m, d) => { const s = `${y}-${two(m)}-${two(d)}`, t = Date.parse(`${s}T00:00Z`); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s ? s : null; };
/** Reads 12/31/2026, 12/31, Dec 31 or 2026-12-31. Without a year it is the next one to come. */
export function readDate(text, today) {
  const t = String(text).trim().toLowerCase(), iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (iso) return real(iso[1], iso[2], iso[3]);
  let m = t.match(/^(\d{1,2})[/.\- ](\d{1,2})(?:[/.\- ](\d{2}|\d{4}))?$/), mo, d, y; if (m) [, mo, d, y] = m; else { m = t.match(/^([a-z]{3})[a-z]*\.? ?(\d{1,2})(?:st|nd|rd|th)?(?:,? ?(\d{4}))?$/); if (!m) return null; mo = MONTHS.findIndex((x) => x.toLowerCase() === m[1]) + 1; d = m[2]; y = m[3]; }
  if (y) return real(y.length === 2 ? `20${y}` : y, mo, d); const now = real(today.slice(0, 4), mo, d); return now && now < today ? real(+today.slice(0, 4) + 1, mo, d) : now;
}

/** The time while it is being typed. part: 0 = hour, 1 = minutes, 2 = AM/PM. h is null while it is empty. */
export const emptyTime = () => ({ h: null, m: 0, p: 'AM', part: 0, held: '' });
export const timeOf = (w) => { const [h, m] = w.slice(11).split(':').map(Number); return { h: h % 12 || 12, m, p: h < 12 ? 'AM' : 'PM', part: 0, held: '' }; };
export const clock = (t) => (t.h === null ? '' : `${two((t.h % 12) + (t.p === 'PM' ? 12 : 0))}:${two(t.m)}`);
export const timeText = (t) => (t.h === null ? `--:-- ${t.p}` : `${two(t.h)}:${two(t.m)} ${t.p}`);
/** One key. A number in the hour makes it that hour exactly, so 4 is 4:00. "a" and "p" switch AM and PM from anywhere. */
export function typeKey(t, key) {
  const k = key.length === 1 ? key.toLowerCase() : key, go = (x) => ({ ...t, held: '', ...x });
  if (k === 'a' || k === 'p') return go({ p: k === 'a' ? 'AM' : 'PM', part: 2 });
  if (k === ':') return go({ part: 1 }); if (k === 'ArrowLeft') return go({ part: Math.max(0, t.part - 1) }); if (k === 'ArrowRight' || k === ' ') return go({ part: Math.min(2, t.part + 1) });
  if (k === 'ArrowUp' || k === 'ArrowDown') { const s = k === 'ArrowUp' ? 1 : -1; if (t.part === 2) return go({ p: t.p === 'AM' ? 'PM' : 'AM' }); if (t.h === null) return go({ h: 12, m: 0 }); return t.part ? go({ m: (t.m + s + 60) % 60 }) : go({ h: ((t.h - 1 + s + 12) % 12) + 1 }); }
  if (!/^\d$/.test(k)) return t; const n = Number(k);
  if (t.part === 1) return t.held ? go({ m: Number(t.held) * 10 + n }) : go({ h: t.h ?? 12, m: n, held: n < 6 ? k : '' });
  const held = t.part === 0 ? t.held : ''; // a number typed on AM/PM starts the hour again
  if (held === '1' && n <= 2) return go({ part: 0, h: 10 + n, m: 0 }); if (n === 0) return go({ part: 0, held: '0' });
  return go({ part: 0, h: n, m: 0, held: n === 1 && !held ? '1' : '' });
}
/** Reads a pasted time, like 4, 4pm or 16:30. */
export function readTime(text) { const m = String(text).trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*([ap])?\.?(?:m\.?)?$/); if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return null; const h = +m[1]; return { ...emptyTime(), h: h % 12 || 12, m: +(m[2] || 0), p: m[3] ? (m[3] === 'p' ? 'PM' : 'AM') : h >= 12 ? 'PM' : 'AM' }; }
/** The next time that clock comes around: today if it is still ahead, or else tomorrow. */
export const nextDay = (c, now) => (c > now.slice(11) ? now.slice(0, 10) : plusDays(now.slice(0, 10), 1));

// ---------- the box itself ----------
const svg = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`, CAL = svg('M4 6h16v14H4zM4 10h16M8 3v4m8-4v4'), CLOCK = svg('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2');
/** host: an empty element. get() and set(text) read and save the value. zone(): the ad account's time zone. */
export function startBox(host, { get, set, zone, note = () => '', end = false, need = () => false }) {
  const N = end ? { p: 'end', word: 'End' } : { p: 'when', word: 'Start' };
  const z = zone(), now = () => wall(Date.now(), z), touch = matchMedia('(pointer: coarse)').matches; let day = '', time = emptyTime(), picked = false, month = '', timer = 0;
  if (get()) { day = get().slice(0, 10); time = timeOf(get()); picked = true; }
  host.innerHTML = `<div class="lab2"><span>${N.word} date</span><button type="button" class="link" data-clear hidden>Clear</button></div><small data-hint></small><div class="when"><span class="w1">${CAL}<input id="${N.p}-day" ${touch ? 'type="date"' : 'type="text" autocomplete="off" placeholder="Pick a day"'} aria-label="${N.word} date"></span><span class="w2">${CLOCK}<input id="${N.p}-time" ${touch ? 'type="time"' : 'type="text" autocomplete="off" spellcheck="false"'} aria-label="${N.word} time"><span class="tz"></span></span><div class="cal" hidden></div></div>`;
  const q = (s) => host.querySelector(s), d = q(`#${N.p}-day`), t = q(`#${N.p}-time`), cal = q('.cal'), full = () => (day && time.h !== null ? `${day}T${clock(time)}` : '');
  const mark = () => { if (!touch && document.activeElement === t) t.setSelectionRange(time.part * 3, time.part * 3 + 2); };
  function draw() {
    if (touch) { d.value = day; d.min = now().slice(0, 10); t.value = clock(time); } else { if (document.activeElement !== d) d.value = day ? longDate(day) : ''; t.value = timeText(time); mark(); }
    const w = full(), late = w && w <= now(), hint = q('[data-hint]'); q('.tz').textContent = zoneName(w, z); q('[data-clear]').hidden = !day && time.h === null; hint.className = late || (end && !w && need()) ? 'miss' : ''; hint.textContent = late ? 'That time has already passed. Pick a later one' : end ? (w ? 'The ads stop by themselves then' : need() ? 'Needed for this budget type' : 'Empty means they run until you turn them off') : w ? note() || 'No end date. Runs until you turn it off' : 'Empty starts it when you turn it on';
  }
  function save() { const w = full(); if (w !== get()) set(w); draw(); }
  // Typing only a time picks the day for you: today if that time is still ahead, or else tomorrow.
  const timeChanged = () => { if (time.h !== null && !picked) day = nextDay(clock(time), now()); save(); };
  function pick(x) { day = x; picked = true; if (time.h === null) { const n = now(), h = +n.slice(11, 13) + 1; time = { ...timeOf(`${x}T${x === n.slice(0, 10) && h < 24 ? two(h) : '00'}:00`), part: 0 }; } if (!touch) d.value = shortDate(day); save(); }
  q('[data-clear]').onclick = () => { day = ''; time = emptyTime(); picked = false; save(); };
  if (touch) { d.onchange = () => (d.value ? pick(d.value) : q('[data-clear]').click()); t.onchange = () => { if (!t.value) return; time = timeOf(`2000-01-01T${t.value}`); timeChanged(); }; draw(); return; }

  // time: the clicked part is marked, and keys change only that part
  const press = (k) => { const before = clock(time) + time.p; time = typeKey(time, k); clearTimeout(timer); if (time.held) timer = setTimeout(() => { time.held = ''; }, 1500); if (clock(time) + time.p !== before) timeChanged(); else draw(); };
  t.onfocus = () => { time.part = 0; time.held = ''; mark(); }; t.onclick = () => { const at = t.selectionStart; time.part = at <= 2 ? 0 : at <= 5 ? 1 : 2; time.held = ''; mark(); };
  t.onkeydown = (v) => { if (v.ctrlKey || v.metaKey || v.altKey) return; if (v.key === 'Tab') { const next = time.part + (v.shiftKey ? -1 : 1); if (next < 0 || next > 2) return; v.preventDefault(); time.part = next; time.held = ''; mark(); return; } if (v.key.length === 1 || v.key.startsWith('Arrow') || v.key === 'Backspace' || v.key === 'Delete') { v.preventDefault(); press(v.key); } };
  t.addEventListener('beforeinput', (v) => v.preventDefault()); t.addEventListener('paste', (v) => { v.preventDefault(); const x = readTime(v.clipboardData?.getData('text/plain') || ''); if (x) { time = x; timeChanged(); } });

  // date: type it or click it. Days that have passed are grey.
  function drawCal() {
    const today = now().slice(0, 10), [y, m] = month.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    cal.innerHTML = `<div class="row between"><button type="button" class="icon" data-m="-1" aria-label="Month before" ${month <= today.slice(0, 7) ? 'disabled' : ''}>${svg('M15 5l-7 7 7 7')}</button><b aria-live="polite">${LONG[m - 1]} ${y}</b><button type="button" class="icon" data-m="1" aria-label="Next month">${svg('M9 5l7 7-7 7')}</button></div><div class="days">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => `<span>${x}</span>`).join('')}${'<span></span>'.repeat(first)}${Array.from({ length: last }, (_, i) => { const x = `${month}-${two(i + 1)}`; return `<button type="button" data-day="${x}" class="${x === day ? 'on' : x === today ? 'today' : ''}" aria-label="${longDate(x)}" ${x < today ? 'disabled' : ''}>${i + 1}</button>`; }).join('')}</div>`;
  }
  const open = () => { month = (day && day >= now().slice(0, 10) ? day : now()).slice(0, 7); cal.hidden = false; drawCal(); }, close = () => { cal.hidden = true; };
  const readBox = () => { const x = d.value.trim(); if (!x) { if (day) q('[data-clear]').click(); return; } const r = readDate(x, now().slice(0, 10)); if (r && r !== day) pick(r); };
  d.onfocus = () => { if (day) d.value = shortDate(day); open(); }; d.onclick = () => { if (cal.hidden) open(); };
  d.onblur = () => { readBox(); close(); draw(); };
  d.onkeydown = (v) => { if (v.key === 'Enter') { v.preventDefault(); readBox(); close(); if (day) d.value = shortDate(day); } else if (v.key === 'Escape' && !cal.hidden) { v.stopPropagation(); close(); } else if (v.key === 'ArrowDown' || v.key === 'ArrowUp') { v.preventDefault(); const x = plusDays(day || now().slice(0, 10), day ? (v.key === 'ArrowDown' ? 1 : -1) : 0); if (x >= now().slice(0, 10)) { pick(x); open(); } } };
  cal.onmousedown = (v) => v.preventDefault(); // keeps the cursor in the box
  cal.onclick = (v) => { const m = v.target.closest('[data-m]'), x = v.target.closest('[data-day]'); if (m) { const [y, n] = month.split('-').map(Number); month = new Date(Date.UTC(y, n - 1 + Number(m.dataset.m), 1)).toISOString().slice(0, 7); drawCal(); } if (x) { pick(x.dataset.day); close(); } };
  draw();
}
