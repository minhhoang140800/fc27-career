import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from './career-engine.js';
import { discoverLeagues, roundRobin, generateSeason } from './career-season.js';
const sample=JSON.parse(fs.readFileSync(new URL('../test-data/career-state.json',import.meta.url),'utf8'));
const original=JSON.stringify(sample);
const c=E.createCareer(sample), leagues=discoverLeagues(c);
assert(leagues.some(l=>l.group===1424&&l.teams.length===20&&l.legs===2));
assert(!leagues.some(l=>l.group===179),'Swiss Champions League is not a round robin');
for(const n of [8,15,18,20,22,24]) {
  const teams=Array.from({length:n},(_,i)=>i+1), rounds=roundRobin(teams,2), pairs=new Map();
  for(const round of rounds) {const today=new Set();for(const [a,b] of round){assert(!today.has(a)&&!today.has(b));today.add(a);today.add(b);const k=a+':'+b;pairs.set(k,(pairs.get(k)||0)+1);}}
  assert.equal(pairs.size,n*(n-1));assert([...pairs.values()].every(v=>v===1));
}
assert.throws(()=>E.rolloverSeason(c),/chưa hoàn tất/);
c.activeMatch={minute:5};assert(!E.seasonStatus(c).ready);delete c.activeMatch;
// Exercise a complete two-season career, including real simulated results and stats.
const league={group:1,comp:1,teams:Array.from({length:8},(_,i)=>i+1),legs:2};
const generated=generateSeason([league],2028,1,1);
const teams=league.teams.map(id=>[id,'Club '+id,1,75,25]);
const players=[];for(const team of teams)for(let i=0;i<18;i++){const group=i===0?'GK':i<6?'DEF':i<12?'MID':'FWD';players.push([team[0]*100+i,'Player '+team[0]+'-'+i,team[0],{GK:'GK',DEF:'CB',MID:'CM',FWD:'ST'}[group],group,22,75,85,i+1,2032,0,team[0],0,100,70,70,0]);}
const small=E.createCareer({version:1,date:20280804,userTeamId:1,userTeamName:'Club 1',save:{file:'test',sha1:'test'},teams,players,fixtures:generated.fixtures,standings:generated.standings,compNames:{1:'Test League'},stats:{},budget:5000000});
small.progress.budget=5000000; // explicit custom Career budget
const startIds=new Set(small.fixtures.map(f=>f[0]));
for(let season=0;season<2;season++) {
  for(const f of small.fixtures) {small.progress.date=f[3];E.quickSim(small,f[0]);}
  assert(E.seasonStatus(small).ready);
  if(season===0 && process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify({format:'career-deck',version:1,career:small}));
  const beforeBudget=small.progress.budget;
  const summary=E.rolloverSeason(small);
  const table=summary.summary.tables[1];
  assert(table.every(r=>r[3]+r[4]+r[5]===14));
  assert.equal(table.reduce((n,r)=>n+r[6],0),table.reduce((n,r)=>n+r[7],0));
  assert(Object.keys(summary.summary.stats).length>0);
  assert.equal(small.progress.date,(2029+season)*10000+701);
  assert.equal(small.fixtures.length,56);assert(small.standings.every(r=>r.slice(3).every(v=>v===0)));
  assert.equal(Object.keys(small.stats).length,0);assert.equal(small.progress.budget,beforeBudget);
  assert(small.fixtures.every(f=>!startIds.has(f[0])));small.fixtures.forEach(f=>startIds.add(f[0]));
  assert.equal(small.players[0][5],23+season);assert.equal(small.players[0][13],100);
  assert.equal(E.loadCareer(JSON.parse(JSON.stringify(small))).season.year,2029+season);
}
assert.equal(small.seasonHistory.length,2);assert.equal(small.writebackCompatible,false);
assert.equal(small.base.sha1,'test');assert(E.nextUserFixture(small));
assert.equal(JSON.stringify(sample),original,'Never mutate source save data');
console.log('Season tests: complete 2-season simulation, summaries, reset, schedules 8–24 teams and rollover guards passed.');
