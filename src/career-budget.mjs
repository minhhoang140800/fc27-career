import fs from 'node:fs';
import {captureLiveBudget} from '../mobile/career-budget.js';
export function readLiveBudget(liveFile,state) {
  try {return captureLiveBudget(fs.readFileSync(liveFile,'utf8'),state,fs.statSync(liveFile).mtimeMs);} catch {return null;}
}
export function selectBudgetCapture(fresh,cached,state) {
  for(const capture of (fresh?.source==='career-save'?[fresh,cached]:[cached,fresh])) if(['career-save','live-editor'].includes(capture?.source) && capture.saveSha1===state.save.sha1 && capture.teamId===state.userTeamId && capture.date===state.date && Number.isSafeInteger(capture.amount) && capture.amount>=0 && capture.amount<=2000000000) return capture;
  return null;
}

// Layout confirmed using unchanged saves: base, -€360k scouting and +€92m Diao sale.
// Reject other layouts instead of guessing a balance from arbitrary integers.
export function readSaveBudget(payload,state) {
 const tag=n=>Buffer.concat([Buffer.from([4,0,0,0]),Buffer.from(n)]);
 const start=payload.indexOf(tag('mnft')),end=payload.indexOf(tag('mvmt'),start+8);
 if(start<0||end-start!==3533||payload.indexOf(tag('mnft'),start+8)!==-1)return null;
 const b=payload.subarray(start,end);
 if(b[8]!==1||b[9]!==1||b[14]!==1||b.readUInt32LE(10)>1000000||b.readUInt32LE(2043)!==state.userTeamId)return null;
 const amount=b.readBigUInt64LE(2015);
 if(amount>2000000000n)return null;
 return {amount:Number(amount),currency:'EUR',source:'career-save',layout:'fc27-mnft-3533-v1',teamId:state.userTeamId,date:state.date,saveSha1:state.save.sha1};
}

export function readSaveFinance(payload,state){
 const budget=readSaveBudget(payload,state);if(!budget)return null;
 const tag=Buffer.concat([Buffer.from([4,0,0,0]),Buffer.from('mnft')]),start=payload.indexOf(tag);
 const travel=payload.readUInt32LE(start+99),youthScouting=payload.readUInt32LE(start+155);
 if(travel>100000000||youthScouting>100000000)return null;
 return {currency:'EUR',source:'career-save',saveSha1:state.save.sha1,availableBudget:budget.amount,seasonCosts:{travel,youthScouting}};
}
