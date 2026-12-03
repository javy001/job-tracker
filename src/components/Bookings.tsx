import React from 'react';
import dayjs from 'dayjs';
import { CalendarPlus, Check, ExternalLink, Link2, Trash2, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { downloadIcs } from '@/lib/ics';
import { formatDuration } from '../eventTypes';
import { useCancelBooking, useShareLink, type Booking } from '../hooks/useBookings';

// Copies the link to the public, view-only availability page for recruiters
export function ShareAvailabilityButton() {
  const { data } = useShareLink();
  const [copied, setCopied] = React.useState(false);

  if (!data) return null;
  const url = data.path ? `${window.location.origin}${data.path}` : null;

  const copy = async () => {
    if (!url) {
      alert(
        'Set AVAILABILITY_SHARE_TOKEN on the server (e.g. `openssl rand -hex 16`) to turn on the shareable availability page.',
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link to share your availability', url);
    }
  };

  return (
    <Button
      variant="ghost"
      onClick={copy}
      title="Copy a link recruiters can use to see when you're busy (no event details)"
    >
      {copied ? <Check /> : <Link2 />}
      <span className="hidden sm:inline">{copied ? 'Link copied' : 'Share availability'}</span>
    </Button>
  );
}

// Details of a booked meeting: add it to a calendar, email the person, or cancel
export function BookingDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const cancel = useCancelBooking();
  const start = dayjs(booking.starts_at);
  const end = start.add(booking.duration, 'minute');
  const who = booking.company ? `${booking.name} (${booking.company})` : booking.name;

  const addToCalendar = () =>
    downloadIcs(
      {
        uid: `${booking.id}@job-tracker`,
        start: start.toDate(),
        minutes: booking.duration,
        title: `Call with ${who}`,
        description: [booking.meet_url, booking.email, booking.notes].filter(Boolean).join('\n\n'),
        location: booking.meet_url ?? undefined,
      },
      'booking.ics',
    );

  const cancelBooking = () => {
    if (!confirm(`Cancel the meeting with ${booking.name}? Its time opens up again on your shared page. ${booking.meet_url ? 'Delete the event in Google Calendar too, which emails them the cancellation.' : 'Let them know separately.'}`)) return;
    cancel.mutate(booking.id, { onSuccess: onClose });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Booked: {who}</DialogTitle>
          <DialogDescription>
            {start.format('dddd, MMM D')} · {start.format('h:mm A')} – {end.format('h:mm A')} ·{' '}
            {formatDuration(booking.duration)}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[80px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Email</dt>
          <dd>
            <a className="text-primary hover:underline dark:text-[#9db2ff]" href={`mailto:${booking.email}`}>
              {booking.email}
            </a>
          </dd>
          {booking.meet_url && (
            <>
              <dt className="text-muted-foreground">Meet</dt>
              <dd className="truncate">
                <a className="text-primary hover:underline dark:text-[#9db2ff]" href={booking.meet_url} target="_blank" rel="noreferrer">
                  {booking.meet_url.replace(/^https:\/\//, '')}
                </a>
              </dd>
            </>
          )}
          {booking.notes && (
            <>
              <dt className="text-muted-foreground">Notes</dt>
              <dd className="whitespace-pre-wrap">{booking.notes}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Booked</dt>
          <dd>{dayjs(booking.created_at).format('MMM D, h:mm A')}</dd>
        </dl>
        <p className="text-xs text-muted-foreground">
          {booking.meet_url
            ? `It's on your Google Calendar, and ${booking.name} was sent an invite with the Meet link.`
            : `This time is blocked on your shared page. Add it to your calendar and send ${booking.name} an invite with the call details.`}
        </p>
        {cancel.error && <p className="text-sm text-destructive">{cancel.error.message}</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" className="text-destructive" onClick={cancelBooking} disabled={cancel.isPending}>
            <Trash2 /> Cancel meeting
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <a href={`mailto:${booking.email}`}>
                <ExternalLink /> Email
              </a>
            </Button>
            {booking.meet_url ? (
              <Button asChild>
                <a href={booking.meet_url} target="_blank" rel="noreferrer">
                  <Video /> Join Meet
                </a>
              </Button>
            ) : (
              <Button onClick={addToCalendar}>
                <CalendarPlus /> Add to calendar
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
