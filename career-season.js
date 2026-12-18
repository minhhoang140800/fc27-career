// Standalone season scheduling and summaries. Never writes an FC save.
const utc = d => Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100);
const ymd = ms => { const d = new Date(ms); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
export function seasonYear(career) {
  const d = career.progress.date;
  return career.season?.year ?? Math.floor(d / 10000) - (Math.floor(d / 100) % 100 < 7 ? 1 : 0);
}
export function discoverLeagues(career) {
  const groups = new Map(), rows = new Map(career.standings.map(r => [r[0], r]));
  for (const r of career.standings) if (r[2] > 0) {
    if (!groups.has(r[1])) groups.set(r[1], []);
    groups.get(r[1]).push(r);
  }
  const fixtures = new Map();
  for (const f of career.fixtures) {
    const a = rows.get(f[5]), b = rows.get(f[6]);
    if (!a || !b || a[1] !== b[1] || f[7] === f[8]) continue;
    if (!fixtures.has(a[1])) fixtures.set(a[1], []);
    fixtures.get(a[1]).push(f);
  }
  const leagues = [];
  for (const [group, rs] of groups) {
    const n = rs.length, fs = fixtures.get(group) || [], ids = new Set(rs.map(r => r[2]));
    if (n < 8 || n > 24 || ids.size !== n) continue;
    const pairs = new Map();
    for (const f of fs) if (ids.has(f[7]) && ids.has(f[8])) {
      const key = [f[7], f[8]].sort((a,b) => a-b).join(':');
      pairs.set(key, (pairs.get(key) || 0) + 1);
    }
    // Infer only complete round-robin calendars; exclude cups, Swiss and partial groups.
    if (pairs.size !== n * (n - 1) / 2) continue;
    const counts = new Set(pairs.values());
    if (counts.size !== 1 || ![1,2].includes([...counts][0])) continue;
    const competitions = new Set(fs.map(f => f[1]));
    if (competitions.size !== 1) continue;
    leagues.push({ group, comp: fs[0][1], teams: [...ids], legs: [...counts][0] });
  }
  return leagues;
}
export function roundRobin(teams, legs = 2) {
  const ring = [...teams]; if (ring.length % 2) ring.push(null);
  const first = [], n = ring.length;
  for (let round = 0; round < n - 1; round++) {
    const matches = [];
    for (let i = 0; i < n / 2; i++) {
      let a = ring[i], b = ring[n - 1 - i];
      if (a == null || b == null) continue;
      if ((round + i) % 2) [a,b] = [b,a];
      matches.push([a,b]);
    }
    first.push(matches);
    ring.splice(1, 0, ring.pop());
  }
  return legs === 2 ? [...first, ...first.map(ms => ms.map(([a,b]) => [b,a]))] : first;
}
export function generateSeason(leagues, year, nextFixtureId, nextRowId) {
  const fixtures = [], standings = [];
  for (const league of leagues) {
    const rowIds = new Map();
    for (const team of league.teams) {
      const id = nextRowId++; rowIds.set(team,id);
      standings.push([id,league.group,team,0,0,0,0,0,0]);
    }
    const rounds = roundRobin(league.teams,league.legs);
    // Spread all rounds across August–May, including large 24-team leagues.
    const first = Date.UTC(year,7,4), last = Date.UTC(year+1,4,25);
    rounds.forEach((matches,i) => {
      const date = ymd(first + Math.round(i * (last-first) / Math.max(1,rounds.length-1) / 86400000) * 86400000);
      for (const [a,b] of matches) fixtures.push([nextFixtureId++,league.comp,i+1,date,1800,rowIds.get(a),rowIds.get(b),a,b,null,null,0]);
    });
  }
  fixtures.sort((a,b) => a[3]-b[3] || a[0]-b[0]);
  return { fixtures,standings,nextFixtureId,nextRowId };
}
export function seasonStats(career) {
  const stats = structuredClone(career.stats || {});
  for (const result of Object.values(career.progress.results)) for (const l of result.players || []) {
    const s = stats[l[0]] ||= Array(10).fill(0);
    s[0]++; s[1]+=l[2]; s[2]+=l[3]; s[3]+=l[4]; s[4]+=l[7]; s[5]+=l[5]; s[6]+=l[6]; s[7]+=l[8];
  }
  return stats;
}
