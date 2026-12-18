import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from './career-engine.js';
const state=JSON.parse(fs.readFileSync(new URL('../test-data/career-state.json',import.meta.url),'utf8'));
const fixtures=state.fixtures.filter(f=>f[11]===0&&f[9]==null&&f[7]>0&&f[8]>0&&f[7]!==f[8]);
const userFixtures=fixtures.filter(f=>f[7]===state.userTeamId||f[8]===state.userTeamId);
for(let i=0;i<12;i++) {
  const f=i<8?userFixtures[i]:fixtures[i*23];
  const liveCareer=E.createCareer(state), fastCareer=E.createCareer(state), options={seed:100+i,userTactic:i%5-2};
  const live=E.startMatch(liveCareer,f[0],options);
  while(!live.finished) {
    for(let n=0;n<(live.minute*7)%25;n++)E.advanceMatchTick(live);
    if(live.minute===43) {const resumed=E.restoreMatch(JSON.parse(JSON.stringify(live)));Object.assign(live,resumed);}
    E.stepMinute(live);
    const active=live.motion.players.map(p=>p.id).sort((a,b)=>a-b);
    assert.deepEqual(active,[...live.home.lineup,...live.away.lineup].map(p=>p.id).sort((a,b)=>a-b),'Engine handles substitutions/red cards without a renderer');
  }
  const fast=E.startMatch(fastCareer,f[0],options);while(!fast.finished)E.stepMinute(fast);
  assert.deepEqual(live.events,fast.events,'Frame scheduling must not change events');
  const result=E.finishMatch(liveCareer,live), quick=E.quickSim(fastCareer,f[0],options);
  assert.deepEqual(result,quick,'Quick Sim and live must produce identical goals and player lines');
}
console.log('Unified engine: 12 live/quick/headless comparisons, partial-frame checkpoints, home/away/CPU matches passed.');
