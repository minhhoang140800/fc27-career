import { existsSync as existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readCondition, writeCondition } from './career-condition.mjs';

const directory = process.env.CAREER_CONDITION_FIXTURES ??
  fileURLToPath(new URL('../test-data/fixtures', import.meta.url));
if (!existsSync(directory)) { console.log('SKIP career-condition.test.mjs: fixture folder ' + directory + ' not found (payload_*.bin of the test saves, see TESTING.md)'); process.exit(0); }
const load = name => readFileSync(join(directory, 'payload_' + name + '.bin'));
const starters = new Set([
  192119, 235212, 256196, 251517, 268889, 239053, 241637, 252371, 271421, 231747, 238794
]);
// 26 IDs from the Real (243) manager roster in D14/A/B.
const roster = [
  192119, 278339, 256196, 268889, 239053, 252371, 271421, 231747, 238794,
  270964, 251517, 241637, 236772, 78012, 71305, 275324, 272505, 264309,
  243952, 70967, 71178, 235212, 75605, 246863, 270531, 270673
];
const saves = Object.fromEntries(['D14', 'A', 'B'].map(name => [name, load(name)]));
const results = Object.fromEntries(Object.entries(saves)
  .map(([name, payload]) => [name, readCondition(payload, roster)]));

const mean = ids => map => ids.reduce((sum, id) => sum + map.get(id).fitness, 0) / ids.length;
const startingMean = mean([...starters]);
const reserveMean = mean(roster.filter(id => !starters.has(id)));

test('Real Madrid: 26 players across D14, A and B', () => {
  const rows = roster.map(id => {
    const row = { playerId: id, starter: starters.has(id) };
    for (const [name, map] of Object.entries(results)) {
      const condition = map.get(id);
      for (const field of ['fitness', 'morale', 'form']) {
        assert.ok(Number.isInteger(condition[field]) && condition[field] >= 0 && condition[field] <= 100);
      }
      row[name + ' fitness/morale/form/injury'] = [
        condition.fitness, condition.morale, condition.form,
        condition.injury?.type ?? '-'
      ].join('/');
    }
    return row;
  });
  console.table(rows);
  for (const [name, map] of Object.entries(results)) {
    assert.equal(map.size, 26);
    console.log(name, 'starters:', startingMean(map).toFixed(2),
      'non-starters:', reserveMean(map).toFixed(2));
  }
  assert.ok(startingMean(results.A) < reserveMean(results.A));
  assert.ok(startingMean(results.A) < startingMean(results.D14));
  assert.ok(startingMean(results.B) > startingMean(results.A));
  for (const id of roster) {
    assert.ok(results.B.get(id).fitness >= results.A.get(id).fitness);
  }
  assert.ok([...starters].filter(id => results.A.get(id).fitness <
    results.D14.get(id).fitness).length >= 7);
});

test('Courtois reference: form Poor, morale Happy and high energy', () => {
  const { fitness, morale, form } = results.A.get(192119);
  assert.equal(fitness, 91);
  assert.equal(morale, 84);
  assert.equal(form, 60);
  // User-supplied category anchors: these intervals are approximate.
  assert.ok(form >= 50 && form < 65, 'Poor');
  assert.ok(morale >= 75 && morale < 95, 'Happy');
  assert.ok(fitness >= 90, 'high energy, compatible with Sharp');
  console.log('Courtois:', { fitness, morale, form },
    'Poor/Happy; Sharp is compatible with high energy but its separate UI enum is unverified.');
});

test('active injury type is corroborated by named injury events', () => {
  // A new injury in B (type 49), absent in A. 238744 recovered by B.
  const a = readCondition(saves.A, [277537, 238744]);
  const b = readCondition(saves.B, [277537, 238744]);
  assert.equal(a.get(277537).injury, null);
  assert.deepEqual(b.get(277537).injury, { type: 49 });
  assert.deepEqual(a.get(238744).injury, { type: 79 });
  assert.equal(b.get(238744).injury, null);
  for (const [name, id, type] of [['A', 238744, 79], ['B', 277537, 49]]) {
    const pattern = Buffer.concat([
      Buffer.from('InjuryName'), Buffer.from([type, 0, 0, 0, 1, 8, 0, 0, 0]),
      Buffer.from('PlayerID'), Buffer.alloc(4)
    ]);
    pattern.writeUInt32LE(id, pattern.length - 4);
    assert.ok(saves[name].includes(pattern));
  }
});

test('write modifies only the explicit fitness byte; skips unknown positions', () => {
  const edited = Buffer.from(saves.A);
  assert.deepEqual(writeCondition(edited, 192119, { fitness: 77, morale: 20 }),
    { written: ['fitness'], skipped: ['morale'] });
  assert.equal(readCondition(edited, [192119]).get(192119).fitness, 77);
  assert.equal(readCondition(edited, [192119]).get(192119).morale, 84);
  let changed = 0;
  for (let i = 0; i < edited.length; i++) if (edited[i] !== saves.A[i]) changed++;
  assert.equal(changed, 1);
  assert.deepEqual(writeCondition(edited, 0xffffffff, { fitness: 50 }),
    { written: [], skipped: ['fitness'] });
  assert.throws(() => writeCondition(edited, 192119, { fitness: 101 }));
  assert.throws(() => readCondition(Buffer.alloc(100)));
});

test('default IDs, sparse fitness and relocated sections', () => {
  const all = readCondition(saves.A);
  assert.ok(all.size > 2000);
  assert.equal(all.get(278339).fitness, 100);
  assert.equal(all.get(278339).confidence.fitness, 'inferred');
  assert.equal(readCondition(saves.A, [0xffffffff]).get(0xffffffff).fitness, null);
  for (const name of ['C', 'T']) {
    const map = readCondition(load(name), [192119]);
    assert.deepEqual(map.get(192119), results.A.get(192119));
  }
});
