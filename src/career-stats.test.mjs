import { existsSync as existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readPlayerStats, addMatchStats } from './career-stats.mjs';
import { readCareerSections } from './career-sections.mjs';

const fixtureDir = process.env.CAREER_STATS_FIXTURES ??
  fileURLToPath(new URL('../test-data/fixtures', import.meta.url));
if (!existsSync(fixtureDir)) { console.log('SKIP career-stats.test.mjs: fixture folder ' + fixtureDir + ' not found (payload_*.bin of the test saves, see TESTING.md)'); process.exit(0); }
const load = (name) => readFileSync(join(fixtureDir, `payload_${name}.bin`));
const key = (r) => `${r.playerId}/${r.teamId}/${r.competitionId}`;
const index = (records) => new Map(records.map((record) => [key(record), record]));
const A = load('A');
const D14 = load('D14');
const statsA = readPlayerStats(A);
const statsD14 = readPlayerStats(D14);
const byKey = index(statsA);

test('save A season totals against Live Editor TSV, then verify save T and shifted save B', () => {
  const statsT = index(readPlayerStats(load('T')));
  const statsB = index(readPlayerStats(load('B')));
  assert.notEqual(statsB.get('231747/243/135').offset, byKey.get('231747/243/135').offset);
  const fields = ['appearances', 'goals', 'assists', 'yellow', 'red', 'cleanSheets'];
  const rows = readFileSync(join(fixtureDir, 'live_T_0937.tsv'), 'utf8')
    .split(/\r?\n/).filter((line) => line.startsWith('S\t'));
  let matched = 0;
  let matchedB = 0;
  const mismatches = [];
  for (const row of rows) {
    const [, playerId, teamId, competitionId, competition, appearances,
      goals, assists, ratingTotal, yellow, red, cleanSheets] = row.split('\t');
    const expected = { appearances: +appearances, goals: +goals, assists: +assists,
      yellow: +yellow, red: +red, cleanSheets: +cleanSheets };
    const id = `${playerId}/${teamId}/${competitionId}`;
    const a = byKey.get(id);
    const t = statsT.get(id);
    if (a && fields.every((field) => a[field] === expected[field])) {
      matched++;
    } else {
      mismatches.push({ id, competition, expected, actual: a &&
        Object.fromEntries(fields.map((field) => [field, a[field]])) });
    }
    assert.ok(t, `Missing T record ${id}`);
    assert.equal(t.ratingTotal, +ratingTotal, `Rating T ${id}`);
    assert.ok(a, `Missing A record ${id}`);
    const b = statsB.get(id);
    assert.ok(b, `Missing B record ${id}`);
    if (fields.every((field) => b[field] === a[field])) matchedB++;
    assert.equal(a.ratingTotal, +ratingTotal, `Rating A ${id}`);
    for (const field of fields) assert.equal(t[field], a[field], `${id} ${field}`);
  }
  const percentage = 100 * matched / rows.length;
  console.log(`A vs Live Editor: ${matched}/${rows.length} (${percentage.toFixed(2)}%) complete matches`);
  console.log('Mismatch examples:', mismatches.slice(0, 5));
  assert.ok(rows.length > 0 && percentage >= 95);
  console.log(`Shifted B (advanced one day): ${matchedB}/${rows.length} same totals as A`);
  assert.ok(matchedB / rows.length >= 0.95);
  assert.equal(statsA.length, byKey.size);
  const mbappe = byKey.get('231747/243/135');
  assert.deepEqual([mbappe.appearances, mbappe.goals, mbappe.assists], [5, 5, 1]);
  assert.equal(mbappe.ratingTotal, 366);
});

test('update two existing players and create a new competition record in a vacant slot', () => {
  const payload = Buffer.from(A);
  const first = byKey.get('231747/243/135');
  const second = statsA.find((r) => r.teamId === 243 && r.competitionId === 135 &&
    r.playerId !== first.playerId && r.appearances > 0);
  const records = [
    { playerId: first.playerId, teamId: first.teamId, competitionId: first.competitionId,
      date: 20281125, minutes: 90, goals: 2, assists: 1, yellow: 1, red: 0,
      rating: 85, cleanSheet: true, position: 25 },
    { playerId: second.playerId, teamId: second.teamId, competitionId: second.competitionId,
      date: 20281125, minutes: 45, goals: 0, assists: 2, yellow: 0, red: 1,
      rating: 72, cleanSheet: false, position: 10 },
  ];
  // Use the same second player with an otherwise unused competition key.
  const newRecord = { ...records[1], competitionId: 2047, red: 0 };
  assert.ok(!byKey.has(key(newRecord)));
  assert.equal(addMatchStats(payload, [...records, newRecord]), payload);
  assert.equal(payload.length, A.length);
  const after = index(readPlayerStats(payload));
  assert.equal(after.size, byKey.size + 1);
  const changedOffsets = [];
  for (const record of [...records, newRecord]) {
    const before = byKey.get(key(record));
    const updated = after.get(key(record));
    assert.ok(updated);
    changedOffsets.push(updated.offset);
    const changes = { appearances: 1, minutes: record.minutes, goals: record.goals,
      assists: record.assists, yellow: record.yellow, red: record.red,
      ratingTotal: record.rating, cleanSheets: Number(record.cleanSheet) };
    for (const [field, increase] of Object.entries(changes)) {
      assert.equal(updated[field], (before?.[field] ?? 0) + increase, field);
    }
    for (const field of ['motm', 'saves', 'goalsConceded']) {
      assert.equal(updated[field], before?.[field] ?? 0);
    }
    assert.equal(updated.recentMatches.length, 5);
    assert.deepEqual(updated.recentMatches.at(-1), {
      date: record.date, minutes: record.minutes, rating: record.rating,
      goals: record.goals, position: record.position,
    });
    if (before) {
      assert.equal(updated.offset, before.offset);
      assert.deepEqual(updated.recentMatches.slice(0, 4), before.recentMatches.slice(1));
    } else {
      assert.ok(updated.recentMatches.slice(0, 4).every((match) => match.date === 0));
      assert.equal(A.readUIntLE(updated.offset + 2, 6), 0);
    }
  }
  const restored = Buffer.from(payload);
  for (const offset of changedOffsets) A.copy(restored, offset, offset, offset + 64);
  assert.ok(restored.equals(A), 'Unrelated bytes changed');
  for (const [id, before] of byKey) {
    if (!records.some((record) => key(record) === id)) assert.deepEqual(after.get(id), before);
  }

  // Rejected batch must leave the payload byte-for-byte intact.
  const unchanged = Buffer.from(payload);
  assert.throws(() => addMatchStats(payload, [records[0], { ...records[1], date: 20281131 }]),
    /Invalid match date/);
  assert.ok(payload.equals(unchanged));
});

test('D14 to A: Milano vs Real on 21 November added the newest match', () => {
  const sections = readCareerSections(A);
  const fixture = sections.fixtures.find((f) => f.date === 20281121 &&
    f.competitionId === 135 && f.played && (f.home.teamId === 243 || f.away.teamId === 243));
  assert.ok(fixture, 'Milano–Real fixture not found');
  const teams = new Set([fixture.home.teamId, fixture.away.teamId]);
  const prior = index(statsD14);
  const participants = statsA.filter((r) => teams.has(r.teamId) &&
    r.competitionId === fixture.competitionId &&
    r.appearances === (prior.get(key(r))?.appearances ?? 0) + 1);
  assert.ok(participants.length >= 22);
  for (const player of participants) {
    const before = prior.get(key(player));
    const latest = player.recentMatches.at(-1);
    assert.equal(latest.date, 20281121);
    assert.equal(latest.minutes, player.minutes - (before?.minutes ?? 0));
    assert.equal(latest.rating, player.ratingTotal - (before?.ratingTotal ?? 0));
    assert.equal(latest.goals, player.goals - (before?.goals ?? 0));
    if (before) assert.notEqual(before.recentMatches.at(-1).date, latest.date);
  }
  console.log(`Milano–Real: ${participants.length} players with new recentMatches date 20281121`);
  console.log('Mbappe newest:', byKey.get('231747/243/135').recentMatches.at(-1));
});
