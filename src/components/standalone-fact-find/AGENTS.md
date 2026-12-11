# Fact-find screens (client link, broker Fact Finds page, deal card and deal Documents tab)

- Fact-find document states, link state, percent and audit trail are derived by pure helpers (shared factFindDocuments, src/lib/factFindBroker.ts); only waivers and a link's invitation recipient are stored, so views cannot disagree.
- Broker document review uses the fact-find function's doc_review action; link metadata is read through column-limited grants that hide the token hash.
- The fact-find look is a scoped `.ff-paper` token override, so other pages keep their styling.
- Bank-statement checklist items are detected by one shared section-based helper and use the brokerage's saved BankStatements link (validated https bankstatements.com.au) with upload as fallback; a broker's manual "received" is a file-less marker on the item's existing document request, so every view and the x-of-y count agree and nothing is auto-detected.
- The deal Documents tab renders the same fact-find checklist component and records as the Fact Finds page; the older request list below it hides those rows, and a browser event reloads every open view after a review.
- Fact-find document requests are never created as pending, so an interrupted upload cannot trigger reminder emails.
- Deal documents that duplicate a fact-find checklist item are matched by one shared wording helper and hidden (with a Show toggle, and left out of Request Documents) only while untouched; once requested, uploaded or reviewed they always show, so files and reminders are never hidden.
- Deal document requests in the Bank Statements section get the same chip broker-side and the same BankStatements button with upload fallback on the client upload page, using one shared request-level detector and the server-validated brokerage link.
- Flagging a checklist item collects its optional client note in an in-app dialog, never a browser prompt, because a suppressed prompt cancels the action silently.
- "Open client view" is a real anchor; personal links are never stored, so without a link on screen it points at the broker-only /fact-find/open/:applicantId page, which issues a link and redirects to the client page.
- The deal Documents checklist section renders a loading placeholder until its fact-find read returns, so the tab never looks as if nothing was requested.
- Request Documents' button count, footer count and send all come from one shared pure helper that leaves out deal documents duplicating a checklist item while they hold no file and no review, shown or hidden, so the words and the send cannot disagree.
- A deal document that duplicates a checklist item and holds nothing (no file, no review, not an MIR) is decided by one shared rule and loader (_shared/dealChecklist.ts) used by the client upload page, reminder emails and board progress, so none of them asks, chases or counts it even if it was once requested; a failed read drops nothing.
