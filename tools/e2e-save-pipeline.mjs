// End-to-end check: save A -> phone engine (sim to the Atlético match + 1 day) -> journal -> new save -> re-read.
import fs from 'node:fs';
import path from 'node:path';
const ex = await import('./src/career-export.mjs');
const jr = await import('./src/career-journal.mjs');
const st = await import('./src/career-stats.mjs');
const cs = await import('./src/career-save.mjs');
const dt = await import('./src/career-date.mjs');
const E = await import('./mobile/career-engine.js');

const outDir = process.argv[2];
const A = ex.listCareerSaves().find((s) => s.file === 'CmMgrC20261218085639180');
const state = await ex.exportCareerState(A.path);
console.log('A date', state.date, 'next user fixture before:', JSON.stringify(E.nextUserFixture(E.createCareer(state))?.slice(0, 9)));
const career = E.createCareer(state);
const fx = E.advanceToNextMatch(career);
const res = E.quickSim(career, fx[0]);
E.advanceDay(career);
const journal = E.buildJournal(career);
console.log('played', fx[3], fx[7], res.homeGoals, '-', res.awayGoals, fx[8], '| journal date', journal.date, 'results', journal.results.length);
const before = st.readPlayerStats(cs.readCareerSave(A.path).payload);
const r = await jr.applyJournalToSave(A.path, journal, { outDir, userTeamId: 243, checkGame: false });
console.log(r.log.filter((l) => !/^trận/.test(l)).join('\n'));
const out = cs.readCareerSave(r.outPath);
const after = st.readPlayerStats(out.payload);
console.log('new save', path.basename(r.outPath), 'true date', dt.readTrueDate(out.payload).date, 'checksum', out.checksum);
// a player of the user's match: stats must have grown by exactly the match line
const userLines = journal.results.find((x) => x.fixture === fx[0]).players.filter((l) => l[1] === 243);
let ok = 0;
for (const l of userLines) {
  const k = (s) => s.playerId === l[0] && s.teamId === 243 && s.competitionId === fx[1];
  const b = before.find(k), a = after.find(k);
  if (a && (a.appearances - (b?.appearances || 0)) === 1 && (a.goals - (b?.goals || 0)) === l[3] && (a.assists - (b?.assists || 0)) === l[4]) ok++;
  else console.log('STAT MISMATCH', l, b && { app: b.appearances, g: b.goals, a: b.assists }, a && { app: a.appearances, g: a.goals, a: a.assists });
}
console.log('user players stats updated', ok, '/', userLines.length);
const st2 = await ex.exportCareerState(r.outPath);
const f2 = st2.fixtures.find((f) => f[0] === fx[0]);
console.log('fixture in new save', f2[9], '-', f2[10], 'status', f2[11], '| next user fixture now', JSON.stringify(E.nextUserFixture(E.createCareer(st2))?.slice(0, 9)));
fs.writeFileSync(path.join(outDir, 'e2e.json'), JSON.stringify({ file: path.basename(r.outPath), date: journal.date }));
