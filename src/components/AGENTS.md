# src/components

- Every screen that moves a deal to Settled writes through settlementTransition, so a settled date is always recorded and the loan reaches Settlements; a stage-only write left settled loans counted nowhere.
