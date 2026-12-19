import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEaFile, PLAYER_POSITIONS } from 'eafc-db-kit';
import {packSkills} from '../mobile/career-skills.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let BASE_NAMES = {};
let BASE_NATIONS = {};
try {
  const namesRaw = fsSync.readFileSync(path.join(__dirname, 'data', 'names.json'), 'utf8');
  const parsedNames = JSON.parse(namesRaw);
  BASE_NAMES = parsedNames.names || {};
  BASE_NATIONS = parsedNames.nations || {};
} catch {}

const POSITION_BY_ID = Object.fromEntries(
  Object.entries(PLAYER_POSITIONS).map(([name, id]) => [id, name])
);

const POSITION_GROUPS = {
  GK: 'GK',
  SW: 'DEF', RWB: 'DEF', RB: 'DEF', RCB: 'DEF', CB: 'DEF', LCB: 'DEF', LB: 'DEF', LWB: 'DEF',
  RDM: 'MID', CDM: 'MID', LDM: 'MID', RM: 'MID', RCM: 'MID', CM: 'MID', LCM: 'MID', LM: 'MID',
  RAM: 'MID', CAM: 'MID', LAM: 'MID',
  RF: 'FWD', CF: 'FWD', LF: 'FWD', RW: 'FWD', RS: 'FWD', ST: 'FWD', LS: 'FWD', LW: 'FWD'
};

// EA Sports FC stores birthdate as days since Oct 14, 1582 (Gregorian calendar epoch)
function eaBirthdateToAge(eaDays, referenceDate = new Date()) {
  if (!eaDays || eaDays <= 0) return null;
  const epochMs = Date.UTC(1582, 9, 14);
  const birthMs = epochMs + eaDays * 86400000;
  const birth = new Date(birthMs);
  let age = referenceDate.getUTCFullYear() - birth.getUTCFullYear();
  const m = referenceDate.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && referenceDate.getUTCDate() < birth.getUTCDate())) {
    age--;
  }
  return age >= 14 && age <= 60 ? age : null;
}

function eaDaysToDateStr(eaDays) {
  if (!eaDays || eaDays <= 0) return null;
  const d = new Date(Date.UTC(1582, 9, 14) + eaDays * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// Fixture dates come as yyyymmdd integers
function fixtureDateStr(n) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(n || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

// Kick-off time: stored as hhmm in UTC (1600 = the game's "5:00 PM" in Spain in November); -1 = unknown.
// Shown in Central European time like the game: UTC+1, UTC+2 from the last Sunday of March to the last Sunday of October.
function fixtureTimeStr(v, dateNum) {
  const n = Number(v);
  if (v === undefined || v === '' || !Number.isFinite(n) || n < 0) return '';
  let h = Math.floor(n / 100);
  const m = n % 100;
  if (h > 23 || m > 59) return '';
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(String(dateNum || ''));
  if (d) {
    const y = +d[1];
    const lastSunday = (month) => { const t = new Date(Date.UTC(y, month + 1, 0)); return t.getUTCDate() - t.getUTCDay(); };
    const md = (+d[2]) * 100 + (+d[3]);
    const summer = md >= 300 + lastSunday(2) && md < 1000 + lastSunday(9);
    h = (h + (summer ? 2 : 1)) % 24;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getPotentialTier(pot, age) {
  if (age !== null && age > 21) return 'established';
  if (pot >= 91) return 'special';     // Has Potential to Be Special
  if (pot >= 86) return 'exciting';    // An Exciting Prospect
  if (pot >= 80) return 'great';       // Showing Great Potential
  return 'normal';
}

export async function scanSettingsFiles(settingsDir) {
  try {
    const entries = await fs.readdir(settingsDir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const name = entry.name;
      if (!/^(Squads|FutSquads|SquadOnline|MatchDay|CmMgrC|CmMgrL|CmPlyrC|CmPlyrL)/i.test(name) && !/\.(db|squad|career)$/i.test(name)) {
        continue;
      }
      const fullPath = path.join(settingsDir, name);
      const stat = await fs.stat(fullPath);
      let kind = 'other';
      if (/^CmMgr|^CmPlyr|\.career$/i.test(name)) kind = 'career';
      else if (/^Squads/i.test(name)) kind = 'squads';
      else if (/^FutSquads|^SquadOnline|^MatchDay/i.test(name)) kind = 'online_squads';
      else if (/\.db$/i.test(name)) kind = 'db';
      files.push({
        name,
        path: fullPath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        kind
      });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return files;
  } catch {
    return [];
  }
}

// Women's competitions (used when an older Live Sync file has no gender column)
const WOMEN_LEAGUE_IDS = new Set([2136, 2215, 2216, 2218, 2221, 2222, 2226]);
const WOMEN_LEAGUE_RE = /(women|womens|women's|wsl|nwsl|frauen|femenin[ao]|f[ée]minine|liga f)/i;
const isWomenLeague = (league) =>
  Boolean(league) && (WOMEN_LEAGUE_IDS.has(league.leagueid) || WOMEN_LEAGUE_RE.test(league.name || ''));

export async function parseLiveTsv(filePath) {
  const stat = await fs.stat(filePath);
  const text = await fs.readFile(filePath, 'utf8');
  const lines = text.split(/\r?\n/);

  let userTeamId = null;
  let userTeamName = '';
  let inGameDate = '';
  let refDate = new Date();
  let sawMeta = false;
  let formatVersion = 1;

  const leaguesMap = new Map();
  const teamsMap = new Map();
  const players = [];
  const legacyStandings = [];
  const tableRows = [];
  const fixtures = [];
  const legacyLoanFrom = new Map(); // v3.0 script: P column 15 = parent club of a loanee
  const userSlots = new Map(); // playerid -> position id for starters (0-27), 28 sub, 29 reserve
  const userStatus = new Map();
  let transferBudget = null;
  const formationRows = [];
  const teamsheetRows = [];
  const teamAgg = new Map();
  const liveLoans = new Map();
  const seasonStats = new Map(); // playerid -> [{ teamid, comp, app, goals, assists, avgSum, yellow, red, cs }]

  for (const line of lines) {
    if (!line) continue;
    const cols = line.split('\t');
    const tag = cols[0];
    if (tag === '#META') {
      sawMeta = true;
      formatVersion = Number(cols[4]) || 1;
      userTeamId = Number(cols[1]) || null;
      userTeamName = cols[2] || '';
      inGameDate = cols[3] || '';
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(inGameDate);
      if (m) {
        refDate = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
      }
    } else if (tag === 'L') {
      const leagueid = Number(cols[1]) || 0;
      leaguesMap.set(leagueid, {
        leagueid,
        name: cols[2] || `League ${leagueid}`
      });
    } else if (tag === 'S' && cols.length === 9 && !/^-?\d+$/.test(cols[2] || '')) {
      // v3.0 script wrote league-table rows as "S <teamid> <name> <pl> <w> <d> <l> <gd> <pts>"
      legacyStandings.push({
        stageId: 0,
        comp: '',
        teamid: Number(cols[1]) || 0,
        teamName: cols[2] || '',
        played: Number(cols[3]) || 0,
        w: Number(cols[4]) || 0,
        d: Number(cols[5]) || 0,
        l: Number(cols[6]) || 0,
        gf: null,
        ga: null,
        gd: Number(cols[7]) || 0,
        pts: Number(cols[8]) || 0
      });
    } else if (tag === 'BG') {
      transferBudget = Number(cols[1]);
    } else if (tag === 'TP') {
      const pid = Number(cols[1]) || 0;
      userSlots.set(pid, Number(cols[2]));
      if (cols.length > 3) {
        // v5: form (teamplayerlinks, 1-5 scale), injury flag, yellow / red cards this season
        userStatus.set(pid, { form: Number(cols[3]) || 0, injury: Number(cols[4]) || 0, yellows: Number(cols[5]) || 0, reds: Number(cols[6]) || 0 });
      }
    } else if (tag === 'FM') {
      formationRows.push({
        db: Number(cols[1]) || 0,
        formationid: Number(cols[2]) || 0,
        name: cols[3] || '',
        slots: cols.slice(4, 15).map((c) => {
          const [pos, x, y] = String(c).split(':').map(Number);
          return { posId: pos, x, y };
        })
      });
    } else if (tag === 'TS') {
      teamsheetRows.push({
        db: Number(cols[1]) || 0,
        table: cols[2] || '',
        formationid: Number(cols[3]),
        name: cols[4] || '',
        ids: cols.slice(5).map(Number)
      });
    } else if (tag === 'ST') {
      const gf = Number(cols[9]) || 0;
      const ga = Number(cols[10]) || 0;
      tableRows.push({
        stageId: Number(cols[1]) || 0,
        comp: cols[2] || '',
        teamid: Number(cols[3]) || 0,
        teamName: cols[4] || '',
        played: Number(cols[5]) || 0,
        w: Number(cols[6]) || 0,
        d: Number(cols[7]) || 0,
        l: Number(cols[8]) || 0,
        gf,
        ga,
        gd: gf - ga,
        pts: Number(cols[11]) || 0,
        compId: Number(cols[12]) || 0
      });
    } else if (tag === 'S') {
      const pid = Number(cols[1]) || 0;
      if (pid) {
        const list = seasonStats.get(pid) || [];
        list.push({
          teamid: Number(cols[2]) || 0,
          compobjid: Number(cols[3]) || 0,
          comp: cols[4] || '',
          app: Number(cols[5]) || 0,
          goals: Number(cols[6]) || 0,
          assists: Number(cols[7]) || 0,
          avgSum: Number(cols[8]) || 0,
          yellow: Number(cols[9]) || 0,
          red: Number(cols[10]) || 0,
          cs: Number(cols[11]) || 0
        });
        seasonStats.set(pid, list);
      }
    } else if (tag === 'LN') {
      const pid = Number(cols[1]) || 0;
      if (pid) {
        const from = Number(cols[2]);
        const buy = Number(cols[4]);
        liveLoans.set(pid, {
          fromTeamId: from > 0 ? from : null, // -1/0 = parent club unknown (memory-only loan)
          endDays: Number(cols[3]) > 0 ? Number(cols[3]) : 0,
          toBuy: buy === 1 ? true : buy === 0 ? false : null // null = unknown
        });
      }
    } else if (tag === 'T') {
      const teamid = Number(cols[1]) || 0;
      const leagueid = Number(cols[3]) || 0;
      const league = leaguesMap.get(leagueid);
      teamsMap.set(teamid, {
        teamid,
        name: cols[2] || `Team ${teamid}`,
        leagueid: leagueid || null,
        leagueName: league?.name || 'Other / Free',
        tablePosition: Number(cols[4]) || null,
        playerCount: 0,
        avgOvr: 0,
        avgPot: 0
      });
    } else if (tag === 'P') {
      const playerid = Number(cols[1]) || 0;
      const name = cols[2] || `Player #${playerid}`;
      const teamid = Number(cols[3]) || 0;
      const posRaw = Number(cols[4]);
      const posId = cols[4] !== '' && Number.isFinite(posRaw) ? posRaw : 14;
      const ovr = Number(cols[5]) || 0;
      const pot = Number(cols[6]) || ovr;
      const birthdate = Number(cols[7]) || 0;
      const nationality = Number(cols[8]) || null;
      const skillMoves = Number(cols[9]) || 1;
      const weakFoot = Number(cols[10]) || 3;
      const contractUntil = Number(cols[11]) || null;
      const jerseyNumber = Number(cols[12]) || null;
      const goals = Number(cols[13]) || 0;
      const apps = Number(cols[14]) || 0;

      const posCode = POSITION_BY_ID[posId] || 'CM';
      const posGroup = POSITION_GROUPS[posCode] || 'MID';
      const age = eaBirthdateToAge(birthdate, refDate);
      const team = teamsMap.get(teamid);
      const hasGender = formatVersion >= 2 && cols[15] !== undefined && cols[15] !== '';
      if (formatVersion < 2 && Number(cols[15]) > 0) legacyLoanFrom.set(playerid, Number(cols[15]));
      const gender = hasGender
        ? (Number(cols[15]) === 1 ? 'F' : 'M')
        : (isWomenLeague(leaguesMap.get(team?.leagueid)) ? 'F' : 'M');
      const isFreeAgent = !teamid || teamid === 111592 || teamid === 131368;

      players.push({
        playerid,
        name,
        ovr,
        pot,
        growth: pot - ovr,
        tier: getPotentialTier(pot, age),
        age,
        pos: posCode,
        posGroup,
        nationality,
        nationName: BASE_NATIONS[String(nationality)] || '',
        skillMoves,
        weakFoot,
        contractUntil,
        teamid,
        teamName: team?.name || 'Free Agent',
        leagueid: team?.leagueid ?? null,
        leagueName: team?.leagueName || 'Free Agents',
        isFreeAgent,
        jerseyNumber,
        goals,
        apps,
        gender,
        isLoaned: false,
        loanFromId: null,
        loanFrom: null,
        loanEnd: null,
        loanToBuy: false
      });

      if (teamid) {
        let agg = teamAgg.get(teamid);
        if (!agg) {
          agg = { count: 0, sumOvr: 0, sumPot: 0, female: 0 };
          teamAgg.set(teamid, agg);
        }
        agg.count++;
        agg.sumOvr += ovr;
        agg.sumPot += pot;
        if (gender === 'F') agg.female++;
      }
    } else if (tag === 'F') {
      // Unplayed games: -1 (v3.1+) or 255 (v3.0 wrote the raw byte)
      const score = (v) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 && n < 255 ? n : null;
      };
      const homeScore = score(cols[6]);
      const awayScore = score(cols[7]);
      const dateNum = Number(cols[8]) || 0;
      fixtures.push({
        comp: cols[1] || 'Match',
        stageId: Number(cols[9]) || 0,
        homeId: Number(cols[2]) || 0,
        homeName: cols[3] || '',
        awayId: Number(cols[4]) || 0,
        awayName: cols[5] || '',
        homeScore,
        awayScore,
        played: homeScore !== null && awayScore !== null,
        dateNum,
        date: fixtureDateStr(dateNum) || cols[8] || '',
        timeRaw: cols[10] !== undefined && cols[10] !== '' ? Number(cols[10]) : null,
        time: fixtureTimeStr(cols[10], dateNum),
        compId: Number(cols[11]) || 0,
        stageName: cols[12] || ''
      });
    }
  }

  fixtures.sort((a, b) => a.dateNum - b.dateNum);
  const nextFixture = fixtures.find((f) => !f.played) || null;

  // League tables: one per stage the user's club plays in. The "main" table is the
  // competition with the most fixtures of the user's club (= domestic league).
  const sortTable = (rows) => rows.sort((a, b) => (b.pts - a.pts) || (b.gd - a.gd) || ((b.gf ?? 0) - (a.gf ?? 0)) || (a.played - b.played));
  const tablesMap = new Map();
  for (const r of tableRows) {
    let t = tablesMap.get(r.stageId);
    if (!t) { t = { stageId: r.stageId, compId: r.compId || 0, comp: r.comp, rows: [] }; tablesMap.set(r.stageId, t); }
    t.rows.push(r);
  }
  const fixtureCount = new Map();
  // Fixtures and tables use different stage ids for the same competition: match on competition id first
  const bump = (k) => { if (k) fixtureCount.set(k, (fixtureCount.get(k) || 0) + 1); };
  for (const f of fixtures) { bump('c' + f.compId); bump('s' + f.stageId); bump('n' + f.comp); }
  const leagueTables = Array.from(tablesMap.values())
    .filter((t) => !userTeamId || t.rows.some((r) => r.teamid === userTeamId))
    .map((t) => ({ ...t, rows: sortTable(t.rows), fixtures: (t.compId && fixtureCount.get('c' + t.compId)) || fixtureCount.get('s' + t.stageId) || (t.comp && fixtureCount.get('n' + t.comp)) || 0 }))
    .sort((a, b) => (b.fixtures - a.fixtures) || (a.rows.length - b.rows.length));
  let standings = leagueTables[0]?.rows || [];
  let standingsComp = leagueTables[0]?.comp || '';
  if (!leagueTables.length && legacyStandings.length >= 4) {
    // v3.0 file: rows of whichever competition the old script found first
    standings = sortTable(legacyStandings);
    standingsComp = '';
  }

  // Attach loans (LN lines may appear before or after P lines)
  // In-game "today" in EA day numbers (days since 1582-10-14) to drop expired base-DB loans
  const todayDays = Math.round((refDate.getTime() - Date.UTC(1582, 9, 14)) / 86400000);
  for (const p of players) {
    const ln = liveLoans.get(p.playerid);
    if (!ln) continue;
    if (sawMeta && inGameDate && ln.endDays > 0 && ln.endDays < todayDays) continue;
    p.isLoaned = true;
    p.loanFromId = ln.fromTeamId;
    p.loanFrom = ln.fromTeamId ? (teamsMap.get(ln.fromTeamId)?.name || `Team ${ln.fromTeamId}`) : null;
    p.loanEnd = eaDaysToDateStr(ln.endDays);
    p.loanToBuy = ln.toBuy;
  }
  if (liveLoans.size === 0 && legacyLoanFrom.size > 0) {
    // v3.0 file: only the base-database loans (parent club, no end date)
    for (const p of players) {
      const from = legacyLoanFrom.get(p.playerid);
      if (!from || from === p.teamid) continue;
      p.isLoaned = true;
      p.loanFromId = from;
      p.loanFrom = teamsMap.get(from)?.name || `Team ${from}`;
    }
  }

  // Season stats (in-game profile numbers): split per club, so a loanee shows what he did
  // at the loan club instead of the parent-club numbers the Squad Hub list shows.
  const sumStats = (rows) => {
    const t = { app: 0, goals: 0, assists: 0, avgSum: 0, yellow: 0, red: 0, cs: 0 };
    for (const r of rows) for (const k of Object.keys(t)) t[k] += r[k];
    return { ...t, avg: t.app ? Math.round((t.avgSum / t.app) / 10 * 100) / 100 : null };
  };
  const hasSeasonStats = seasonStats.size > 0;
  if (hasSeasonStats) {
    for (const p of players) {
      const rows = seasonStats.get(p.playerid) || [];
      const here = rows.filter((r) => r.teamid === p.teamid);
      const club = sumStats(here);
      p.goals = club.goals;
      p.apps = club.app;
      p.assists = club.assists;
      p.avgRating = club.avg;
      p.statsBreakdown = rows.map((r) => ({
        team: teamsMap.get(r.teamid)?.name || (r.teamid ? `Team ${r.teamid}` : '?'),
        teamid: r.teamid,
        comp: r.comp,
        app: r.app,
        goals: r.goals,
        assists: r.assists,
        avg: r.app ? Math.round((r.avgSum / r.app) / 10 * 100) / 100 : null
      }));
      if (p.isLoaned && p.loanFromId) {
        const parent = sumStats(rows.filter((r) => r.teamid === p.loanFromId));
        p.parentStats = parent.app ? { app: parent.app, goals: parent.goals, assists: parent.assists } : null;
      }
    }
  }

  if (!sawMeta || players.length === 0) {
    throw new Error('File Live Sync rỗng hoặc chưa ghi xong');
  }

  const lineup = buildLineup({ userTeamId, players, userSlots, formationRows, teamsheetRows });
  for (const p of players) {
    const st = userStatus.get(p.playerid);
    if (st) Object.assign(p, { form: st.form, injured: st.injury > 0, yellows: st.yellows, reds: st.reds });
  }
  // Saved teamsheets of the user's club (Team Management > saved line-ups), newest database first
  const teamsheets = [...teamsheetRows]
    .filter((t) => t.table === 'cm_teamsheets' && t.name)
    .sort((a, b) => b.db - a.db)
    .filter((t, i, a) => a.findIndex((x) => x.name === t.name) === i)
    .map((t) => ({ name: t.name, ids: t.ids.filter((id) => id > 0) }));
  // Standing of each club in each table (for "2nd in LALIGA" on the next-match card)
  const tableRank = {};
  for (const t of leagueTables) {
    t.rows.forEach((r, i) => { (tableRank[r.teamid] ||= []).push({ stageId: t.stageId, compId: t.compId, comp: t.comp, rank: i + 1, of: t.rows.length, pts: r.pts }); });
  }

  for (const [tid, agg] of teamAgg.entries()) {
    const t = teamsMap.get(tid);
    if (t && agg.count > 0) {
      t.playerCount = agg.count;
      t.avgOvr = Math.round((agg.sumOvr / agg.count) * 10) / 10;
      t.avgPot = Math.round((agg.sumPot / agg.count) * 10) / 10;
      t.gender = agg.female * 2 > agg.count ? 'F' : 'M';
    }
  }

  const teams = Array.from(teamsMap.values())
    .filter((t) => t.playerCount > 0)
    .sort((a, b) => (b.avgOvr - a.avgOvr) || a.name.localeCompare(b.name));

  const leagueGender = new Map();
  for (const t of teams) {
    if (t.leagueid == null) continue;
    const g = leagueGender.get(t.leagueid) || { f: 0, n: 0 };
    g.n++; if (t.gender === 'F') g.f++;
    leagueGender.set(t.leagueid, g);
  }
  const leagues = Array.from(leaguesMap.values())
    .map((l) => {
      const g = leagueGender.get(l.leagueid);
      const gender = l.isWomen || (g && g.f * 2 > g.n) ? 'F' : 'M';
      return { ...l, gender };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    fileName: inGameDate ? `Career Live (${userTeamName || 'CM'} • ${inGameDate})` : 'Career Live Sync',
    filePath,
    fileSize: stat.size,
    mtimeMs: stat.mtimeMs,
    inGameName: userTeamName || 'Career Mode',
    inGameDate: inGameDate || null,
    liveFormat: formatVersion,
    hasSeasonStats,
    userTeamId,
    counts: {
      players: players.length,
      teams: teams.length,
      leagues: leagues.length
    },
    players,
    teams,
    leagues,
    standings,
    standingsComp,
    leagueTables: leagueTables.map(({ stageId, comp, rows }) => ({ stageId, comp, rows })),
    fixtures,
    nextFixture,
    lineup,
    teamsheets,
    tableRank,
    transferBudget
  };
}

// The user's real line-up as set in the game (Squad > Team Management):
// slot order of teamplayerlinks.position 0-10 (or the first 11 ids of a teamsheet),
// pitch spots from the club's formation row (position id + x/y offsets).
function buildLineup({ userTeamId, players, userSlots, formationRows, teamsheetRows }) {
  if (!userTeamId) return null;
  const byId = new Map(players.map((p) => [p.playerid, p]));
  const own = (id) => byId.get(id)?.teamid === userTeamId;
  let source = '';
  let starters = [];
  let subs = [];

  // teamplayerlinks.position = the position id a starter plays (0 GK, 3 RB ... 27 LW), 28 = sub, 29 = reserve.
  // Match the 11 starters to the formation slots by position id (the current in-game line-up).
  const formsByDb = [...formationRows].sort((a, b) => b.db - a.db);
  const startersById = [...userSlots].filter(([pid, pos]) => pos >= 0 && pos < 28 && own(pid));
  let slotXI = null;
  if (startersById.length === 11) {
    for (const f of formsByDb) {
      const left = [...startersById];
      const xi = f.slots.map((s) => {
        const i = left.findIndex(([, pos]) => pos === s.posId);
        return i >= 0 ? left.splice(i, 1)[0][0] : 0;
      });
      if (xi.every(Boolean)) { slotXI = xi; break; }
    }
  }
  const sheetOrder = [...teamsheetRows].sort((a, b) => (b.db - a.db) || ((a.table === 'default_teamsheets') - (b.table === 'default_teamsheets')))[0]?.ids || [];
  const rank = (pid) => { const i = sheetOrder.indexOf(pid); return i < 0 ? 999 : i; };
  if (slotXI) {
    source = 'teamplayerlinks';
    starters = slotXI;
    subs = [...userSlots].filter(([pid, pos]) => pos === 28 && own(pid)).map(([pid]) => pid).sort((a, b) => rank(a) - rank(b));
  } else {
    // Latest database wins (career data loads after the base squad file)
    const sheet = [...teamsheetRows]
      .sort((a, b) => (b.db - a.db) || ((a.table === 'default_teamsheets') - (b.table === 'default_teamsheets')))
      .find((t) => t.ids.slice(0, 11).filter((id) => own(id)).length === 11);
    if (sheet) {
      source = sheet.table;
      starters = sheet.ids.slice(0, 11);
      subs = sheet.ids.slice(11).filter((id) => id > 0 && own(id)).slice(0, 12);
    }
  }
  if (starters.length !== 11) return null;

  // A club can have several formation rows: prefer the one its current teamsheet points to
  const sheetsNewest = [...teamsheetRows].sort((a, b) => b.db - a.db);
  const wantedFormation = (sheetsNewest.find((t) => t.table === source) || sheetsNewest[0])?.formationid;
  const formsNewest = formsByDb;
  const formation = formsNewest.find((f) => wantedFormation > 0 && f.formationid === wantedFormation) || formsNewest[0] || null;
  const slots = starters.map((pid, i) => {
    const f = formation?.slots[i];
    const p = byId.get(pid);
    const posCode = f && f.posId >= 0 ? (POSITION_BY_ID[f.posId] || p?.pos || '') : (p?.pos || '');
    return {
      playerid: pid,
      pos: posCode,
      x: f && f.x >= 0 && f.x <= 1 ? f.x : null,
      y: f && f.y >= 0 && f.y <= 1 ? f.y : null
    };
  });
  const subOrder = subs.length ? subs : [];
  return {
    source,
    formation: formation?.name || '',
    formationId: formation?.formationid ?? null,
    slots,
    subs: subOrder
  };
}

export async function parseFcFile(filePath, version = 'FC 27', {referenceDate=new Date()}={}) {
  if (/\.tsv$/i.test(filePath)) {
    return parseLiveTsv(filePath);
  }
  const stat = await fs.stat(filePath);
  const requestedTables = [
    'players',
    'teams',
    'leagues',
    'teamplayerlinks',
    'leagueteamlinks',
    'dcplayernames',
    'editedplayernames',
    'playerloans'
  ];

  let ea;
  const versionsToTry = [version, 'FC 27', 'FC 26', 'FC 25'].filter((v, i, a) => a.indexOf(v) === i);
  let lastError = null;
  for (const ver of versionsToTry) {
    try {
      ea = await readEaFile(filePath, { version: ver, tables: requestedTables });
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!ea) {
    throw lastError || new Error('Không thể đọc file dữ liệu EA SPORTS FC.');
  }

  const allTables = new Map();
  for (const db of ea.databases || []) {
    for (const table of db.tables || []) {
      allTables.set(table.name, table.records || []);
    }
  }

  const rawPlayers = allTables.get('players') || [];
  const rawTeams = allTables.get('teams') || [];
  const rawLeagues = allTables.get('leagues') || [];
  const rawTeamPlayerLinks = allTables.get('teamplayerlinks') || [];
  const rawLeagueTeamLinks = allTables.get('leagueteamlinks') || [];
  const rawDcNames = allTables.get('dcplayernames') || [];
  const rawEditedNames = allTables.get('editedplayernames') || [];
  const rawLoans = allTables.get('playerloans') || [];

  // Build name lookup maps
  const dcNameMap = new Map();
  for (const r of rawDcNames) {
    if (r.nameid !== undefined && r.name) dcNameMap.set(r.nameid, r.name);
  }
  const editedNameMap = new Map();
  for (const r of rawEditedNames) {
    if (r.playerid !== undefined) {
      const full = [r.firstname, r.surname || r.lastname].filter(Boolean).join(' ').trim() || r.commonname;
      if (full) editedNameMap.set(r.playerid, full);
    }
  }

  // Leagues map
  const leaguesMap = new Map();
  for (const l of rawLeagues) {
    leaguesMap.set(l.leagueid, {
      leagueid: l.leagueid,
      name: l.leaguename || `League ${l.leagueid}`,
      countryid: l.countryid,
      level: l.level ?? 1,
      isWomen: Boolean(l.iswomencompetition)
    });
  }

  // Team -> League link
  const teamLeagueMap = new Map();
  for (const ltl of rawLeagueTeamLinks) {
    if (ltl.teamid !== undefined && ltl.leagueid !== undefined) {
      teamLeagueMap.set(ltl.teamid, {
        leagueid: ltl.leagueid,
        position: ltl.currenttableposition ?? null,
        points: ltl.points ?? null
      });
    }
  }

  // Teams map
  const teamsMap = new Map();
  for (const t of rawTeams) {
    const link = teamLeagueMap.get(t.teamid);
    const league = link ? leaguesMap.get(link.leagueid) : null;
    teamsMap.set(t.teamid, {
      teamid: t.teamid,
      name: t.teamname || `Team ${t.teamid}`,
      leagueid: link?.leagueid ?? null,
      leagueName: league?.name ?? 'Other / Free',
      tablePosition: link?.position ?? null,
      overall: t.overallrating ?? null,
      attack: t.attackrating ?? null,
      midfield: t.midfieldrating ?? null,
      defence: t.defencerating ?? null,
      transferBudget: t.transferbudget ?? null,
      domesticPrestige: t.domesticprestige ?? null,
      internationalPrestige: t.internationalprestige ?? null,
      playerCount: 0,
      avgOvr: 0,
      avgPot: 0
    });
  }

  // Player -> Team link (primary club)
  const playerClubMap = new Map();
  for (const tpl of rawTeamPlayerLinks) {
    if (tpl.playerid === undefined || tpl.teamid === undefined) continue;
    const team = teamsMap.get(tpl.teamid);
    if (!team) continue;
    // Prefer non-national/club teams (leagueid !== 78/international) if multiple links exist
    const existing = playerClubMap.get(tpl.playerid);
    const isIntl = team.leagueName.toLowerCase().includes('international') || team.leagueName.toLowerCase().includes('men\'s');
    if (!existing || (existing.isIntl && !isIntl)) {
      playerClubMap.set(tpl.playerid, {
        teamid: tpl.teamid,
        teamName: team.name,
        leagueid: team.leagueid,
        leagueName: team.leagueName,
        jerseynumber: tpl.jerseynumber ?? null,
        leaguegoals: tpl.leaguegoals ?? 0,
        leagueappearances: tpl.leagueappearances ?? 0,
        yellows: tpl.yellows ?? 0,
        form: tpl.form ?? null,
        injury: tpl.injury ?? 0,
        isIntl
      });
    }
  }

  // Loans map
  const loanMap = new Map();
  for (const ln of rawLoans) {
    if (ln.playerid !== undefined) {
      loanMap.set(ln.playerid, {
        fromTeamId: ln.teamidloanedfrom ?? null,
        fromTeamName: teamsMap.get(ln.teamidloanedfrom)?.name ?? null,
        endDays: ln.loandateend ?? 0,
        toBuy: ln.isloantobuy === 1
      });
    }
  }

  const now = referenceDate;
  const players = [];
  const teamAgg = new Map();

  for (const p of rawPlayers) {
    const edited = editedNameMap.get(p.playerid);
    const getNameById = (id) => {
      if (!id || id <= 0) return '';
      return dcNameMap.get(id) || BASE_NAMES[String(id)] || '';
    };
    const commonName = getNameById(p.commonnameid);
    const firstName = getNameById(p.firstnameid);
    const lastName = getNameById(p.lastnameid);
    const jerseyFallback = p.playerjerseyname && String(p.playerjerseyname).trim();
    const displayName =
      edited ||
      commonName ||
      [firstName, lastName].filter(Boolean).join(' ').trim() ||
      jerseyFallback ||
      `Player #${p.playerid}`;

    const posCode = POSITION_BY_ID[p.preferredposition1] || 'CM';
    const posGroup = POSITION_GROUPS[posCode] || 'MID';
    const ovr = p.overallrating ?? 0;
    const pot = p.potential ?? ovr;
    const age = eaBirthdateToAge(p.birthdate, now);
    const club = playerClubMap.get(p.playerid);
    const loan = loanMap.get(p.playerid);
    const isFreeAgent = !club?.teamid || club.teamid === 111592 || club.teamid === 131368;

    const playerObj = {
      playerid: p.playerid,
      skillValues: packSkills(p),
      name: displayName,
      ovr,
      pot,
      growth: pot - ovr,
      tier: getPotentialTier(pot, age),
      age,
      pos: posCode,
      posGroup,
      nationality: p.nationality ?? null,
      nationName: BASE_NATIONS[String(p.nationality)] || '',
      skillMoves: (p.skillmoves ?? 0) + 1,
      weakFoot: p.weakfootabilitytypecode ?? 3,
      height: p.height ?? null,
      weight: p.weight ?? null,
      contractUntil: p.contractvaliduntil ?? null,
      teamid: club?.teamid ?? 0,
      teamName: club?.teamName ?? 'Free Agent',
      leagueid: club?.leagueid ?? null,
      leagueName: club?.leagueName ?? 'Free Agents',
      isFreeAgent,
      jerseyNumber: club?.jerseynumber ?? null,
      goals: club?.leaguegoals ?? 0,
      apps: club?.leagueappearances ?? 0,
      yellows: club?.yellows ?? 0,
      form: club?.form ?? null,
      gender: p.gender === 1 ? 'F' : 'M',
      isLoaned: Boolean(loan),
      loanFrom: loan?.fromTeamName ?? null,
      loanFromId: loan?.fromTeamId ?? null,
      loanEnd: loan ? eaDaysToDateStr(loan.endDays) : null,
      loanToBuy: Boolean(loan?.toBuy)
    };

    players.push(playerObj);

    if (club?.teamid) {
      let agg = teamAgg.get(club.teamid);
      if (!agg) {
        agg = { count: 0, sumOvr: 0, sumPot: 0, female: 0 };
        teamAgg.set(club.teamid, agg);
      }
      agg.count++;
      agg.sumOvr += ovr;
      agg.sumPot += pot;
      if (playerObj.gender === 'F') agg.female++;
    }
  }

  for (const [tid, agg] of teamAgg.entries()) {
    const t = teamsMap.get(tid);
    if (t && agg.count > 0) {
      t.playerCount = agg.count;
      t.avgOvr = Math.round((agg.sumOvr / agg.count) * 10) / 10;
      t.avgPot = Math.round((agg.sumPot / agg.count) * 10) / 10;
      t.gender = agg.female * 2 > agg.count ? 'F' : 'M';
    }
  }

  const teams = Array.from(teamsMap.values())
    .filter((t) => t.playerCount > 0)
    .sort((a, b) => (b.avgOvr - a.avgOvr) || a.name.localeCompare(b.name));

  const leagueGender = new Map();
  for (const t of teams) {
    if (t.leagueid == null) continue;
    const g = leagueGender.get(t.leagueid) || { f: 0, n: 0 };
    g.n++; if (t.gender === 'F') g.f++;
    leagueGender.set(t.leagueid, g);
  }
  const leagues = Array.from(leaguesMap.values())
    .map((l) => {
      const g = leagueGender.get(l.leagueid);
      const gender = l.isWomen || (g && g.f * 2 > g.n) ? 'F' : 'M';
      return { ...l, gender };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    fileName: path.basename(filePath),
    filePath,
    fileSize: stat.size,
    mtimeMs: stat.mtimeMs,
    inGameName: ea.inGameName || path.basename(filePath),
    counts: {
      players: players.length,
      teams: teams.length,
      leagues: leagues.length
    },
    players,
    teams,
    leagues,
    standings: [],
    fixtures: []
  };
}
