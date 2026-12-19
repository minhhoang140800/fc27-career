> Current 3.8.0: see [release-3.8.0.md](release-3.8.0.md) for the active engine, MIT adaptations, measured regressions and remaining limits. The entries below are historical.

> Update 3.6.0: Quick Sim now uses the same spatial engine as watched matches. See release-3.6.0.md. The remainder is the historical 3.5 research record.

# Career Deck 3.5.0 — simulation research, 18 December 2026

## Sources inspected

- EA Career Tactical View: https://www.ea.com/en-gb/games/ea-sports-fc/pitch-notes/news/fc-24-career-deep-dive — spectating, live tactics and transition to simulation. This describes product behaviour, not the proprietary FC simulation algorithm.
- https://github.com/haeretici/soccer-js — inspected MIT licence, `steering.js`, `pass_safety.js`, `support_spots.js`. Useful principles: persistent velocities, arrive/separation, evaluating defenders along the finite pass lane, forward pass targets, supporting runs.
- https://github.com/GallagherAiden/footballSimulationEngine — reviewed project overview and MIT licensing as an alternative Node engine. Not integrated.
- https://github.com/brenosss/touchlines — candidate reviewed from project description; not integrated or benchmarked locally.

## Implementation decision

Keep the existing save codec and season model. Implement a small original JS spatial module without third-party runtime dependencies. No EA code or third-party source was copied into the release. The inspected projects are research references, not claims of compatibility or equivalent quality.

Watched matches now maintain player positions/velocities, persistent possession, finite-speed passes, carrying around pressure, support runs and distance-based tackling/interception. A shot is attempted from an attacking position; distance, angle, player/keeper OVR affect xG. Those spatial events update the same match scoreboard, ratings and season result. Goalkeepers distribute to outfield players rather than becoming random long-pass recipients.

Fixed simulation ticks survive JSON checkpoints. Finishing a watched match with the skip control fills the remaining spatial ticks. The separate Quick Sim action retains the existing calibrated statistical model; it does not render a spatial match. Outcomes of these two modes are not expected to be identical.

## Remaining fidelity limits

- Simplified 2D football: no offside or full ball aerodynamics, detailed player attributes, full marking assignments or realistic set-piece playbooks yet.
- Discipline and CPU substitutions retain the existing model. Spatial player speeds use fitness; the statistical engine uses fitness and morale. Full tactical-role and season development models remain future work.
- Scoring sample: 30 seeds on the supplied next-match fixture averaged 2.0 goals and 26.83 shots. This is a regression sample, not validation across all clubs/leagues/seasons.
- Full season rollover, promotion/relegation and generation of subsequent-season schedules are not implemented. Play is bounded by the fixtures in the imported save.
- A future FC writeback implementation must validate date, fixtures, player stats and transfers in the game. Both current writeback flags remain false.

## Validation

`npm test` includes deterministic spatial/checkpoint tests, goal/event agreement, idempotent completion, missing-budget protection, source writeback guards, 30 spatial matches, 2,000 statistical simulations, message text tests and full save-export selftest. Four Live Editor fixture comparisons still skip because `test-data/fixtures/payload_*.bin` are absent.

Browser checks: desktop and 390×844 phone layouts; pre-match; watched match; reload/resume; skip to end; result/player ratings; fitness recovery; More/settings. Real iPhone standalone mode and game writeback were not tested.

