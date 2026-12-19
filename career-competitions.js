export function competitionKind(name){
 if(/Asian Elite|Asian Champions|World Cup/i.test(name||''))return 'league';
 return /copa|supercopa|super cup|\bcup\b|coupe|pokal|coppa|taça|taca|knockout/i.test(name||'')?'knockout':'league';
}
const phaseName=n=>n===2?'Chung kết':n===4?'Bán kết':n===8?'Tứ kết':`Vòng ${n} đội`;
export function knockoutBracket(career,groupId,name){
 const names=career.compNames||{},standing=new Map(career.standings.map(s=>[s[0],s]));
 const relevant=new Set(Object.keys(names).filter(id=>names[id]===name).map(Number));relevant.add(Number(groupId));
 const fixtures=career.fixtures.filter(f=>relevant.has(f[1])||relevant.has(standing.get(f[5])?.[1])||relevant.has(standing.get(f[6])?.[1]));
 const groups=new Map();
 for(const f of fixtures){
  const gid=standing.get(f[5])?.[1]??f[1],list=groups.get(gid)||[];list.push(f);groups.set(gid,list);
 }
 const declared=career.standings.filter(s=>relevant.has(s[1])).reduce((m,s)=>m.set(s[1],(m.get(s[1])||0)+1),new Map());
 const counts=[...declared.values(),...Array.from(groups,([gid,fs])=>declared.get(gid)||fs.length*2)];
 let size=Math.max(2,...counts);size=2**Math.ceil(Math.log2(size));
 const phases=[];
 for(let n=size;n>=2;n/=2){
  const stage=[...groups].filter(([gid,fs])=>(declared.get(gid)||fs.length*2)===n).flatMap(([,fs])=>fs).sort((a,b)=>a[3]-b[3]||a[4]-b[4]);
  const ties=new Map();
  for(const f of stage){
   const key=f[7]>0&&f[8]>0?[f[7],f[8]].sort((a,b)=>a-b).join(':'):'fixture-'+f[0];
   const tie=ties.get(key)||{home:f[7],away:f[8],legs:[]};
   const result=career.progress?.results?.[f[0]];
   tie.legs.push({index:f[0],date:f[3],home:f[7],away:f[8],homeGoals:result?.homeGoals??f[9],awayGoals:result?.awayGoals??f[10],played:!!result||f[11]>0});ties.set(key,tie);
  }
  const games=[...ties.values()];
  phases.push({size:n,name:phaseName(n),games,pending:Math.max(0,n/2-games.length)});
 }
 return {phases,drawn:fixtures.length>0,teams:career.standings.filter(s=>s[1]===Number(groupId)&&s[2]>0).map(s=>s[2])};
}
