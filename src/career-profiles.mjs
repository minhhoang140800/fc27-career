import {decodePlaystyles} from '../mobile/career-playstyles.js';
import {normalizeTactics,POSITION_CODES} from '../mobile/career-tactics.js';

export const IQ_ROLES={1:'Goalkeeper',2:'Sweeper Keeper',3:'Fullback',4:'Wingback',5:'Falseback',6:'Attacking Wingback',7:'Defender',8:'Stopper',9:'Ball-Playing Defender',10:'Centre-Half',11:'Holding',12:'Deep-Lying Playmaker',13:'Box-to-Box',14:'Playmaker',15:'Half-Winger',16:'Winger',17:'Wide Playmaker',18:'Wide Midfielder',19:'Inside Forward',20:'Shadow Striker',21:'Target Forward',22:'False 9',23:'Poacher',24:'Advanced Forward',25:'Wide Half',26:'Classic 10',27:'Ball-Playing Keeper',28:'Inverted Wingback',29:'Wide Back',30:'Box Crasher',31:'False Winger',32:'Roaming Striker'};
export function readLoans(payload,date){
 const tag=n=>Buffer.concat([Buffer.from([4,0,0,0]),Buffer.from(n)]),start=payload.indexOf(tag('msnl')),end=payload.indexOf(tag('mrhm'),start+8);
 const out=new Map();if(start<0||end<start)return out;
 const b=payload.subarray(start,end);
 if(b.length<30||b[19]!==1)return out;
 const count=b.readUInt32LE(20);
 if(count>10000||24+count*20+6!==b.length)return out;
 for(let n=0;n<count;n++){
  const i=24+n*20;if(b[i]!==1||b[i+9]!==1)return new Map();
  const id=b.readUInt32LE(i+1),from=b.readUInt32LE(i+5),endDate=b.readUInt32LE(i+10);
  if(id<=0||from<=0||endDate<20000101||endDate>21001231||out.has(id))return new Map();
  if(endDate>=date)out.set(id,{from,endDate,source:'msnl'});
 }
 return out;
}
export function readSquadRoles(payload,teamId){
 const tag=Buffer.concat([Buffer.from([4,0,0,0]),Buffer.from('mtsp')]),start=payload.indexOf(tag);
 if(start<0)return new Map();
 const b=payload.subarray(start);
 if(b.length<23||b[8]!==1||b[9]!==1||b.readUInt32LE(10)!==teamId||b[18]!==1)return new Map();
 const count=b.readUInt32LE(19),roles=new Map(),names={1:'Crucial',2:'Important',3:'Rotation',4:'Sporadic',5:'Prospect'};
 if(count>100||23+count*8>b.length)return roles;
 for(let k=0;k<count;k++){
  const i=23+k*8;if(b[i]!==1)return new Map();
  const id=b.readUInt32LE(i+1),role=b[i+5];
  if(id===0xffffffff)continue;
  if(id<=0||!names[role]||roles.has(id))return new Map();
  roles.set(id,{id:role,name:names[role],source:'mtsp'});
 }
 return roles;
}
const FOCUS={1:'Defend',2:'Balanced',3:'Build-Up',4:'Support',5:'Attack',6:'Aggressive',7:'Ball-Winning',8:'Roaming',9:'Wide',10:'Versatile'};
const DUTY={1:'keeper',2:'sweeperKeeper',3:'fullback',4:'wingback',5:'invertedFullback',6:'wingback',7:'defender',8:'defender',9:'ballPlayingDefender',10:'holding',11:'holding',12:'deepPlaymaker',13:'boxToBox',14:'playmaker',15:'playmaker',16:'winger',17:'playmaker',18:'winger',19:'insideForward',20:'shadowStriker',21:'targetForward',22:'falseNine',23:'advancedForward',24:'advancedForward',25:'holding',26:'playmaker',27:'sweeperKeeper',28:'invertedFullback',29:'defender',30:'shadowStriker',31:'insideForward',32:'advancedForward'};
export function decodeSlotRole(value){
 if(!Number.isInteger(value)||value<0)return null;
 const id=(value>>>6)&63,focusId=value&63;
 return {raw:value,id,name:IQ_ROLES[id]||`Role ${id}`,focusId,focus:FOCUS[focusId]||'',duty:DUTY[id]};
}
export function exportTeamSheets(tables,teamId){
 return (tables.cm_teamsheets||[]).filter(s=>s.teamid===teamId).map(s=>({id:s.teamsheetid,name:s.teamsheetname||s.name||`Team sheet ${s.teamsheetid}`,favorite:!!s.isfavourite,
  plans:(tables.cm_mentalities||[]).filter(m=>m.teamid===teamId&&m.teamsheetid===s.teamsheetid).sort((a,b)=>a.mentalityid-b.mentalityid).map(m=>{
   const order=Array.from({length:52},(_,k)=>s[`playerid${k}`]).filter(id=>id>0);
   const slots=Array.from({length:11},(_,k)=>({playerid:m[`playerid${k}`]>0?m[`playerid${k}`]:order[k],posId:m[`position${k}`],x:m[`offset${k}x`],y:m[`offset${k}y`],fcRole:decodeSlotRole(m[`pos${k}role`]),instruction:decodeSlotRole(m[`pos${k}role`])?.duty}));
   const used=new Set(slots.map(p=>p.playerid)),rest=order.filter(id=>!used.has(id));
   return {id:m.mentalityid,name:m.tactic_name,code:m.code,active:!!m.activetactic,sourceFormationId:m.sourceformationid,rawBuildUp:m.buildupplay,rawDepth:m.defensivedepth,
    tactics:normalizeTactics({buildUp:['balanced','short','counter'][m.buildupplay]||'balanced',lineHeight:m.defensivedepth,pressing:m.defensivedepth>60?'high':m.defensivedepth<35?'low':'balanced'}),lineup:{formation:m.tactic_name,slots,subs:rest.slice(0,7),reserves:rest.slice(7)}};
  })})).filter(s=>s.plans.length);
}
export function playerMetadata(tables,teams){
 const youth=new Set((tables.career_youthplayers||[]).map(p=>p.playerid));
 const academy=new Set(teams.filter(t=>/Youth Squad|DO NOT USE|academy/i.test(t.name)).map(t=>t.teamid));
 const club=new Map((tables.teamplayerlinks||[]).map(p=>[p.playerid,p.teamid]));
 return new Map((tables.players||[]).map(p=>[p.playerid,{playstyles:decodePlaystyles(p),youth:youth.has(p.playerid)||academy.has(club.get(p.playerid)),positions:Array.from({length:7},(_,i)=>POSITION_CODES[p[`preferredposition${i+1}`]]).filter(Boolean),fcRoles:Array.from({length:9},(_,i)=>p[`role${i+1}`]).filter(v=>v>0)}]));
}
// Stage IDs and league IDs use different namespaces. Never resolve stage 135 as league 135.
export function resolveCompetitionNames(live,fixtures,standings,parsed){
 const names={132:'UEFA Super Cup',135:'UEFA Champions League',179:'UEFA Champions League',1314:'Supercopa de España',1350:'Copa de España',1422:'LALIGA EA SPORTS',1424:'LALIGA EA SPORTS',...live};
 const teams=new Map(parsed.teams.map(t=>[t.teamid,t.leagueid]));
 const leagues=new Map(parsed.leagues.map(l=>[l.leagueid,String(l.name||'').replace(/\s*\(\d+\)\s*$/,'')]));
 for(const id of new Set(fixtures.map(f=>f.competitionId))){
  if(names[id])continue;
  const rows=fixtures.filter(f=>f.competitionId===id),ids=new Set(rows.flatMap(f=>[f.home.teamId,f.away.teamId]).filter(t=>t>0)),ls=new Set([...ids].map(t=>teams.get(t)).filter(Boolean));
  if(ids.size>=8&&ls.size===1)names[id]=leagues.get([...ls][0]);
 }
 const standingByIndex=new Map(standings.map(s=>[s.index,s]));
 for(const f of fixtures){const name=names[f.competitionId];if(!name)continue;for(const side of [f.home,f.away]){const group=standingByIndex.get(side.standingIndex)?.groupId;if(group!=null&&!names[group])names[group]=name;}}
 for(const id of new Set(standings.map(s=>s.groupId))){
  if(names[id])continue;
  const ids=new Set(standings.filter(s=>s.groupId===id).map(s=>s.teamId).filter(t=>t>0));
  const related=fixtures.filter(f=>ids.has(f.home.teamId)&&ids.has(f.away.teamId));
  const comps=new Set(related.map(f=>f.competitionId));
  if(comps.size===1&&names[[...comps][0]])names[id]=names[[...comps][0]];
 }
 return names;
}
