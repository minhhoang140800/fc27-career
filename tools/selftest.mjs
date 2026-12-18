// End-to-end self test on the sample save in test-data/ (no game, no GitHub needed):
// save -> decode -> date / standings / fixtures / line-up / season stats / messages -> career-state.json,
// then the phone engine plays a match on that state. Values below were checked against the game and Live Editor
// for save CmMgrC20261214005700013 ("Minh Hoang Daniel", Real Madrid, 21/11/2028).
//   node tools/selftest.mjs [path/to/CmMgrC... save] [path/to/overlay_live.tsv]
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const savePath = process.argv[2] ?? here('../test-data/CmMgrC20261214005700013');
const liveFile = process.argv[3] ?? here('../test-data/overlay_live.tsv');
const golden = !process.argv[2]; // exact values only for the bundled sample
if (!existsSync(savePath)) { console.error('Save not found: ' + savePath); process.exit(1); }

const { exportCareerState } = await import('../src/career-export.mjs');
const t0 = Date.now();
const s = await exportCareerState(savePath, { liveFile });
console.log(`export: ${Date.now() - t0} ms • ${s.userTeamName} • ${s.date} • ${s.players.length} players`);

assert.ok(s.userTeamId > 0 && s.players.length > 1000 && s.teams.length > 100);
assert.ok(s.standings.length > 0 && s.fixtures.length > 0);
assert.equal(s.lineup?.slots?.length, 11, 'line-up of the user club');
assert.ok(Object.keys(s.stats).length > 0, 'season stats of the user players');
// messages must be readable: no raw ids / emoji markup / placeholders left
for (const k of ['emails', 'chats', 'social']) {
  for (const m of s.messages[k]) {
    const text = [m.subject, m.body, m.message, m.text].filter(Boolean).join(' ');
    assert.ok(!/\^cmEmoji|%\d+s/.test(text), `${k}: raw markup in "${text.slice(0, 80)}"`);
  }
}
if (golden) {
  assert.equal(s.date, 20281121);
  assert.equal(s.userTeamName, 'Real Madrid');
  assert.equal(s.lineup.formation, '4-2-1-3');
  assert.deepEqual(s.stats[231747].slice(0, 4), [11, 783, 10, 3]); // Mbappé: apps, minutes, goals, assists
  assert.equal(s.standings.length, 5743);
  assert.equal(s.fixtures.length, 5698);
  assert.ok(s.messages.social.some((m) => /Daniel Bîrligea was the hat-trick hero as Al Shabab beat Al Kholood/.test(m.text)));
}

// phone engine on the exported state
const E = await import('../mobile/career-engine.js');
const C = E.createCareer(s);
const fx = E.advanceToNextMatch(C);
assert.ok(fx, 'next user fixture');
const M = E.startMatch(C, fx[0], { userTactic: 1, seed: 1234 });
while (!M.finished) E.stepMinute(M);
const r = E.finishMatch(C, M);
assert.ok(r.homeGoals >= 0 && r.awayGoals >= 0 && r.players.length >= 22);
console.log(`match: ${s.teams.find((t) => t[0] === fx[7])[1]} ${r.homeGoals}-${r.awayGoals} ${s.teams.find((t) => t[0] === fx[8])[1]}`);
console.log('selftest OK');
