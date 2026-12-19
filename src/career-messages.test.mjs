import { existsSync as existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { loadStrings, readCareerMessages } from './career-messages.mjs';

const folder = process.argv[2] ?? fileURLToPath(new URL('../test-data/fixtures', import.meta.url));
if (!existsSync(folder)) { console.log('SKIP career-messages.test.mjs: fixture folder ' + folder + ' not found (payload_*.bin of the test saves, see TESTING.md)'); process.exit(0); }
const strings = await loadStrings();
const [a, b] = await Promise.all(['A', 'B'].map(async name =>
  readCareerMessages(await readFile(join(folder, 'payload_' + name + '.bin')), { strings })));
for (const [name, result] of [['A', a], ['B', b]]) {
  console.log(name, Object.fromEntries(Object.entries(result).map(([key, values]) => [key, values.length])));
  for (const list of [result.emails, result.social]) assert.equal(new Set(list.map(x => x.id)).size, list.length);
}
assert.equal(a.social.length, 30);
assert.equal(b.social.length, 30);
assert.equal(b.social.filter(x => !a.social.some(y => y.id === x.id)).length, 4);
assert.equal(b.social.filter(x => x.date === 20281122).length, 3);
assert.equal(a.emails.length, 29);
assert.equal(b.emails.length, 28);
assert.equal(a.chats.length, 57);
assert.deepEqual(a.chats, b.chats);
for (const result of [a, b]) {
  for (const post of result.social) {
    assert.ok(post.playerIds.every(id => id > 0 && id <= 300000));
  }
  for (const chat of result.chats) assert.ok(chat.playerId > 0 && chat.playerId <= 300000);
}
assert.ok(b.social.some(x => x.id === 3648 && x.playerIds.includes(277643)));
assert.ok(b.social.some(x => x.id === 3647 && x.teamIds.includes(605)));
console.log('New social IDs:', b.social.filter(x => !a.social.some(y => y.id === x.id)).map(x => [x.id, x.date, x.key]));
console.log('Latest emails:'); console.dir(b.emails.toSorted((x, y) => y.date - x.date || y.id - x.id).slice(0, 3), { depth: null });
console.log('Social 20281122:'); console.dir(b.social.filter(x => x.date === 20281122), { depth: null });
console.log('Chats:'); console.dir(b.chats.filter(x => x.answers.length).slice(-3), { depth: null });
console.log('Confidence: section tags, length-prefixed keys, email ID/date and social ID/date (except first), dated chat roles: high. Parameter types 09/0A and 0F/10: partial; other enum values, email read flag and first social date: unresolved. Named social IDs and chat group player: high on A/B. Chat ID is generated locally.');
