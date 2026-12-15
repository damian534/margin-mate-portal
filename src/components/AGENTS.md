# src/components

- Every screen that moves a deal to Settled writes through settlementTransition, so a settled date is always recorded and the loan reaches Settlements; a stage-only write left settled loans counted nowhere.
- Reports (reports/ReportsTab) owns one period and one brokerage for the whole tab; the funnel and lead-flow cards take that range as a prop. Lead and lodgement targets live in report_targets; settlement figures and the settlement target are read and saved only through the Settlements rules (whiteboard.ts, useWhiteboard), so the two sections cannot disagree.
