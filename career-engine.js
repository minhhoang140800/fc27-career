import {isAcademy,importReadHistory,hydrateLoanFlags} from './career-data.js';
import {initialBudgetState} from './career-budget.js';
import { seasonYear, discoverLeagues, generateSeason, seasonStats } from './career-season.js';
import { createMotion, tickMotion } from './career-motion.js';
import {unpackSkills,SKILL_KEYS,skill} from './career-skills.js';
import {normalizeTactics,playerDuty,POSITION_CODES} from './career-tactics.js';
const copy = value => JSON.parse(JSON.stringify(value));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const caches = new WeakMap();
const groups = ['GK', 'DEF', 'MID', 'FWD'];
const quotas = [1, 4, 3, 3];

function hash(value) {
  let h = 2166136261;
  for (const char of String(value)) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

// Mulberry32. The RNG state survives serialization.
function random(holder) {
  holder.seed = (holder.seed + 0x6D2B79F5) >>> 0;
  let t = holder.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function indexes(career) {
  if (!caches.has(career)) {
    const rosters = new Map();
    for (const p of career.players) {
      if (!rosters.has(p[2])) rosters.set(p[2], []);
      rosters.get(p[2]).push(p);
    }
    const standingGroups = new Map();
    for (const row of career.standings) {
      standingGroups.set(row[1], (standingGroups.get(row[1]) || 0) + 1);
    }
    caches.set(career, {
      rosters,
      players: new Map(career.players.map(p => [p[0], p])),
      teams: new Map(career.teams.map(t => [t[0], t])),
      fixtures: new Map(career.fixtures.map(f => [f[0], f])),
      standings: new Map(career.standings.map(s => [s[0], s])),
      standingGroups,
    });
  }
  return caches.get(career);
}

export function createCareer(state) {
  const { version, date, userTeamId, userTeamName, save, compNames, teams, players, standings, fixtures, lineup } = state;
  const career = copy({ version, date, userTeamId, userTeamName, save, compNames, teams, players, standings, fixtures, lineup, messages: state.messages, stats: state.stats, finance:state.finance });
  career.referenceSchema=state.exportSchema||0;
  career.teamSheets=copy(state.teamSheets||[]);
  const sheetIndex=career.teamSheets.findIndex(s=>s.favorite);
  if(sheetIndex>=0)career.teamSheetKey=`${sheetIndex}:${Math.max(0,career.teamSheets[sheetIndex].plans.findIndex(p=>p.active))}`;
  career.skillSchema=state.skillSchema||[...SKILL_KEYS];
  if(state.skillSchema)career.skillSource={saveSha1:state.save.sha1,exportedAt:state.exportedAt};
  career.tactics=normalizeTactics(state.tactics||0);
  career.base = { file: save.file, sha1: save.sha1 };
  const initial=initialBudgetState(state);
  career.budgetOrigin=initial.origin;
  career.progress = { date, results: {}, transfers: [], budget: initial.budget, news: [] };
  career.season = {year:seasonYear(career)};
  career.seed = (state.seed ?? hash([save?.sha1, date, userTeamId].join(':'))) >>> 0;
  Object.defineProperty(career, "state", { get: () => career, configurable: true });
  hydrateLoanFlags(career);
  importReadHistory(career);
  return career;
}

export function loadCareer(json) {
  const career = typeof json === 'string' ? JSON.parse(json) : copy(json);
  if (!career.progress || !Array.isArray(career.fixtures)) throw new TypeError('Invalid career data');
  if(!career.season) { const d=career.date || career.progress.date; career.season={year:Math.floor(d/10000)-(Math.floor(d/100)%100<7?1:0)}; }
  Object.defineProperty(career, "state", { get: () => career, configurable: true });
  hydrateLoanFlags(career);
  importReadHistory(career);
  hydrateMatchPlaystyles(career);
  return career;
}

export function hydrateMatchPlaystyles(career){
 const match=career.activeMatch;if(!match)return;
 const profiles=new Map((career.players||[]).map(p=>[p[0],p[18]?.playstyles]));
 for(const p of [...(match.home?.lineup||[]),...(match.home?.bench||[]),...(match.away?.lineup||[]),...(match.away?.bench||[]),...(match.motion?.players||[])]){
  const profile=profiles.get(p.id);if(profile)p.playstyles={...profile.styles};
 }
}

const isUser = (career, f) => f[7] === career.userTeamId || f[8] === career.userTeamId;
const pending = (career, f) => f[11] === 0 && f[9] == null && f[10] == null &&
  f[7] > 0 && f[8] > 0 && f[7] !== f[8] && !Object.hasOwn(career.progress.results, f[0]);
const chronological = (a, b) => a[3] - b[3] || a[4] - b[4] || a[0] - b[0];

export function nextUserFixture(career) {
  return career.fixtures.filter(f => isUser(career, f) && pending(career, f) && f[3] >= career.progress.date)
    .sort(chronological)[0] ?? null;
}

export function fixturesOn(career, date) {
  return career.fixtures.filter(f => f[3] === Number(date)).sort(chronological).map(f => {
    const result = career.progress.results[f[0]];
    if (!result) return f.slice();
    const row = f.slice();
    row[9] = result.homeGoals;
    row[10] = result.awayGoals;
    row[11] = result.homePens == null ? 1 : 3;
    return row;
  });
}

export function table(career, groupId) {
  const rows = career.standings.filter(s => s[1] === Number(groupId) && s[2] > 0).map(s => s.slice());
  const byIndex = new Map(rows.map(s => [s[0], s]));
  function add(index, gf, ga) {
    const row = byIndex.get(index);
    if (!row) return;
    row[gf > ga ? 3 : gf === ga ? 4 : 5]++;
    row[6] += gf;
    row[7] += ga;
    row[8] += gf > ga ? 3 : gf === ga ? 1 : 0;
  }
  for (const [id, r] of Object.entries(career.progress.results)) {
    const f = indexes(career).fixtures.get(Number(id));
    if (!f) continue;
    add(f[5], r.homeGoals, r.awayGoals);
    add(f[6], r.awayGoals, r.homeGoals);
  }
  return rows.sort((a, b) => b[8] - a[8] || (b[6] - b[7]) - (a[6] - a[7]) || b[6] - a[6] || a[2] - b[2]);
}

function tomorrow(date) {
  const d = new Date(Date.UTC(Math.floor(date / 10000), Math.floor(date / 100) % 100 - 1, date % 100 + 1));
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

export function advanceDay(career) {
  const due = nextUserFixture(career);
  if (due?.[3] === career.progress.date) return { date: career.progress.date, simulated: 0, userMatchToday: due };
  let carrySimulated = 0;
  for (const f of career.fixtures.filter(f => f[3] === career.progress.date && !isUser(career,f) && pending(career,f))) { quickSim(career,f[0]); carrySimulated++; }
  for (const p of career.players) if (p[13] != null) p[13] = Math.min(100, p[13] + 9);
  const date = career.progress.date = tomorrow(career.progress.date);
  let simulated = carrySimulated;
  let userMatchToday = null;
  for (const f of career.fixtures.filter(f => f[3] === date).sort(chronological)) {
    if (!pending(career, f)) continue;
    if (isUser(career, f)) userMatchToday ??= f;
    else {
      quickSim(career, f[0]);
      simulated++;
    }
  }
  return { date, simulated, userMatchToday };
}

export function advanceToNextMatch(career) {
  for (let day = 0; day <= 60; day++) {
    const fixture = nextUserFixture(career);
    if (!fixture) return null;
    if (fixture?.[3] === career.progress.date) return fixture;
    if (day < 60) advanceDay(career);
  }
  return null;
}

function playerSnapshot(p,career) {
  const fitness = p[13] ?? 100, morale = p[14] ?? 70;
  const skills=unpackSkills(p[17],career.skillSchema);
  return { id: p[0], name: p[1], group: p[4], position: p[3], fitness, morale, ovr: p[6], skills, playstyles:{...(p[18]?.playstyles?.styles||{})},
    skillSource:Object.keys(skills).length?'save':'estimated' };
}

function makeSide(career, teamId) {
  const idx = indexes(career);
  const roster = (idx.rosters.get(teamId) || []).filter(p => !p[16]).slice().sort((a, b) => b[6] - a[6] || a[0] - b[0]);
  const user = teamId === career.userTeamId;
  const selected = [];
  const add = p => { if (p && !selected.includes(p) && selected.length < 11) selected.push(p); };
  if (user) {
    for (const slot of career.lineup?.slots || []) {
      const p = idx.players.get(slot.playerid);
      if (p?.[2] === teamId && !p[16]) add(p);
    }
  }
  for (let i = 0; i < groups.length; i++) {
    const need = quotas[i] - selected.filter(p => p[4] === groups[i]).length;
    for (const p of roster.filter(p => p[4] === groups[i] && !selected.includes(p)).slice(0, Math.max(0, need))) add(p);
  }
  for (const p of roster) add(p);
  let bench = roster.filter(p => !selected.includes(p));
  if (user && career.lineup?.subs?.length) {
    const order = career.lineup.subs;
    bench = order.map(id => bench.find(p => p[0] === id)).filter(Boolean);
  }
  const team = idx.teams.get(teamId);
  return { teamId, name: team?.[1] ?? String(teamId), user, tactic: 0, tactics:normalizeTactics(user?career.tactics:0), lineup: selected.map(p=>playerSnapshot(p,career)),
    bench: bench.map(p=>playerSnapshot(p,career)), used: [], substitutions: 0, goals: 0, shots: 0, xG: 0,
    yellow: {}, ratings: Object.fromEntries(selected.map(p => [p[0], 6.5])),
    fallbackOvr: team?.[3] || 65 };
}

function strength(side) {
  const averages = groups.map(group => {
    const players = side.lineup.filter(p => p.group === group);
    return players.length ? players.reduce((sum, p) => sum + p.ovr * (0.88 + (p.fitness ?? 100) * .0012) * (.97 + (p.morale ?? 70) * .00043), 0) / players.length : side.fallbackOvr - 12;
  });
  const [gk, def, mid, fwd] = averages;
  const missing = Math.max(0, 11 - side.lineup.length) * 2;
  return { attack: fwd * 0.55 + mid * 0.35 + def * 0.1 + side.tactic * 2.4 - missing,
    defense: def * 0.55 + gk * 0.3 + mid * 0.15 - side.tactic * 2.1 - missing,
    midfield: mid - missing + side.tactic * 1.5 };
}

function knockout(career, fixture) {
  const idx = indexes(career);
  const name = career.compNames?.[fixture[1]] || '';
  const row = idx.standings.get(fixture[5]);
  const groupSize = idx.standingGroups.get(row?.[1]);
  if (/super\s*cup|supercopa|copa|\bcup\b/i.test(name) && !/champions league|asian elite/i.test(name)) return true;
  if (/champions league|asian elite/i.test(name)) return groupSize <= 2;
  if (/league|liga|serie|bundesliga|ligue|division/i.test(name)) return false;
  return groupSize === 2;
}

export function startMatch(career, fixtureIndex, { userTactic = career.tactics?.mentality??0, tactics, seed } = {}) {
  const f = indexes(career).fixtures.get(Number(fixtureIndex));
  if (!f || !pending(career, f)) throw new Error('Fixture is not playable');
  const match = { fixtureIndex: f[0], fixture: f.slice(), seed: (seed ?? hash([career.seed, f[0]].join(':'))) >>> 0,
    minute: 0, duration: 90, finished: false, knockout: knockout(career, f),
    home: makeSide(career, f[7]), away: makeSide(career, f[8]), events: [], possession: { home: 50, away: 50 }, motm: null };
  match.userSide = match.away.user ? "away" : match.home.user ? "home" : null;
  for (const side of [match.home, match.away]) {
    Object.defineProperties(side, { onPitch: { get: () => side.lineup }, subsUsed: { get: () => side.substitutions } });
  }
  Object.defineProperties(match, {
    homeGoals: { get: () => match.home.goals }, awayGoals: { get: () => match.away.goals },
    stats: { get: () => ({ shots: { home: match.home.shots, away: match.away.shots }, xg: { home: match.home.xG, away: match.away.xG } }) },
  });
  setTactic(match, userTactic);
  if(tactics)setTactics(match,tactics);
  initializeSpatial(match, career);
  return match;
}

function userSide(match) {
  return match.home.user ? match.home : match.away.user ? match.away : null;
}

export function setTactic(match, level) {
  const side = userSide(match);
  if (!side || match.finished || !Number.isInteger(level) || level < -2 || level > 2) return false;
  side.tactic = level;
  side.tactics=normalizeTactics({...side.tactics,mentality:level});
  return true;
}
export function setTactics(match,patch) {
  const side=userSide(match);if(!side||match.finished||!patch||typeof patch!=='object')return false;
  side.tactics=normalizeTactics({...side.tactics,...patch});side.tactic=side.tactics.mentality;return true;
}

function adjust(side, id, amount) {
  if (id != null) side.ratings[id] = clamp((side.ratings[id] ?? 6.5) + amount, 6, 10);
}

function event(match, list, type, side, fields = {}) {
  match.eventSequence=(match.eventSequence??match.events.length)+1;
  const item = { minute: match.minute, sequence:match.eventSequence, type, teamId: side?.teamId ?? null, ...fields };
  list.push(item);
  return item;
}

function weighted(match, players, weights) {
  if (!players.length) return null;
  const values = players.map(p => (weights[p.group] ?? 1) * Math.max(1, p.ovr) ** 1.5);
  let pick = random(match) * values.reduce((a, b) => a + b, 0);
  for (let i = 0; i < players.length; i++) {
    pick -= values[i];
    if (pick <= 0) return players[i];
  }
  return players.at(-1);
}

function replacePlayer(match, side, outId, inId, list) {
  const position = side.lineup.findIndex(p => p.id === outId);
  const reserve = side.bench.findIndex(p => p.id === inId);
  if (match.finished || side.substitutions >= 5 || position < 0 || reserve < 0) return false;
  const outgoing = side.lineup[position];
  recordWork(match,outgoing);
  const incoming = side.bench.splice(reserve, 1)[0];
  side.lineup[position] = incoming;
  side.used.push(outgoing);
  side.substitutions++;
  side.ratings[inId] = 6.5;
  if (match.motion) syncSpatialRoster(match, outId, inId);
  event(match, list, 'sub', side, { outId, inId, outName: outgoing.name, inName: incoming.name });
  return true;
}
function recordWork(match,p) {
  const spatial=match.motion?.players.find(q=>q.id===p.id);
  if(spatial){p.workTime=spatial.workTime||0;p.workEffort=spatial.workEffort||0;}
}

export function substitute(match, outId, inId) {
  const side = userSide(match);
  return side ? replacePlayer(match, side, outId, inId, match.events) : false;
}

function discipline(match, side, list, foul) {
  if (!foul || random(match) >= .24 + Math.max(0, side.tactic) * .04) return;
  const p = side.lineup.find(p => p.id === foul.playerId);
  if (!p) return;
  const red = side.yellow[p.id] || random(match) < 0.025;
  if (red) {
    recordWork(match,p);
    side.lineup = side.lineup.filter(player => player.id !== p.id);
    side.used.push(p);
    adjust(side, p.id, -0.7);
    event(match, list, 'red', side, { playerId: p.id, playerName: p.name, secondYellow: Boolean(side.yellow[p.id]) });
  } else {
    side.yellow[p.id] = 1;
    adjust(side, p.id, -0.15);
    event(match, list, 'yellow', side, { playerId: p.id, playerName: p.name });
  }
}

function cpuSub(match, side, list) {
  if (side.user || match.minute < 60 || match.minute > 80 || match.minute % 5 !== 0 || random(match) > 0.72) return;
  const candidates = side.lineup.filter(p => p.group !== 'GK' && side.bench.some(b => b.group === p.group));
  const out = candidates.sort((a, b) => side.ratings[a.id] - side.ratings[b.id] || a.ovr - b.ovr)[0];
  const incoming = out && side.bench.find(p => p.group === out.group);
  if (incoming) replacePlayer(match, side, out.id, incoming.id, list);
}

function shootout(match, list) {
  let home = 0, away = 0;
  const chance = side => clamp(0.76 + (strength(side).attack - 75) * 0.003, 0.65, 0.9);
  for (let round = 1; round <= 5; round++) {
    home += Number(random(match) < chance(match.home));
    if (home - away > 6 - round || away - home > 5 - round) break;
    away += Number(random(match) < chance(match.away));
    if (Math.abs(home - away) > 5 - round) break;
  }
  while (home === away) {
    home += Number(random(match) < chance(match.home));
    away += Number(random(match) < chance(match.away));
  }
  match.homePens = home;
  match.awayPens = away;
  event(match, list, 'penalties', null, { homePens: home, awayPens: away, home, away });
}

function conclude(match, list) {
  match.finished = true;
  const rated = [];
  for (const side of [match.home, match.away]) {
    for (const p of [...side.lineup, ...side.used]) {
      adjust(side, p.id, side.goals > (side === match.home ? match.away.goals : match.home.goals) ? 0.25 : 0);
      if (p.group === 'GK' && (side === match.home ? match.away.goals : match.home.goals) === 0) adjust(side, p.id, 0.35);
      side.ratings[p.id] = +side.ratings[p.id].toFixed(1);
      rated.push({ playerId: p.id, playerName: p.name, teamId: side.teamId, rating: side.ratings[p.id] });
    }
  }
  match.motm = rated.sort((a, b) => b.rating - a.rating || a.playerId - b.playerId)[0] ?? null;
  match.ratings = rated;
  event(match, list, 'fulltime', null, { homeGoals: match.home.goals, awayGoals: match.away.goals });
}

export function stepMinute(match) {
  if (match.finished) return [];
  for (let n = match.motionTicks || 0; n < 24; n++) advanceMatchTick(match);
  match.minute++;
  const list = match.minuteEvents || [];
  match.minuteEvents = [];
  match.motionTicks = 0;
  const pt = match.motion.possessionTicks, total = pt.user + pt.other;
  if (total) {
    const hp = (match.homeSpatial ? pt.user : pt.other) / total * 100;
    match.possession = {home:+hp.toFixed(2),away:+(100-hp).toFixed(2)};
  }
  const liveCount=list.length;
  cpuSub(match, match.home, list);
  cpuSub(match, match.away, list);
  syncSpatialRoster(match);
  if (match.minute === 45) event(match, list, 'halftime', null);
  if (match.minute === match.duration) {
    if (match.knockout && match.home.goals === match.away.goals && match.duration === 90) {
      match.duration = 120;
      event(match, list, 'extraTime', null);
    } else {
      if (match.knockout && match.home.goals === match.away.goals) shootout(match, list);
      conclude(match, list);
    }
  }
  match.events.push(...list.slice(liveCount));
  return list;
}

function collectSpatialEvents(match) {
  const list=[];
  for (const item of match.motion.events.splice(0)) {
    const side = item.user === match.homeSpatial ? match.home : match.away;
    if (item.type === 'shot') { side.shots++; side.xG += item.xG; }
    if (item.type === 'goal') { side.goals++; adjust(side,item.playerId,.85); adjust(side,item.assistId,.5); }
    if (item.type === 'save') adjust(side,item.playerId,.08);
    event(match,list,item.type,side,{...item,minute:match.minute+1,homeGoals:match.home.goals,awayGoals:match.away.goals});
    if (item.type === 'foul') discipline(match, side, list, item);
  }
  for(const e of list)e.minute=match.minute+1;
  if(list.length)syncSpatialRoster(match);
  (match.minuteEvents ||= []).push(...list);
  match.events.push(...list);
  return list;
}

// Position ids used by the save (players.preferredposition1)
const POS_ID = { GK: 0, SW: 1, RWB: 2, RB: 3, RCB: 4, CB: 5, LCB: 6, LB: 7, LWB: 8, RDM: 9, CDM: 10, LDM: 11, RM: 12, RCM: 13, CM: 14, LCM: 15, LM: 16, RAM: 17, CAM: 18, LAM: 19, RF: 20, CF: 21, LF: 22, RW: 23, RS: 24, ST: 25, LS: 26, LW: 27 };

// Per-player lines written into the save's season statistics:
// [playerId, teamId, minutes, goals, assists, yellow, red, rating x10, cleanSheet 0/1, positionId]
function playerLines(career, match) {
  const idx = indexes(career);
  const lines = [];
  for (const side of [match.home, match.away]) {
    const conceded = side === match.home ? match.away.goals : match.home.goals;
    const end = match.duration;
    const inAt = new Map(); const outAt = new Map();
    for (const p of [...side.lineup, ...side.used]) if (!inAt.has(p.id)) inAt.set(p.id, 0);
    for (const e of match.events) {
      if (e.teamId !== side.teamId) continue;
      if (e.type === 'sub') { inAt.set(e.inId, e.minute); outAt.set(e.outId, e.minute); }
      if (e.type === 'red') outAt.set(e.playerId, e.minute);
    }
    const count = (type, key = 'playerId') => (id) => match.events.filter((e) => e.type === type && e.teamId === side.teamId && e[key] === id).length;
    const goals = count('goal'), assists = count('goal', 'assistId'), yellows = count('yellow'), reds = count('red');
    for (const [id, from] of inAt) {
      const minutes = Math.max(1, Math.min(120, (outAt.get(id) ?? end) - from));
      const p = idx.players.get(id);
      const onPitchAllGame = from === 0 && !outAt.has(id);
      lines.push([id, side.teamId, minutes, Math.min(7, goals(id)), assists(id), Math.min(2, yellows(id)), Math.min(1, reds(id)),
        Math.round((side.ratings[id] ?? 6.5) * 10), conceded === 0 && onPitchAllGame ? 1 : 0, POS_ID[p?.[3]] ?? 14]);
    }
  }
  return lines;
}

export function finishMatch(career, match) {
  const existing = career.progress.results[match.fixtureIndex];
  if (existing) return existing;
  const f = indexes(career).fixtures.get(match.fixtureIndex);
  if (!f || !pending(career, f) || !match.finished || f[7] !== match.home.teamId || f[8] !== match.away.teamId) {
    throw new Error('Match is not finished or does not belong to this career');
  }
  const result = { homeGoals: match.home.goals, awayGoals: match.away.goals };
  if (match.homePens != null) Object.assign(result, { homePens: match.homePens, awayPens: match.awayPens });
  result.players = playerLines(career, match);
  for (const line of result.players) {
    const p=indexes(career).players.get(line[0]);if(!p||p[13]==null)continue;
    const side=line[1]===match.home.teamId?match.home:match.away,stamina=skill({ovr:p[6],skills:unpackSkills(p[17],career.skillSchema)},'stamina');
    const work=match.motion.players.find(q=>q.id===line[0])||side.used.find(q=>q.id===line[0]);
    const fallback=(side.tactics?.pressing==='high'?1.18:side.tactics?.pressing==='low'?.92:1)*(.85+(side.tactics?.tempo??50)*.003);
    const effort=work?.workTime?work.workEffort/work.workTime:fallback;
    p[13]=Math.max(15,p[13]-line[2]*.22*(1.35-stamina*.005)*effort*(p[4]==='GK'?.35:1));
  }
  career.progress.results[f[0]] = result;
  if (isUser(career, f)) {
    (career.progress.recent ??= []).push({ home: f[7], away: f[8], date: f[3], comp: f[1], ...result });
  }
  return result;
}

export function quickSim(career, fixtureIndex, options = {}) {
  const existing = career.progress.results[fixtureIndex];
  if (existing) return existing;
  const match = startMatch(career, fixtureIndex, options);
  match.quick = true;
  while (!match.finished) stepMinute(match);
  return finishMatch(career, match);
}

export function playerValue(p) {
  const age = p.age ?? p[5], ovr = p.ovr ?? p[6], potential = Math.max(0, (p.pot ?? p[7]) - ovr);
  const ageFactor = age < 24 ? 1.12 : age <= 28 ? 1 : Math.max(0.15, 1 - (age - 28) * 0.095);
  return Math.max(50000, Math.round(400000 * Math.exp((ovr - 60) * 0.17) * ageFactor * (1 + potential * 0.038) / 10000) * 10000);
}

const validMoney = fee => Number.isSafeInteger(fee) && fee >= 0;
const squadSize = career => (indexes(career).rosters.get(career.userTeamId) || []).length;

function transfer(career, player, toTeamId, fee) {
  career.progress.transfers.push({ date:career.progress.date, playerId: player[0], fromTeamId: player[2], toTeamId, fee });
  player[2] = toTeamId;
  caches.delete(career);
}

function refreshLineup(career) {
  const roster = indexes(career).rosters.get(career.userTeamId) || [];
  const ids = new Set(roster.map(p => p[0]));
  const lineup = career.lineup;
  if (!lineup) return;
  const used = new Set();
  for (const slot of lineup.slots || []) {
    if (ids.has(slot.playerid) && !used.has(slot.playerid)) used.add(slot.playerid);
    else slot.playerid = null;
  }
  const sorted = roster.slice().sort((a, b) => b[6] - a[6]);
  for (const slot of lineup.slots || []) {
    if (slot.playerid != null) continue;
    const group = slot.posId === 0 ? 'GK' : slot.posId <= 8 ? 'DEF' : slot.posId <= 19 ? 'MID' : 'FWD';
    const p = sorted.find(p => !used.has(p[0]) && p[4] === group) || sorted.find(p => !used.has(p[0]));
    if (p) { slot.playerid = p[0]; used.add(p[0]); }
  }
  const benchSize = lineup.subs?.length ?? 7;
  lineup.subs = (lineup.subs || []).filter(id => ids.has(id) && !used.has(id));
  for (const id of lineup.subs) used.add(id);
  for (const p of sorted) {
    if (lineup.subs.length >= benchSize) break;
    if (!used.has(p[0])) { lineup.subs.push(p[0]); used.add(p[0]); }
  }
  lineup.reserves = roster.filter(p => !used.has(p[0])).map(p => p[0]);
}

export function bid(career, playerId, fee) {
  if (career.progress.budget == null) return { rejected: true, reason: "Chưa thiết lập ngân sách Career" };
  const player = indexes(career).players.get(playerId);
  if (!player || isAcademy(player,career.teams) || player[2] === career.userTeamId || player[2] <= 0 || player[10] || !indexes(career).rosters.get(career.userTeamId)?.some(p => p[12] === player[12]) || !validMoney(fee) || fee > career.progress.budget) return { rejected: true };
  const value = playerValue(player);
  if (fee < value * 0.72) return { rejected: true };
  if (fee < value) return { counter: value };
  transfer(career, player, career.userTeamId, fee);
  career.progress.budget -= fee;
  refreshLineup(career);
  return { accepted: true };
}

// Generate an offer without committing it; acceptance is a separate explicit action.
export function sellOffer(career, playerId) {
  const player = indexes(career).players.get(playerId);
  if (!player || player[2] !== career.userTeamId || player[10] || squadSize(career) <= 16) return { rejected: true };
  const idx = indexes(career);
  const candidates = career.teams.filter(t => t[0] !== career.userTeamId && t[0] > 0 &&
    Math.abs(t[3] - player[6]) <= 12 && (idx.rosters.get(t[0]) || []).some(p => p[12] === player[12]));
  if (!candidates.length) return { rejected: true };
  const team = candidates[Math.floor(random(career) * candidates.length)];
  const fee = Math.round(playerValue(player) * (0.85 + random(career) * 0.35) / 10000) * 10000;
  return { playerId, fromTeamId: career.userTeamId, toTeamId: team[0], teamId: team[0], teamName: team[1], fee };
}

export function acceptSellOffer(career, offer) {
  const player = indexes(career).players.get(offer?.playerId);
  if (!player || player[2] !== career.userTeamId || player[10] || squadSize(career) <= 16 ||
      offer.fromTeamId !== career.userTeamId || offer.toTeamId === career.userTeamId ||
      !indexes(career).teams.has(offer.toTeamId) || !validMoney(offer.fee)) return { rejected: true };
  transfer(career, player, offer.toTeamId, offer.fee);
  career.progress.budget = (career.progress.budget ?? 0) + offer.fee;
  refreshLineup(career);
  return { accepted: true };
}

// Positive cashDelta is paid by the user; negative cashDelta is received.
export function swapDeal(career, myPlayerId, theirPlayerId, cashDelta) {
  if (career.progress.budget == null) return { rejected: true, reason: "Chưa thiết lập ngân sách Career" };
  const idx = indexes(career);
  const mine = idx.players.get(myPlayerId), theirs = idx.players.get(theirPlayerId);
  if (!mine || !theirs || isAcademy(theirs,career.teams) || mine[2] !== career.userTeamId || theirs[2] === career.userTeamId ||
      theirs[2] <= 0 || mine[10] || theirs[10] || mine[12] !== theirs[12] ||
      !Number.isSafeInteger(cashDelta) || cashDelta > career.progress.budget ||
      squadSize(career) < 16 || playerValue(mine) + cashDelta < playerValue(theirs) * 0.95) return { rejected: true };
  const other = theirs[2];
  transfer(career, mine, other, Math.max(0, -cashDelta));
  transfer(career, theirs, career.userTeamId, Math.max(0, cashDelta));
  career.progress.budget -= cashDelta;
  refreshLineup(career);
  return { accepted: true };
}

let journalSequence = 0;
export function buildJournal(career) {
  const content = JSON.stringify([career.progress.date, career.progress.results, career.progress.transfers]);
  const fingerprint = hash(content);
  if (career.journal?.fingerprint !== fingerprint) {
    const createdAt = new Date().toISOString();
    career.journal = { fingerprint, createdAt, id: [createdAt, career.save.sha1, ++journalSequence, fingerprint].join("-") };
  }
  const { id, createdAt } = career.journal;
  const { file, sha1 } = career.save;
  return { version: 1, id, createdAt,
    userTeamId: career.userTeamId, base: { file, sha1 }, date: career.progress.date,
    results: Object.entries(career.progress.results).map(([fixture, result]) => ({ fixture: Number(fixture), ...result })),
    transfers: copy(career.progress.transfers) };
}




export function restoreMatch(data) {
  const match = copy(data);
  match.homeSpatial ??= match.userSide !== 'away';
  if (!match.motion && match.home && match.away) initializeSpatial(match);
  if (!match.home?.lineup || !match.away?.lineup || !Number.isInteger(match.minute)) throw new Error('Invalid match checkpoint');
  for (const side of [match.home, match.away]) Object.defineProperties(side, {
    onPitch: { get: () => side.lineup }, subsUsed: { get: () => side.substitutions }
  });
  Object.defineProperties(match, {
    homeGoals: { get: () => match.home.goals }, awayGoals: { get: () => match.away.goals },
    stats: { get: () => ({ shots: { home: match.home.shots, away: match.away.shots }, xg: { home: match.home.xG, away: match.away.xG } }) }
  });
  return match;
}

const POSITION_SPOTS = {GK:[50,94],RB:[84,79],RWB:[88,73],LB:[16,79],LWB:[12,73],RCB:[65,82],LCB:[35,82],CB:[50,82],SW:[50,85],CDM:[50,72],RDM:[68,72],LDM:[32,72],CM:[50,64],RCM:[70,64],LCM:[30,64],RM:[87,62],LM:[13,62],CAM:[50,55],RAM:[70,55],LAM:[30,55],RW:[87,51],LW:[13,51],ST:[50,51],RS:[65,51],LS:[35,51],CF:[50,53],RF:[68,53],LF:[32,53]};
function spatialPlayer(p, side, match, career) {
  const upward = side === match.home ? match.homeSpatial : !match.homeSpatial;
  let [x,y] = POSITION_SPOTS[p.position] || POSITION_SPOTS[{GK:'GK',DEF:'CB',MID:'CM',FWD:'ST'}[p.group]];
  const slot = side.user && career?.lineup?.slots?.find(x => x.playerid === p.id);
  if (!slot && p.group !== 'GK') {
    const peers=side.lineup.filter(q=>q.group===p.group), i=peers.findIndex(q=>q.id===p.id);
    x=12+(i+1)*76/(peers.length+1);
    y={DEF:80,MID:65,FWD:52}[p.group] || 65;
  }
  if (slot) {
    x = 8 + (slot.x ?? .5) * 84;
    const top = slot.posId === 0 ? 91 : 79 - Math.max(0,((slot.y ?? .5)-.12)/.76)*68;
    y = 50 + (top-10)/81*44;
  }
  if (!upward) { x=100-x; y=100-y; }
  const role = slot ? (slot.posId===0?'GK':slot.posId<=8?'DEF':slot.posId<=19?'MID':'FWD') : p.group;
  const slotPosition=slot?POSITION_CODES[slot.posId]:p.position;
  return {...p,role,slotPosition,duty:playerDuty(slotPosition,slot?.instruction),user:upward,gk:role==='GK',left:x,top:y,baseLeft:x,baseTop:y,vx:0,vy:0};
}
function initializeSpatial(match,career) {
  match.engineVersion = 3;
  match.homeSpatial = match.userSide !== 'away';
  const players = [match.home,match.away].flatMap(side => side.lineup.map(p=>spatialPlayer(p,side,match,career)));
  match.motion = createMotion(players,match.seed); match.motionTicks=0;
  syncSpatialRoster(match);
}
export function syncSpatialRoster(match,outId=null,inId=null) {
  if (!match.motion) return;
  const previous = match.motion.players.find(p=>p.id===outId);
  const active = new Set([match.home,match.away].flatMap(s=>s.lineup.map(p=>p.id)));
  match.motion.players = match.motion.players.filter(p=>active.has(p.id));
  for (const side of [match.home,match.away]) for(const p of side.lineup) if(!match.motion.players.some(q=>q.id===p.id)) {
    const next=spatialPlayer(p,side,match);
    if(p.id===inId && previous) Object.assign(next,{left:previous.left,top:previous.top,baseLeft:previous.baseLeft,baseTop:previous.baseTop,role:previous.role,gk:previous.gk,slotPosition:previous.slotPosition,duty:previous.duty});
    match.motion.players.push(next);
  }
  if(!active.has(match.motion.owner))match.motion.owner=null;
  if(match.motion.flight?.kind!=='shot' && match.motion.flight?.to!=null && !active.has(match.motion.flight.to))match.motion.flight=null;
  if(previous && match.motion.flight?.kind==='shot' && match.motion.flight.keeperId===outId && inId!=null)match.motion.flight.keeperId=inId;
  if(match.motion.restart?.takerId!=null && !active.has(match.motion.restart.takerId)) {
    const r=match.motion.restart;
    r.takerId=match.motion.players.find(p=>p.user===r.user&&(r.type==='goalKick'?p.gk:!p.gk))?.id??null;
    const p=match.motion.players.find(p=>p.id===r.takerId);
    if(p && r.spot) {p.left=r.spot.left;p.top=r.spot.top;p.vx=p.vy=0;}
  }
  if(match.motion.savedBy!=null && !active.has(match.motion.savedBy))match.motion.savedBy=null;
  for (const upward of [true,false]) {
    const ps=match.motion.players.filter(p=>p.user===upward);
    if(ps.length && !ps.some(p=>p.gk)) {
      // An outfield player takes over if the keeper is sent off or absent.
      const emergency=ps.find(p=>p.group==='DEF') || ps[0];
      emergency.gk=true;emergency.baseLeft=50;emergency.baseTop=upward?94:6;
    }
  }
}
export function setMatchPositions(match, slots) {
  const side=userSide(match);
  if(!side || match.finished || !Array.isArray(slots))return false;
  const ids=slots.map(s=>s.playerid).filter(id=>id!=null), active=side.lineup.map(p=>p.id);
  if(ids.length!==active.length || new Set(ids).size!==ids.length || ids.some(id=>!active.includes(id)))return false;
  for(const slot of slots) {
    const p=match.motion.players.find(p=>p.id===slot.playerid);
    if(!p)continue;
    // The board and engine share the same coordinate transform.
    let x=8+(slot.x??.5)*84;
    const top=slot.posId===0?91:79-Math.max(0,((slot.y??.5)-.12)/.76)*68;
    let y=50+(top-10)/81*44;
    if(!p.user){x=100-x;y=100-y;}
    p.baseLeft=x;p.baseTop=y;p.role=slot.posId===0?'GK':slot.posId<=8?'DEF':slot.posId<=19?'MID':'FWD';p.gk=p.role==='GK';
    p.slotPosition=POSITION_CODES[slot.posId];p.duty=playerDuty(p.slotPosition,slot.instruction);
  }
  match.positions=copy(slots);
  return true;
}
export function advanceMatchTick(match) {
  if(match.finished || (match.motionTicks||0)>=24) return [];
  // The renderer and headless simulator call the same tick function.
  const up=match.homeSpatial?match.home:match.away,down=match.homeSpatial?match.away:match.home;
  tickMotion(match.motion,.1,{user:up.tactics||up.tactic,other:down.tactics||down.tactic});
  match.motionTicks=(match.motionTicks||0)+1;
  return collectSpatialEvents(match);
}
export function seasonStatus(career) {
  const year=seasonYear(career), end=(year+1)*10000+630;
  const leagues=career.season?.leagues || discoverLeagues(career);
  const userLeague=leagues.find(l=>l.teams.includes(career.userTeamId));
  const remaining=career.fixtures.filter(f=>f[3]<=end && pending(career,f));
  return {year,end,supported:!!userLeague,remaining:remaining.length,userRemaining:remaining.filter(f=>isUser(career,f)).length,ready:!!userLeague && !career.activeMatch && !remaining.some(f=>isUser(career,f))};
}
export function seasonPendingFixtures(career) {
  const status=seasonStatus(career);
  if(!status.ready) throw new Error('Hãy hoàn tất các trận của bạn trước khi chuyển mùa');
  return career.fixtures.filter(f=>f[3]<=status.end && pending(career,f)).map(f=>f[0]);
}
export function rolloverSeason(career) {
  const status=seasonStatus(career);
  if(!status.ready || status.remaining) throw new Error('Mùa giải chưa hoàn tất');
  const leagues=career.season?.leagues || discoverLeagues(career);
  const year=status.year+1;
  const maxFixture=Math.max(career.season?.nextFixtureId||0,...career.fixtures.map(f=>f[0]))+1;
  const maxRow=Math.max(career.season?.nextRowId||0,...career.standings.map(r=>r[0]))+1;
  const generated=generateSeason(leagues,year,maxFixture,maxRow);
  const tables=Object.fromEntries(leagues.map(l=>[l.group,table(career,l.group)]));
  const summary={year:status.year,tables,stats:seasonStats(career),fixtures:career.fixtures,standings:career.standings,results:career.progress.results};
  (career.seasonHistory ||= []).push(summary);
  career.fixtures=generated.fixtures;career.standings=generated.standings;career.stats={};
  career.season={year,leagues,nextFixtureId:generated.nextFixtureId,nextRowId:generated.nextRowId};
  career.progress.date=year*10000+701;career.progress.results={};career.progress.recent=[];
  career.progress.news=[{date:career.progress.date,title:`Mùa giải ${year}/${year+1}`}];
  for(const p of career.players) {if(p[5]>0)p[5]++;if(p[13]!=null)p[13]=100;}
  career.writebackCompatible=false; // generated schedules cannot map to the imported PC save
  delete career.activeMatch;caches.delete(career);
  return {year,summary,fixtures:career.fixtures.length};
}
