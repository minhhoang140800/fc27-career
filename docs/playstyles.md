# PlayStyles — 4.0.2

PlayStyles and PlayStyles+ come from the selected save's players fields, not OVR or a web roster. The FC27 SDK metadata defines trait1/icontrait1 as 30 bits and trait2/icontrait2 as 17 bits. The modern FC26/27 catalog is split across those actual widths. Enhanced flags take precedence; absent fields remain unavailable; raw masks are retained. Personality, injury and unknown bits never grant action bonuses.

Reference catalog and field-width cross-check: [FC Career Top data documentation](https://github.com/VeejaLiu/FC-Career-Top/blob/master/docs/PLAYER_DATA_SUPPORT.md), [catalog](https://github.com/VeejaLiu/FC-Career-Top/blob/master/apps/frontend/src/constant/player-features.ts). This implementation was independently written. Gameplay intent reference: [EA FC26 gameplay deep dive](https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-gameplay-deep-dive).

Effects use this simulator's own calibrated coefficients, not EA's proprietary formulas:

- Passing: Tiki Taka short pass precision; Incisive Pass leads forward runs; Long Ball Pass/Whipped Pass lofted precision and pace; Pinged Pass ground pace; Inventive small pass accuracy benefit. Far Throw improves goalkeeper throw distribution range/precision; Long Throw improves throw-in accuracy when that restart is supplied.
- Shooting: Finesse Shot/Gamechanger angled attempts; Power Shot longer shots and ball speed; Low Driven Shot close attempts; Chip Shot when the keeper closes down; Precision Header headers; Acrobatic volleys; Dead Ball free kicks. No universal shooting bonus.
- Control and movement: Technical/Trickster close control, Press Proven/Enforcer under pressure, First Touch reception and decision delay, Rapid carrying speed, Quick Step acceleration, Relentless fitness and match effort.
- Defence: Jockey challenge reach, Intercept passing lane reach, Block shot-block reach/probability, Anticipate/Slide Tackle winning and foul control, Bruiser standing duels, Aerial Fortress defensive aerial contests.
- Goalkeepers: Cross Claimer aerial contests, Rush Out positioning, Footwork close shots, Far Reach longer saves, Deflector safer parries.

Normal effects typically improve the relevant component by 3–12%; enhanced effects are 1.75 times the normal increment, with best-of selection within a family. Multiple finishing badges do not add up into guaranteed goals. Attributes, position, tactics, pressure and the ball trajectory still govern the result. Long Throw currently only acts on explicit throw-in restarts; the pitch model does not yet generate every boundary throw-in.

Both live and quick sim use the same spatial engine. Styles travel with the player in lineups, benches, substitutions and saved match checkpoints. Existing phone branches refresh reference metadata only from the same source-save SHA; money, fixtures and transfers stay local. Long press a lineup/bench player for skills and PlayStyles. No writeback was enabled.

Verification: mask boundaries/normal-plus precedence, all raw exported masks compared to the FC27 save, controlled actual shots and passes, stamina and season effort, serialization equivalence, substitution identity, full regression suite. This validates this project's behavior, not parity with EA's engine or native in-game outcomes.
