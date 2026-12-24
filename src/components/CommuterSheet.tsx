import { ChevronDown, ChevronUp } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';

interface CommuterSheetProps {
  children: ReactNode;
  embedded?: boolean;
}

export function CommuterSheet({ children, embedded = false }: CommuterSheetProps) {
  const [expanded, setExpanded] = useState(true);
  const startYRef = useRef<number | null>(null);

  return (
    <aside
      className={
        embedded
          ? 'surface-card flex w-full flex-col gap-3 rounded-xl p-3 sm:p-4'
          : 'surface-card flex w-full flex-col gap-3 overflow-y-auto rounded-t-2xl p-3 sm:w-[420px] sm:max-w-[44vw] sm:rounded-none sm:border-s sm:p-4'
      }
      style={{
        maxBlockSize: embedded
          ? undefined
          : expanded
            ? 'calc(100dvh - 4rem)'
            : '3.5rem',
        paddingBlockEnd: embedded
          ? undefined
          : 'max(0.75rem, env(safe-area-inset-bottom))',
      }}
      aria-label="Commuter transit panel"
      onTouchStart={(e) => {
        startYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        const startY = startYRef.current;
        const endY = e.changedTouches[0]?.clientY;
        startYRef.current = null;
        if (startY === null || endY === undefined) return;
        const delta = endY - startY;
        if (delta > 40) setExpanded(false);
        if (delta < -40) setExpanded(true);
      }}
    >
      {!embedded ? (
        <div className="flex items-center justify-center sm:hidden">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse transit panel' : 'Expand transit panel'}
            className="touch-target inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <span
              className="inline-block h-1 w-8 rounded-full"
              style={{ backgroundColor: 'var(--border-hairline)' }}
              aria-hidden="true"
            />
            {expanded ? (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      ) : null}

      {embedded || expanded ? children : null}
    </aside>
  );
}
