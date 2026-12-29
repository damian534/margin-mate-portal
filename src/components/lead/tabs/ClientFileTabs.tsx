import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { CLIENT_FILE_TABS, type ClientFileTab } from '@/lib/dealFileTabs';

interface Props {
  value: ClientFileTab;
  onChange: (tab: ClientFileTab) => void;
}

/** Horizontal tab strip across the top of the client file. */
export function ClientFileTabs({ value, onChange }: Props) {
  // On a narrow screen the strip scrolls sideways: keep the open tab in view.
  const active = useRef<HTMLButtonElement>(null); const top = useRef<HTMLDivElement>(null); const first = useRef(value);
  useEffect(() => {
    const tab = active.current; const strip = tab?.parentElement;
    if (tab && strip) strip.scrollTo?.({ left: tab.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + tab.clientWidth / 2 });
    // A tab opens at its top: with the strip pinned, bring the page back to where the strip starts.
    const page = top.current?.closest<HTMLElement>('[role="dialog"]');
    if (page && top.current && first.current !== value) {
      const start = top.current.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
      if (page.scrollTop > start) page.scrollTop = start;
    }
    first.current = value;
  }, [value]);
  return (<>
    <div ref={top} aria-hidden />
    <div className="sticky top-0 z-20 bg-background border-b">
      <div className="flex items-stretch gap-2 px-4">
      <div
        className="flex flex-1 items-stretch gap-1 overflow-x-auto min-w-0"
        style={{ scrollbarWidth: 'thin' }}
        role="tablist"
        aria-label="Client file sections"
      >

        {CLIENT_FILE_TABS.map(t => {
          const isActive = t.key === value;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              ref={isActive ? active : undefined}
              aria-selected={isActive}
              onClick={() => onChange(t.key)}
              className={cn(
                'shrink-0 whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase tracking-wider transition-colors border-b-2',
                isActive
                  ? 'text-primary border-primary bg-primary/5'
                  : 'text-muted-foreground border-transparent hover:text-foreground',
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      </div>
    </div>
  </>);
}
