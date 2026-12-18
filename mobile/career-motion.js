// Continuous spatial presentation. Original Career Deck implementation; see docs/simulation-research.md.
const clamp = (v, lo = 3, hi = 97) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.left - b.left, a.top - b.top);
function rand(s) { s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0; return s.seed / 4294967296; }
export function createMotion(players, seed = 1) {
  const s = { seed, players: players.map(p => ({ ...p, left: p.left, top: p.top, vx: 0, vy: 0 })), ball: { left: 50, top: 50 }, owner: null, flight: null, decision: 0, clock: 0, hold: 0, action: 'kickoff', events: [], possessionTicks: {user:0,other:0}, stats: { passes: 0, carries: 0, tackles: 0, interceptions: 0 } };
  kickoff(s, true); return s;
}
export function kickoff(s, user) {
  const pool = s.players.filter(p => p.user === user && !p.gk);
  const p = pool.sort((a,b) => Math.abs(a.baseTop - 50) - Math.abs(b.baseTop - 50))[0];
  if (!p) return;
  p.left = 50; p.top = 50; s.owner = p.id; s.ball = { left: 50, top: 50 }; s.flight = null; s.decision = 1.2; s.hold = 0;
}
// Distance from a defender to a finite pass lane, not just to its recipient.
function lane(a, b, p) {
  const dx = b.left-a.left, dy = b.top-a.top, n = dx*dx+dy*dy;
  const t = n ? clamp(((p.left-a.left)*dx+(p.top-a.top)*dy)/n,0,1) : 0;
  return dist(p,{left:a.left+dx*t,top:a.top+dy*t});
}
export function tickMotion(s, dt = .1, tactic = 0) {
  const tactics = typeof tactic === 'number' ? {user:tactic,other:0} : tactic;
  dt = clamp(dt,.01,.2); s.clock += dt;
  s.events ||= []; s.possessionTicks ||= {user:0,other:0};
  if (s.hold > 0) { s.hold -= dt; if (s.hold <= 0 && s.restart != null) { kickoff(s,s.restart); s.restart = null; } else if(s.hold<=0 && s.savedBy != null) {s.owner=s.savedBy; s.savedBy=null;s.decision=.7;} return s; }
  let owner = s.players.find(p => p.id === s.owner);
  const attacking = owner?.user ?? s.flight?.user ?? true;
  s.possessionTicks[attacking?'user':'other']++;
  const nearest = s.players.filter(p => p.user !== attacking && !p.gk).sort((a,b) => dist(a,s.ball)-dist(b,s.ball)).slice(0,2);
  for (const p of s.players) {
    const own = p.user === attacking, dir = p.user ? -1 : 1;
    let x = p.baseLeft, y = p.baseTop;
    if (p.gk) { x = 50 + (s.ball.left-50)*.18; y = p.user ? 91 : 9; }
    else {
      const progress = p.user ? 100-s.ball.top : s.ball.top;
      const shift = own ? 10 + progress*.29 + ((p.user?tactics.user:tactics.other)*2) : (progress-50)*.25-4;
      x = 50 + (p.baseLeft-50)*(own?1.12:.84) + (s.ball.left-50)*(own?.12:.28);
      y = p.baseTop + dir*shift;
      if (own && owner && p.id !== owner.id && p.group === 'FWD') y += dir*9;
      if (!own && nearest.includes(p)) { x = s.ball.left; y = s.ball.top-dir*1.8; }
      if (p.id === s.owner) {
        // Persistent carry target: advance through space, steering around the closest defender.
        const defender = nearest[0], dodge = defender && dist(p,defender)<12 ? (p.left < defender.left ? -9 : 9) : (50-p.left)*.08;
        x = p.left+dodge; y = p.top+dir*15;
      }
      if (s.flight?.to === p.id) { x=s.flight.target.left; y=s.flight.target.top; }
    }
    x=clamp(x,5,95); y=clamp(y,p.gk?4:8,p.gk?96:92);
    // Separation and acceleration-limited steering prevent snapping back to formation anchors.
    for (const q of s.players) if(q!==p && dist(p,q)<4) { x+=(p.left-q.left)*.45; y+=(p.top-q.top)*.45; }
    const d=Math.hypot(x-p.left,y-p.top)||1, max=(p.gk?5:7)*(0.8+(p.ovr||70)/350)*(.75+(p.fitness??100)*.0025);
    const vx=(x-p.left)/d*Math.min(max,d*2), vy=(y-p.top)/d*Math.min(max,d*2), blend=1-Math.exp(-dt*5);
    p.vx+=(vx-p.vx)*blend; p.vy+=(vy-p.vy)*blend;
    p.left=clamp(p.left+p.vx*dt); p.top=clamp(p.top+p.vy*dt);
  }
  if (s.flight) {
    const f=s.flight, d=dist(s.ball,f.target), step=dt*37;
    if (d<=step) { s.ball={...f.target}; s.owner=f.to; s.flight=null; s.lastPasser=f.from; s.decision=.8+rand(s)*.8; }
    else { s.ball.left+=(f.target.left-s.ball.left)/d*step; s.ball.top+=(f.target.top-s.ball.top)/d*step;
      const interceptor=s.players.find(p=>p.user!==f.user&&!p.gk&&dist(p,s.ball)<2.2);
      if(interceptor) { s.owner=interceptor.id; s.flight=null; s.decision=.8; s.action='interception'; s.stats.interceptions++; }
    }
    return s;
  }
  owner=s.players.find(p=>p.id===s.owner);
  if(!owner) { const p=s.players.slice().sort((a,b)=>dist(a,s.ball)-dist(b,s.ball))[0]; if(p) s.owner=p.id; return s; }
  const dir=owner.user?-1:1;
  s.ball={left:owner.left+Math.sin(s.clock*12)*.35,top:clamp(owner.top+dir*1.1)};
  s.decision-=dt;
  const opponents=s.players.filter(p=>p.user!==owner.user&&!p.gk);
  const pressure=opponents.reduce((m,p)=>Math.min(m,dist(p,owner)),100);
  const challenger=pressure<2.7 ? opponents.slice().sort((a,b)=>dist(a,owner)-dist(b,owner))[0] : null;
  if(challenger && rand(s)<dt*.65*Math.exp((challenger.ovr-owner.ovr)/25)) {
    const p=challenger; s.owner=p.id; s.decision=.9; s.stats.tackles++; s.action='tackle'; return s;
  }
  if(s.decision>0) return s;
  const goalDistance = owner.user ? owner.top : 100-owner.top;
  if(!owner.gk && goalDistance < 25 && (goalDistance<16 || rand(s)<.5)) {
    const keeper=s.players.find(p=>p.user!==owner.user&&p.gk);
    const angle=Math.abs(owner.left-50);
    const teammates=s.players.filter(p=>p.user===owner.user), rivals=s.players.filter(p=>p.user!==owner.user);
    const avg=ps=>ps.reduce((a,p)=>a+p.ovr,0)/Math.max(1,ps.length);
    const advantage=Math.exp((avg(teammates)-avg(rivals))/12);
    const xG=clamp((.12 - goalDistance*.003 - angle*.002 + ((owner.ovr||70)-(keeper?.ovr||70))*.002)*advantage,.012,.4);
    const goal=rand(s)<xG, assist=s.players.find(p=>p.id===s.lastPasser&&p.user===owner.user&&p.id!==owner.id);
    const outcome=goal?'goal':rand(s)<.64?'save':'miss';
    s.events.push({type:'shot',user:owner.user,playerId:owner.id,playerName:owner.name,xG,outcome,left:owner.left,top:owner.top});
    if(goal) {s.events.push({type:'goal',user:owner.user,playerId:owner.id,playerName:owner.name,assistId:assist?.id??null,assistName:assist?.name??null});s.restart=!owner.user;s.hold=1;}
    else {s.events.push({type:outcome,user:outcome==='save'?!owner.user:owner.user,playerId:outcome==='save'?(keeper?.id??null):owner.id,playerName:outcome==='save'?(keeper?.name??null):owner.name});s.savedBy=keeper?.id;s.hold=.65;}
    s.ball={left:goal?50:(keeper?.left||50),top:owner.user?3:97};s.owner=null;s.flight=null;s.action=goal?'goal':'shot';s.lastPasser=null;
    return s;
  }
  const candidates=s.players.filter(p=>p.user===owner.user&&p.id!==owner.id&&!p.gk&&dist(owner,p)<48).map(p=>{
    const progress=(p.top-owner.top)*dir, safety=opponents.reduce((m,q)=>Math.min(m,lane(owner,p,q)),30);
    return {p,score:progress*.65+safety*1.1-dist(owner,p)*.12+(rand(s)-.5)*3};
  }).sort((a,b)=>b.score-a.score);
  if(candidates.length && (owner.gk || pressure<9 || rand(s)<.58)) {
    const p=candidates[0].p, target={left:clamp(p.left+p.vx*.45),top:clamp(p.top+p.vy*.45)};
    s.flight={from:owner.id,to:p.id,user:owner.user,target}; s.owner=null; s.stats.passes++; s.action='pass';
  } else { s.stats.carries++; s.action='carry'; }
  s.decision=1.4+rand(s)*1.8;
  return s;
}
export function applyMotionEvent(s, e, userTeamId) {
  const user=e.teamId===userTeamId;
  if(e.type==='goal') { s.flight=null; s.owner=null; s.ball={left:50,top:user?2:98}; s.hold=1.4; s.restart=!user; s.action='goal'; }
  else if(e.type==='save') {
    const gk=s.players.find(p=>p.user===user&&p.gk);
    if(gk) { s.owner=gk.id; s.flight=null; s.ball={left:gk.left,top:gk.top}; s.decision=.9; s.action='save'; }
  } else if(e.type==='corner') { s.ball={left:4,top:user?4:96}; s.owner=null; s.flight=null; s.hold=.5; s.restart=user; }
  else if(e.type==='shot') {
    const p=s.players.find(p=>p.id===e.playerId);
    // Preserve player positions. Show a shot from the actual current carrier's zone.
    if(p) { s.owner=p.id; s.ball={left:p.left,top:p.top}; s.action='shot'; }
  }
}
