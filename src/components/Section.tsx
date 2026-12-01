import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  title: ReactNode;
  // Controls shown on the right of the header
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

// A bordered panel with a compact header row on wider screens. On phones each
// section is a full screen of its own, so it drops the card and runs edge to
// edge, with the title shown as a large page heading.
export function Section({ title, actions, className, bodyClassName, children }: Props) {
  return (
    <section
      className={cn(
        'rounded-lg border bg-card text-card-foreground max-md:-mx-4 max-md:rounded-none max-md:border-0 max-md:bg-transparent',
        className,
      )}
    >
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 max-md:border-0 max-md:pt-0">
        <h2 className="m-0 text-sm font-semibold max-md:text-2xl max-md:font-bold max-md:tracking-tight">
          {title}
        </h2>
        {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
      </header>
      <div className={cn('p-4 max-md:pt-1', bodyClassName)}>{children}</div>
    </section>
  );
}
