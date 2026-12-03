import React from 'react';
import dayjs from 'dayjs';
import { BanIcon, ChevronLeftIcon, ChevronRightIcon, EyeOffIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { eventBlock, eventBlockStyle } from '@/lib/styles';
import type { ApplicationEvent, JobApplication } from '../types';
import {
  closingEventTypes,
  eventDuration,
  eventSortKey,
  eventTypes,
  formatDuration,
  formatEventTime,
} from '../eventTypes';
import { UpdateApplicationModal } from './UpdateApplicationModal';
import { CalendarInvitesButton } from './CalendarInvites';
import { useApplications } from '../hooks/useApplications';
import { Section } from './Section';
import { useBookings, type Booking } from '../hooks/useBookings';
import { BookingDialog, ShareAvailabilityButton } from './Bookings';
import { useBlocks, type BusyBlock } from '../hooks/useBlocks';
import { BlockDialog } from './BlockDialog';

const barColor = 'var(--subtle-foreground)';
// Meetings recruiters booked from the shared availability page
const bookingColor = '#e377c2';
// Time blocked off by hand
const blockColor = '#64748b';
// Private mode uses the app accent (matching the active Private toggle) so the
// shared availability view still looks lively without revealing event types
const privateColor = 'var(--primary)';

// Private mode hides company, role and event type so the week can be
// screenshotted and shared (e.g. with recruiters) to show availability only
const PRIVATE_STORAGE_KEY = 'weekCalendarPrivate';
const readPrivate = () => {
  try {
    return localStorage.getItem(PRIVATE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
};

// Monday of the week containing the given date (Sunday belongs to the week before it)
const getMonday = (date: dayjs.Dayjs) =>
  date.startOf('day').subtract((date.day() + 6) % 7, 'day');

// On weekends, start on the upcoming workweek since the current one is over
const getDefaultMonday = () => {
  const today = dayjs();
  const isWeekend = today.day() === 0 || today.day() === 6;
  return getMonday(today).add(isWeekend ? 1 : 0, 'week');
};

// Phones show two days at a time (like Calendar's 2-day view) instead of the workweek
const MOBILE_QUERY = '(max-width: 639px)';
const MOBILE_DAYS = 2;
const SWIPE_MIN_PX = 50;

const useIsMobile = () => {
  const [isMobile, setIsMobile] = React.useState(() => window.matchMedia(MOBILE_QUERY).matches);
  React.useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return isMobile;
};

// An application's event, or a booking or busy block shown the same way (then
// `application` is absent)
interface CalendarEvent {
  application?: JobApplication;
  booking?: Booking;
  block?: BusyBlock;
  event: ApplicationEvent;
}

// A timed event placed on the grid: start/end in minutes since midnight,
// plus which side-by-side column it occupies among events it overlaps
interface PlacedEvent extends CalendarEvent {
  start: number;
  end: number;
  column: number;
  columns: number;
}

// The grid covers the full day; the scroll area shows about the workday at a time
const GRID_START = 0;
const GRID_END = 24 * 60;
const DAY_START = 9 * 60; // initial scroll position: 9:00 AM (or earlier for early events)
const VISIBLE_HOURS = 9;
const PX_PER_HOUR = 65;
const pxPerMinute = PX_PER_HOUR / 60;
// Header and grid share column widths; the stable scrollbar gutter on both keeps them aligned
const gridColumns = 'grid gap-x-2 [scrollbar-gutter:stable]';
const gridTemplate = (dayCount: number) => ({
  gridTemplateColumns: `44px repeat(${dayCount}, minmax(0, 1fr))`,
});

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

// Lay out a day's timed events so overlapping ones sit side by side.
// Events that chain-overlap form a cluster; each cluster shares a column count.
const layoutDay = (events: CalendarEvent[]): PlacedEvent[] => {
  const timed = events
    .filter(({ event }) => event.time)
    .map((e) => {
      const start = toMinutes(e.event.time!);
      return {
        ...e,
        start,
        end: Math.min(start + eventDuration(e.event), 24 * 60),
        column: 0,
        columns: 1,
      };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  let cluster: PlacedEvent[] = [];
  let columnEnds: number[] = [];
  let clusterEnd = -1;
  const closeCluster = () => {
    for (const e of cluster) e.columns = columnEnds.length;
    cluster = [];
    columnEnds = [];
  };

  for (const e of timed) {
    if (e.start >= clusterEnd) closeCluster();
    const free = columnEnds.findIndex((end) => end <= e.start);
    e.column = free === -1 ? columnEnds.length : free;
    columnEnds[e.column] = e.end;
    clusterEnd = Math.max(clusterEnd, e.end);
    cluster.push(e);
  }
  closeCluster();
  return timed;
};

export function WeekCalendar() {
  const { data = [] } = useApplications();
  const { data: bookings = [] } = useBookings();
  const { data: blocks = [] } = useBlocks();
  const [openBooking, setOpenBooking] = React.useState<Booking>();
  // The busy block being edited, or where a new one starts
  const [blockEditor, setBlockEditor] = React.useState<{
    block?: BusyBlock;
    initial?: { date: string; time: string };
  }>();
  const isMobile = useIsMobile();
  const [monday, setMonday] = React.useState(getDefaultMonday);
  // First day shown on phones; moves a day at a time
  const [mobileStart, setMobileStart] = React.useState(() => dayjs().startOf('day'));
  const [clicked, setClicked] = React.useState<CalendarEvent>();
  const [isPrivate, setIsPrivate] = React.useState(readPrivate);
  const togglePrivate = () =>
    setIsPrivate((p) => {
      try {
        localStorage.setItem(PRIVATE_STORAGE_KEY, String(!p));
      } catch {
        // storage unavailable; the toggle still works for this session
      }
      return !p;
    });

  const firstDay = isMobile ? mobileStart : monday;
  const days = Array.from({ length: isMobile ? MOBILE_DAYS : 5 }, (_, i) => firstDay.add(i, 'day'));

  // Previous/next: a day at a time on phones, a week at a time otherwise
  const goBack = () =>
    isMobile ? setMobileStart((d) => d.subtract(1, 'day')) : setMonday((m) => m.subtract(1, 'week'));
  const goForward = () =>
    isMobile ? setMobileStart((d) => d.add(1, 'day')) : setMonday((m) => m.add(1, 'week'));
  const goToNow = () =>
    isMobile ? setMobileStart(dayjs().startOf('day')) : setMonday(getDefaultMonday());

  // Horizontal swipes on the grid page through days on phones; vertical ones still scroll
  const touchStart = React.useRef<{ x: number; y: number }>(undefined);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = undefined;
    if (!isMobile || !start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) goForward();
    else goBack();
  };
  const today = dayjs().format('YYYY-MM-DD');

  // Re-render every minute so the current-time line keeps moving
  const [now, setNow] = React.useState(dayjs);
  React.useEffect(() => {
    const id = setInterval(() => setNow(dayjs()), 60_000);
    return () => clearInterval(id);
  }, []);
  const nowMinutes = now.hour() * 60 + now.minute();

  // Group every event by its YYYY-MM-DD date, leaving out offers, rejections and withdrawals
  const eventsByDate = new Map<string, CalendarEvent[]>();
  for (const application of data) {
    for (const event of application.events) {
      if (closingEventTypes.includes(event.type)) continue;
      const key = dayjs(event.date).format('YYYY-MM-DD');
      eventsByDate.set(key, [...(eventsByDate.get(key) ?? []), { application, event }]);
    }
  }

  // Bookings are instants; place them by this browser's clock like everything else
  for (const booking of bookings) {
    const start = dayjs(booking.starts_at);
    const key = start.format('YYYY-MM-DD');
    const event: ApplicationEvent = {
      type: 'phone_screen',
      date: key,
      time: start.format('HH:mm'),
      duration: booking.duration,
    };
    eventsByDate.set(key, [...(eventsByDate.get(key) ?? []), { booking, event }]);
  }

  // Busy blocks, split at midnight when they run into the next day
  for (const block of blocks) {
    const end = dayjs(block.ends_at);
    let start = dayjs(block.starts_at);
    while (start.isBefore(end)) {
      const dayEnd = start.startOf('day').add(1, 'day');
      const segmentEnd = end.isBefore(dayEnd) ? end : dayEnd;
      const key = start.format('YYYY-MM-DD');
      const event: ApplicationEvent = {
        type: 'phone_screen',
        date: key,
        time: start.format('HH:mm'),
        duration: segmentEnd.diff(start, 'minute'),
      };
      eventsByDate.set(key, [...(eventsByDate.get(key) ?? []), { block, event }]);
      start = segmentEnd;
    }
  }

  const openEvent = (e: CalendarEvent) =>
    e.booking ? setOpenBooking(e.booking) : e.block ? setBlockEditor({ block: e.block }) : setClicked(e);

  // Clicking empty space in a day starts a new block at that half hour
  const blockAt = (e: React.MouseEvent<HTMLDivElement>, date: string) => {
    if (e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const minutes = Math.min(23 * 60 + 30, Math.max(0, Math.floor(y / pxPerMinute / 30) * 30));
    setBlockEditor({
      initial: { date, time: dayjs().startOf('day').add(minutes, 'minute').format('HH:mm') },
    });
  };

  // Within each day, list events in time-of-day order (untimed events first)
  for (const events of eventsByDate.values()) {
    events.sort((a, b) => eventSortKey(a.event).localeCompare(eventSortKey(b.event)));
  }

  const placedByDate = new Map(
    days.map((day) => {
      const key = day.format('YYYY-MM-DD');
      return [key, layoutDay(eventsByDate.get(key) ?? [])];
    }),
  );
  const allPlaced = [...placedByDate.values()].flat();
  const gridStart = GRID_START;
  const gridEnd = GRID_END;
  const hours = Array.from(
    { length: (gridEnd - gridStart) / 60 },
    (_, i) => gridStart / 60 + i,
  );
  const gridHeight = (gridEnd - gridStart) * pxPerMinute;

  // When the week changes, scroll to 9 AM, or to the hour of an earlier event this week
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const firstHour =
    Math.floor(Math.min(DAY_START, ...allPlaced.map((e) => e.start)) / 60) * 60;
  React.useLayoutEffect(() => {
    if (!scrollRef.current) return;
    // A little headroom so the hour label at the top isn't clipped
    scrollRef.current.scrollTop = Math.max(0, (firstHour - gridStart) * pxPerMinute - 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on week change or first data load, not on every refresh
  }, [firstDay.valueOf(), isMobile, data.length > 0]);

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

  const lastDay = days[days.length - 1];
  const weekLabel = isMobile
    ? `${firstDay.format('MMM D')} – ${lastDay.format('MMM D')}`
    : `${monday.format('MMM D')} – ${lastDay.format('MMM D, YYYY')}`;

  const eventColor = ({ event, booking, block }: CalendarEvent) =>
    isPrivate
      ? privateColor
      : booking
        ? bookingColor
        : block
          ? blockColor
          : (eventTypes[event.type]?.color ?? barColor);

  // Heading of a booking or busy block, or of any event in private mode
  const summaryLabel = ({ booking, block }: CalendarEvent) =>
    isPrivate || block ? (!isPrivate && block?.title) || 'Busy' : `Booked: ${booking!.company || booking!.name}`;

  const renderEventBody = (e: CalendarEvent, showTime: boolean) => {
    const { application, event, booking, block } = e;
    return isPrivate || booking || block ? (
      <>
        <div className="truncate font-medium">{summaryLabel(e)}</div>
        {showTime && event.time && (
          <div className="text-muted-foreground">
            {formatEventTime(event)} · {formatDuration(eventDuration(event))}
          </div>
        )}
      </>
    ) : (
      <>
        <div className="truncate font-medium">{application?.name}</div>
        {showTime && event.time && (
          <div className="text-muted-foreground">
            {formatEventTime(event)} · {formatDuration(eventDuration(event))}
          </div>
        )}
        <div className="truncate">{eventTypes[event.type]?.label ?? event.type}</div>
        <div className="truncate text-subtle-foreground">{application?.role}</div>
      </>
    );
  };

  const actions = (
    <>
      <Button
        variant={isPrivate ? 'secondary' : 'ghost'}
        aria-pressed={isPrivate}
        title="Hide company, role and event details so the calendar can be shared"
        onClick={togglePrivate}
        className={cn(isPrivate && 'text-primary dark:text-[#9db2ff]')}
      >
        <EyeOffIcon />
        <span className="hidden sm:inline">Private</span>
      </Button>
      <Button
        variant="ghost"
        title="Block off time so it shows as busy (also click an empty spot on the calendar)"
        onClick={() => setBlockEditor({})}
      >
        <BanIcon />
        <span className="hidden sm:inline">Block time</span>
      </Button>
      <ShareAvailabilityButton />
      <CalendarInvitesButton />
      <Button variant="ghost" onClick={goToNow}>
        {isMobile ? 'Today' : 'This week'}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={isMobile ? 'Previous day' : 'Previous week'}
        onClick={goBack}
      >
        <ChevronLeftIcon />
      </Button>
      <span className="min-w-[110px] text-center text-[13px] font-medium tabular-nums sm:min-w-[170px]">
        {weekLabel}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={isMobile ? 'Next day' : 'Next week'}
        onClick={goForward}
      >
        <ChevronRightIcon />
      </Button>
    </>
  );

  return (
    <Section title="Upcoming events" actions={actions}>
      {blockEditor && (
        <BlockDialog
          block={blockEditor.block}
          initial={blockEditor.initial}
          onClose={() => setBlockEditor(undefined)}
        />
      )}
      {openBooking && <BookingDialog booking={openBooking} onClose={() => setOpenBooking(undefined)} />}
      {clicked?.application && (
        <UpdateApplicationModal
          open
          onClose={() => setClicked(undefined)}
          data={clicked.application}
          focusEvent={clicked.event}
        />
      )}
      <div className={cn(gridColumns, 'mb-1 overflow-hidden')} style={gridTemplate(days.length)}>
        <div />
        {days.map((day) => {
          const key = day.format('YYYY-MM-DD');
          const isToday = key === today;
          // Untimed events don't block any time, so private mode leaves them out
          const untimed = isPrivate
            ? []
            : (eventsByDate.get(key) ?? []).filter(({ event }) => !event.time);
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
                {day.format('ddd, MMM D')}
              </div>
              {untimed.map((e, i) => (
                <div
                  key={i}
                  className={eventBlock}
                  style={eventBlockStyle(eventColor(e))}
                  onClick={() => openEvent(e)}
                >
                  {renderEventBody(e, false)}
                </div>
              ))}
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
              style={{ top: (h * 60 - gridStart) * pxPerMinute }}
            >
              {dayjs().hour(h).minute(0).format('h A')}
            </div>
          ))}
        </div>
        {days.map((day) => {
          const key = day.format('YYYY-MM-DD');
          const isToday = key === today;
          return (
            <div
              key={key}
              className={cn(
                'relative overflow-hidden rounded-md bg-muted bg-[linear-gradient(to_bottom,var(--border-strong)_1px,transparent_1px)]',
                isToday && 'bg-primary/10 ring-1 ring-primary/50 ring-inset',
              )}
              style={{
                height: gridHeight,
                backgroundSize: `100% ${PX_PER_HOUR}px`,
              }}
              onClick={(e) => blockAt(e, key)}
            >
              {(placedByDate.get(key) ?? []).map((e, i) => {
                const height = (e.end - e.start) * pxPerMinute;
                return (
                  <div
                    key={i}
                    className={cn(eventBlock, 'absolute box-border overflow-hidden px-1.5 py-1 leading-tight')}
                    title={
                      isPrivate || e.booking || e.block
                        ? `${summaryLabel(e)} · ${formatEventTime(e.event)} · ${formatDuration(eventDuration(e.event))}`
                        : `${eventTypes[e.event.type]?.label ?? e.event.type} · ${formatEventTime(e.event)} · ${formatDuration(eventDuration(e.event))}\n${e.application?.name ?? ''}`
                    }
                    style={{
                      ...eventBlockStyle(eventColor(e)),
                      top: (e.start - gridStart) * pxPerMinute,
                      height,
                      left: `calc(${(e.column / e.columns) * 100}% + 2px)`,
                      width: `calc(${100 / e.columns}% - 4px)`,
                    }}
                    onClick={() => openEvent(e)}
                  >
                    {renderEventBody(e, true)}
                  </div>
                );
              })}
              {isToday && (
                <div
                  className="pointer-events-none absolute right-0 left-0 z-[1] h-0.5 bg-now before:absolute before:-top-[3px] before:-left-px before:size-2 before:rounded-full before:bg-now"
                  style={{ top: (nowMinutes - gridStart) * pxPerMinute }}
                  aria-label={`Current time ${now.format('h:mm A')}`}
                />
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}
