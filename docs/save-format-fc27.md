# FC 27 career save (CmMgrC*) – findings

Verified on the user's real saves (2026-12-18). Code: `src/career-save.mjs`, `src/career-sections.mjs`.

## Container
- `FBCHUNKS` header, save name at byte 18 (null terminated; fields after it are not at fixed offsets → only same-length renames are safe).
- Section table of contents at byte 1174: `BNRY 00000002 LTLE`, then entries `name(4 ASCII) + u32 offset` (offsets = payload offset + 1596).
- u32 checksum at byte 1142. Algorithm unknown (not CRC32 / CRC-32 MPEG-2). **The game accepts a rewritten save when it is 0** and rejects it when the old value is kept (in-game test: TEST2 ok, TEST1 rejected).
- byte 2774: u64 uncompressed size, byte 2782: u64 compressed size, byte 2790: one zstd frame (no frame checksum), then a constant 8-byte trailer `00 01 00 FD 0D 39 10 02`, then zero padding to 15,793,835 bytes.

## Payload (17,632,769 bytes)
| Offset (B save) | Content |
|---|---|
| 212,023 | T3DB #0 (career DB): cm_teamsheets, cm_mentalities, persistent_events, career_playermatchratinghistory, career_playergrowthuserseason, career_youthplayers, career_scouts, … (17 tables) |
| 1,001,703 | T3DB #1 (main DB): players, teams, teamplayerlinks, leagueteamlinks, formations, default_teamsheets, previousteam, manager, … (27 tables) |
| ~7.875 M | Club e-mails (`CM_Email_*`, `CM_Mail_*`) |
| ~8.017 M | Social feed and news (`CM_Social_*`, `CM_SM_CUSTOMCOMMENT_*`, `CM_News_*`), parameters `PlayerId_1`, `TeamId_1`, `KitIdTeam_1`, `CompetitionId`, `ManagerId_1` |
| ~8.036 M | Player conversations (`CM_Chat_*`: UnhappyPlayer, PFR, PlayerCriticizes, TransferListed, GoodForm, TiredPlayer, *RenewalProposal, InjuredPlayerProposal, HappyPlayer …) with `_Message` and `_Answer_Long_n` / `_Answer_Short_n` choices |
| ~8.414 M | Morale updates (`CM_Morale_Update_*`) |
| ~8.428 M | Form / injury trackers (`PlayerForm`, `BadFormCounter`, `PlayerID`, `InjuryLength`, `InjuryName`) |
| ~8.637 M | Calendar: `(today, tomorrow)` as yyyyMMdd u32 pairs, stored twice (A: 20281121/20281122 → B: 20281122/20281123) |
| ~9.32 M | Fixtures, 22-byte records (FC 26 layout) |
| ~9.63 M | Standings, 23-byte records (FC 26 layout), index starts at 1 |

Offsets shift between saves when variable-length sections grow; locate sections by content, not by fixed offset.

Text for every `CM_*` key is in the English localization template of eafc-db-kit
(`readTemplateDatabase({ version: 'FC 27', database: 'localization' })`, tables LanguageStrings1/2, fields stringid/sourcetext) with `%1s`, `%2s` … placeholders.

## What one action changes
- **Advance 1 day (A→B):** calendar pair +1 day; ~345 players get attribute changes (daily development) in `players`; `persistent_events` gets dated events; social feed +14 posts; injuries added (`InjuryLength`, `InjuryName`).
- **Transfer (Live Editor, Diao → Porto):** `teamplayerlinks` (teamid, jerseynumber, position), `previousteam`, `default_teamsheets` of both clubs, the user's `cm_teamsheets` and `cm_mentalities` (set-piece takers), `persistent_events` event 5 (team1 = seller, team2 = buyer, player1).

## Not decoded yet
Budget / wages / finances, transfer & loan history records, contracts (in-memory `PlayerContractManager` data), player fitness / morale values, e-mail / chat record layouts (parameters).
