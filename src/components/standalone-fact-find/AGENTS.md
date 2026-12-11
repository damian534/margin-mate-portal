# Fact-find screens (client link, broker Fact Finds page, deal card and deal Documents tab)

- Fact-find document states, link state, percent and audit trail are derived by pure helpers (shared factFindDocuments, src/lib/factFindBroker.ts); only waivers and a link's invitation recipient are stored, so views cannot disagree.
- Broker document review uses the fact-find function's doc_review action; link metadata is read through column-limited grants that hide the token hash.
- The fact-find look is a scoped `.ff-paper` token override, so other pages keep their styling.
- Bank-statement checklist items are detected by one shared section-based helper and use the brokerage's saved BankStatements link (validated https bankstatements.com.au) with upload as fallback; a broker's manual "received" is a file-less marker on the item's existing document request, so every view and the x-of-y count agree and nothing is auto-detected.
- The deal Documents tab renders the same fact-find checklist component and records as the Fact Finds page; the older request list below it hides those rows, and a browser event reloads every open view after a review.
- Fact-find document requests are never created as pending, so an interrupted upload cannot trigger reminder emails.
