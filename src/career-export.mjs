// Builds the phone "career state" from an FC 27 career save (CmMgrC*), and lists usable saves.
// State format (version 1) is what mobile/index.html (Career mode) reads and what the journal refers to.
import fs from 'node:fs';
import {readLiveBudget,readSaveBudget,readSaveFinance} from './career-budget.mjs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { readCareerSave } from './career-save.mjs';
import { readCareerSections } from './career-sections.mjs';
import { readCareerDate } from './career-calendar.mjs';
import { readTrueDate } from './career-date.mjs';
import { readCondition } from './career-condition.mjs';
import { parseFcFile } from './save-service.mjs';
import {SKILL_KEYS} from '../mobile/career-skills.js';
export const CAREER_EXPORT_SCHEMA=4;

export function settingsDir() {
  return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'EA SPORTS FC 27', 'settings');
}

// Test saves made while building the tool (made-up results) – never offered to the phone
export const TEST_SAVES = new Set(['CmMgrC20261218091401779', 'CmMgrC20261218095839433', 'CmMgrC20261218085639180', 'CmMgrC20261218085810482', 'CmMgrC20261218090151513']);

// Real career saves, newest first (test copies named "CD TEST…" are skipped)
export function listCareerSaves(dir = settingsDir()) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /^CmMgr[CL]\d+$/.test(n))
    .map((n) => {
      const full = path.join(dir, n);
      const st = fs.statSync(full);
      let name = '';
      try { name = fs.readFileSync(full).subarray(18, 118).toString('latin1').split('\0')[0]; } catch {}
      return { file: n, path: full, mtimeMs: st.mtimeMs, name };
    })
    .filter((s) => !/^CD TEST/.test(s.name) && !TEST_SAVES.has(s.file))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');

// Competition names: the live sync file knows them (fixture / table stage id -> name)
function liveCompNames(liveFile) {
  const names = {};
  try {
    for (const line of fs.readFileSync(liveFile, 'utf8').split(/\r?\n/)) {
      const c = line.split('\t');
      if (c[0] === 'F' && c[9] && c[1]) names[Number(c[9])] = c[1];
      if (c[0] === 'ST' && c[1] && c[2]) names[Number(c[1])] = c[2];
    }
  } catch {}
  return names;
}

export async function exportCareerState(savePath, { liveFile = 'C:\\FC 27 Live Editor\\overlay_live.tsv', tmpDir = os.tmpdir() } = {}) {
  const raw = fs.readFileSync(savePath);
  const save = readCareerSave(savePath);
  // the real career date (mdlc section); the calendar pair is only a fallback
  let trueDate = null; try { trueDate = readTrueDate(save.payload)?.date || null; } catch {}
  const date = trueDate ? { today: trueDate } : readCareerDate(save.payload);
  let condition = new Map(); try { condition = readCondition(save.payload); } catch {}
  const { standings, fixtures } = readCareerSections(save.payload);

  // Players / teams / names / line-ups: reuse the squad parser on an uncompressed copy
  const tmp = path.join(tmpDir, `career-deck-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmp, Buffer.concat([save.header, save.payload]));
  let parsed;
  try { parsed = await parseFcFile(tmp,'FC 27',{referenceDate:date?.today?new Date(Date.UTC(Math.floor(date.today/10000),Math.floor(date.today/100)%100-1,date.today%100)):new Date()}); } finally { try { fs.unlinkSync(tmp); } catch {} }

  // User club: the career teamsheet / mentality tables only hold the user's club
  const KIT = await import('eafc-db-kit');
  const tmp2 = tmp + 'b';
  fs.writeFileSync(tmp2, Buffer.concat([save.header, save.payload]));
  let ea;
  try { ea = await KIT.readEaFile(tmp2, { version: 'FC 27', kind: 'career', tables: ['cm_teamsheets', 'default_teamsheets', 'formations', 'teamplayerlinks', 'cm_mentalities', 'career_youthplayers', 'players', 'manager'] }); } finally { try { fs.unlinkSync(tmp2); } catch {} }
  const tables = {};
  for (const db of ea.databases || []) for (const t of db.tables || []) tables[t.name] = t.records || [];
  const userTeamId = tables.cm_teamsheets?.[0]?.teamid || null;

  // Line-up of the user's club: position ids from teamplayerlinks matched to the formation slots
  let lineup = null;
  if (userTeamId) {
    const links = (tables.teamplayerlinks || []).filter((l) => l.teamid === userTeamId);
    const form = (tables.formations || []).find((f) => f.teamid === userTeamId);
    const sheet = (tables.default_teamsheets || []).find((t) => t.teamid === userTeamId);
    if (form) {
      const left = links.filter((l) => l.position < 28);
      const xi = [];
      for (let k = 0; k <= 10; k++) {
        const pos = form[`position${k}`];
        const i = left.findIndex((l) => l.position === pos);
        xi.push(i >= 0 ? left.splice(i, 1)[0].playerid : 0);
      }
      const order = sheet ? Array.from({ length: 52 }, (_, k) => sheet[`playerid${k}`]).filter((x) => x > 0) : [];
      const rank = (id) => { const i = order.indexOf(id); return i < 0 ? 999 : i; };
      lineup = {
        formation: form.formationname || '',
        slots: xi.map((pid, k) => ({ playerid: pid, posId: form[`position${k}`], x: form[`offset${k}x`], y: form[`offset${k}y`] })),
        subs: links.filter((l) => l.position === 28).map((l) => l.playerid).sort((a, b) => rank(a) - rank(b)),
        reserves: links.filter((l) => l.position === 29).map((l) => l.playerid)
      };
    }
  }

  const {exportTeamSheets,playerMetadata,resolveCompetitionNames,readSquadRoles,readLoans}=await import('./career-profiles.mjs');
  const teamSheets=exportTeamSheets(tables,userTeamId);
  if(teamSheets.length)lineup=structuredClone(teamSheets.find(s=>s.favorite)?.plans.find(p=>p.active)?.lineup || teamSheets[0].plans[0]?.lineup || lineup);
  const metadata=playerMetadata(tables,parsed.teams);
  const loans=readLoans(save.payload,date?.today);
  for(const p of parsed.players){const loan=loans.get(p.playerid);if(loan&&loan.from!==p.teamid){p.isLoaned=true;p.loanFromId=loan.from;const meta=metadata.get(p.playerid);if(meta)meta.loan=loan;}}
  for(const [id,role] of readSquadRoles(save.payload,userTeamId)){const meta=metadata.get(id);if(meta)meta.squadRole=role;}

  // Club e-mails, social feed and player chats (texts from the game's English strings)
  let messages = { emails: [], social: [], chats: [] };
  try {
    const msg = await import('./career-messages.mjs');
    const strings = await msg.loadStrings();
    const m = msg.readCareerMessages(save.payload, { strings });
    const slim = (x) => { const { raw, ...rest } = x; return rest; };
    const newest = (a, b) => ((b.date || 99999999) - (a.date || 99999999)) || ((b.id ?? 0) - (a.id ?? 0));
    const top = (list, n) => [...list].sort(newest).slice(0, n).map(slim);
    messages = { emails: top(m.emails, 60), social: top(m.social, 60), chats: top(m.chats, 80) };
    // ids / coded values -> names, emoji markup -> emoji
    try {
      const { prettifyMessages } = await import('./career-message-text.mjs');
      const tn = new Map(parsed.teams.map((t) => [t.teamid, t.name]));
      const pn = new Map(parsed.players.map((p) => [p.playerid, p.name]));
      const ln = new Map(parsed.leagues.map((l) => [l.leagueid, String(l.name || '').replace(/\s*\(\d+\)\s*$/, '')]));
      messages = prettifyMessages(messages, { strings, teamName: (id) => tn.get(id), playerName: (id) => pn.get(id),
        leagueName: (id) => strings.get(`LeagueName_Abbr15_${id}`) || ln.get(id), managerName: (tables.manager||[]).find(m=>m.teamid===userTeamId)?.firstname || '' });
    } catch (err) { messages.prettyError = err.message; }
  } catch (err) { messages.error = err.message; }

  // season stats of the user's players (all competitions summed):
  // { playerId: [apps, minutes, goals, assists, ratingTotal(x10 per match), yellow, red, cleanSheets, motm, saves] }
  const stats = {};
  try {
    const { readPlayerStats } = await import('./career-stats.mjs');
    for (const r of readPlayerStats(save.payload)) {
      if (r.teamId !== userTeamId) continue;
      const s = (stats[r.playerId] ??= [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      [r.appearances, r.minutes, r.goals, r.assists, r.ratingTotal, r.yellow, r.red, r.cleanSheets, r.motm, r.saves]
        .forEach((v, k) => { s[k] += Number(v) || 0; });
    }
  } catch {}

  const compNames = resolveCompetitionNames(liveCompNames(liveFile),fixtures,standings,parsed);
  const teamName = new Map(parsed.teams.map((t) => [t.teamid, t.name]));
  const state = {
    version: 1,
    exportSchema: CAREER_EXPORT_SCHEMA,
    skillSchema: [...SKILL_KEYS],
    exportedAt: new Date().toISOString(),
    save: { file: path.basename(savePath), name: save.name, sha1: sha1(raw), mtimeMs: fs.statSync(savePath).mtimeMs },
    date: date?.today || null,
    userTeamId,
    compNames,
    // [id, name, leagueId, avgOvr, playerCount]
    teams: parsed.teams.map((t) => [t.teamid, t.name, t.leagueid ?? 0, t.avgOvr, t.playerCount]),
    leagues: parsed.leagues.map((l) => [l.leagueid, l.name]),
    // [id, name, teamId, pos, posGroup, age, ovr, pot, jersey, contractUntil, isLoaned, loanFromId, gender(1=F),
    //  fitness 0-100|null, morale 0-100|null, form 0-100|null, injured 0/1, skills[skillSchema]]
    players: parsed.players.map((p) => { const c = condition.get(p.playerid); return [p.playerid, p.name, p.teamid || 0, p.pos, p.posGroup, p.age ?? -1, p.ovr, p.pot,
      p.jerseyNumber ?? -1, p.contractUntil || 0, p.isLoaned ? 1 : 0, p.loanFromId || 0, p.gender === 'F' ? 1 : 0,
      c?.fitness ?? null, c?.morale ?? null, c?.form ?? null, c?.injury ? 1 : 0, p.skillValues ?? null,metadata.get(p.playerid)??null]; }),
    // [index, groupId, teamId, w, d, l, gf, ga, points]  (home + away summed)
    standings: standings.map((s) => [s.index, s.groupId, s.teamId, s.home.w + s.away.w, s.home.d + s.away.d, s.home.l + s.away.l,
      s.home.gf + s.away.gf, s.home.ga + s.away.ga, s.points]),
    // [index, competitionId, round, date, time, homeStanding, awayStanding, homeTeam, awayTeam, homeGoals, awayGoals, status]
    fixtures: fixtures.map((f) => [f.index, f.competitionId, f.round, f.date, f.time, f.home.standingIndex, f.away.standingIndex,
      f.home.teamId, f.away.teamId, f.home.goals, f.away.goals, f.status]),
    lineup,
    teamSheets,
    tactics: teamSheets.find(s=>s.favorite)?.plans.find(p=>p.active)?.tactics,
    stats,
    messages,
    userTeamName: teamName.get(userTeamId) || ''
  };
  const capture=readSaveBudget(save.payload,state)||readLiveBudget(liveFile,state);
  state.budget=capture?.amount ?? null;state.budgetSource=capture;state.finance=readSaveFinance(save.payload,state);
  return state;
}
