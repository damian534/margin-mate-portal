/**
 * The fact-find card look, as the exact class strings the Onboarding board (the former Fact Finds board) uses.
 * Every other dashboard builds its rows, cards, columns, search box and view switch from these; ffLook.test.ts
 * fails if the Onboarding board stops using any of them, so the dashboards cannot drift apart unnoticed.
 */
export const FF = {
  /** One white card holding ruled rows. */
  list: 'ff-card divide-y divide-border',
  row: 'px-3 py-2.5 sm:px-4 space-y-1.5',
  rowHead: 'flex flex-wrap items-center justify-between gap-2',
  rowMain: 'min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5',
  rowTitle: 'text-sm font-semibold break-words min-w-0',
  rowTitleButton: 'inline-flex items-center min-h-9 sm:min-h-0 text-left hover:underline underline-offset-4',
  rowActions: 'flex items-center gap-1.5 shrink-0',
  meta: 'text-xs text-muted-foreground',
  openButton: 'h-9 sm:h-7 shrink-0 gap-0.5 px-2 text-xs',
  iconButton: 'h-9 w-9 sm:h-7 sm:w-7 shrink-0 text-muted-foreground',
  bar: 'h-1 rounded-full bg-muted overflow-hidden',
  /** Pills. */
  chip: 'inline-flex items-center shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold',
  iconChip: 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold',
  neutral: 'bg-muted text-foreground border-border',
  amber: 'bg-warning/15 text-foreground border-warning/50',
  red: 'bg-primary/10 text-primary border-primary/30',
  green: 'bg-success/10 text-success border-success/30',
  /** Count tiles used as filters. */
  tile: 'ff-card min-h-[72px] p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  tileOn: '!border-foreground shadow-[inset_0_-3px_0_hsl(var(--primary))]',
  tileOff: 'hover:bg-muted',
  tileNumber: 'ff-head block text-2xl font-bold tabular-nums',
  tileLabel: 'block text-xs text-muted-foreground',
  /** Board. */
  column: 'shrink-0 rounded-lg border p-2 space-y-2 transition-colors',
  columnIdle: 'border-border bg-muted/40',
  columnHead: 'flex items-center justify-between gap-2 border-b-2 border-foreground px-1 pb-2',
  columnTitle: 'ff-eyebrow !text-foreground',
  count: 'ff-head inline-flex min-w-6 justify-center rounded-full bg-foreground px-1.5 text-xs font-bold tabular-nums text-background',
  card: 'ff-card p-3 space-y-2',
  cardHead: 'flex items-start justify-between gap-2',
  cardTitle: 'text-sm font-semibold min-w-0 break-words',
  cardTitleButton: 'text-left hover:underline underline-offset-4 min-h-9 sm:min-h-0',
  cardChips: 'flex flex-wrap items-center gap-1.5',
  cardFigures: 'flex items-center justify-between gap-2 text-xs',
  cardFigure: 'font-medium tabular-nums',
  cardSelect: 'h-9 text-xs',
  empty: 'rounded-md border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground',
  /** Page heading, search box and the view switch. */
  pageTitle: 'text-2xl font-bold leading-tight',
  pageLead: 'text-sm text-muted-foreground',
  search: 'h-11 pl-9',
  searchIcon: 'w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground',
  viewGroup: 'inline-flex rounded-lg border border-border bg-card p-0.5',
  viewButton: 'inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  viewOn: 'bg-primary text-primary-foreground',
  viewOff: 'text-muted-foreground hover:bg-muted',
} as const;

/** Stage-age tints on a card in this look. The card's white background is set by a plain class, so the tints are forced. */
export const FF_AGING = { green: '!bg-success/10 !border-success/40', amber: '!bg-warning/15 !border-warning/50', red: '!bg-destructive/10 !border-destructive/50' } as const;
/** The figures card at the top of the CRM: a white card with the red underline of a count tile. */
export const FF_STAT = {
  card: 'ff-card overflow-hidden shadow-[inset_0_-3px_0_hsl(var(--primary))]',
  label: 'ff-eyebrow leading-4',
  icon: 'w-4 h-4 text-primary',
  number: 'ff-head font-bold tabular-nums leading-none text-foreground',
  note: 'text-xs text-muted-foreground',
  foot: 'border-t border-border text-center text-[11px] leading-4 font-medium text-muted-foreground',
} as const;
