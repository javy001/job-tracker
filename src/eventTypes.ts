import dayjs from 'dayjs';
import type { ApplicationEvent, ApplicationEventType, CalendarSlot } from './types';
import { eventStart, toLocalSlot } from './lib/time';

// Display label and chart color for each interview event type
export const eventTypes: Record<ApplicationEventType, { label: string; color: string }> = {
  phone_screen: { label: 'Phone Screen', color: '#1f77b4' },
  technical_screen: { label: 'Technical Screen', color: '#9467bd' },
  coding_interview: { label: 'Coding Interview', color: '#ff7f0e' },
  onsite: { label: 'Onsite', color: '#17becf' },
  offer: { label: 'Offer', color: '#2ca02c' },
  rejected: { label: 'Rejected', color: '#d62728' },
  withdrawn: { label: 'Withdrawn', color: '#7f7f7f' },
};

// Event types that end an application's time in the pipeline
export const closingEventTypes: ApplicationEventType[] = ['offer', 'rejected', 'withdrawn'];

// Sortable key for an event: date, then time of day (untimed events sort first)
export const eventSortKey = (e: ApplicationEvent) => `${e.date} ${e.time ?? ''}`;

// "2:30 PM" for a timed event in this device's zone, or an empty string when no time is set
export const formatEventTime = (e: Pick<ApplicationEvent, 'date' | 'time'>) =>
  eventStart(e)?.format('h:mm A') ?? '';

// "Thu, Nov 20": the day a saved event falls on in this device's zone
export const formatEventDate = (e: Pick<ApplicationEvent, 'date' | 'time'>) =>
  dayjs(toLocalSlot(e).date).format('ddd, MMM D');


// Events without a duration are assumed to last an hour
export const DEFAULT_EVENT_DURATION = 60;
export const eventDuration = (e: ApplicationEvent) => e.duration ?? DEFAULT_EVENT_DURATION;

// Choices offered in the event editor, in minutes
export const durationOptions = [15, 30, 45, 60, 90, 120, 180, 240];

// "45 min", "1 hr", "1.5 hr"
export const formatDuration = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${+(minutes / 60).toFixed(2)} hr`;

// "Thu, Nov 20 · 11:00 AM · 45 min", in this device's zone
export const formatSlot = (slot: CalendarSlot) =>
  [
    formatEventDate(slot),
    formatEventTime(slot),
    slot.duration && formatDuration(slot.duration),
  ]
    .filter(Boolean)
    .join(' · ');
