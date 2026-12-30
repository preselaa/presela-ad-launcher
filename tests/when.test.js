import assert from 'node:assert/strict'; import test from 'node:test';
import { clock, emptyTime, goodZone, nextDay, readDate, readTime, timeOf, timeText, toIso, typeKey, wall, zoneName } from '../web/when.js';
const LA = 'America/Los_Angeles', keys = (t, k) => [...k].reduce(typeKey, t);
test('time box: 4 is 4:00 AM exactly, a and p switch', () => {
  assert.equal(timeText(keys(emptyTime(), '4')), '04:00 AM'); assert.equal(timeText(keys(emptyTime(), '4p')), '04:00 PM'); assert.equal(timeText(keys(emptyTime(), '4pa')), '04:00 AM');
  assert.equal(timeText(keys(timeOf('2026-12-30T09:40'), '4')), '04:00 AM'); assert.equal(timeText(keys({ ...timeOf('2026-12-30T09:40'), part: 2 }, 'p')), '09:40 PM'); assert.equal(timeText(keys(emptyTime(), 'p4')), '04:00 PM');
});
test('time box: two numbers, minutes, arrows', () => {
  for (const [k, w] of [['12', '12:00 AM'], ['11p', '11:00 PM'], ['10', '10:00 AM'], ['1', '01:00 AM'], ['09', '09:00 AM'], ['15', '05:00 AM'], ['45', '05:00 AM'], ['4:30', '04:30 AM'], ['4:3', '04:03 AM'], ['4:7', '04:07 AM'], ['4:30p', '04:30 PM'], ['12:05p', '12:05 PM'], ['x', '--:-- AM'], ['p', '--:-- PM'], ['0', '--:-- AM']]) assert.equal(timeText(keys(emptyTime(), k)), w, k);
  let t = keys(emptyTime(), '4'); t = typeKey(t, 'ArrowRight'); assert.equal(t.part, 1); t = typeKey(t, 'ArrowDown'); assert.equal(timeText(t), '04:59 AM'); t = typeKey(typeKey(t, 'ArrowRight'), 'ArrowUp'); assert.equal(timeText(t), '04:59 PM'); assert.equal(typeKey({ ...t, part: 2 }, '9').h, 9);
  assert.equal(clock(keys(emptyTime(), '12')), '00:00'); assert.equal(clock(keys(emptyTime(), '12p')), '12:00'); assert.equal(clock(emptyTime()), '');
});
test('a time alone picks today or tomorrow', () => { assert.equal(nextDay('04:00', '2026-12-31T09:40'), '2027-01-01'); assert.equal(nextDay('16:00', '2026-12-31T09:40'), '2026-12-31'); });
test('dates people type', () => { const now = '2026-12-30'; for (const [t, w] of [['12/31/2026', '2026-12-31'], ['12/31', '2026-12-31'], ['1/1', '2027-01-01'], ['1/2/27', '2027-01-02'], ['Dec 31', '2026-12-31'], ['january 3rd', '2027-01-03'], ['2027-02-01', '2027-02-01'], ['2/30/2027', null], ['soon', null], ['Foo 3', null], ['', null]]) assert.equal(readDate(t, now), w, t); });
test('times people paste', () => { for (const [t, w] of [['4', '04:00 AM'], ['4pm', '04:00 PM'], ['16:30', '04:30 PM'], ['12:15 a.m.', '12:15 AM']]) assert.equal(timeText(readTime(t)), w); assert.equal(readTime('25:00'), null); assert.equal(readTime('later'), null); });
test('time zones: winter, summer, both clock changes, and far away', () => {
  assert.equal(toIso('2026-12-31T04:00', LA), '2026-12-31T12:00:00.000Z'); assert.equal(toIso('2026-07-01T04:00', LA), '2026-07-01T11:00:00.000Z'); assert.equal(toIso('2027-03-14T04:00', LA), '2027-03-14T11:00:00.000Z'); assert.equal(toIso('2027-11-07T04:00', LA), '2027-11-07T12:00:00.000Z'); assert.equal(toIso('2027-01-01T04:00', 'Asia/Tokyo'), '2026-12-31T19:00:00.000Z'); assert.equal(toIso('2027-01-01T00:00', 'Asia/Kolkata'), '2026-12-31T18:30:00.000Z');
  assert.equal(wall(Date.parse('2026-12-31T08:00:00Z'), LA), '2026-12-31T00:00'); assert.equal(zoneName('2026-12-31T04:00', LA), 'PST'); assert.equal(zoneName('2027-07-01T04:00', LA), 'PDT'); assert.equal(toIso('', LA), null); assert.equal(toIso('2026-12-31T', LA), null); assert.equal(goodZone(LA), LA); assert.ok(goodZone('Not/Real')); assert.ok(goodZone(null));
});
