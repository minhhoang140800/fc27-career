// Career Deck spatial engine. Steering adapted from soccer-js (MIT).
// Copyright (c) 2026 Thiago Campos Viana. See docs/third-party/soccer-js-LICENSE.txt.
import {skill,meanSkill,maxPlayerSpeed} from './career-skills.js';
import {styleBoost,passingStyle,shootingStyle,controlStyle,aerialStyle,tackleStyle} from './career-playstyles.js';
import {normalizeTactics,dutyTarget} from './career-tactics.js';
const clamp=(v,lo=3,hi=97)=>Math.max(lo,Math.min(hi,v));
const dist=(a,b)=>Math.hypot(a.left-b.left,a.top-b.top);
const direction=u=>u?-1:1;
const progress=(p,u)=>u?100-p.top:p.top;
const atDepth=(d,u)=>u?100-d:d;
const goalLine=u=>u?3:97;
const find=(s,id)=>s.players.find(p=>p.id===id);
function rand(s){s.seed=(Math.imul(s.seed,1664525)+1013904223)>>>0;return s.seed/4294967296;}
function emit(s,type,user,p,fields={}){s.events.push({type,user,playerId:p?.id??null,playerName:p?.name??null,...fields});}
// Adapted from soccer-js interposePoint and inverse-square separation.
function interpose(ball,anchor,distance){
  const dx=ball.left-anchor.left,dy=ball.top-anchor.top,n=Math.hypot(dx,dy)||1;
  return {left:anchor.left+dx/n*distance,top:anchor.top+dy/n*distance};
}
function separation(p,neighbors){
  let left=0,top=0;
  for(const q of neighbors){
    if(q===p)continue;
    const dx=p.left-q.left,dy=p.top-q.top,d2=dx*dx+dy*dy;
    if(d2>.000001&&d2<16){left+=dx/d2;top+=dy/d2;}
  }
  return {left,top};
}
function projection(a,b,p){
  const dx=b.left-a.left,dy=b.top-a.top,n=dx*dx+dy*dy;
  return n?((p.left-a.left)*dx+(p.top-a.top)*dy)/n:0;
}
function lane(a,b,p){
  const t=clamp(projection(a,b,p),0,1);
  return dist(p,{left:a.left+(b.left-a.left)*t,top:a.top+(b.top-a.top)*t});
}
export function createMotion(players,seed=1){
  const s={version:3,seed,players:players.map(p=>({...p,vx:0,vy:0})),ball:{left:50,top:50,height:0},
    owner:null,flight:null,restart:null,decision:0,clock:0,hold:0,action:'kickoff',events:[],
    possessionTicks:{user:0,other:0},stats:{passes:0,carries:0,tackles:0,interceptions:0,fouls:0}};
  kickoff(s,true);return s;
}
export function kickoff(s,user){
  for(const p of s.players){
    p.left=clamp(p.baseLeft);p.top=clamp(p.user?Math.max(53,p.baseTop):Math.min(47,p.baseTop));p.vx=p.vy=0;
  }
  const p=s.players.filter(p=>p.user===user&&!p.gk).sort((a,b)=>Math.abs(a.baseTop-50)-Math.abs(b.baseTop-50))[0];
  s.owner=p?.id??null;s.ball={left:50,top:50,height:0};s.flight=null;s.restart=null;s.hold=0;
  s.lastPasser=null;s.lastTouch=user;s.decision=1;s.protectedUntil=s.clock+1;s.action='kickoff';
  if(p){p.left=50;p.top=50;}
}
export function offsideLine(s,user){
  const depths=s.players.filter(p=>p.user!==user).map(p=>progress(p,user)).sort((a,b)=>b-a);
  return Math.max(50,depths[1]??100,progress(s.ball,user));
}
function inBox(p,user){return p.left>20&&p.left<80&&progress(p,user)<20;}
function takePossession(s,p,action='control'){
  if(s.lastTouch!==p.user)s.lastPasser=null;
  const changed=s.lastTouch!==p.user;
  s.owner=p.id;s.flight=null;s.lastTouch=p.user;s.action=action;s.decision=p.gk?1.25:(.9+rand(s)*.9)*(1+(70-skill(p,'reactions'))*.004)*(1-styleBoost(p,'firstTouch',.1));
  if(changed)s.transition={user:p.user,until:s.clock+5};
  if(p.gk)s.protectedUntil=s.clock+1.25;
  s.ball={left:p.left,top:p.top,height:0};
}
export function awardRestart(s,type,user,spot=s.ball){
  let ball={left:clamp(spot.left),top:clamp(spot.top),height:0};
  if(type==='corner')ball={left:spot.left<50?3:97,top:goalLine(user),height:0};
  if(type==='goalKick')ball={left:50,top:user?90:10,height:0};
  if(type==='penalty')ball={left:50,top:user?15:85,height:0};
  const pool=s.players.filter(p=>p.user===user&&(type==='goalKick'?p.gk:!p.gk));
  const kicking=p=>type==='penalty'?meanSkill(p,'penalties','composure'):type==='corner'?meanSkill(p,'crossing','curve'):skill(p,'freekickaccuracy');
  const taker=pool.sort((a,b)=>['penalty','corner','freeKick'].includes(type)?kicking(b)-kicking(a):dist(a,ball)-dist(b,ball))[0];
  s.owner=null;s.flight=null;s.lastPasser=null;s.lastTouch=user;s.ball=ball;
  s.restart={type,user,spot:ball,takerId:taker?.id??null,wait:1.4};s.hold=0;s.action=type;
  emit(s,type,user,taker,{left:ball.left,top:ball.top});
  // Explicit dead-ball setup; ordinary open-play movement never teleports players.
  if(taker){taker.left=ball.left;taker.top=ball.top;taker.vx=taker.vy=0;}
  const attackers=s.players.filter(p=>p.user===user&&!p.gk&&p!==taker);
  const defenders=s.players.filter(p=>p.user!==user&&!p.gk);
  if(type==='goalKick'){
    for(const p of s.players.filter(p=>!p.gk&&p!==taker)){
      p.left=clamp(p.baseLeft);
      const depth=progress({top:p.baseTop},p.user);
      p.top=clamp(atDepth(p.user===user?Math.max(22,depth):Math.min(65,depth),p.user));p.vx=p.vy=0;
    }
  }else if(type==='corner'){
    attackers.filter(p=>p.group!=='DEF').forEach((p,i)=>{p.left=34+(i%5)*8;p.top=atDepth(82+(i%2)*5,user);p.vx=p.vy=0;});
    defenders.forEach((p,i)=>{p.left=30+(i%6)*8;p.top=atDepth(85+(i%2)*4,user);p.vx=p.vy=0;});
  }else if(type==='freeKick'&&progress(ball,user)>65){
    const goal={left:50,top:goalLine(user)};
    const wall=interpose(ball,goal,Math.max(0,dist(ball,goal)-9.15));
    defenders.slice(0,3).forEach((p,i)=>{p.left=wall.left+(i-1)*2;p.top=wall.top;p.vx=p.vy=0;});
  }else if(type==='penalty'){
    for(const p of [...attackers,...defenders]){p.top=atDepth(Math.min(78,progress(p,user)),user);p.vx=p.vy=0;}
  }
  for(const p of defenders)if(dist(p,ball)<9.15){
    const away=interpose(p,ball,9.3);p.left=clamp(away.left);p.top=clamp(away.top);
  }
}
function movePlayers(s,dt,tactics){
  const owner=find(s,s.owner),attacking=owner?.user??s.flight?.user??s.lastTouch??true;
  const defending=tactics[attacking?'other':'user'];
  const pressCount=defending.pressing==='high'?2:1;
  const press=s.players.filter(p=>p.user!==attacking&&!p.gk).sort((a,b)=>dist(a,s.ball)-dist(b,s.ball)).slice(0,pressCount);
  const hunters=!owner&&!s.flight?[true,false].map(u=>s.players.filter(p=>p.user===u&&!p.gk).sort((a,b)=>dist(a,s.ball)-dist(b,s.ball))[0]):[];
  const lines={user:offsideLine(s,true),other:offsideLine(s,false)};
  const targets=s.players.map(p=>{
    const own=p.user===attacking,dir=direction(p.user),plan=tactics[p.user?'user':'other'],level=plan.mentality;
    let left=p.baseLeft,top=p.baseTop;
    if(p.gk){
      const goal={left:50,top:p.user?97:3};
      const target=interpose(s.ball,goal,clamp(dist(s.ball,goal)*.12+(p.duty==='sweeperKeeper'?3:0)+(skill(p,'gkpositioning')-70)*.025+styleBoost(p,'rushOut',.8),3,p.duty==='sweeperKeeper'?13:9));
      left=clamp(target.left,39,61);top=clamp(target.top,p.user?83:5,p.user?95:17);
      if(s.flight?.kind==='shot'&&s.flight.keeperId===p.id){left=s.flight.target.left;top=clamp(s.flight.target.top,p.user?83:5,p.user?95:17);}
      if(p.id===s.owner){left=p.left;top=p.top;}
    }else{
      const ballDepth=progress(s.ball,p.user),baseDepth=progress({top:p.baseTop},p.user),role=p.role||p.group;
      const shift=own?({DEF:5,MID:11,FWD:16}[role]??10)+(ballDepth-50)*.3+level*3.5:(ballDepth-50)*.45-5+level*4;
      let depth=baseDepth+shift;
      depth+=(plan.lineHeight-50)*.12*(role==='DEF'?1:.5);
      if(own&&plan.buildUp==='counter'&&s.transition?.user===p.user&&s.transition.until>s.clock)depth+=role==='FWD'?9:4;
      if(own&&plan.buildUp==='short'&&role!=='DEF')depth=Math.min(depth,ballDepth+16);
      left=50+(p.baseLeft-50)*(own?.72+plan.width*.006:.65+plan.width*.0034)+(s.ball.left-50)*(own?.12:.22);
      ({depth,left}=dutyTarget(p.duty,{depth,left,ballDepth,ballLeft:s.ball.left,own}));
      if(own&&p.id!==s.owner)depth=Math.min(depth+(skill(p,'positioning')-70)*.025,lines[p.user?'user':'other']-1.4);
      top=atDepth(clamp(depth,12,90),p.user);
      const pressingAllowed=plan.pressing!=='low'||progress(s.ball,p.user)<48;
      if(!own&&press.includes(p)&&pressingAllowed&&s.clock>=(s.protectedUntil||0)){left=s.ball.left;top=s.ball.top-dir*1.4;}
      else if(!own&&role==='DEF'){
        // Screen a nearby forward, staying goal-side without dragging the whole line.
        const threat=s.players.filter(q=>q.user!==p.user&&!q.gk&&Math.abs(q.left-left)<18).sort((a,b)=>dist(a,p)-dist(b,p))[0];
        const awareness=skill(p,'defensiveawareness')/100;
        if(threat&&dist(threat,p)<20){left+=(threat.left-left)*awareness*.3;top+=(threat.top-dir*2-top)*awareness*.2;}
      }
      if(p.id===s.owner){
        const nearest=s.players.filter(q=>q.user!==p.user&&!q.gk).sort((a,b)=>dist(a,p)-dist(b,p))[0];
        const dodge=5+skill(p,'dribbling')*.03;
        left=p.left+(nearest&&dist(p,nearest)<10?(p.left<nearest.left?-dodge:dodge):(50-p.left)*.18);top=p.top+dir*13;
      }
      if(s.flight?.kind!=='shot'&&s.flight?.to===p.id){left=s.flight.target.left;top=s.flight.target.top;}
      if(hunters.includes(p)){left=s.ball.left;top=s.ball.top;}
      if(owner?.gk&&!own&&s.clock<(s.protectedUntil||0)&&inBox({left,top},owner.user))top=atDepth(22,owner.user);
    }
    const sep=separation(p,s.players);
    return {p,plan,left:clamp(left+sep.left*2,4,96),top:clamp(top+sep.top*2,p.gk?5:7,p.gk?95:93)};
  });
  // Decide all targets first, independent of roster iteration order.
  for(const {p,plan,left,top} of targets){
    const d=Math.hypot(left-p.left,top-p.top)||1;
    const carrying=p.id===s.owner;
    const max=maxPlayerSpeed(p)*(p.gk?.9:1)*(1+(carrying?styleBoost(p,'rapid',.035):0));
    const speed=Math.min(max,d*2.8),blend=1-Math.exp(-dt*(2.7+meanSkill(p,'acceleration','agility')*.033+styleBoost(p,'quickStep',.35)+(carrying?styleBoost(p,'technical',.2):0)));
    p.vx+=((left-p.left)/d*speed-p.vx)*blend;p.vy+=((top-p.top)/d*speed-p.vy)*blend;
    p.left=clamp(p.left+p.vx*dt);p.top=clamp(p.top+p.vy*dt);
    p.workTime=(p.workTime||0)+dt;
    p.workEffort=(p.workEffort||0)+dt*(plan.pressing==='high'?1.18:plan.pressing==='low'?.92:1)*(.85+plan.tempo*.003)*(1-styleBoost(p,'relentless',.12));
    p.fitness=clamp((p.fitness??100)-dt*(p.gk?.005: .07+(plan.pressing==='high'?.035:0))*(1.35-skill(p,'stamina')*.008)*(.85+plan.tempo*.003)*(1-styleBoost(p,'relentless',.12)),15,100);
  }
}
function passOptions(s,owner){
  const plan=s.plans?.[owner.user?'user':'other']||normalizeTactics(0);
  const rivals=s.players.filter(p=>p.user!==owner.user),dir=direction(owner.user),line=offsideLine(s,owner.user);
  return s.players.filter(p=>p.user===owner.user&&p.id!==owner.id&&!p.gk&&dist(owner,p)<(owner.gk?65:53)).map(p=>{
    const run=p.duty==='advancedForward'&&plan.buildUp!=='short'&&progress(p,owner.user)>55 ? (plan.buildUp==='counter'?7:4)*(skill(owner,'vision')/100)*(1+passingStyle(owner,{through:true}).lead) : 0;
    const target={left:clamp(p.left+p.vx*.3),top:clamp(p.top+p.vy*.3+dir*run)};
    let risk=0;
    for(const q of rivals){const t=projection(owner,target,q);if(t>0&&t<1.05)risk=Math.max(risk,Math.max(0,2+dist(owner,target)*t/32*5.5-lane(owner,target,q)));}
    const forward=(p.top-owner.top)*dir,distance=dist(owner,target),offside=progress(p,owner.user)>line+.3;
    const vision=skill(owner,'vision')/100,forwardWeight=plan.buildUp==='counter'?1.15:plan.buildUp==='short'?.25:.85;
    let score=owner.gk?-risk*7-distance*.24+((p.role||p.group)==='DEF'?9:0)+(Math.abs(p.left-50)>19?3:0):forward*forwardWeight-risk*(5-vision*1.2)-distance*(plan.buildUp==='short'?.32:.08);
    if(['playmaker','deepPlaymaker','falseNine','targetForward'].includes(p.duty))score+=3;
    if(plan.buildUp==='counter'&&p.duty==='advancedForward')score+=3;
    return {p,target,score,offside};
  }).sort((a,b)=>b.score-a.score);
}
function launchPass(s,owner,option,exempt=false,lofted=false){
  const distance=dist(s.ball,option.target),throwing=owner.gk&&distance<26+styleBoost(owner,'farThrow',5),passing=owner.gk?skill(owner,throwing?'gkhandling':'gkkicking'):skill(owner,lofted?'crossing':distance>30?'longpassing':'shortpassing');
  const effects=passingStyle(owner,{distance,lofted,keeperThrow:throwing,through:option.target.top*direction(owner.user)>owner.top*direction(owner.user)+8,throwIn:exempt&&s.action==='throwIn'});
  const error=(99-passing)/99*(lofted?5:2.8)*(1-effects.accuracy),target={left:clamp(option.target.left+(rand(s)-.5)*error),top:clamp(option.target.top+(rand(s)-.5)*error)};
  s.flight={kind:'pass',from:owner.id,to:option.p.id,user:owner.user,target,offside:!exempt&&option.offside,
    delivery:throwing?'throw':'kick',speed:((lofted?24:28)+passing*.055)*(1+effects.speed),lofted,travel:0,length:dist(s.ball,target)};
  s.owner=null;s.lastTouch=owner.user;s.stats.passes++;s.stats.passDistance=(s.stats.passDistance||0)+distance;s.action=owner.gk?'distribution':lofted?'cross':'pass';
}
function shoot(s,owner,penalty=false,method='foot'){
  const keeper=s.players.find(p=>p.user!==owner.user&&p.gk),distance=dist(owner,{left:50,top:goalLine(owner.user)});
  const team=s.players.filter(p=>p.user===owner.user),other=s.players.filter(p=>p.user!==owner.user);
  const avg=ps=>ps.reduce((a,p)=>a+(p.ovr||70),0)/Math.max(1,ps.length);
  const angle=Math.abs(owner.left-50),quality=Math.exp((avg(team)-avg(other))/18);
  const finishing=method==='header'?meanSkill(owner,'headingaccuracy','jumping','composure'):method==='volley'?meanSkill(owner,'volleys','composure'):method==='freeKick'?meanSkill(owner,'freekickaccuracy','curve','composure'):meanSkill(owner,distance>22?'longshots':'finishing','composure'),keeping=keeper?meanSkill(keeper,'gkreflexes','gkdiving','gkpositioning'):30;
  const effects=shootingStyle(owner,{method:penalty?'penalty':method,distance,angle,keeperDistance:keeper?dist(owner,keeper):99});
  const keeperBonus=keeper?styleBoost(keeper,distance<16?'footwork':'farReach',3):0;
  const real=owner.skillSource==='save';
  const xG=penalty ? clamp(.76+(skill(owner,'penalties')-70)*.003-(keeping-70)*.001,.5,.92) : clamp((.42-distance*.007-angle*.002+(finishing-keeping-keeperBonus)*.002+effects.quality)*(real?1:quality),.015,.54);
  const outcome=rand(s)<xG?'goal':rand(s)<.62&&keeper?'save':'miss';
  let target={left:outcome==='miss'?(rand(s)<.5?33:67):clamp(50+(rand(s)-.5)*12,44,56),top:goalLine(owner.user)};
  if(outcome==='save')target={left:clamp(target.left,keeper.left-5,keeper.left+5),
    top:clamp(owner.user?Math.min(keeper.top,owner.top-1):Math.max(keeper.top,owner.top+1),5,95)};
  const assist=find(s,s.lastPasser);
  s.flight={kind:'shot',from:owner.id,user:owner.user,target,speed:(34+skill(owner,'shotpower')*.114)*(1+effects.power),outcome,keeperId:keeper?.id??null,
    xG,shooterName:owner.name,assistId:assist?.user===owner.user&&assist.id!==owner.id?assist.id:null};
  s.owner=null;s.lastTouch=owner.user;s.action='shot';s.header=null;emit(s,'shot',owner.user,owner,{xG,left:owner.left,top:owner.top,method});
}
function finishShot(s,f){
  const shooter=find(s,f.from)||{id:f.from,name:f.shooterName},keeper=find(s,f.keeperId);
  if(f.outcome==='goal'){
    emit(s,'goal',f.user,shooter,{assistId:f.assistId,assistName:find(s,f.assistId)?.name??null});
    s.flight=null;s.owner=null;s.lastPasser=null;s.hold=1.2;s.restart={type:'kickoff',user:!f.user};s.action='goal';
  }else if(f.outcome==='save'&&keeper){
    keeper.left=s.ball.left;keeper.top=s.ball.top;keeper.vx=keeper.vy=0;emit(s,'save',keeper.user,keeper);
    if(rand(s)<clamp(.24+(70-skill(keeper,'gkhandling'))*.004-styleBoost(keeper,'deflector',.045),.08,.48)){
      s.flight={kind:'deflection',from:keeper.id,user:f.user,target:{left:s.ball.left<50?36:64,top:goalLine(f.user)},speed:20};
      s.lastTouch=keeper.user;s.action='parry';
    }else{takePossession(s,keeper,'save');s.lastPasser=null;}
  }else{emit(s,'miss',f.user,shooter);awardRestart(s,'goalKick',!f.user,s.ball);}
}
function tickFlight(s,dt){
  const f=s.flight,previous={...s.ball},d=dist(s.ball,f.target),step=dt*(f.speed||32),ratio=d?Math.min(1,step/d):1;
  s.ball.left+=(f.target.left-s.ball.left)*ratio;s.ball.top+=(f.target.top-s.ball.top)*ratio;
  f.travel=(f.travel||0)+Math.min(step,d);s.ball.height=f.lofted?Math.sin(Math.PI*Math.min(1,f.travel/(f.length||1)))*5:0;
  if(f.kind==='shot') {
    const blocker=s.players.find(p=>p.user!==f.user&&!p.gk&&lane(previous,s.ball,p)<1.1+styleBoost(p,'block',.15)&&projection(previous,s.ball,p)>=0&&projection(previous,s.ball,p)<=1);
    if(blocker&&rand(s)<.25+meanSkill(blocker,'defensiveawareness','reactions')*.003+styleBoost(blocker,'block',.06)){
      emit(s,'block',blocker.user,blocker);s.lastTouch=blocker.user;s.action='block';
      s.flight={kind:'deflection',from:blocker.id,user:f.user,target:{left:s.ball.left<50?34:66,top:goalLine(f.user)},speed:24};return;
    }
  }
  if(f.kind==='pass'){
    if(f.lofted&&d<=step){
      const candidates=s.players.filter(p=>p.id!==f.from&&dist(p,s.ball)<4&&(!p.gk||inBox(p,p.user)));
      const rated=candidates.map(p=>({p,value:(p.gk?meanSkill(p,'gkhandling','gkpositioning'):meanSkill(p,'headingaccuracy','jumping','strength'))+aerialStyle(p,p.user!==f.user)-dist(p,s.ball)*5+rand(s)*15})).sort((a,b)=>b.value-a.value);
      const winner=rated[0]?.p;
      if(winner){
        if(f.offside&&winner.id===f.to){emit(s,'offside',f.user,winner);awardRestart(s,'freeKick',!f.user,winner);return;}
        takePossession(s,winner,'aerial');s.lastPasser=winner.user===f.user?f.from:null;
        if(winner.user!==f.user)s.stats.interceptions++;
        if(!winner.gk&&winner.user===f.user){s.header={playerId:winner.id,until:s.clock+.5,method:skill(winner,'volleys')>skill(winner,'headingaccuracy')+5?'volley':'header'};s.decision=0;}
      }else{s.flight=null;s.owner=null;s.action='loose';}
      return;
    }
    const hits=s.players.filter(p=>p.id!==f.from&&p.user!==f.user&&(!p.gk||inBox(p,p.user))&&s.ball.height<1.8&&lane(previous,s.ball,p)<(p.gk?1.3+skill(p,'gkhandling')*.01: .85+skill(p,'interceptions')*.01+styleBoost(p,'intercept',.12)))
      .sort((a,b)=>projection(previous,s.ball,a)-projection(previous,s.ball,b));
    if(hits[0]){takePossession(s,hits[0],'interception');s.stats.interceptions++;return;}
    if(d<=step){
      const recipient=find(s,f.to);
      if(f.offside&&recipient&&dist(recipient,s.ball)<4){emit(s,'offside',f.user,recipient);awardRestart(s,'freeKick',!f.user,recipient);return;}
      s.flight=null;
      if(recipient&&dist(recipient,s.ball)<2.5+skill(recipient,'ballcontrol')*.021+styleBoost(recipient,'firstTouch',.2)){takePossession(s,recipient);s.lastPasser=f.from;}
      else{s.owner=null;s.lastPasser=null;s.action='loose';}
    }
  }else if(d<=step){
    if(f.kind==='shot')finishShot(s,f);
    else if(f.kind==='deflection')awardRestart(s,'corner',f.user,s.ball);
  }
}
function releaseRestart(s){
  const r=s.restart,p=find(s,r.takerId);s.restart=null;
  if(!p){s.action='loose';return;}
  s.owner=p.id;s.ball={...r.spot};s.protectedUntil=s.clock+.7;s.decision=.3;
  if(r.type==='penalty'||r.type==='freeKick'&&dist(p,{left:50,top:goalLine(r.user)})<30&&Math.abs(p.left-50)<25&&rand(s)<.65){shoot(s,p,r.type==='penalty',r.type==='freeKick'?'freeKick':'foot');return;}
  let options=passOptions(s,p);
  if(r.type==='corner')options=options.filter(o=>progress(o.p,r.user)>72).sort((a,b)=>meanSkill(b.p,'headingaccuracy','jumping','strength')-meanSkill(a.p,'headingaccuracy','jumping','strength'));
  const option=options.find(o=>!o.offside)||options[0];
  if(option)launchPass(s,p,option,['corner','goalKick','throwIn'].includes(r.type),r.type==='corner');
}
export function tickMotion(s,dt=.1,tactic=0){
  const input=typeof tactic==='number'?{user:tactic,other:0}:tactic;
  const tactics={user:normalizeTactics(input.user),other:normalizeTactics(input.other)};s.plans=tactics;
  dt=clamp(dt,.01,.2);s.clock+=dt;s.events||=[];s.possessionTicks||={user:0,other:0};s.stats.fouls??=0;
  if(s.version!==3){
    s.version=3;
    if(typeof s.restart==='boolean'){const u=s.restart;s.restart=null;kickoff(s,u);}
    if(s.savedBy!=null){const p=find(s,s.savedBy);if(p)takePossession(s,p,'save');s.savedBy=null;s.hold=0;}
    if(s.flight&&!s.flight.kind)s.flight.kind='pass';
  }
  if(s.hold>0){s.hold=Math.max(0,s.hold-dt);if(s.hold===0&&s.restart?.type==='kickoff')kickoff(s,s.restart.user);return s;}
  if(s.restart){s.restart.wait-=dt;if(s.restart.wait<=0)releaseRestart(s);return s;}
  const owner=find(s,s.owner),attacking=owner?.user??s.flight?.user??s.lastTouch;
  if(attacking!=null)s.possessionTicks[attacking?'user':'other']++;
  movePlayers(s,dt,tactics);
  if(s.flight){tickFlight(s,dt);return s;}
  if(!owner){
    const nearest=s.players.filter(p=>!p.gk||inBox(s.ball,p.user)).sort((a,b)=>dist(a,s.ball)-dist(b,s.ball))[0];
    if(nearest&&dist(nearest,s.ball)<2.5)takePossession(s,nearest);return s;
  }
  if(s.carryOwner!==owner.id){s.carryOwner=owner.id;s.carryOrigin={left:owner.left,top:owner.top};s.carryCounted=false;}
  if(!owner.gk&&!s.carryCounted&&dist(owner,s.carryOrigin)>1.5){s.stats.carries++;s.carryCounted=true;}
  s.ball={left:owner.left,top:clamp(owner.top+direction(owner.user)*.7),height:0};s.lastTouch=owner.user;s.decision-=dt;
  const opponents=s.players.filter(p=>p.user!==owner.user&&!p.gk);
  const challenger=opponents.slice().sort((a,b)=>dist(a,owner)-dist(b,owner))[0],pressure=challenger?dist(challenger,owner):100;
  const late=challenger&&(challenger.top-owner.top)*direction(owner.user)<-1;
  const tackle=challenger?meanSkill(challenger,late?'slidingtackle':'standingtackle','interceptions','strength')+tackleStyle(challenger,late):0,control=meanSkill(owner,'dribbling','ballcontrol','balance')+controlStyle(owner,pressure<4);
  if(!owner.gk&&s.clock>=(s.protectedUntil||0)&&pressure<2.6+styleBoost(challenger,'jockey',.12)&&rand(s)<dt*.55*Math.exp((tackle-control)/35)){
    if(rand(s)<clamp(.18+(challenger?skill(challenger,'aggression')-skill(challenger,'standingtackle'):0)*.002-styleBoost(challenger,late?'slideTackle':'anticipate',.025),.05,.4)){
      s.stats.fouls++;emit(s,'foul',challenger.user,challenger,{victimId:owner.id,victimName:owner.name});
      awardRestart(s,inBox(owner,!owner.user)?'penalty':'freeKick',owner.user,owner);
    }else{takePossession(s,challenger,'tackle');s.stats.tackles++;}return s;
  }
  s.decision-=dt*(tactics[owner.user?'user':'other'].tempo-50)*.006;
  if(s.decision>0)return s;
  const goalDistance=dist(owner,{left:50,top:goalLine(owner.user)});
  if(s.header?.playerId===owner.id&&s.header.until>=s.clock&&goalDistance<24){shoot(s,owner,false,s.header.method||'header');return s;}
  if(!owner.gk&&goalDistance<27&&(goalDistance<17||rand(s)<.4)){shoot(s,owner);return s;}
  const candidates=passOptions(s,owner).filter(o=>!o.offside);
  if(!owner.gk&&Math.abs(owner.left-50)>23&&progress(owner,owner.user)>65&&tactics[owner.user?'user':'other'].buildUp!=='short'){
    const cross=candidates.filter(o=>progress(o.p,owner.user)>70&&Math.abs(o.p.left-50)<25).sort((a,b)=>meanSkill(b.p,'headingaccuracy','jumping')-meanSkill(a.p,'headingaccuracy','jumping'))[0];
    if(cross&&rand(s)<.5+skill(owner,'crossing')*.002){launchPass(s,owner,cross,false,true);return s;}
  }
  if(candidates.length&&(owner.gk||pressure<7||rand(s)<.52))launchPass(s,owner,candidates[0],false,owner.gk&&dist(owner,candidates[0].p)>35);
  else{s.action='carry';s.decision=.8+rand(s)*1.1;}
  return s;
}
// Compatibility for clients of the old presentation API.
export function applyMotionEvent(s,e,userTeamId){
  const user=e.teamId===userTeamId;
  if(['corner','freeKick','goalKick','throwIn','penalty'].includes(e.type))awardRestart(s,e.type,user,e);
  else if(e.type==='save'){const gk=s.players.find(p=>p.user===user&&p.gk);if(gk)takePossession(s,gk,'save');}
  else if(e.type==='goal'){s.owner=null;s.flight=null;s.ball={left:50,top:goalLine(user),height:0};s.hold=1.2;s.restart={type:'kickoff',user:!user};s.action='goal';}
}
