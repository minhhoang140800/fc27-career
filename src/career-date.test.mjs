import { existsSync as existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTrueDate, writeTrueDate } from './career-date.mjs';
import { readCareerDate } from './career-calendar.mjs';

const directory = process.argv[2] ?? fileURLToPath(new URL('../test-data/fixtures', import.meta.url));
if (!existsSync(directory)) { console.log('SKIP career-date.test.mjs: fixture folder ' + directory + ' not found (payload_*.bin of the test saves, see TESTING.md)'); process.exit(0); }
const cases = [
  ['D14', 20281121, 8680586, 20281120],
  ['A', 20281122, 8673041, 20281121],
  ['B', 20281123, 8670027, 20281122],
  ['C', 20281122, 8672730, 20281121],
  ['T', 20281122, 8673041, 20281127],
];

for (const [name, date, offset, calendarToday] of cases) {
  const original = readFileSync(join(directory, `payload_${name}.bin`));
  const result = readTrueDate(original);
  assert.deepEqual(result, { date, locations: [{ offset, encoding: 'u32le-yyyyMMdd' }] });
  assert.equal(readCareerDate(original).today, calendarToday);
  console.log(`${name}: ${date}; ${JSON.stringify(result.locations)}; confidence: high (5-save comparison); calendar today: ${calendarToday}`);

  const copy = Buffer.from(original);
  const target = 20300228;
  assert.equal(writeTrueDate(copy, target), 1);
  assert.equal(readTrueDate(copy).date, target);
  assert.equal(readCareerDate(copy).today, calendarToday);
  const expected = Buffer.from(original);
  expected.writeUInt32LE(target, offset);
  assert.ok(copy.equals(expected), 'Only verified date bytes may change');
  assert.throws(() => writeTrueDate(copy, 20300229), /Invalid Career date/);
  assert.ok(copy.equals(expected), 'Invalid write must leave the payload intact');
  assert.equal(writeTrueDate(copy, date), 1);
  assert.ok(copy.equals(original), 'Restoring the date must restore all bytes');

  // Simulate an arbitrary shift in the payload before the block.
  const shifted = Buffer.concat([Buffer.alloc(37), original]);
  assert.equal(readTrueDate(shifted).locations[0].offset, offset + 37);
  writeTrueDate(shifted, 20300228);
  assert.equal(readTrueDate(shifted).date, 20300228);
}

assert.throws(() => readTrueDate(Buffer.alloc(100)), /not found/);
console.log('All five payloads passed date detection, shifted-offset and in-memory write tests.');
