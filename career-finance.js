// PC notices describe the baseline. They never change the parallel balance again.
export function financeSummary(career){
 const team=career.userTeamId,transfers=career.progress?.transfers||[];
 const rows=transfers.filter(t=>t.fromTeamId===team||t.toTeamId===team).map((t,i)=>({id:'transfer-'+i,date:t.date||null,playerId:t.playerId,otherTeamId:t.fromTeamId===team?t.toTeamId:t.fromTeamId,kind:t.fromTeamId===team?'sale':'purchase',amount:(t.fromTeamId===team?1:-1)*(Number(t.fee)||0),source:'career'}));
 const income=rows.reduce((sum,r)=>sum+Math.max(0,r.amount),0),expenses=rows.reduce((sum,r)=>sum+Math.max(0,-r.amount),0),balance=career.progress?.budget??null,opening=career.budgetOrigin?.amount??null;
 const adjustments=balance==null||opening==null?null:balance-opening-income+expenses;
 const notices=(career.messages?.emails||[]).filter(m=>/PlayerSold/.test(m.bodyKey||m.subjectKey||'')).flatMap(m=>{
  const currency=(m.params||[]).filter(p=>p.raw&&p.raw.length>=16&&parseInt(p.raw.slice(10,12),16)===7).map(p=>{const b=p.raw.match(/../g).map(v=>parseInt(v,16));return b[1]+b[2]*256+b[3]*65536+b[4]*16777216;});
  if(!currency.length)return [];
  return [{id:'pc-'+m.id,date:m.date,playerId:m.params?.find(p=>p.type==='player')?.id,otherTeamId:m.params?.find(p=>p.type==='team')?.id,gross:currency[0],allocation:currency[1]??null,source:'pc',subject:m.subject}];
 });
 return {balance,opening,income,expenses,net:income-expenses,adjustments,rows:rows.reverse(),notices,seasonCosts:career.finance?.seasonCosts||null};
}
