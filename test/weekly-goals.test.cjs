'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { weekOf, applyChanges, lessonClips } = require('../public/weekly-goals');
const { PetStore } = require('../lib/pet-store');
const { mountPetApi } = require('../lib/pet-api');

const launch = Date.parse('2026-12-17T00:00:00+09:00');
const secondWeek = Date.parse('2026-12-21T00:00:00+09:00');

test('the conversation plan starts this week and progresses every Monday in Japan', () => {
  const first = weekOf(launch);
  assert.equal(first.today, '2026-12-17');
  assert.equal(first.dates[0], '2026-12-14');
  assert.equal(first.dates[6], '2026-12-20');
  assert.match(first.preset, /フレーズ.*前半10本.*I'll pass.*AI/);
  assert.equal(weekOf(secondWeek - 1).preset, first.preset);
  assert.equal(weekOf(secondWeek).dates[0], '2026-12-21');
  assert.equal(weekOf(secondWeek, -1).preset, first.preset);
  assert.equal(weekOf(Date.parse('2027-01-01T12:00:00Z')).dates[0], '2026-12-28');
  const targets = Array.from({length: 27}, (_, i) => weekOf(launch + i * 7 * 86400000).preset);
  assert.equal(new Set(targets).size, 27);
  assert.ok(targets.every(s => s.includes('毎日') && s.length <= 80));
  assert.match(weekOf(Date.parse('2027-06-17T00:00:00+09:00')).preset, /15分間雑談/);
});

test('weekly links cover the active phrase and pattern collections once, then practice would have in context', () => {
  const vm = require('node:vm');
  const {readFileSync} = require('node:fs');
  const window = {};
  for (const file of ['relative-phrases', 'movie-study-data', 'real-shorts-data', 'real-shorts']) {
    vm.runInNewContext(readFileSync(require.resolve('../public/' + file + '.js'), 'utf8'), {window});
  }
  const lessons = Array.from({length: 27}, (_, offset) => weekOf(launch, offset).lesson);
  const clips = lesson => lessonClips(lesson, window.RealShorts.collection(lesson.work).scenes);
  for (const lesson of lessons) {
    if (lesson.category) {
      assert.ok(window.CONVERSATION_PHRASES.some(p => p.category === lesson.category));
    } else if (lesson.movie) {
      const scene = window.MOVIE_SCENES.find(s => s.id === lesson.sceneId);
      assert.equal(scene.work, 'Before Sunset');
      assert.ok(scene.captions.some(c => /I would have/i.test(c.en)));
    } else {
      assert.ok(clips(lesson).length > 0, lesson.text);
    }
  }
  for (const [start, end, work] of [[0, 2, 'idiom'], [2, 8, 'pattern']]) {
    const weeks = lessons.slice(start, end);
    assert.ok(weeks.every(lesson => clips(lesson).length === 10));
    const ids = weeks.flatMap(clips).map(c => c.id);
    assert.deepEqual(ids.sort(), Array.from(window.RealShorts.collection(work).scenes, c => c.id).sort());
    assert.equal(new Set(ids).size, ids.length);
  }
  assert.equal(clips(lessons[0])[0].title, "I'll pass.");
  assert.equal(clips(lessons[9])[0].title, 'What would you have done?');
  for (const lesson of lessons.slice(2, 8)) {
    const titles = clips(lesson).map(s => s.title);
    assert.ok(lesson.text.includes(titles[0].replace(/^\d+\s+/, '')));
    assert.equal(new Set(titles).size, 5);
    assert.ok(titles.every(title => titles.filter(t => t === title).length === 2));
  }
  for (const [index, form] of [[8, 'negative'], [9, 'question']]) {
    assert.equal(clips(lessons[index]).length, 10);
    assert.ok(clips(lessons[index]).every(c => c.form === form));
  }
});

test('only valid past or current calendar days and Monday goal keys are accepted', () => {
  for (const bad of [
    {goals: {'2026-12-17': '木曜'}}, {goals: {'2026-12-14': '  '}},
    {goals: {'2026-12-14': '英'.repeat(81)}}, {goals: {'2026-12-21': '未来'}},
    {days: {'2026-12-18': true}}, {days: {'2026-12-17': 'false'}},
    {days: {'2026-12-10': true}}, {days: {'constructor': true}}, {days: []}
  ]) {
    assert.throws(() => applyChanges(null, { goals: {}, days: {}, ...bad }, launch), {status: 400});
  }
  assert.throws(() => applyChanges(null, { goals: {}, days: {'2027-02-29': true} }, Date.parse('2027-03-10')), {status: 400});
});

test('goals and YES survive retries, weeks and reloads without crossing device identities', async t => {
  let now = launch;
  const records = new Map();
  const remote = {
    async load(id) { return structuredClone(records.get(id)); },
    async save(id, state) { records.set(id, structuredClone(state)); }
  };
  const store = new PetStore({remote, clock: () => now});
  const app = express();
  app.use(express.json());
  mountPetApi(app, { store, images: {}, designer: {external: true} });
  const server = await new Promise(resolve => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const id = 'weekly-goals-test-01';
  const url = 'http://127.0.0.1:' + server.address().port + '/api/pet/' + id + '/weekly-goals';
  const post = (changes, headers = {}) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ goals: {}, days: {}, ...changes })
  });
  const initial = await fetch(url);
  assert.equal(initial.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await initial.json(), {goals: {}, days: {}});
  const goals = {'2026-12-14': '毎日3つ声に出す'};
  const days = {'2026-12-17': true};
  assert.equal((await post({days}, {origin: 'https://example.org'})).status, 403);
  await Promise.all([post({goals}), post({days}), post({days})]);
  assert.equal((await post({days: {'2026-12-18': true}})).status, 400);
  assert.deepEqual(await (await fetch(url)).json(), {goals, days});
  const events = {'2027-01-19': '英会話の体験レッスン'};
  await store.transact(id, state => { state.calendarEvents = events; });
  assert.deepEqual(await (await fetch(url)).json(), {goals, days, events});
  assert.deepEqual(await (await post({days, events: {}})).json(), {goals, days, events});
  assert.deepEqual(await (await fetch(url.replace(id, 'weekly-goals-test-02'))).json(), {goals: {}, days: {}});
  now = secondWeek;
  const second = {'2026-12-21': '道を聞く'};
  await post({goals: second, days: {'2026-12-21': true}});
  await post({days: {'2026-12-17': false}});
  const restored = await new PetStore({remote, clock: () => now}).transact(id);
  assert.deepEqual(restored.calendarEvents, events);
  assert.deepEqual(restored.weeklyGoals, {goals: {...goals, ...second}, days: {'2026-12-21': true}});
  assert.equal(restored.totalSeconds, 0);
  assert.equal(restored.pets.length, 0);
});
