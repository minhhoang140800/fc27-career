// Builds a Live Sync TSV (same tags the Lua script writes) from a career save, so the web/app show
// the save the user picked even when the game last ran another save (the live file then belongs to
// that other save). Competition / stage names come from the live file (stage ids are per career
// season, identical across saves of the same career); everything else comes from the save.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readCareerSave } from './career-save.mjs';
import { readCareerSections } from './career-sections.mjs';
import { readTrueDate } from './career-date.mjs';
import { readCondition } from './career-condition.mjs';
import { readPlayerStats } from './career-stats.mjs';
import { parseFcFile } from './save-service.mjs';

const clean = (s) => String(s ?? '').replace(/[\t\r\n]/g, ' ');

function liveMeta(liveFile) {
  const m = { leagues: [], teams: [], loans: [],stage: new Map(), table: new Map(), statComp: new Map(), userTeamName: '' };
  let text = '';
  try { text = fs.readFileSync(liveFile, 'utf8'); } catch { return m; }
  for (const line of text.split(/\r?\n/)) {
    const c = line.split('\t');
    if (c[0] === '#META') m.userTeamName = c[2] || '';
    else if (c[0] === 'L') m.leagues.push(line);
    else if (c[0] === 'T') m.teams.push(line);
    else if (c[0] === 'LN') m.loans.push(line);
    else if (c[0] === 'F' && c[9]) m.stage.set(Number(c[9]), { comp: c[1], compId: c[11] || c[9], stageName: c[12] || '' });
    else if (c[0] === 'ST' && c[1]) m.table.set(Number(c[1]), { comp: c[2], compId: c[12] || '' });
    else if (c[0] === 'S' && c[3]) m.statComp.set(Number(c[3]), c[4] || '');
  }
  return m;
}

export async function liveTsvFromSave(savePath, { liveFile, tmpDir = os.tmpdir() } = {}) {
  const save = readCareerSave(savePath);
  const payload = save.payload;
  const date = readTrueDate(payload)?.date;
  if (!date) throw new Error('Không đọc được ngày trong save');
  const meta = liveMeta(liveFile);

  const tmp = path.join(tmpDir, `career-deck-live-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmp, Buffer.concat([save.header, payload]));
  let parsed; let ea;
  try {
    parsed = await parseFcFile(tmp);
    const KIT = await import('eafc-db-kit');
    ea = await KIT.readEaFile(tmp, { version: 'FC 27', kind: 'career', tables: ['players', 'teamplayerlinks', 'formations', 'cm_teamsheets', 'default_teamsheets'] });
  } finally { try { fs.unlinkSync(tmp); } catch {} }
  const tables = {};
  (ea.databases || []).forEach((db, i) => { for (const t of db.tables || []) (tables[t.name] ||= []).push(...(t.records || []).map((r) => ({ ...r, _db: i }))); });
  const userTeamId = tables.cm_teamsheets?.[0]?.teamid;
  if (!userTeamId) throw new Error('Không thấy CLB của bạn trong save');
  const teamName = new Map(parsed.teams.map((t) => [t.teamid, t.name]));
  const rawPlayer = new Map((tables.players || []).map((p) => [p.playerid, p]));

  const out = [];
  const ds = String(date);
  out.push(['#META', userTeamId, clean(teamName.get(userTeamId) || meta.userTeamName), `${ds.slice(6)}/${ds.slice(4, 6)}/${ds.slice(0, 4)}`, 5].join('\t'));
  if (meta.leagues.length) out.push(...meta.leagues); else for (const l of parsed.leagues) out.push(['L', l.leagueid, clean(l.name)].join('\t'));
  if (meta.teams.length) out.push(...meta.teams); else for (const t of parsed.teams) out.push(['T', t.teamid, clean(t.name), t.leagueid ?? 0, t.tablePosition ?? 0].join('\t'));

  // Players: club, ratings, contract from the save
  for (const p of parsed.players) {
    const r = rawPlayer.get(p.playerid) || {};
    out.push(['P', p.playerid, clean(p.name), p.teamid || 0, r.preferredposition1 ?? '', p.ovr, p.pot, r.birthdate ?? 0, p.nationality ?? 0,
      p.skillMoves, p.weakFoot, p.contractUntil ?? 0, p.jerseyNumber ?? 0, p.goals ?? 0, p.apps ?? 0, p.gender === 'F' ? 1 : 0].join('\t'));
  }
  // Loans: the save has no playerloans table (the game keeps them in career data); reuse the live
  // file's loans for players whose club in this save is still a different club than the parent
  const clubOf = new Map(parsed.players.map((p) => [p.playerid, p.teamid || 0]));
  for (const line of meta.loans) {
    const c = line.split('\t');
    const club = clubOf.get(Number(c[1]));
    if (club && club !== Number(c[2])) out.push(line);
  }

  // Season stats per player / club / competition
  const cards = new Map();
  for (const s of readPlayerStats(payload)) {
    if (!s.appearances && !s.goals && !s.assists) continue;
    out.push(['S', s.playerId, s.teamId, s.competitionId, clean(meta.statComp.get(s.competitionId) || meta.stage.get(s.competitionId)?.comp || ''),
      s.appearances, s.goals, s.assists, s.ratingTotal, s.yellow, s.red, s.cleanSheets].join('\t'));
    if (s.teamId === userTeamId) { const c = cards.get(s.playerId) || { y: 0, r: 0 }; c.y += s.yellow; c.r += s.red; cards.set(s.playerId, c); }
  }

  // Tables the live file knows (the user's competitions), fixtures of the user's club
  const { standings, fixtures } = readCareerSections(payload);
  for (const s of standings) {
    const t = meta.table.get(s.groupId);
    if (!t) continue;
    const w = s.home.w + s.away.w, d = s.home.d + s.away.d, l = s.home.l + s.away.l;
    out.push(['ST', s.groupId, clean(t.comp), s.teamId, clean(teamName.get(s.teamId) || ''), w + d + l, w, d, l,
      s.home.gf + s.away.gf, s.home.ga + s.away.ga, s.points, t.compId].join('\t'));
  }
  for (const f of fixtures) {
    if (f.home.teamId !== userTeamId && f.away.teamId !== userTeamId) continue;
    const st = meta.stage.get(f.competitionId) || {};
    const g = (v) => (f.played && v != null ? v : -1);
    out.push(['F', clean(st.comp || 'Match'), f.home.teamId, clean(teamName.get(f.home.teamId) || ''), f.away.teamId, clean(teamName.get(f.away.teamId) || ''),
      g(f.home.goals), g(f.away.goals), f.date, f.competitionId, f.time, st.compId || f.competitionId, clean(st.stageName || '')].join('\t'));
  }

  // Line-up: teamplayerlinks slots + form / injury / cards, formation, saved teamsheets
  let cond = new Map(); try { cond = readCondition(payload); } catch {}
  for (const l of tables.teamplayerlinks || []) {
    if (l.teamid !== userTeamId) continue;
    const c = cards.get(l.playerid) || { y: 0, r: 0 };
    const injured = l.injury > 0 || cond.get(l.playerid)?.injury ? 1 : 0;
    out.push(['TP', l.playerid, l.position, l.form ?? 0, injured, c.y, c.r].join('\t'));
  }
  for (const f of tables.formations || []) {
    if (f.teamid !== userTeamId) continue;
    const slots = Array.from({ length: 11 }, (_, k) => `${f[`position${k}`] ?? -1}:${Number(f[`offset${k}x`] ?? -1).toFixed(4)}:${Number(f[`offset${k}y`] ?? -1).toFixed(4)}`);
    out.push(['FM', f._db, f.formationid ?? 0, clean(f.formationname || ''), ...slots].join('\t'));
  }
  for (const name of ['default_teamsheets', 'cm_teamsheets']) {
    for (const t of tables[name] || []) {
      if (t.teamid !== userTeamId) continue;
      out.push(['TS', t._db, name, t.sourceformationid ?? -1, clean(t.teamsheetname || ''), ...Array.from({ length: 52 }, (_, k) => t[`playerid${k}`] ?? -1)].join('\t'));
    }
  }
  return { text: out.join('\n') + '\n', date, userTeamId, file: path.basename(savePath), name: save.name };
}

// True when the live file is from another save (or older than the picked save): compares the
// user's squad in both (the live file of a different save / broken save has a different squad).
export function liveMatchesSave(liveText, saveText) {
  const squad = (text) => {
    const ids = new Set(); let user = null;
    for (const line of text.split(/\r?\n/)) {
      const c = line.split('\t');
      if (c[0] === '#META') user = c[1];
      else if (c[0] === 'P' && c[3] === user) ids.add(c[1]);
    }
    return ids;
  };
  const a = squad(liveText), b = squad(saveText);
  if (!a.size || !b.size) return false;
  let same = 0; for (const id of b) if (a.has(id)) same++;
  return same / Math.max(a.size, b.size) >= 0.85;
}
