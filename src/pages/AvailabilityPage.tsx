import React from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, CalendarPlus, Clock, Globe, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { downloadIcs } from '@/lib/ics';

// The public page recruiters get a link to: when the owner is free (no event
// details at all) and a way to book a 15–60 minute meeting in that time.

interface Availability {
  name: string;
  timeZone: string; // the owner's zone
  durations: number[];
  slotStep: number;
  free: { start: string; end: string }[];
}

interface Interval {
  start: number;
  end: number;
}

const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const fetchAvailability = async (token: string): Promise<Availability> => {
  const res = await fetch(`/api/public/availability/${encodeURIComponent(token)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Could not load availability');
  return body;
};

// --- Formatting in a chosen time zone ---

const dayKey = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const formatDay = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(ms);
const formatLongDay = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(ms);
const formatTime = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(ms);
// "Pacific Standard Time"
const zoneName = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'long' })
    .formatToParts(Date.now())
    .find((p) => p.type === 'timeZoneName')?.value ?? timeZone;

const formatDuration = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} hr`);

// Free intervals split at midnight in `timeZone`, grouped by that day
const groupByDay = (free: Interval[], timeZone: string) => {
  const days = new Map<string, Interval[]>();
  for (const f of free) {
    let start = f.start;
    while (start < f.end) {
      // Walk in 15-minute steps to the next local midnight (every zone's offset is a multiple of 15)
      let cut = start;
      const key = dayKey(start, timeZone);
      while (cut < f.end && dayKey(cut, timeZone) === key) cut = Math.min(f.end, cut + 15 * 60000);
      const list = days.get(key) ?? [];
      list.push({ start, end: cut });
      days.set(key, list);
      start = cut;
    }
  }
  return days;
};

// Start times for a meeting of `minutes` that fit inside the free intervals
const slotsFor = (intervals: Interval[], minutes: number, step: number) =>
  intervals.flatMap(({ start, end }) => {
    const out: number[] = [];
    for (let t = start; t + minutes * 60000 <= end; t += step * 60000) out.push(t);
    return out;
  });

export function AvailabilityPage() {
  const { token = '' } = useParams();
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ['public-availability', token],
    queryFn: () => fetchAvailability(token),
    retry: false,
  });
  const [duration, setDuration] = React.useState(30);
  const [useOwnerZone, setUseOwnerZone] = React.useState(false);
  const [selectedDay, setSelectedDay] = React.useState<string>();
  const [picked, setPicked] = React.useState<number>();
  const [booked, setBooked] = React.useState<{ id: string; start: number; minutes: number; meetUrl: string | null }>();

  React.useEffect(() => {
    document.title = data?.name ? `Book time with ${data.name}` : 'Availability';
  }, [data?.name]);

  const timeZone = useOwnerZone && data ? data.timeZone : viewerZone;
  const free = React.useMemo(
    () => (data?.free ?? []).map((f) => ({ start: Date.parse(f.start), end: Date.parse(f.end) })),
    [data],
  );
  const days = React.useMemo(() => {
    const grouped = groupByDay(free, timeZone);
    return [...grouped.entries()]
      .map(([key, intervals]) => ({
        key,
        first: intervals[0].start,
        intervals,
        slots: slotsFor(intervals, duration, data?.slotStep ?? 15),
      }))
      .filter((d) => d.slots.length > 0);
  }, [free, timeZone, duration, data?.slotStep]);

  const activeDay = days.find((d) => d.key === selectedDay) ?? days[0];
  const sameZone = data && zoneName(data.timeZone) === zoneName(viewerZone);

  if (isPending) {
    return (
      <PageShell>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> Loading availability…
        </div>
      </PageShell>
    );
  }
  if (error || !data) {
    return (
      <PageShell>
        <h1 className="text-xl font-semibold">Availability unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error?.message}</p>
      </PageShell>
    );
  }

  if (booked) {
    return (
      <PageShell>
        <div className="flex flex-col items-start gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary">
            <CalendarCheck className="size-5" />
          </span>
          <h1 className="text-xl font-semibold">You're booked</h1>
          <p className="text-sm text-muted-foreground">
            {formatLongDay(booked.start, timeZone)} at {formatTime(booked.start, timeZone)} ·{' '}
            {formatDuration(booked.minutes)} with {data.name || 'me'}. You'll get a calendar invite
            with the call details.
          </p>
          {booked.meetUrl && (
            <p className="text-sm">
              Google Meet:{' '}
              <a className="text-primary hover:underline dark:text-[#9db2ff]" href={booked.meetUrl} target="_blank" rel="noreferrer">
                {booked.meetUrl.replace(/^https:\/\//, '')}
              </a>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() =>
                downloadIcs(
                  {
                    uid: `${booked.id}@job-tracker`,
                    start: new Date(booked.start),
                    minutes: booked.minutes,
                    title: `Call with ${data.name || 'candidate'}`,
                    location: booked.meetUrl ?? undefined,
                    description: booked.meetUrl ? `Join with Google Meet: ${booked.meetUrl}` : undefined,
                  },
                  'meeting.ics',
                )
              }
            >
              <CalendarPlus /> Add to my calendar
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setBooked(undefined);
                refetch();
              }}
            >
              Book another time
            </Button>
          </div>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          {data.name ? `Book time with ${data.name}` : 'Availability'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Open times over the next few weeks. Pick a length and a time to book a call.
        </p>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-muted-foreground" />
          <div className="inline-flex rounded-md bg-muted p-0.5" role="group" aria-label="Meeting length">
            {data.durations.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={duration === d}
                onClick={() => setDuration(d)}
                className={cn(
                  'h-7 rounded-[5px] px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  duration === d && 'bg-background text-foreground shadow-xs',
                )}
              >
                {formatDuration(d)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Globe className="size-4 shrink-0" />
          <span className="truncate">{zoneName(timeZone)}</span>
          {!sameZone && (
            <button
              type="button"
              className="shrink-0 font-medium text-primary underline-offset-2 hover:underline dark:text-[#9db2ff]"
              onClick={() => setUseOwnerZone((v) => !v)}
            >
              {useOwnerZone ? 'Show my time' : `Show ${data.name ? `${data.name.split(' ')[0]}'s` : 'their'} time`}
            </button>
          )}
        </div>
      </div>

      {days.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No open {formatDuration(duration)} times right now. Try a shorter meeting or check back later.
        </p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
          {/* Days with open time, and a summary of their free ranges */}
          <ul className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0" aria-label="Days">
            {days.map((d) => {
              const active = d.key === activeDay?.key;
              return (
                <li key={d.key} className="shrink-0">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedDay(d.key)}
                    className={cn(
                      'flex w-full flex-col items-start rounded-md border px-3 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      active && 'border-primary/60 bg-primary/10 hover:bg-primary/15',
                    )}
                  >
                    <span className="text-sm font-medium">{formatDay(d.first, timeZone)}</span>
                    <span className="hidden text-xs text-muted-foreground md:block">
                      {d.intervals
                        .filter((i) => i.end - i.start >= duration * 60000)
                        .map((i) => `${formatTime(i.start, timeZone)} – ${formatTime(i.end, timeZone)}`)
                        .join(', ')}
                    </span>
                    <span className="text-xs text-muted-foreground md:hidden">
                      {d.slots.length} {d.slots.length === 1 ? 'time' : 'times'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {activeDay && (
            <section aria-label={formatLongDay(activeDay.first, timeZone)}>
              <h2 className="mb-3 text-sm font-semibold">{formatLongDay(activeDay.first, timeZone)}</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                {activeDay.slots.map((t) => (
                  <Button key={t} variant="outline" className="h-9 tabular-nums" onClick={() => setPicked(t)}>
                    {formatTime(t, timeZone)}
                  </Button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {picked !== undefined && (
        <BookingDialog
          token={token}
          start={picked}
          minutes={duration}
          timeZone={timeZone}
          ownerName={data.name}
          onClose={() => setPicked(undefined)}
          onBooked={(id, meetUrl) => {
            setPicked(undefined);
            setBooked({ id, start: picked, minutes: duration, meetUrl });
          }}
          onTaken={() => refetch()}
        />
      )}
    </PageShell>
  );
}

function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-svh bg-background px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] text-foreground sm:py-12">
      <div className="mx-auto w-full max-w-3xl">{children}</div>
    </main>
  );
}

interface BookingDialogProps {
  token: string;
  start: number;
  minutes: number;
  timeZone: string;
  ownerName: string;
  onClose: () => void;
  onBooked: (id: string, meetUrl: string | null) => void;
  onTaken: () => void;
}

function BookingDialog({ token, start, minutes, timeZone, ownerName, onClose, onBooked, onTaken }: BookingDialogProps) {
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string>();

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setSubmitting(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/public/availability/${encodeURIComponent(token)}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start: new Date(start).toISOString(),
          duration: minutes,
          name: form.get('name'),
          email: form.get('email'),
          company: form.get('company'),
          notes: form.get('notes'),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409) {
        // Someone else took it; refresh the times behind the dialog
        setError(body.error ?? 'That time was just taken. Please pick another.');
        onTaken();
        return;
      }
      if (!res.ok) throw new Error(body.error ?? 'Could not book that time');
      onBooked(body.booking.id, body.booking.meet_url ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Book {formatDuration(minutes)}{ownerName ? ` with ${ownerName}` : ''}</DialogTitle>
          <DialogDescription>
            {formatLongDay(start, timeZone)} · {formatTime(start, timeZone)} –{' '}
            {formatTime(start + minutes * 60000, timeZone)}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="book-name">Your name</Label>
            <Input id="book-name" name="name" required maxLength={100} autoComplete="name" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="book-email">Email</Label>
            <Input id="book-email" name="email" type="email" required maxLength={200} autoComplete="email" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="book-company">Company</Label>
            <Input id="book-company" name="company" maxLength={100} autoComplete="organization" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="book-notes">What's it about? (optional)</Label>
            <Textarea id="book-notes" name="notes" maxLength={1000} rows={3} />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <LoaderCircle className="animate-spin" />}
              Book meeting
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
