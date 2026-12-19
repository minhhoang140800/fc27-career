import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createMotion,tickMotion} from './career-motion.js';
import {SKILL_KEYS,unpackSkills} from './career-skills.js';
import {normalizeTactics,rolesFor,POSITION_CODES} from './career-tactics.js';
import * as E from './career-engine.js';
const player=(id,user,group,left,top)=>({id,name:String(id),user,group,role:group,slotPosition:group==='GK'?'GK':group==='DEF'?'CB':group==='MID'?'CM':'ST',gk:group==='GK',ovr:80,fitness:100,left,top,baseLeft:left,baseTop:top,vx:0,vy:0,skills:Object.fromEntries(SKILL_KEYS.map(k=>[k,75])),skillSource:'save'});
const squad=()=>[player(1,true,'GK',50,92),player(2,true,'DEF',22,76),player(3,true,'MID',70,60),player(4,true,'FWD',50,48),player(5,false,'GK',50,8),player(6,false,'DEF',30,24),player(7,false,'MID',70,40),player(8,false,'FWD',50,52)];
const make=(seed=1)=>createMotion(squad(),seed);
const run=(s,n,tactic=0)=>{for(let i=0;i<n;i++)tickMotion(s,.1,tactic);};
const get=(s,id)=>s.players.find(p=>p.id===id);
// Same OVR, different physical attributes: motion itself must change.
{
 const fast=make(),slow=structuredClone(fast);
 for(const s of [fast,slow]){s.owner=1;s.decision=100;s.protectedUntil=100;const p=get(s,3);p.left=20;p.top=80;}
 Object.assign(get(fast,3).skills,{sprintspeed:99,acceleration:99});Object.assign(get(slow,3).skills,{sprintspeed:20,acceleration:20});
 const origin={left:20,top:80};run(fast,8);run(slow,8);
 const travel=p=>Math.hypot(p.left-origin.left,p.top-origin.top);
 assert(travel(get(fast,3))>travel(get(slow,3))*1.25,'Pace and acceleration must affect actual travel at equal OVR');
}
// A strong finisher creates a better strike against the same keeper; GK skills reduce it.
function attempt(finishing=75,keeping=75,seed=10){
 const s=make(seed),p=get(s,4);p.left=50;p.top=18;Object.assign(p.skills,{finishing,composure:finishing});
 Object.assign(get(s,5).skills,{gkreflexes:keeping,gkdiving:keeping,gkpositioning:keeping});
 s.owner=4;s.ball={left:50,top:18};s.decision=0;s.protectedUntil=100;tickMotion(s,.1);return s;
}
assert(attempt(95).flight.xG>attempt(35).flight.xG);
assert(attempt(75,95).flight.xG<attempt(75,35).flight.xG);
{
 let strongGoals=0,weakGoals=0;
 for(let seed=1;seed<=100;seed++){
  const strong=attempt(95,75,seed*8000),weak=attempt(35,75,seed*8000);
  run(strong,10);run(weak,10);strongGoals+=strong.events.some(e=>e.type==='goal');weakGoals+=weak.events.some(e=>e.type==='goal');
 }
 assert(strongGoals>weakGoals,'Finishing must change completed goals, not only an on-screen rating');
}
// Pass speed and accuracy respond to shortpassing at equal OVR/vision.
{
 let accurate=0,inaccurate=0,samples=0;
 for(let seed=1;seed<=30;seed++){
  const good=make(seed),bad=structuredClone(good);
  for(const s of [good,bad]){
   s.owner=3;s.decision=0;s.protectedUntil=100;const p=get(s,3);p.left=50;p.top=55;
   get(s,7).left=54;get(s,7).top=55;get(s,4).left=55;get(s,4).top=45;
  }
  Object.assign(get(good,3).skills,{shortpassing:99,longpassing:99});Object.assign(get(bad,3).skills,{shortpassing:10,longpassing:10});
  tickMotion(good,.1);tickMotion(bad,.1);
  if(good.flight?.kind!=='pass'||bad.flight?.kind!=='pass')continue;
  const error=s=>{const p=get(s,s.flight.to);return Math.hypot(s.flight.target.left-(p.left+p.vx*.3),s.flight.target.top-(p.top+p.vy*.3));};
  accurate+=error(good);inaccurate+=error(bad);samples++;assert(good.flight.speed>bad.flight.speed);
 }
 assert(samples>10);assert(inaccurate>accurate+5,'Poor passing must produce dispersed destinations');
}
// Tackles are contests of defensive skill versus ball protection, independent of OVR.
{
 let strong=0,weak=0;
 for(let seed=1;seed<=400;seed++){
  for(const [quality,label] of [[95,'strong'],[15,'weak']]){
   const s=make(seed*14000);s.owner=3;s.decision=100;s.protectedUntil=0;
   Object.assign(get(s,3),{left:50,top:55});Object.assign(get(s,7),{left:51,top:55});
   Object.assign(get(s,7).skills,{standingtackle:quality,interceptions:quality,strength:quality});
   tickMotion(s,.1);if(s.stats.tackles){if(label==='strong')strong++;else weak++;}
  }
 }
 assert(strong>weak*1.5,'Skilled tacklers should win more of the same duels');
}
// Role assignments change off-ball positioning, while defenders keep their line.
{
 const forward=make(),falseNine=structuredClone(forward);
 for(const s of [forward,falseNine]){s.owner=1;s.decision=100;s.protectedUntil=100;}
 get(forward,4).duty='advancedForward';get(falseNine,4).duty='falseNine';run(forward,50);run(falseNine,50);
 assert(get(forward,4).top<get(falseNine,4).top-10,'False nine must drop off instead of waiting on the last line');
 const overlap=make(),inverted=structuredClone(overlap);
 for(const s of [overlap,inverted]){s.owner=1;s.decision=100;s.protectedUntil=100;get(s,2).left=get(s,2).baseLeft=84;}
 get(overlap,2).duty='wingback';get(inverted,2).duty='invertedFullback';run(overlap,50);run(inverted,50);
 assert(get(overlap,2).left>get(inverted,2).left+12,'Inverted fullback must occupy an inside lane');
}
// Width and line height are independent controls. High press and low stamina cost energy.
{
 const wide=make(),narrow=structuredClone(wide);
 for(const s of [wide,narrow]){s.owner=1;s.decision=100;s.protectedUntil=100;}
 run(wide,50,{user:{width:95,lineHeight:90},other:0});run(narrow,50,{user:{width:15,lineHeight:10},other:0});
 assert(get(wide,2).left<get(narrow,2).left-5);assert(get(wide,2).top<get(narrow,2).top-5);
 const strong=make(),weak=structuredClone(strong);
 for(const s of [strong,weak]){s.owner=1;s.decision=100;s.protectedUntil=100;}
 get(strong,3).skills.stamina=95;get(weak,3).skills.stamina=20;run(strong,100,{user:{pressing:'low'},other:0});run(weak,100,{user:{pressing:'high'},other:0});
 assert(get(strong,3).fitness>get(weak,3).fitness+ .5);
}
// Aerial contest quality controls who receives a cross.
{
 let wins=0;
 for(let seed=1;seed<=100;seed++){
  const s=make(seed*8000);s.owner=null;s.ball={left:50,top:18};
  Object.assign(get(s,4),{left:50,top:17.8});Object.assign(get(s,6),{left:50.3,top:17.7});
  Object.assign(get(s,4).skills,{headingaccuracy:99,jumping:99,strength:99});Object.assign(get(s,6).skills,{headingaccuracy:15,jumping:15,strength:15});
  s.flight={kind:'pass',lofted:true,from:3,to:4,user:true,target:{left:50,top:17},speed:30,travel:20,length:21};
  tickMotion(s,.1);wins+=s.owner===4;
 }
 assert(wins>90,'Strong aerial player must win repeated matched crosses');
}
const state=JSON.parse(fs.readFileSync(process.argv[2]||new URL('../test-data/career-state.json',import.meta.url)));
{
 const c=E.createCareer(state),f=E.nextUserFixture(c),m=E.startMatch(c,f[0],{seed:123,tactics:{buildUp:'counter',pressing:'high',width:80,lineHeight:75,tempo:70}});
 const slots=structuredClone(c.lineup.slots),i=slots.findIndex(s=>rolesFor(POSITION_CODES[s.posId]).includes('insideForward'));
 assert(i>=0);slots[i].instruction='insideForward';assert(E.setMatchPositions(m,slots));
 const side=m[m.userSide],incoming=side.bench[0],out=slots[i].playerid;
 assert(E.substitute(m,out,incoming.id));
 assert.equal(m.motion.players.find(p=>p.id===incoming.id).duty,'insideForward');
 assert.deepEqual(m.motion.players.find(p=>p.id===incoming.id).skills,unpackSkills(c.players.find(p=>p[0]===incoming.id)[17],c.skillSchema));
 for(let n=0;n<100;n++)E.advanceMatchTick(m);E.stepMinute(m);
 const second=side.lineup.find(p=>p.id!==incoming.id&&p.group!=='GK'),reserve=side.bench[0];
 assert(E.substitute(m,second.id,reserve.id));assert(side.used.find(p=>p.id===second.id).workTime>0,'Substituted players retain the workload already incurred');
 const restored=E.restoreMatch(JSON.parse(JSON.stringify(m)));
 while(!m.finished)E.stepMinute(m);while(!restored.finished)E.stepMinute(restored);
 assert.deepEqual(m.events,restored.events);assert.deepEqual(m.motion,restored.motion);
 assert.equal(m[m.userSide].tactics.buildUp,'counter');
 const active=m.motion.players.find(p=>p.user&&p.skills?.sprintspeed);
 assert(active);assert.equal(active.skillSource,'save');
 assert.equal(normalizeTactics({width:999,lineHeight:-30,tempo:NaN}).width,100);assert.equal(normalizeTactics({lineHeight:-30}).lineHeight,0);
}
{
 const legacy=structuredClone(state);delete legacy.skillSchema;for(const p of legacy.players)p.length=17;
 const c=E.createCareer(legacy),m=E.startMatch(c,E.nextUserFixture(c)[0],{seed:17});
 assert(m.motion.players.every(p=>p.skillSource==='estimated'));
 for(let n=0;n<10;n++)E.stepMinute(m);
 assert(m.motion.players.every(p=>Number.isFinite(p.left)&&Number.isFinite(p.top)&&Number.isFinite(p.fitness)));
}
{
 const totals={short:{distance:0,passes:0},counter:{distance:0,passes:0}},c=E.createCareer(state),f=E.nextUserFixture(c);
 for(let seed=1;seed<=8;seed++)for(const buildUp of ['short','counter']){
   const m=E.startMatch(c,f[0],{seed,tactics:{buildUp}});while(!m.finished)E.stepMinute(m);
   totals[buildUp].distance+=m.motion.stats.passDistance;totals[buildUp].passes+=m.motion.stats.passes;
 }
 assert(totals.short.distance/totals.short.passes<totals.counter.distance/totals.counter.passes,'Short build-up must reduce actual pass distances across paired matches');
}
{
 const highCareer=E.createCareer(state),lowCareer=E.createCareer(state);
 for(const c of [highCareer,lowCareer])for(const p of c.players)if(p[2]===c.userTeamId)p[13]=100;
 const f=E.nextUserFixture(highCareer),high=E.startMatch(highCareer,f[0],{seed:150,tactics:{pressing:'high'}}),low=E.startMatch(lowCareer,f[0],{seed:150,tactics:{pressing:'low'}});
 for(let n=0;n<30;n++){E.stepMinute(high);E.stepMinute(low);}E.setTactics(high,{pressing:'low'});
 while(!high.finished)E.stepMinute(high);while(!low.finished)E.stepMinute(low);
 const keeper=high[high.userSide].lineup.find(p=>p.group==='GK');
 E.finishMatch(highCareer,high);E.finishMatch(lowCareer,low);
 assert(highCareer.players.find(p=>p[0]===keeper.id)[13]<lowCareer.players.find(p=>p[0]===keeper.id)[13],'Switching to low press late must not erase earlier workload');
}
console.log('Skills/tactics: pace, acceleration, finishing, keeper reflexes, pass accuracy, tackles, aerial duels, roles, width/line, stamina and detailed-tactics checkpoints passed.');
