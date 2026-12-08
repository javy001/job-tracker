import React from 'react';
import dayjs from 'dayjs';
import { BanIcon, ChevronLeftIcon, ChevronRightIcon, EyeOffIcon, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { busyColor, eventBlock, eventBlockStyle } from '@/lib/styles';
import type { ApplicationEvent, JobApplication } from '../types';
import {
  closingEventTypes,
  eventDuration,
  eventSortKey,
  eventTypes,
  formatDuration,
} from '../eventTypes';
import { UpdateApplicationModal } from './UpdateApplicationModal';
import { CalendarInvitesButton } from './CalendarInvites';
import { useApplications } from '../hooks/useApplications';
import { Section } from './Section';
import { useBookings, type Booking } from '../hooks/useBookings';
import { BookingDialog, ShareAvailabilityButton } from './Bookings';
import { useBlocks, type BusyBlock } from '../hooks/useBlocks';
import { BlockDialog } from './BlockDialog';
import { DAY_START, WeekGrid, type GridItem } from './WeekGrid';
import { useIsMobile } from '../hooks/useIsMobile';
import { deviceZone, toLocalSlot, zoneName } from '@/lib/time';

const barColor = 'var(--subtle-foreground)';
// Meetings recruiters booked from the shared availability page
const bookingColor = '#e377c2';
// Time blocked off by hand
const blockColor = '#64748b';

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

const MOBILE_DAYS = 2;

// An application's event, or a booking or busy block shown the same way (then
// `application` is absent). `event`'s date and time are in this device's zone;
// `saved` is the application's event as stored, for opening it in the editor.
interface CalendarEvent {
  application?: JobApplication;
  booking?: Booking;
  block?: BusyBlock;
  event: ApplicationEvent;
  saved?: ApplicationEvent;
}

// A timed event on the grid: start/end in minutes since midnight
type TimedEvent = CalendarEvent & GridItem;

// "2:30 PM" for an HH:mm that's already in this device's zone
const formatTime = (time?: string | null) => (time ? dayjs(`2000-01-01T${time}`).format('h:mm A') : '');

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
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

  const today = dayjs().format('YYYY-MM-DD');

  // Re-render every minute so the current-time line keeps moving
  const [now, setNow] = React.useState(dayjs);
  React.useEffect(() => {
    const id = setInterval(() => setNow(dayjs()), 60_000);
    return () => clearInterval(id);
  }, []);
  const nowMinutes = now.hour() * 60 + now.minute();

  // Group every event by its YYYY-MM-DD date in this device's zone, leaving out
  // offers, rejections and withdrawals
  const eventsByDate = new Map<string, CalendarEvent[]>();
  for (const application of data) {
    for (const saved of application.events) {
      if (closingEventTypes.includes(saved.type)) continue;
      const event = toLocalSlot(saved);
      const key = dayjs(event.date).format('YYYY-MM-DD');
      eventsByDate.set(key, [...(eventsByDate.get(key) ?? []), { application, event, saved }]);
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
  const blockAt = (date: string, minutes: number) =>
    setBlockEditor({
      initial: {
        date,
        time: dayjs().startOf('day').add(Math.min(23 * 60 + 30, Math.floor(minutes / 30) * 30), 'minute').format('HH:mm'),
      },
    });

  // Within each day, list events in time-of-day order (untimed events first)
  for (const events of eventsByDate.values()) {
    events.sort((a, b) => eventSortKey(a.event).localeCompare(eventSortKey(b.event)));
  }

  const timedByDate = new Map(
    days.map((day) => {
      const key = day.format('YYYY-MM-DD');
      const timed: TimedEvent[] = (eventsByDate.get(key) ?? [])
        .filter(({ event }) => event.time)
        .map((e) => {
          const start = toMinutes(e.event.time!);
          return { ...e, start, end: start + eventDuration(e.event) };
        });
      return [key, timed];
    }),
  );

  // When the week changes, scroll to 9 AM, or to the hour of an earlier event this week
  const scrollTo = Math.min(DAY_START, ...[...timedByDate.values()].flat().map((e) => e.start));

  const lastDay = days[days.length - 1];
  const weekLabel = isMobile
    ? `${firstDay.format('MMM D')} – ${lastDay.format('MMM D')}`
    : `${monday.format('MMM D')} – ${lastDay.format('MMM D, YYYY')}`;

  const eventColor = ({ event, booking, block }: CalendarEvent) =>
    isPrivate
      ? busyColor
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
            {formatTime(event.time)} · {formatDuration(eventDuration(event))}
          </div>
        )}
      </>
    ) : (
      <>
        <div className="truncate font-medium">{application?.name}</div>
        {showTime && event.time && (
          <div className="text-muted-foreground">
            {formatTime(event.time)} · {formatDuration(eventDuration(event))}
          </div>
        )}
        <div className="truncate">{eventTypes[event.type]?.label ?? event.type}</div>
        <div className="truncate text-subtle-foreground">{application?.role}</div>
      </>
    );
  };

  const renderItem = (e: TimedEvent) => ({
    color: eventColor(e),
    title:
      isPrivate || e.booking || e.block
        ? `${summaryLabel(e)} · ${formatTime(e.event.time)} · ${formatDuration(eventDuration(e.event))}`
        : `${eventTypes[e.event.type]?.label ?? e.event.type} · ${formatTime(e.event.time)} · ${formatDuration(eventDuration(e.event))}\n${e.application?.name ?? ''}`,
    body: renderEventBody(e, true),
    onClick: () => openEvent(e),
  });

  // Untimed events don't block any time, so private mode leaves them out
  const untimedEvents = (key: string) =>
    isPrivate
      ? null
      : (eventsByDate.get(key) ?? [])
          .filter(({ event }) => !event.time)
          .map((e, i) => (
            <div
              key={i}
              className={eventBlock}
              style={eventBlockStyle(eventColor(e))}
              onClick={() => openEvent(e)}
            >
              {renderEventBody(e, false)}
            </div>
          ));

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
    <Section
      title={
        <>
          Upcoming events
          <span
            className="ml-2 inline-flex items-center gap-1 align-middle text-xs font-normal tracking-normal text-muted-foreground"
            title="Times show in this device's time zone"
          >
            <Globe className="size-3.5" />
            {zoneName(deviceZone())}
          </span>
        </>
      }
      actions={actions}
    >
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
          focusEvent={clicked.saved}
        />
      )}
      <WeekGrid
        days={days.map((day) => ({ key: day.format('YYYY-MM-DD'), label: day.format('ddd, MMM D') }))}
        todayKey={today}
        nowMinutes={nowMinutes}
        itemsByDay={timedByDate}
        renderItem={renderItem}
        headerExtra={untimedEvents}
        onEmptyClick={blockAt}
        scrollTo={scrollTo}
        scrollKey={`${firstDay.valueOf()}-${data.length > 0}`}
        isMobile={isMobile}
        onSwipe={(dir) => (dir === 'forward' ? goForward() : goBack())}
      />
    </Section>
  );
}
