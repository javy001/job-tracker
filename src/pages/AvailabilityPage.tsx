import React from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, Globe, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { busyColor } from '@/lib/styles';
import { WeekGrid, type GridItem } from '@/components/WeekGrid';
import { useIsMobile } from '@/hooks/useIsMobile';

// The public page recruiters get a link to: the owner's week as it looks in
// Private mode. Busy time shows as plain "Busy" blocks with no event details,
// and time outside working hours is shaded. It's read-only.

interface Availability {
  name: string;
  timeZone: string; // the owner's zone
  hours: { start: number; end: number }; // working hours, minutes past midnight in timeZone
  days: number[]; // working weekdays, 0 = Sunday
  from: string; // range covered, ISO instants
  to: string;
  busy: { start: string; end: string }[];
}

interface Interval {
  start: number;
  end: number;
}

const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const MOBILE_DAYS = 2;
const DAY_MINUTES = 24 * 60;

const fetchAvailability = async (token: string): Promise<Availability> => {
  const res = await fetch(`/api/public/availability/${encodeURIComponent(token)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Could not load availability');
  return body;
};

// --- Dates and times in a chosen time zone ---

const partsIn = (ms: number, timeZone: string) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(ms)
      .map(({ type, value }) => [type, value]),
  );
// 'YYYY-MM-DD' in the zone
const dayKey = (ms: number, timeZone: string) => {
  const p = partsIn(ms, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
};
const minutesIn = (ms: number, timeZone: string) => {
  const p = partsIn(ms, timeZone);
  return +p.hour * 60 + +p.minute;
};
// The instant when the zone's clock reads `date` at `minutes` past midnight
const zonedToUtc = (date: string, minutes: number, timeZone: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const offset = (ms: number) => {
    const p = partsIn(ms, timeZone);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000;
  };
  // Second pass corrects guesses that land on the other side of a DST change
  return wall - offset(wall - offset(wall));
};
const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const formatDate = (date: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(new Date(`${date}T12:00:00Z`));
const formatTime = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(ms);
// "Pacific Standard Time"
const zoneName = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'long' })
    .formatToParts(Date.now())
    .find((p) => p.type === 'timeZoneName')?.value ?? timeZone;

// Intervals split at midnight in `timeZone`, as minutes within each day
const byDay = (intervals: Interval[], timeZone: string) => {
  const days = new Map<string, (GridItem & { instant: Interval })[]>();
  for (const iv of intervals) {
    let start = iv.start;
    while (start < iv.end) {
      const key = dayKey(start, timeZone);
      const midnight = zonedToUtc(addDays(key, 1), 0, timeZone);
      const end = Math.min(iv.end, midnight);
      const startMin = minutesIn(start, timeZone);
      // `instant` keeps the real times for labels; start/end place it on the grid
      const item = { start: startMin, end: startMin + Math.round((end - start) / 60000), instant: { start, end } };
      days.set(key, [...(days.get(key) ?? []), item]);
      start = end;
    }
  }
  return days;
};

// The parts of a day not covered by `open` (minutes within the day)
const complement = (open: GridItem[]) => {
  const out: GridItem[] = [];
  let cursor = 0;
  for (const o of [...open].sort((a, b) => a.start - b.start)) {
    if (o.start > cursor) out.push({ start: cursor, end: o.start });
    cursor = Math.max(cursor, o.end);
  }
  if (cursor < DAY_MINUTES) out.push({ start: cursor, end: DAY_MINUTES });
  return out;
};

export function AvailabilityPage() {
  const { token = '' } = useParams();
  const { data, error, isPending } = useQuery({
    queryKey: ['public-availability', token],
    queryFn: () => fetchAvailability(token),
    retry: false,
    refetchInterval: 5 * 60 * 1000,
  });
  const isMobile = useIsMobile();
  const [useOwnerZone, setUseOwnerZone] = React.useState(false);
  const [page, setPage] = React.useState(0);

  // Re-render every minute so the current-time line and shading keep moving
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const firstName = data?.name.split(' ')[0];
  React.useEffect(() => {
    document.title = data?.name ? `${data.name}'s availability` : 'Availability';
  }, [data?.name]);

  const timeZone = useOwnerZone && data ? data.timeZone : viewerZone;
  const sameZone = data && zoneName(data.timeZone) === zoneName(viewerZone);

  const view = React.useMemo(() => {
    if (!data) return null;
    const from = Date.parse(data.from);
    const to = Date.parse(data.to);

    // Working hours (in the owner's zone) from now on, seen in the chosen zone
    const working: Interval[] = [];
    for (let date = dayKey(from, data.timeZone); ; date = addDays(date, 1)) {
      const start = zonedToUtc(date, data.hours.start, data.timeZone);
      if (start >= to) break;
      if (!data.days.includes(weekdayOf(date))) continue;
      const end = zonedToUtc(date, data.hours.end, data.timeZone);
      if (end > now) working.push({ start: Math.max(start, now), end });
    }
    const workingByDay = byDay(working, timeZone);

    // Monday–Friday weeks, from this week (next week on weekends) through the
    // end of the range, in the chosen zone
    const today = dayKey(now, timeZone);
    const todayWeekday = weekdayOf(today);
    let monday = addDays(today, -((todayWeekday + 6) % 7));
    if (todayWeekday === 0 || todayWeekday === 6) monday = addDays(monday, 7);
    const last = dayKey(to - 1, timeZone);
    const weeks: string[][] = [];
    for (; monday <= last; monday = addDays(monday, 7)) {
      weeks.push(Array.from({ length: 5 }, (_, i) => addDays(monday, i)));
    }
    // Phones page through weekdays two at a time, from today on
    const weekdays = weeks.flat().filter((k) => k >= today);
    const busyByDay = byDay(
      data.busy.map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })),
      timeZone,
    );
    const earliest = Math.min(...[...workingByDay.values()].flat().map((w) => w.start), 9 * 60);
    return { today, weeks, weekdays, busyByDay, workingByDay, earliest };
  }, [data, timeZone, now]);

  if (isPending) {
    return (
      <PageShell>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> Loading availability…
        </div>
      </PageShell>
    );
  }
  if (error || !data || !view) {
    return (
      <PageShell>
        <h1 className="text-xl font-semibold">Availability unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error?.message}</p>
      </PageShell>
    );
  }

  const pages = isMobile
    ? Array.from({ length: Math.ceil(view.weekdays.length / MOBILE_DAYS) }, (_, i) =>
        view.weekdays.slice(i * MOBILE_DAYS, (i + 1) * MOBILE_DAYS),
      )
    : view.weeks;
  const pageCount = Math.max(1, pages.length);
  const currentPage = Math.min(page, pageCount - 1);
  const shown = pages[currentPage] ?? [];
  const label =
    shown.length > 0
      ? `${formatDate(shown[0], { month: 'short', day: 'numeric' })} – ${formatDate(shown[shown.length - 1], { month: 'short', day: 'numeric' })}`
      : '';

  return (
    <PageShell>
      <header className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          {data.name ? `${data.name}'s availability` : 'Availability'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Busy times over the next few weeks. Shaded times are outside{' '}
          {firstName ? `${firstName}'s` : 'my'} working hours; anything else is open.
        </p>
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Globe className="size-4 shrink-0" />
          <span className="truncate">{zoneName(timeZone)}</span>
          {!sameZone && (
            <button
              type="button"
              className="shrink-0 font-medium text-primary underline-offset-2 hover:underline dark:text-[#9db2ff]"
              onClick={() => setUseOwnerZone((v) => !v)}
            >
              {useOwnerZone ? 'Show my time' : `Show ${firstName ? `${firstName}'s` : 'their'} time`}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Earlier days"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronLeftIcon />
          </Button>
          <span className="min-w-[110px] text-center text-[13px] font-medium tabular-nums">{label}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Later days"
            disabled={currentPage >= pageCount - 1}
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No working days left in this range. Check back later.
        </p>
      ) : (
        <WeekGrid
          days={shown.map((key) => ({ key, label: formatDate(key, { weekday: 'short', month: 'short', day: 'numeric' }) }))}
          todayKey={view.today}
          nowMinutes={minutesIn(now, timeZone)}
          itemsByDay={view.busyByDay}
          renderItem={(item) => {
            const range = `${formatTime(item.instant.start, timeZone)} – ${formatTime(item.instant.end, timeZone)}`;
            return {
              color: busyColor,
              title: `Busy · ${range}`,
              body: (
                <>
                  <div className="truncate font-medium">Busy</div>
                  <div className="text-muted-foreground">{range}</div>
                </>
              ),
            };
          }}
          shaded={(key) => complement(view.workingByDay.get(key) ?? [])}
          scrollTo={view.earliest}
          scrollKey={`${currentPage}-${timeZone}`}
          isMobile={isMobile}
          onSwipe={(dir) =>
            setPage(Math.max(0, Math.min(pageCount - 1, currentPage + (dir === 'forward' ? 1 : -1))))
          }
        />
      )}
    </PageShell>
  );
}

function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-svh bg-background px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] text-foreground sm:py-12">
      <div className="mx-auto w-full max-w-4xl">{children}</div>
    </main>
  );
}
