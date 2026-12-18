const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { countdown, nextEvent } = require('../public/study-calendar.js');

const html = readFileSync(require.resolve('../public/index.html'), 'utf8');
const date = html.match(/<time id="calendarDeparture" datetime="([^"]+)"/)[1];
const at = instant => countdown(date, Date.parse(instant));

test('a scheduled day keeps its dot across the new year and rolls over at midnight in Japan', () => {
  const entries = { '2027-01-19': '英会話レッスン' };
  const get = instant => nextEvent(entries, date, Date.parse(instant));
  const first = get('2026-12-19T12:00:00+09:00');
  assert.deepEqual(first, {date: '2027-01-19', title: '英会話レッスン', index: 33, remaining: 31});
  assert.equal(get('2026-12-31T15:00:00Z').remaining, 18);
  assert.equal(get('2027-01-18T14:59:59.999Z').remaining, 1);
  assert.deepEqual(get('2027-01-18T15:00:00Z'), {...first, remaining: 0});
  assert.equal(get('2027-01-19T14:59:59.999Z').index, 33);
  assert.equal(get('2027-01-19T15:00:00Z'), null);
});

test('only the earliest valid upcoming event on the dot map is displayed', () => {
  const now = Date.parse('2026-12-19T12:00:00+09:00');
  const invalid = { '2026-12-18':'past', '2027-02-29':'invalid', [date]:'outside map', '2027-01-12':'  ' };
  assert.equal(nextEvent({}, date, now), null);
  assert.equal(nextEvent(invalid, date, now), null);
  assert.equal(nextEvent({...invalid, '2027-03-04':'later', '2027-01-20':'next'}, date, now).title, 'next');
});

test('the calendar counts today as one dot and changes at midnight in Japan', () => {
  assert.deepEqual(at('2026-12-17T14:59:59.999Z'), {
    remaining: 365, elapsed: 0, departureToday: false,
    nextMidnight: Date.parse('2026-12-17T15:00:00Z')
  });
  assert.equal(at('2026-12-17T15:00:00Z').remaining, 364);
  assert.equal(at('2027-06-17T12:00:00+09:00').remaining, 183);
});

test('one dot disappears per calendar day across the whole year', () => {
  let now = Date.parse('2026-12-17T00:00:00+09:00');
  for (let day = 0; day < 365; day++) {
    const state = countdown(date, now);
    assert.equal(state.elapsed, day);
    assert.equal(state.remaining, 365 - day);
    assert.equal(state.departureToday, false);
    assert.equal(countdown(date, state.nextMidnight - 1).remaining, state.remaining);
    now = state.nextMidnight;
  }
  assert.equal(now, Date.parse('2027-12-17T00:00:00+09:00'));
});

test('departure lasts one Japanese day, and the counter never goes negative', () => {
  assert.equal(at('2027-12-16T23:59:59+09:00').remaining, 1);
  assert.deepEqual(at('2027-12-17T00:00:00+09:00'), {
    remaining: 0, elapsed: 365, departureToday: true,
    nextMidnight: Date.parse('2027-12-18T00:00:00+09:00')
  });
  assert.equal(at('2027-12-17T23:59:59+09:00').departureToday, true);
  assert.equal(at('2027-12-18T00:00:00+09:00').departureToday, false);
  assert.equal(at('2028-02-29T12:00:00+09:00').remaining, 0);
});
