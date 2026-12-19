// A live reading is eligible only close to the selected save, for the same club/date/squad.
export function validBudget(value) { return Number.isSafeInteger(value) && value >= 0 && value <= 2000000000; }
export function captureLiveBudget(text, state, liveMtimeMs) {
  const lines = String(text).split(/\r?\n/).map(l=>l.split('\t'));
  const meta = lines.find(c=>c[0]==='#META'), bg = lines.find(c=>c[0]==='BG'), info = lines.find(c=>c[0]==='BG_META');
  if(!meta || !bg || bg[1]?.trim()==='' || !state.save?.sha1) return null;
  const amount=Number(bg[1]), date=meta[3]?.split('/').reverse().join('');
  const capturedAt=info ? Number(info[2]) : liveMtimeMs;
  if(!validBudget(amount) || Number(meta[1])!==state.userTeamId || Number(date)!==state.date || !Number.isFinite(capturedAt) || !Number.isFinite(state.save.mtimeMs) || Math.abs(capturedAt-state.save.mtimeMs)>120000) return null;
  const liveIds=new Set(lines.filter(c=>c[0]==='P'&&Number(c[3])===state.userTeamId).map(c=>Number(c[1])));
  const ids=state.players.filter(p=>p[2]===state.userTeamId).map(p=>p[0]);
  if(!ids.length || ids.length!==liveIds.size || !ids.every(id=>liveIds.has(id))) return null;
  return {amount,currency:'EUR',source:'live-editor',api:info?.[1]||'legacy',capturedAt,teamId:state.userTeamId,date:state.date,saveSha1:state.save.sha1,match:'club-date-squad-save-time'};
}
export function startingBudget(state) {
  const source=state.budgetSource;
  if(!source || !['live-editor','career-save'].includes(source.source) || source.saveSha1!==state.save?.sha1 || source.teamId!==state.userTeamId || source.date!==state.date || source.amount!==state.budget || !validBudget(state.budget)) return null;
  return state.budget;
}
// Never alter a saved Career. Budget adoption happens only in createCareer().
export function initialBudgetState(state) {
  const budget=startingBudget(state);
  return {budget,origin:budget==null?null:structuredClone(state.budgetSource)};
}
