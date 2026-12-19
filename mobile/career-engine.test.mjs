import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  createCareer, loadCareer, nextUserFixture, fixturesOn, table, advanceDay, advanceToNextMatch,
  startMatch, stepMinute, substitute, setTactic, finishMatch, quickSim,
  playerValue, bid, sellOffer, acceptSellOffer, swapDeal, buildJournal,
} from './career-engine.js';

// default sample: test-data/career-state.json next to the project (see TESTING.md)
const sample = process.argv[2] ?? new URL('../test-data/career-state.json', import.meta.url);
const raw = readFileSync(sample, 'utf8').replace(/^\uFEFF/, '');
const state = JSON.parse(raw);
const original = JSON.stringify(state);
const career = createCareer(state);
assert.equal(career.progress.budget, (await import('./career-budget.js')).startingBudget(state));
career.progress.budget ??= 150000000; // explicit sandbox budget for transfer scenarios
const names = new Map(state.teams.map(t => [t[0], t[1]]));
const describe = f => ({ fixture: f[0], date: f[3], home: names.get(f[7]), away: names.get(f[8]) });

const next = nextUserFixture(career);
assert(next);
console.log('1. Next Real Madrid match:', describe(next));
const before = Object.keys(career.progress.results).length;
const started = performance.now();
const reached = advanceToNextMatch(career);
assert.equal(reached[0], next[0]);
assert.equal(career.progress.date, next[3]);
const simulated = Object.keys(career.progress.results).length - before;
console.log('2. Advance:', { date: career.progress.date, simulated, ms: +(performance.now() - started).toFixed(1) });
assert(!career.progress.results[next[0]]);

const match = startMatch(career, next[0], { userTactic: 0 });
const side = match.home.user ? match.home : match.away;
assert.equal(side.lineup.length, 11);
assert.deepEqual(side.lineup.map(p => p.id), state.lineup.slots.map(s => s.playerid));
assert.equal(setTactic(match, 1), true);
assert.equal(setTactic(match, 3), false);
while (!match.finished) {
  if (match.minute === 65) {
    assert(substitute(match, side.lineup[1].id, side.bench[0].id));
  }
  stepMinute(match);
}
assert.equal(match.minute, 90);
assert(match.possession.home >= 22 && match.possession.home <= 78);
assert(match.ratings.every(p => p.rating >= 6 && p.rating <= 10));
const result = finishMatch(career, match);
assert.deepEqual(finishMatch(career, match), result);
assert.deepEqual(quickSim(career, next[0]), result);
assert.equal(fixturesOn(career, next[3]).find(f => f[0] === next[0])[9], result.homeGoals);
console.log('3. Live match:', result, 'possession:', match.possession, 'MOTM:', match.motm);
console.log('First 10 events:', match.events.slice(0, 10));

// the user's league = the biggest standings group the user's club is in
const userGroupIds = [...new Set(state.standings.filter(s => s[2] === state.userTeamId).map(s => s[1]))];
const leagueGroup = userGroupIds.map(g => [g, state.standings.filter(s => s[1] === g).length]).sort((a, b) => b[1] - a[1])[0][0];
const leagueRows = state.standings.filter(s => s[1] === leagueGroup && s[2] > 0);
const leagueTeamIds = new Set(leagueRows.map(s => s[2]));
const leagueFixtures = state.fixtures.filter(f => f[11] === 0 && f[9] == null && f[10] == null &&
  leagueTeamIds.has(f[7]) && leagueTeamIds.has(f[8]));
assert(leagueFixtures.length > 0);
const statsCareer = createCareer(state);
const teamOvr = new Map(state.teams.map(t => [t[0], t[3]]));
let goals = 0, strongWins = 0, weakWins = 0, draws = 0, unequal = 0;
for (let i = 0; i < 2000; i++) {
  const f = leagueFixtures[i % leagueFixtures.length];
  const m = startMatch(statsCareer, f[0], { seed: i + 1 });
  m.quick = true;
  while (!m.finished) stepMinute(m);
  goals += m.home.goals + m.away.goals;
  const ratingGap = teamOvr.get(f[7]) - teamOvr.get(f[8]);
  if (Math.abs(ratingGap) >= 3) {
    unequal++;
    const margin = (m.home.goals - m.away.goals) * Math.sign(ratingGap);
    if (margin > 0) strongWins++;
    else if (margin < 0) weakWins++;
    else draws++;
  }
}
const average = goals / 2000;
console.log('4. 2000 La Liga matches:', { goalsPerMatch: average, unequal, strongerWinRate: strongWins / unequal,
  weakerWinRate: weakWins / unequal, drawRate: draws / unequal });
assert(average >= 2.4 && average <= 3.0, 'Goals per match outside target');
assert(strongWins > weakWins * 1.4, 'Stronger teams should win substantially more');

const standings = table(career, 1424);
console.log('5. La Liga top five:', standings.slice(0, 5).map(s => ({ team: names.get(s[2]), played: s[3] + s[4] + s[5],
  points: s[8], goalDifference: s[6] - s[7] })));
assert(standings.every((s, i) => i === 0 || standings[i - 1][8] >= s[8]));

const other = career.players.find(p => p[2] > 0 && p[2] !== career.userTeamId && !p[10] && p[12] === 0 && p[6] >= 75 && p[6] <= 80);
assert(other);
const price = playerValue(other);
assert(bid(career, other[0], Math.floor(price * 0.6)).rejected);
assert.equal(bid(career, other[0], Math.floor(price * 0.85)).counter, price);
const initialBudget = career.progress.budget;
const bought = bid(career, other[0], price);
assert(bought.accepted);
assert.equal(other[2], career.userTeamId);
assert.equal(career.progress.budget, initialBudget - price);
console.log('6a. Purchase:', { player: other[1], price, budget: career.progress.budget });

const target = career.players.find(p => p[2] > 0 && p[2] !== career.userTeamId && !p[10] && p[12] === other[12] &&
  playerValue(p) > price && playerValue(p) < price + career.progress.budget / 2);
assert(target);
const delta = playerValue(target) - price;
const swapped = swapDeal(career, other[0], target[0], delta);
assert(swapped.accepted);
assert.equal(target[2], career.userTeamId);
assert.equal(career.progress.transfers.length, 3);
console.log('6b. Swap:', { outgoing: other[1], incoming: target[1], cashDelta: delta, budget: career.progress.budget });

const offer = sellOffer(career, target[0]);
assert(!offer.rejected);
assert(acceptSellOffer(career, offer).accepted);
assert(acceptSellOffer(career, offer).rejected);
const journal = buildJournal(career);
assert.equal(journal.base.sha1, state.save.sha1);
assert.equal(journal.base.file, state.save.file);
assert.equal(journal.date, career.progress.date);
const originalFixtures = new Map(state.fixtures.map(f => [f[0], f]));
for (const r of journal.results) {
  const f = originalFixtures.get(r.fixture);
  assert(f && f[11] === 0 && f[9] == null && f[10] == null);
}
assert.equal(JSON.stringify(state), original);
const loaded = loadCareer(JSON.stringify(career));
assert.deepEqual(loaded, career);
assert.deepEqual(table(loaded, 1424), standings);
assert.equal(buildJournal(career).id, journal.id);
assert.equal(buildJournal(loaded).id, journal.id);
advanceDay(loaded);
assert.notEqual(buildJournal(loaded).id, journal.id);
console.log('7. Journal:', { ...journal, results: journal.results.slice(0, 3), resultCount: journal.results.length });

// Exercise repeatable minute-level simulation, five-sub limit, and cup extra time.
const replayA = startMatch(statsCareer, next[0], { seed: 42 });
const replayB = startMatch(statsCareer, next[0], { seed: 42 });
for (let i = 0; i < 90; i++) assert.deepEqual(stepMinute(replayA), stepMinute(replayB));
assert.deepEqual(replayA, replayB);
const subs = startMatch(statsCareer, next[0], { seed: 123 });
const user = subs.home.user ? subs.home : subs.away;
for (let i = 0; i < 5; i++) assert(substitute(subs, user.lineup[i].id, user.bench[0].id));
assert(!substitute(subs, user.lineup[5].id, user.bench[0].id));
const cupCareer = createCareer(state);
const balancedFixture = leagueFixtures.find(f => Math.abs(teamOvr.get(f[7]) - teamOvr.get(f[8])) <= 1);
assert(balancedFixture);
const cupFixture = cupCareer.fixtures.find(f => f[0] === balancedFixture[0]);
cupFixture[1] = 1350;
cupCareer.compNames[1350] = 'Copa de España';
let penalties = false;
for (let seed = 1; seed <= 100 && !penalties; seed++) {
  const cup = startMatch(cupCareer, cupFixture[0], { seed });
  while (!cup.finished) stepMinute(cup);
  if (cup.homePens != null) {
    assert.equal(cup.minute, 120);
    assert.notEqual(cup.homePens, cup.awayPens);
    const score = finishMatch(cupCareer, cup);
    assert.equal(score.homePens, cup.homePens);
    penalties = true;
  }
}
assert(penalties, 'Expected at least one penalty shootout');
const dayCareer = createCareer(state);
const blockedDay = advanceDay(dayCareer);
if (nextUserFixture(dayCareer)?.[3] === dayCareer.progress.date) {
  assert.equal(blockedDay.date, dayCareer.progress.date, "Do not skip an unplayed user fixture");
  quickSim(dayCareer, nextUserFixture(dayCareer)[0]);
}
const preDayIds = new Set(Object.keys(dayCareer.progress.results));
const dayStart = performance.now();
const day = advanceDay(dayCareer);
console.log("Single-day benchmark:", { ...day, ms: +(performance.now() - dayStart).toFixed(1) });
const plusDay = (d) => { const t = new Date(Date.UTC(Math.floor(d / 1e4), Math.floor(d / 100) % 100 - 1, d % 100 + 1)); return t.getUTCFullYear() * 1e4 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(); };
assert.equal(day.date, plusDay(createCareer(state).progress.date));
assert.equal(Object.keys(dayCareer.progress.results).filter(id=>!preDayIds.has(id)).length, day.simulated);
for (const id of Object.keys(dayCareer.progress.results)) {
  const f = originalFixtures.get(Number(id));
  if (f.slice(7, 9).includes(state.userTeamId)) continue;
  assert([state.date,day.date].includes(f[3]), 'Resolve current-day leftovers and next-day fixtures');
  assert(!f.slice(7, 9).includes(state.userTeamId));
}
console.log('All assertions passed.');
