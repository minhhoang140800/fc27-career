# Career Deck workflow

- Keep PC `CAREER_WRITEBACK_ENABLED` and mobile `WRITEBACK_ON` false unless the user explicitly requests enabling them.
- Preserve existing phone Career progress and its balance. Live Editor budget is an initial seed for a newly created parallel Career, not an automatic update of an existing one.
- After each completed change batch, export the entire project to a new versioned folder using `npm run export:project -- "<destination-parent>"`. Verify the export manifest. Keep previous exports. Report the new folder to the user.
- Include source, available local dependencies and test data in local transfer exports. Do not publish test saves, browser progress, APPDATA configuration, credentials or node_modules to GitHub.
- Test changes before publishing. State which checks were skipped and whether live-game testing was possible.
