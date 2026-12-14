# Pages
- The Leads dashboard reuses the scoped fact-find look by putting `ff-paper leads-paper` on the CRM main area only while the Leads tab is open, so shared components restyle through tokens and other dashboards are untouched.
- Leads cards (priority rows and the board's opt-in `look="factFind"`) are built from the shared class strings in src/lib/ffLook.ts, which a test checks against the Fact Finds screens, so the two card designs cannot drift; other boards keep the default LeadsKanban look.
- Sample mode fills the Leads dashboard from src/lib/leadSamples.ts (made-up leads and follow-ups, on screen only) so its cards can be checked without a real client.
