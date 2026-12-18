import fs from 'node:fs';
import {captureLiveBudget} from '../mobile/career-budget.js';
export function readLiveBudget(liveFile,state) {
  try {return captureLiveBudget(fs.readFileSync(liveFile,'utf8'),state,fs.statSync(liveFile).mtimeMs);} catch {return null;}
}
export function selectBudgetCapture(fresh,cached,state) {
  for(const capture of [cached,fresh]) if(capture?.source==='live-editor' && capture.saveSha1===state.save.sha1 && capture.teamId===state.userTeamId && capture.date===state.date && Number.isSafeInteger(capture.amount) && capture.amount>=0 && capture.amount<=2000000000) return capture;
  return null;
}
