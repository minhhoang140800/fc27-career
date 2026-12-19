export const branchKey=c=>`branch:${c.base?.file||c.save?.file}:${c.base?.sha1||c.save?.sha1}`;
export const messageKey=(type,x)=>type+':'+(x.id??x.key??x.subject??x.message??'')+':'+(x.date||'');
export function hydrateLoanFlags(c){
 const changed=new Set((c.progress?.transfers||[]).map(t=>t.playerId));
 for(const p of c.players||[]){const loan=p[18]?.loan;if(loan&&!changed.has(p[0])&&loan.endDate>=(c.progress?.date||c.date)&&p[2]!==loan.from){p[10]=1;p[11]=loan.from;}}
}
export function importReadHistory(c){
 if(c.inboxReadSchema===1)return;
 const read=new Set(c.readMessages||[]);
 // Imported PC correspondence is history. Do not label every old letter as a new phone notification.
 for(const [type,list] of [['e',c.messages?.emails],['c',c.messages?.chats]])for(const x of list||[])if(x.read!==false)read.add(messageKey(type,x));
 c.readMessages=[...read];c.inboxReadSchema=1;
}
const primaryPosition=code=>({RCB:'CB',LCB:'CB',RCM:'CM',LCM:'CM',RDM:'CDM',LDM:'CDM',RAM:'CAM',LAM:'CAM',RS:'ST',LS:'ST',RF:'CF',LF:'CF'}[code]||code);
export function canPlayPosition(player,code){
 const positions=player.meta?.positions?.length?player.meta.positions:[player.pos];
 return positions.some(p=>primaryPosition(p)===primaryPosition(code));
}
export function isAcademy(row,teams=[]){
 const id=Array.isArray(row)?row[2]:row.teamId,meta=Array.isArray(row)?row[18]:row.meta;
 return !!meta?.youth||/Youth Squad|DO NOT USE|academy/i.test(teams.find(t=>t[0]===id)?.[1]||'');
}
export function compareHub(a,b,key,direction=-1){
 const value=p=>({name:p.name,pos:p.pos,age:p.age,con:p.con,ovr:p.ovr,fit:p.fit,mor:p.mor,form:p.form,apps:p.st?.apps,g:p.st?.g,a:p.st?.a,avg:p.st?.avg}[key]);
 const x=value(a),y=value(b);
 if(x==null||y==null)return (x==null)-(y==null)||a.id-b.id;
 return (typeof x==='string'?x.localeCompare(y):x-y)*direction||a.id-b.id;
}
export const COMPETITIONS={132:'UEFA Super Cup',135:'UEFA Champions League',179:'UEFA Champions League',1314:'Supercopa de España',1350:'Copa de España',1422:'LALIGA EA SPORTS',1424:'LALIGA EA SPORTS'};
export function mergeReferenceData(c,remote){
 c.compNames={...COMPETITIONS,...c.compNames};
 if(!remote||remote.save?.sha1!==(c.base?.sha1||c.save?.sha1))return;
 c.referenceSchema=remote.exportSchema||c.referenceSchema;
 c.compNames={...c.compNames,...remote.compNames};
 c.teamSheets=structuredClone(remote.teamSheets||c.teamSheets||[]);
 c.messages=structuredClone(remote.messages||c.messages);
 c.finance=structuredClone(remote.finance||c.finance);
 const profiles=new Map(remote.players.map(p=>[p[0],p[18]]));
 for(const p of c.players)if(profiles.has(p[0]))p[18]=structuredClone(profiles.get(p[0]));
 hydrateLoanFlags(c);
}
