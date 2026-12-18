// Applies a phone "journal" to an FC 27 career save and builds a NEW save file.
// Journal (version 1):
// { version: 1, base: { file, sha1 }, date: yyyyMMdd (new career date),
//   results:   [{ fixture: index, homeGoals, awayGoals, homePens?, awayPens? }],
//   transfers: [{ playerId, fromTeamId, toTeamId, fee? }]  (a swap = two transfers) }
// Written: fixture scores + status, both standing rows (W/D/L, GF/GA, points), calendar date,
// club links (teamplayerlinks), previous club, team sheets of both clubs, the user's career team sheets.
// Not written yet (location in the save not decoded): budgets / wages / fees, player season stats, news.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readCareerSave, encodeCareerSave, newSaveFileName } from './career-save.mjs';
import { findStandings, findFixtures } from './career-sections.mjs';
import { writeCareerDate, readCareerDate, addDays } from './career-calendar.mjs';
import { readTrueDate, writeTrueDate } from './career-date.mjs';
import { addMatchStats } from './career-stats.mjs';
import { sha1 } from './career-export.mjs';

function applyResults(p, results, log) {
  const statRecords = [];
  const { standings } = findStandings(p);
  const byIndex = new Map(standings.map((s) => [s.index, s]));
  const fixtures = new Map(findFixtures(p, byIndex).map((f) => [f.index, f]));
  for (const r of results || []) {
    const f = fixtures.get(r.fixture);
    if (!f) { log.push(`bỏ qua trận #${r.fixture}: không thấy trong save`); continue; }
    if (f.played) { log.push(`bỏ qua trận #${r.fixture}: đã có kết quả`); continue; }
    const hg = r.homeGoals | 0, ag = r.awayGoals | 0;
    if (hg < 0 || ag < 0 || hg > 30 || ag > 30) { log.push(`bỏ qua trận #${r.fixture}: tỉ số lạ`); continue; }
    const pens = r.homePens != null && r.awayPens != null;
    const o = f.offset;
    p[o + 15] = hg; p[o + 16] = pens ? r.homePens : 0xff;
    p[o + 19] = ag; p[o + 20] = pens ? r.awayPens : 0xff;
    p[o + 21] = pens ? 3 : 1;
    // standings: home side uses the "home" columns of its row, away side the "away" columns
    const side = (idx, isHome, gf, ga) => {
      const s = byIndex.get(idx); if (!s) return;
      const b = s.offset + (isHome ? 11 : 16);
      if (gf > ga) p[b] += 1; else if (gf === ga) p[b + 1] += 1; else p[b + 2] += 1;
      p[b + 3] = Math.min(255, p[b + 3] + gf); p[b + 4] = Math.min(255, p[b + 4] + ga);
      p[s.offset + 21] = Math.min(255, p[s.offset + 21] + (gf > ga ? 3 : gf === ga ? 1 : 0));
    };
    // knockout ties decided on penalties count as draws in the table rows
    side(f.home.standingIndex, true, hg, ag);
    side(f.away.standingIndex, false, ag, hg);
    log.push(`trận #${r.fixture} ${f.date}: ${f.home.teamId} ${hg}-${ag} ${f.away.teamId}${pens ? ` (pen ${r.homePens}-${r.awayPens})` : ''}`);
    // season statistics of every player who played: [id, team, minutes, goals, assists, yellow, red, rating x10, cleanSheet, position]
    for (const l of r.players || []) {
      statRecords.push({ playerId: l[0], teamId: l[1], competitionId: f.competitionId, date: f.date, minutes: l[2], goals: l[3],
        assists: l[4], yellow: l[5], red: l[6], rating: l[7], cleanSheet: l[8] === 1, position: l[9] });
    }
  }
  if (statRecords.length) {
    addMatchStats(p, statRecords);
    log.push(`thống kê cầu thủ: ${statRecords.length} dòng`);
  }
}

async function applyTransfers(header, payload, transfers, userTeamId, log) {
  if (!transfers?.length) return payload;
  const KIT = await import('eafc-db-kit');
  const tmp = path.join(os.tmpdir(), `career-deck-j-${process.pid}-${Date.now()}`);
  const src = Buffer.concat([header, payload]);
  fs.writeFileSync(tmp, src);
  let file;
  try { file = await KIT.readEaFile(tmp, { version: 'FC 27', kind: 'career' }); } finally { try { fs.unlinkSync(tmp); } catch {} }
  const T = {};
  for (const db of file.databases || []) for (const t of db.tables || []) T[t.name] = t.records;
  const links = T.teamplayerlinks || [];
  const sheetIds = (row) => Array.from({ length: 52 }, (_, k) => row[`playerid${k}`]);
  const setSheet = (row, ids) => { for (let k = 0; k < 52; k++) row[`playerid${k}`] = ids[k] ?? -1; };
  for (const t of transfers) {
    const link = links.find((l) => l.playerid === t.playerId && l.teamid === t.fromTeamId);
    if (!link) { log.push(`bỏ qua chuyển nhượng ${t.playerId}: không thuộc CLB ${t.fromTeamId}`); continue; }
    const used = new Set(links.filter((l) => l.teamid === t.toTeamId).map((l) => l.jerseynumber));
    let shirt = link.jerseynumber; if (used.has(shirt)) { shirt = 2; while (used.has(shirt) && shirt < 99) shirt++; }
    link.teamid = t.toTeamId; link.position = 29; link.jerseynumber = shirt;
    const prev = (T.previousteam || []).find((r) => r.playerid === t.playerId);
    if (prev) prev.previousteamid = t.fromTeamId;
    // team sheets: drop from the seller, append to the buyer's reserves
    for (const row of T.default_teamsheets || []) {
      if (row.teamid === t.fromTeamId) { const ids = sheetIds(row).filter((x) => x !== t.playerId && x > 0); setSheet(row, ids); }
      if (row.teamid === t.toTeamId) { const ids = sheetIds(row).filter((x) => x > 0 && x !== t.playerId); ids.push(t.playerId); setSheet(row, ids); }
    }
    // the user's saved career sheets / set-piece takers must not point at a player who left
    if (t.fromTeamId === userTeamId) {
      const squad = links.filter((l) => l.teamid === userTeamId).map((l) => l.playerid);
      for (const name of ['cm_teamsheets', 'cm_mentalities']) for (const row of T[name] || []) {
        const ids = Object.keys(row).filter((k) => /^playerid\d+$/.test(k)).map((k) => row[k]);
        const spare = squad.find((id) => !ids.includes(id));
        for (const k of Object.keys(row)) if (row[k] === t.playerId && /(playerid\d+|takerid|captainid)$/.test(k)) row[k] = /^playerid/.test(k) ? (spare ?? -1) : squad[0];
      }
    }
    if (t.toTeamId === userTeamId) {
      for (const row of T.cm_teamsheets || []) { const ids = sheetIds(row).filter((x) => x > 0 && x !== t.playerId); if (ids.length < 52) { ids.push(t.playerId); setSheet(row, ids); } }
    }
    log.push(`chuyển ${t.playerId}: CLB ${t.fromTeamId} → ${t.toTeamId}, số áo ${shirt}`);
  }
  const out = KIT.serializeEaFile(src, file, { saveIntegrity: 'preserve' });
  return Buffer.from(out).subarray(header.length);
}

// Returns { outPath, log, date } — never overwrites an existing save.
export async function applyJournalToSave(savePath, journal, { outDir, userTeamId, checkGame = true } = {}) {
  const raw = fs.readFileSync(savePath);
  if (journal?.base?.sha1 && journal.base.sha1 !== sha1(raw)) throw new Error('Save trên PC đã khác bản điện thoại dùng (đã chơi tiếp trên PC?). Gửi lại Career lên điện thoại rồi chơi lại.');
  if (checkGame && (await isGameRunning())) throw new Error('FC 27 đang mở. Tắt game rồi thử lại.');
  const save = readCareerSave(savePath);
  let payload = Buffer.from(save.payload);
  const log = [];
  applyResults(payload, journal.results, log);
  // Transfers through the T3DB writer scrambled club links in an in-game test (save T): off until fixed
  if (journal.transfers?.length) log.push(`bỏ qua ${journal.transfers.length} chuyển nhượng (chưa ghi được an toàn)`);
  if (journal.date) {
    // real career date (mdlc) + the calendar pair, which holds (yesterday, today)
    const before = readTrueDate(payload)?.date;
    writeTrueDate(payload, journal.date);
    const n = writeCareerDate(payload, addDays(journal.date, -1));
    log.push(`ngày ${before} → ${journal.date} (+${n} vị trí lịch)`);
  }
  const out = encodeCareerSave({ ...save, payload });
  const dir = outDir || path.dirname(savePath);
  const outPath = path.join(dir, newSaveFileName(path.basename(savePath).slice(0, 6)));
  fs.writeFileSync(outPath, out, { flag: 'wx' });
  return { outPath, log, date: journal.date || readCareerDate(payload)?.today };
}

export async function isGameRunning() {
  const { execSync } = await import('node:child_process');
  try { return /FC27\.exe/i.test(execSync('tasklist /FI "IMAGENAME eq FC27.exe" /NH', { encoding: 'utf8' })); } catch { return false; }
}
