import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createMotion,tickMotion,awardRestart,offsideLine,kickoff} from './career-motion.js';
import * as E from './career-engine.js';
const player=(id,user,group,left,top)=>({id,name:String(id),user,group,role:group,gk:group==='GK',ovr:80,fitness:100,left,top,baseLeft:left,baseTop:top,vx:0,vy:0});
const squad=()=>[player(1,true,'GK',50,92),player(2,true,'DEF',22,76),player(3,true,'MID',70,60),player(4,true,'FWD',50,48),player(5,false,'GK',50,8),player(6,false,'DEF',30,24),player(7,false,'MID',70,40),player(8,false,'FWD',50,52)];
const run=(s,n)=>{for(let i=0;i<n;i++)tickMotion(s,.1);};
for(const outcome of ['goal','save','miss']) {
  let s;
  for(let seed=1;seed<1000;seed++) {
    s=createMotion(squad(),seed);const shooter=s.players.find(p=>p.id===4);
    shooter.left=50;shooter.top=18;s.owner=4;s.ball={left:50,top:18};s.decision=0;s.protectedUntil=10;
    tickMotion(s,.1);
    if(s.flight?.outcome===outcome)break;
  }
  assert.equal(s.flight?.outcome,outcome);
  assert.equal(s.events.filter(e=>e.type==='goal'||e.type==='save').length,0,'No outcome before the flight arrives');
  assert(s.ball.top>3,'Shot starts at the shooter, not the goal line');
  const flight=structuredClone(s.flight);
  assert(outcome!=='save'||flight.target.top>3,'Save target stays in front of goal');
  const copy=JSON.parse(JSON.stringify(s));
  for(let i=0;i<30&&!s.events.some(e=>e.type===outcome);i++){tickMotion(s,.1);tickMotion(copy,.1);}
  assert.deepEqual(s,copy,'In-flight checkpoints must resume exactly');
  assert.equal(s.events.filter(e=>e.type===outcome).length,1);
  if(outcome==='goal') {assert.equal(s.ball.top,3);assert(s.ball.left>=42&&s.ball.left<=58);}
  if(outcome==='save') {const gk=s.players.find(p=>p.id===5);assert.equal(s.ball.left,gk.left);assert.equal(s.ball.top,gk.top);}
  if(outcome==='miss')assert.equal(s.restart?.type,'goalKick');
}
// Parried and blocked balls leave OUTSIDE the posts, never appear inside a saved goal.
{
 const s=createMotion(squad(),1);const p=s.players.find(p=>p.id===4);p.left=50;p.top=7;
 s.owner=4;s.ball={left:50,top:6.3};s.decision=0;s.protectedUntil=10;
 let saved=false;
 for(let seed=1;seed<1000;seed++){
   s.seed=seed;s.flight=null;s.owner=4;s.decision=0;tickMotion(s,.01);
   if(s.flight?.outcome==='save'){assert(s.flight.target.top<s.ball.top,'A close save must not reverse the ball away from goal');saved=true;break;}
 }
 assert(saved,'Exercise an actual close-range save');
}
{
 const s=createMotion(squad(),2);s.owner=null;s.ball={left:50,top:8};
 s.flight={kind:'deflection',user:true,target:{left:36,top:3},speed:20};
 run(s,20);assert.equal(s.restart?.type,'corner');assert.equal(s.ball.left,3);assert.equal(s.ball.top,3);
}
// Goal kicks clear camping attackers and provide a safe short outlet.
{
 const s=createMotion(squad(),8);const camper=s.players.find(p=>p.id===8);camper.left=50;camper.top=90;
 awardRestart(s,'goalKick',true);
 assert(camper.top<=80,'Opponent must leave the penalty area');
 assert.equal(s.players.find(p=>p.id===1).top,90);
 run(s,14);assert.equal(s.flight?.from,1);assert.equal(s.flight?.to,2,'Prefer a free defender over a crowded forward');
 assert.equal(s.flight.offside,false);
}
// Holding a keeper cannot be tackled by a striker camped on top of him.
{
 const s=createMotion(squad(),9);s.owner=1;s.decision=1;s.protectedUntil=10;
 const gk=s.players.find(p=>p.id===1),fwd=s.players.find(p=>p.id===8);fwd.left=gk.left;fwd.top=gk.top;
 run(s,5);assert.equal(s.owner,1);
}
// A pass cannot tunnel through a defender, or teleport a distant recipient to its end.
{
 const s=createMotion(squad(),1);s.owner=null;s.ball={left:45,top:50};s.protectedUntil=100;
 const defender=s.players.find(p=>p.id===6);defender.left=50;defender.top=50;
 s.flight={kind:'pass',from:3,to:4,user:true,target:{left:55,top:50},speed:100};
 tickMotion(s,.1);assert.equal(s.owner,6);assert.equal(s.stats.interceptions,1);
 const recipient=s.players.find(p=>p.id===4);recipient.left=10;recipient.top=80;
 s.owner=null;s.ball={left:80,top:20};s.flight={kind:'pass',from:3,to:4,user:true,target:{left:81,top:20},speed:32};
 tickMotion(s,.1);assert.equal(s.owner,null,'Ball outside receiver reach remains loose');
}
// Offside is decided at release and penalised when the recipient gets involved.
{
 const s=createMotion(squad(),7);s.owner=null;s.ball={left:50,top:18};
 const p=s.players.find(p=>p.id===4);p.left=50;p.top=17;
 s.flight={kind:'pass',from:3,to:4,user:true,target:{left:50,top:17},speed:32,offside:true};
 tickMotion(s,.1);assert(s.events.some(e=>e.type==='offside'));assert.equal(s.restart?.type,'freeKick');assert.equal(s.restart.user,false);
 assert(offsideLine(s,true)>=50);
}
// Corners, free kicks and penalties restart at their own locations, not midfield.
for(const user of [true,false]) {
 const s=createMotion(squad(),11);
 awardRestart(s,'corner',user,{left:10,top:user?3:97});
 assert.equal(s.ball.left,3);assert.equal(s.ball.top,user?3:97);run(s,14);
 assert.equal(s.flight?.kind,'pass');assert(s.flight.lofted);assert.equal(s.flight.offside,false);
 awardRestart(s,'freeKick',user,{left:50,top:user?28:72});
 const spot={...s.ball};run(s,6);assert.deepEqual(s.ball,spot);
 for(const p of s.players.filter(p=>p.user!==user&&!p.gk))assert(Math.hypot(p.left-spot.left,p.top-spot.top)>=9.1);
 awardRestart(s,'penalty',user);assert.equal(s.ball.top,user?15:85);run(s,14);assert.equal(s.flight?.kind,'shot');assert.equal(s.flight.xG,.78);
}
// An attacking tactic raises the defensive line and widens support in possession.
{
 const defensive=createMotion(squad(),4),attacking=structuredClone(defensive);
 for(const s of [defensive,attacking]){s.owner=1;s.decision=100;s.protectedUntil=100;s.ball={left:50,top:92};}
 for(let i=0;i<50;i++){tickMotion(defensive,.1,-2);tickMotion(attacking,.1,2);}
 assert(attacking.players.find(p=>p.id===2).top<defensive.players.find(p=>p.id===2).top-5);
}
// Kickoffs place both sides back in their half and clear stale assists.
{
 const s=createMotion(squad(),1);s.lastPasser=3;kickoff(s,false);
 assert.equal(s.lastPasser,null);for(const p of s.players.filter(p=>p.id!==s.owner))assert(p.user?p.top>=50:p.top<=50);
}
const state=JSON.parse(fs.readFileSync(process.argv[2]||new URL('../test-data/career-state.json',import.meta.url)));
{
 const c=E.createCareer(state),m=E.startMatch(c,E.nextUserFixture(c)[0],{seed:53}),side=m[m.userSide];
 const out=side.lineup[1],incoming=side.bench[0],old=structuredClone(m.motion.players.find(p=>p.id===out.id));
 assert(E.substitute(m,out.id,incoming.id));const p=m.motion.players.find(p=>p.id===incoming.id);
 assert.equal(p.baseLeft,old.baseLeft);assert.equal(p.baseTop,old.baseTop);assert.equal(p.role,old.role);
 const slots=structuredClone(c.lineup.slots);slots[1].playerid=incoming.id;
 const a=slots[1].playerid,b=slots[2].playerid;slots[1].playerid=b;slots[2].playerid=a;
 assert(E.setMatchPositions(m,slots));assert.equal(m.motion.players.find(q=>q.id===b).baseLeft,old.baseLeft);
 assert.equal(p.baseLeft,8+(slots[2].x??.5)*84);
 assert(!E.setMatchPositions(m,[...slots,slots[0]]),'Reject duplicated or invalid active rosters');
 const restored=E.restoreMatch(JSON.parse(JSON.stringify(m)));
 while(!m.finished)E.stepMinute(m);while(!restored.finished)E.stepMinute(restored);
 assert.deepEqual(m.events,restored.events);assert.equal(m.home.goals,m.events.filter(e=>e.type==='goal'&&e.teamId===m.home.teamId).length);
 const fouls=new Set(m.events.filter(e=>e.type==='foul').map(e=>`${e.minute}:${e.playerId}`));
 for(const card of m.events.filter(e=>e.type==='yellow'||e.type==='red'))assert(fouls.has(`${card.minute}:${card.playerId}`),'Cards must arise from an actual foul');
}
console.log('Simulation scenarios: shot/goal/save agreement, in-flight resume, keeper distribution/protection, swept interceptions, loose receivers, offside, corners/free kicks/penalties, tactics, kickoff, position changes and cards passed.');
