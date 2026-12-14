/**
 * The Fact Finds card look, as the exact class strings the Fact Finds list rows and board cards use.
 * Other dashboards that must look the same (Leads) build their cards from these; ffLook.test.ts fails
 * if the Fact Finds screens stop using any of them, so the two cannot drift apart unnoticed.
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
} as const;
