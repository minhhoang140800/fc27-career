import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from './career-engine.js';
import {createMotion,tickMotion} from './career-motion.js';
const state=JSON.parse(fs.readFileSync(new URL('../test-data/career-state.json',import.meta.url),'utf8'));
function spatial(match) {
  const ps=[];
  for(const side of [match.home,match.away]) {
    const used={};
    for(const p of side.lineup) {
      const i=used[p.group]=(used[p.group]||0)+1;
      const depth={GK:94,DEF:79,MID:65,FWD:53}[p.group];
      const x=p.group==='GK'?50:10+i*({DEF:18,MID:23,FWD:24}[p.group]||15);
      const y=side.user?depth:100-depth;
      ps.push({...p,user:side.user,gk:p.group==='GK',left:x,top:y,baseLeft:x,baseTop:y});
    }
  }
  return createMotion(ps,match.seed);
}
// Continuous motion must remain bounded, travel through space and resume deterministically.
const c=E.createCareer(state), fx=E.advanceToNextMatch(c), m=E.startMatch(c,fx[0],{seed:456});
m.motion=spatial(m);
let previous=structuredClone(m.motion),maxStep=0;
for(let i=0;i<800;i++) {
  tickMotion(m.motion,.1);
  for(const p of m.motion.players) {assert(Number.isFinite(p.left)&&Number.isFinite(p.top));assert(p.left>=3&&p.left<=97&&p.top>=3&&p.top<=97);const old=previous.players.find(x=>x.id===p.id);if(m.motion.action!=='goal' && m.motion.hold<=0 && !m.motion.restart)maxStep=Math.max(maxStep,Math.hypot(p.left-old.left,p.top-old.top));}
  previous=structuredClone(m.motion);
}
assert(m.motion.stats.passes>4 && m.motion.stats.carries>0);
const a=structuredClone(m.motion), b=JSON.parse(JSON.stringify(m.motion));
for(let i=0;i<100;i++){tickMotion(a,.1);tickMotion(b,.1);}assert.deepEqual(a,b);
console.log('Motion actions:',m.motion.stats);
// A saved match resumes to the same outcome, including substitutions and RNG state.
m.motion=spatial(m);
for(let i=0;i<30;i++)E.stepMinute(m);
const restored=E.restoreMatch(JSON.parse(JSON.stringify(m)));
while(!m.finished)E.stepMinute(m);
while(!restored.finished)E.stepMinute(restored);
assert.equal(restored.homeGoals,m.homeGoals);assert.equal(restored.awayGoals,m.awayGoals);assert.deepEqual(restored.events,m.events);
const result=E.finishMatch(c,m);assert.equal(E.finishMatch(c,m),result,'Idempotent match completion');
assert.equal(result.homeGoals,m.events.filter(e=>e.type==='goal'&&e.teamId===m.home.teamId).length);
assert.equal(result.awayGoals,m.events.filter(e=>e.type==='goal'&&e.teamId===m.away.teamId).length);
// Missing budget cannot silently mint money or accept a purchase.
const noBudget=E.createCareer({...state,budget:null});assert.equal(noBudget.progress.budget,null);assert(E.bid(noBudget,state.players.find(p=>p[2]!==state.userTeamId)[0],0).rejected);
assert.equal(E.advanceDay(noBudget).date,state.date,'Do not advance past an unplayed match');
// Save-writing remains disabled in both applications.
assert.match(fs.readFileSync(new URL('../src/main.js',import.meta.url),'utf8'),/const CAREER_WRITEBACK_ENABLED = false/);
assert.match(fs.readFileSync(new URL('./career-ui.js',import.meta.url),'utf8'),/const WRITEBACK_ON = false/);
console.log('Parallel Career: deterministic checkpoint, spatial goals, budget and writeback guards passed. Score:',m.homeGoals,m.awayGoals);
let totalGoals=0,totalShots=0;
for(let seed=1;seed<=30;seed++) {
  const match=E.startMatch(E.createCareer(state),fx[0],{seed}); match.motion=spatial(match);
  while(!match.finished) E.stepMinute(match);
  totalGoals+=match.homeGoals+match.awayGoals;totalShots+=match.home.shots+match.away.shots;
}
console.log('30 spatial matches:',{goalsPerMatch:totalGoals/30,shotsPerMatch:totalShots/30});
assert(totalGoals/30>=1 && totalGoals/30<=5,'Spatial scoring outside a playable range');
