import assert from 'node:assert/strict';
import fs from 'node:fs';
import {decodePlaystyles,PLAYSTYLES} from './career-playstyles.js';
import {createMotion,tickMotion} from './career-motion.js';
import * as E from './career-engine.js';
const masks={trait1:0,trait2:0,icontrait1:0,icontrait2:0};
for(let i=0;i<36;i++)for(const plus of [false,true]){
 const raw={...masks},key=(plus?'icontrait':'trait')+(i<30?1:2);raw[key]=2**(i<30?i:i-30);
 assert.deepEqual(decodePlaystyles(raw).styles,{[PLAYSTYLES[i]]:plus?2:1});
 if(plus){raw[key.replace('icon','')]=raw[key];assert.deepEqual(decodePlaystyles(raw).styles,{[PLAYSTYLES[i]]:2});}
}
assert.deepEqual(decodePlaystyles({...masks,trait2:2**8|2**12}).styles,{},'Hidden traits are not PlayStyles');
assert.equal(decodePlaystyles({trait1:0}),null,'Missing data is not an empty authoritative list');
assert.equal(decodePlaystyles({...masks,trait1:-1}),null);
const player=(id,user,group,left,top)=>({id,name:String(id),user,group,role:group,gk:group==='GK',ovr:80,skillSource:'save',fitness:100,left,top,baseLeft:left,baseTop:top,vx:0,vy:0});
const squad=()=>[player(1,true,'GK',50,92),player(2,true,'MID',30,65),player(3,true,'FWD',60,50),player(4,false,'GK',50,8),player(5,false,'DEF',25,28),player(6,false,'MID',75,45)];
function shot(style,level,method='foot',keeperStyle=null){
 const s=createMotion(squad(),42),p=s.players.find(p=>p.id===3),g=s.players.find(p=>p.id===4);
 p.left=60;p.top=16;p.playstyles=style?{[style]:level}:{};if(keeperStyle)g.playstyles={[keeperStyle]:level};
 s.owner=p.id;s.ball={left:p.left,top:p.top};s.decision=0;s.protectedUntil=10;
 if(method!=='foot')s.header={playerId:p.id,until:2,method};
 tickMotion(s,.01);assert.equal(s.flight?.kind,'shot');return s;
}
for(const [style,method] of [['finesseShot','foot'],['lowDrivenShot','foot'],['precisionHeader','header'],['acrobatic','volley']]){
 const base=shot(null,0,method).flight.xG,normal=shot(style,1,method).flight.xG,plus=shot(style,2,method).flight.xG;
 assert(base<normal&&normal<plus,`${style}: actual shot quality must improve progressively`);
}
assert.equal(shot('deadBall',2).flight.xG,shot(null,0).flight.xG,'Dead Ball must not buff open play shots');
assert(shot(null,2,'foot','farReach').flight.xG<shot(null,0).flight.xG);
function passing(level){
 const s=createMotion(squad(),14),p=s.players.find(p=>p.id===2);p.left=30;p.top=65;p.playstyles={tikiTaka:level,pingedPass:level};
 const recipient=s.players.find(p=>p.id===3);recipient.left=40;recipient.top=55;
 s.owner=p.id;s.ball={left:p.left,top:p.top};s.decision=0;s.protectedUntil=10;
 tickMotion(s,.01);assert.equal(s.flight?.kind,'pass');return s;
}
const passes=[0,1,2].map(passing),target=passes[0].players.find(p=>p.id===passes[0].flight.to);
const error=s=>Math.hypot(s.flight.target.left-(target.left+target.vx*.3),s.flight.target.top-(target.top+target.vy*.3));
assert(error(passes[0])>error(passes[1])&&error(passes[1])>error(passes[2]),'Actual short pass error decreases');
assert(passes[0].flight.speed<passes[1].flight.speed&&passes[1].flight.speed<passes[2].flight.speed);
function effort(level){const s=createMotion(squad(),11);for(const p of s.players)p.playstyles={relentless:level};for(let i=0;i<200;i++)tickMotion(s,.1);return s;}
const tired=[0,1,2].map(effort);assert(tired[0].players[1].fitness<tired[1].players[1].fitness&&tired[1].players[1].fitness<tired[2].players[1].fitness);
assert(tired[0].players[1].workEffort>tired[2].players[1].workEffort,'Season fitness also uses reduced effort');
// Save/load keeps the exact RNG, styles and future outcomes.
const checkpoint=shot('finesseShot',2),resumed=JSON.parse(JSON.stringify(checkpoint));
for(let i=0;i<600;i++){tickMotion(checkpoint,.1);tickMotion(resumed,.1);}assert.deepEqual(checkpoint,resumed);
const state=JSON.parse(fs.readFileSync(new URL('../test-data/career-state.json',import.meta.url))),c=E.createCareer(state);
const first=c.players.find(p=>p[0]===c.lineup.slots[1].playerid);first[18]||={};first[18].playstyles={styles:{rapid:2}};
const fixture=E.nextUserFixture(c);c.progress.date=fixture[3];const match=E.startMatch(c,fixture[0]);
assert.deepEqual(match.motion.players.find(p=>p.id===first[0]).playstyles,{rapid:2});
const bench=match.home.user?match.home.bench:match.away.bench;if(bench[0]){
 const incoming=bench[0];incoming.playstyles={anticipate:2};const side=match.home.user?match.home:match.away;
 const out=side.lineup.find(p=>p.group===bench[0].group)||side.lineup.find(p=>p.group!=='GK');
 assert(E.substitute(match,out.id,incoming.id));assert.deepEqual(match.motion.players.find(p=>p.id===incoming.id)?.playstyles,{anticipate:2});
}
console.log('PlayStyles: 36 masks and + precedence, hidden trait isolation, actual shots/passes/fitness, checkpoint determinism, lineup and substitution propagation passed.');

