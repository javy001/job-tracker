import React from 'react';
import dayjs from 'dayjs';
import { cn } from '@/lib/utils';
import { eventBlock, eventBlockStyle } from '@/lib/styles';

// The hour-by-hour grid behind the week calendar and the shared availability
// page: a row of day headings, then one scrollable column per day with timed
// items placed by start and end, overlapping ones side by side.

const SWIPE_MIN_PX = 50;

// Minutes since midnight
export interface GridItem {
  start: number;
  end: number;
}

type Placed<T> = T & { column: number; columns: number };

// The grid covers the full day; the scroll area shows about the workday at a time
const DAY_MINUTES = 24 * 60;
export const DAY_START = 9 * 60;
const VISIBLE_HOURS = 9;
const PX_PER_HOUR = 65;
const pxPerMinute = PX_PER_HOUR / 60;
const gridHeight = DAY_MINUTES * pxPerMinute;
const hours = Array.from({ length: 24 }, (_, i) => i);
// Header and grid share column widths; the stable scrollbar gutter on both keeps them aligned
const gridColumns = 'grid gap-x-2 [scrollbar-gutter:stable]';
const gridTemplate = (dayCount: number) => ({
  gridTemplateColumns: `44px repeat(${dayCount}, minmax(0, 1fr))`,
});

// Lay out a day's items so overlapping ones sit side by side.
// Items that chain-overlap form a cluster; each cluster shares a column count.
const layoutDay = <T extends GridItem>(items: T[]): Placed<T>[] => {
  const placed = items
    .map((e) => ({ ...e, end: Math.min(e.end, DAY_MINUTES), column: 0, columns: 1 }))
    .sort((a, b) => a.start - b.start || b.end - a.end);

  let cluster: Placed<T>[] = [];
  let columnEnds: number[] = [];
  let clusterEnd = -1;
  const closeCluster = () => {
    for (const e of cluster) e.columns = columnEnds.length;
    cluster = [];
    columnEnds = [];
  };

  for (const e of placed) {
    if (e.start >= clusterEnd) closeCluster();
    const free = columnEnds.findIndex((end) => end <= e.start);
    e.column = free === -1 ? columnEnds.length : free;
    columnEnds[e.column] = e.end;
    clusterEnd = Math.max(clusterEnd, e.end);
    cluster.push(e);
  }
  closeCluster();
  return placed;
};

export interface ItemView {
  color: string;
  title: string;
  body: React.ReactNode;
  onClick?: () => void;
}

interface Props<T extends GridItem> {
  // Each day's YYYY-MM-DD key and heading
  days: { key: string; label: string }[];
  todayKey: string;
  // Minutes since midnight today, for the current-time line
  nowMinutes: number;
  itemsByDay: Map<string, T[]>;
  renderItem: (item: T) => ItemView;
  // Extra content under a day's heading (e.g. all-day events)
  headerExtra?: (key: string) => React.ReactNode;
  // Stretches of a day to shade, e.g. outside working hours
  shaded?: (key: string) => GridItem[];
  // Clicking empty space in a day, at that many minutes past midnight
  onEmptyClick?: (key: string, minutes: number) => void;
  // Scrolls to this time whenever scrollKey changes
  scrollTo: number;
  scrollKey: string;
  isMobile: boolean;
  onSwipe?: (direction: 'back' | 'forward') => void;
}

export function WeekGrid<T extends GridItem>({
  days,
  todayKey,
  nowMinutes,
  itemsByDay,
  renderItem,
  headerExtra,
  shaded,
  onEmptyClick,
  scrollTo,
  scrollKey,
  isMobile,
  onSwipe,
}: Props<T>) {
  // Horizontal swipes on the grid page through days on phones; vertical ones still scroll
  const touchStart = React.useRef<{ x: number; y: number }>(undefined);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = undefined;
    if (!isMobile || !start || !onSwipe) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    onSwipe(dx < 0 ? 'forward' : 'back');
  };

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const firstHour = Math.floor(scrollTo / 60) * 60;
  React.useLayoutEffect(() => {
    if (!scrollRef.current) return;
    // A little headroom so the hour label at the top isn't clipped
    scrollRef.current.scrollTop = Math.max(0, firstHour * pxPerMinute - 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the caller's scrollKey changes, not on every refresh
  }, [scrollKey, isMobile]);

  // On phones the calendar is the whole screen, like a native calendar app: the
  // hour grid stretches to the bottom of the viewport instead of a fixed 9 hours
  // (sized on the element directly since it depends on where the grid lands on screen)
  React.useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      if (!isMobile) {
        el.style.maxHeight = `${VISIBLE_HOURS * PX_PER_HOUR}px`;
        return;
      }
      const top = el.getBoundingClientRect().top + window.scrollY;
      const height = Math.max(PX_PER_HOUR * 4, Math.round(window.innerHeight - top - 16));
      el.style.maxHeight = `${height}px`;
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  const emptyClick = (e: React.MouseEvent<HTMLDivElement>, key: string) => {
    if (!onEmptyClick || e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    onEmptyClick(key, Math.min(DAY_MINUTES - 1, Math.max(0, y / pxPerMinute)));
  };

  return (
    <>
      <div className={cn(gridColumns, 'mb-1 overflow-hidden')} style={gridTemplate(days.length)}>
        <div />
        {days.map(({ key, label }) => {
          const isToday = key === todayKey;
          return (
            <div
              key={key}
              className={cn(
                'flex flex-col gap-1.5 rounded-md bg-muted px-2 py-1.5',
                isToday && 'bg-primary/15 ring-1 ring-primary/50 ring-inset',
              )}
            >
              <div
                className={cn(
                  'text-xs font-medium text-muted-foreground',
                  isToday && 'text-primary dark:text-[#9db2ff]',
                )}
              >
                {label}
              </div>
              {headerExtra?.(key)}
            </div>
          );
        })}
      </div>

      <div
        ref={scrollRef}
        className={cn(gridColumns, 'overflow-y-auto')}
        style={{ ...gridTemplate(days.length), maxHeight: VISIBLE_HOURS * PX_PER_HOUR }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className="relative" style={{ height: gridHeight }}>
          {hours.map((h, i) => (
            <div
              key={h}
              className={cn(
                'absolute right-0 text-[11px] whitespace-nowrap text-subtle-foreground tabular-nums',
                i > 0 && '-translate-y-1/2',
              )}
              style={{ top: h * 60 * pxPerMinute }}
            >
              {dayjs().hour(h).minute(0).format('h A')}
            </div>
          ))}
        </div>
        {days.map(({ key }) => {
          const isToday = key === todayKey;
          return (
            <div
              key={key}
              className={cn(
                'relative overflow-hidden rounded-md bg-muted bg-[linear-gradient(to_bottom,var(--border-strong)_1px,transparent_1px)]',
                isToday && 'bg-primary/10 ring-1 ring-primary/50 ring-inset',
                onEmptyClick && 'cursor-cell',
              )}
              style={{ height: gridHeight, backgroundSize: `100% ${PX_PER_HOUR}px` }}
              onClick={(e) => emptyClick(e, key)}
            >
              {shaded?.(key).map((s, i) => (
                <div
                  key={`shade-${i}`}
                  className="pointer-events-none absolute right-0 left-0 bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--foreground)_9%,transparent)_0_5px,transparent_5px_11px)]"
                  style={{ top: s.start * pxPerMinute, height: (s.end - s.start) * pxPerMinute }}
                />
              ))}
              {layoutDay(itemsByDay.get(key) ?? []).map((item, i) => {
                const view = renderItem(item);
                return (
                  <div
                    key={i}
                    className={cn(
                      eventBlock,
                      'absolute box-border overflow-hidden px-1.5 py-1 leading-tight',
                      !view.onClick && 'cursor-default hover:brightness-100',
                    )}
                    title={view.title}
                    style={{
                      ...eventBlockStyle(view.color),
                      top: item.start * pxPerMinute,
                      height: (item.end - item.start) * pxPerMinute,
                      left: `calc(${(item.column / item.columns) * 100}% + 2px)`,
                      width: `calc(${100 / item.columns}% - 4px)`,
                    }}
                    onClick={view.onClick}
                  >
                    {view.body}
                  </div>
                );
              })}
              {isToday && (
                <div
                  className="pointer-events-none absolute right-0 left-0 z-[1] h-0.5 bg-now before:absolute before:-top-[3px] before:-left-px before:size-2 before:rounded-full before:bg-now"
                  style={{ top: nowMinutes * pxPerMinute }}
                  aria-label="Current time"
                />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
