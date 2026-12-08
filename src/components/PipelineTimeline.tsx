import React from 'react';
import { cn } from '@/lib/utils';
import { Card } from './Card';
import { Section } from './Section';
import { UpdateApplicationModal } from './UpdateApplicationModal';
import { useApplications } from '../hooks/useApplications';
import type { JobApplication } from '../types';
import { closingEventTypes, eventTypes, formatEventDate, formatEventTime } from '../eventTypes';
import * as d3 from 'd3';
import dayjs from 'dayjs';

const rowHeight = 26;
const minWidth = 280;
const wideMargins = { top: 20, bottom: 30, left: 180, right: 20 };
// Phones get a narrower company-name column so the timeline itself has room
const NARROW_WIDTH = 640;
const narrowMargins = { ...wideMargins, left: 96, right: 12 };
const NARROW_NAME_CHARS = 13;
// Phones scroll the chart sideways at this width rather than squeezing it into the screen
const NARROW_CHART_WIDTH = 720;
const fontSize = 12;

// Fallback dot color for unknown event types; axis/text/bar colors come from theme classes
const barColor = 'var(--subtle-foreground)';

const dateFormatter = d3.timeFormat('%b %d');

type EventFilter = 'all' | 'with_events' | 'no_events';

const eventFilterOptions: { value: EventFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'with_events', label: 'With events' },
  { value: 'no_events', label: 'No events' },
];

// Plot everything at noon so dates on the same day line up and sit centered on their tick
const toNoon = (date: dayjs.ConfigType) =>
  dayjs(date).startOf('day').add(12, 'hour').toDate();

const isClosed = (d: JobApplication) =>
  d.events.some((e) => closingEventTypes.includes(e.type));

// Applications stay in the pipeline until an offer, rejection, or withdrawal, otherwise through
// today or their latest scheduled event, whichever is later
const getEndDate = (d: JobApplication, today: Date) => {
  const events = isClosed(d)
    ? d.events.filter((e) => closingEventTypes.includes(e.type))
    : d.events;
  const lastEvent = d3.max(events, (e) => toNoon(e.date));
  if (isClosed(d)) return lastEvent ?? today;
  return lastEvent && lastEvent > today ? lastEvent : today;
};

export function PipelineTimeline() {
  const [tooltipData, setTooltipData] = React.useState<JobApplication>();
  const [clickedRow, setClickedRow] = React.useState<JobApplication>();
  // Width available on screen; the chart may be wider and scroll on phones
  const [available, setAvailable] = React.useState(900);
  const [eventFilter, setEventFilter] = React.useState<EventFilter>('with_events');
  // Event types toggled off in the legend; applications with any of these are hidden
  const [hiddenEventTypes, setHiddenEventTypes] = React.useState<Set<string>>(new Set(['rejected', 'withdrawn']));
  const containerRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // Track the available width so the chart fills it and resizes with the window
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setAvailable(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const data = useApplications();
  const today = toNoon(undefined);
  const narrow = available < NARROW_WIDTH;
  const m = narrow ? narrowMargins : wideMargins;
  const width = Math.max(available, narrow ? NARROW_CHART_WIDTH : minWidth);
  // Long company names are shortened on phones; the full name is in the row's tooltip
  const rowLabel = (name: string | null) =>
    narrow && name && name.length > NARROW_NAME_CHARS
      ? `${name.slice(0, NARROW_NAME_CHARS - 1)}…`
      : name;

  const applications = (data.data ?? [])
    .filter((d) => {
      if (eventFilter === 'with_events') return d.events.length > 0;
      if (eventFilter === 'no_events') return d.events.length === 0;
      return true;
    })
    .filter((d) => !d.events.some((e) => hiddenEventTypes.has(e.type)))
    .sort((a, b) => dayjs(a.date_applied).valueOf() - dayjs(b.date_applied).valueOf());

  const totalCount = data.data?.length ?? 0;

  // On phones, open scrolled to the right end, where today and the latest activity are
  const hasRows = applications.length > 0;
  React.useLayoutEffect(() => {
    const el = scrollRef.current;
    if (narrow && el) el.scrollLeft = el.scrollWidth;
  }, [narrow, hasRows]);

  const height = m.top + m.bottom + applications.length * rowHeight;

  const xMin =
    d3.min(applications, (d) => dayjs(d.date_applied).startOf('day').toDate()) ?? today;

  // Extend past today when events are scheduled in the future
  const maxEventDate = d3.max(
    applications.flatMap((d) => d.events),
    (e) => dayjs(e.date).endOf('day').toDate(),
  );
  const endOfToday = dayjs().endOf('day').toDate();
  const xMax = maxEventDate && maxEventDate > endOfToday ? maxEventDate : endOfToday;

  const xScale = d3
    .scaleTime()
    .domain([xMin, xMax])
    .range([m.left, width - m.right]);

  // Keyed by id so two applications to the same company get separate rows
  const yScale = d3
    .scaleBand()
    .domain(applications.map((d) => d.id))
    .range([m.top, height - m.bottom])
    .padding(0.3);

  const yAxis = (
    <g>
      <line
        x1={m.left}
        y1={m.top}
        x2={m.left}
        y2={height - m.bottom}
        className="stroke-border-strong"
      />
      {applications.map((d) => {
        const yPos = (yScale(d.id) ?? 0) + yScale.bandwidth() / 2;
        return (
          <g key={`${d.id}-ytick`}>
            <text
              x={m.left - 5}
              y={yPos}
              textAnchor="end"
              fontSize={fontSize}
              dy={3}
              className="fill-subtle-foreground"
            >
              {rowLabel(d.name)}
            </text>
            <line
              x1={m.left - 5}
              y1={yPos}
              x2={m.left}
              y2={yPos}
              className="stroke-border-strong"
            />
          </g>
        );
      })}
    </g>
  );

  const xAxis = (
    <g>
      <line
        x1={m.left}
        y1={height - m.bottom}
        x2={width - m.right}
        y2={height - m.bottom}
        className="stroke-border-strong"
      />
      {xScale
        .ticks(Math.max(Math.floor((width - m.left) / 90), 2))
        // Day grain only: drop sub-day ticks when the range is short
        .filter((t) => t.getHours() === 0)
        .map((t, i) => {
          const xPos = xScale(toNoon(t));
          const yPos = height - m.bottom;
          return (
            <g key={`${i}-xtick`}>
              <line x1={xPos} y1={yPos} x2={xPos} y2={yPos + 5} className="stroke-border-strong" />
              <text
                x={xPos}
                y={yPos + 5}
                fontSize={fontSize}
                dy={12}
                textAnchor="middle"
                className="fill-subtle-foreground"
              >
                {dateFormatter(t)}
              </text>
            </g>
          );
        })}
    </g>
  );

  // Shade each Saturday–Sunday span, clipped to the chart's date range
  const weekendBands = d3.timeSaturday
    .range(d3.timeDay.offset(xMin, -1), xMax)
    .map((saturday) => {
      const x1 = xScale(saturday < xMin ? xMin : saturday);
      const monday = d3.timeDay.offset(saturday, 2);
      const x2 = xScale(monday > xMax ? xMax : monday);
      return { key: saturday.toISOString(), x: x1, width: x2 - x1 };
    })
    .filter((band) => band.width > 0);

  const weekends = (
    <g>
      {weekendBands.map((band) => (
        <rect
          key={band.key}
          x={band.x}
          y={m.top}
          width={band.width}
          height={height - m.top - m.bottom}
          className="fill-foreground"
          opacity={0.035}
        />
      ))}
    </g>
  );

  const todayLine = (
    <g>
      <line
        x1={xScale(today)}
        y1={m.top}
        x2={xScale(today)}
        y2={height - m.bottom}
        className="stroke-border-strong"
        strokeDasharray="4 3"
      />
      <text
        x={xScale(today)}
        y={m.top - 6}
        fontSize={fontSize}
        textAnchor="middle"
        className="fill-subtle-foreground"
      >
        Today
      </text>
    </g>
  );

  const rows = applications.map((d) => {
    const y = yScale(d.id) ?? 0;
    const start = xScale(toNoon(d.date_applied));
    const end = xScale(getEndDate(d, today));

    return (
      <g key={`${d.id}-row`}>
        {tooltipData?.id === d.id && (
          <rect
            x={m.left}
            y={y - (yScale.step() - yScale.bandwidth()) / 2}
            height={yScale.step()}
            width={width - m.left - m.right}
            className="fill-foreground"
            opacity={0.06}
          />
        )}
        <rect
          x={start}
          y={y}
          height={yScale.bandwidth()}
          width={Math.max(end - start, 2)}
          rx={3}
          className="fill-subtle-foreground"
          fillOpacity={isClosed(d) ? 0.15 : 0.35}
        />
        {d.events.map((e, i) => (
          <circle
            key={`${d.id}-event-${i}`}
            cx={xScale(toNoon(e.date))}
            cy={y + yScale.bandwidth() / 2}
            r={5}
            fill={eventTypes[e.type]?.color ?? barColor}
            className="stroke-card"
            strokeWidth={1.5}
          />
        ))}
        <rect
          x={m.left}
          y={y}
          height={yScale.bandwidth()}
          width={width - m.left - m.right}
          fill={'transparent'}
          style={{ cursor: 'pointer' }}
          onMouseOver={() => {
            setTooltipData(d);
          }}
          onMouseLeave={() => setTooltipData(undefined)}
          onClick={() => {
            setTooltipData(undefined);
            setClickedRow(d);
          }}
        />
      </g>
    );
  });

  const filterControl = (
    <div className="flex items-center gap-1 rounded-md bg-muted p-0.5">
      {eventFilterOptions.map(({ value, label }) => {
        const selected = eventFilter === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={selected}
            onClick={() => setEventFilter(value)}
            className={cn(
              'h-6 cursor-pointer rounded-[5px] px-2.5 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground',
              selected && 'bg-background text-foreground shadow-xs dark:bg-accent',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );

  const count = (
    <span className="text-xs text-muted-foreground tabular-nums">
      <span className="font-semibold text-foreground">{applications.length}</span>
      {applications.length !== totalCount && ` of ${totalCount}`}{' '}
      {totalCount === 1 ? 'application' : 'applications'}
    </span>
  );

  const legend = (
    <div
      className="mb-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs"
      style={{ marginLeft: narrow ? 0 : m.left }}
    >
      {Object.entries(eventTypes).map(([type, { label, color }]) => {
        const hidden = hiddenEventTypes.has(type);
        return (
          <button
            key={type}
            type="button"
            aria-pressed={!hidden}
            title={hidden ? `Show applications with ${label}` : `Hide applications with ${label}`}
            onClick={() =>
              setHiddenEventTypes((prev) => {
                const next = new Set(prev);
                if (next.has(type)) next.delete(type);
                else next.add(type);
                return next;
              })
            }
            className={cn(
              'flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground',
              hidden && 'line-through opacity-40',
            )}
          >
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: hidden ? 'var(--border-strong)' : color }}
            />
            {label}
          </button>
        );
      })}
    </div>
  );

  let tooltip;
  if (tooltipData) {
    const d = tooltipData;
    const start = xScale(toNoon(d.date_applied));
    const end = xScale(getEndDate(d, today));
    tooltip = (
      <div
        style={{
          position: 'absolute',
          top: `${(yScale(d.id) ?? 0) - 5}px`,
          left: `${start + (end - start) / 2}px`,
          transform: 'translate(-50%, -100%)',
          pointerEvents: 'none',
          zIndex: 5,
          whiteSpace: 'nowrap',
        }}
      >
        <Card>
          <div className="text-[13px] font-medium">{d.name}</div>
          <div className="mb-1 text-muted-foreground">{d.role}</div>
          <div>Applied {dayjs(d.date_applied).format('ddd, MMM D')}</div>
          {d.events.map((e, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: eventTypes[e.type]?.color ?? barColor }}
              />
              {eventTypes[e.type]?.label ?? e.type} · {formatEventDate(e)}
              {e.time && ` · ${formatEventTime(e)}`}
            </div>
          ))}
        </Card>
      </div>
    );
  }

  return (
    <Section
      title="Pipeline"
      actions={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {count}
          {filterControl}
        </div>
      }
    >
      {clickedRow && (
        <UpdateApplicationModal
          open={!!clickedRow}
          onClose={() => setClickedRow(undefined)}
          data={clickedRow}
        />
      )}
      {legend}
      <div ref={scrollRef} className="overflow-x-auto">
        <div ref={containerRef} className="relative flex w-max">
          {/* Company names stay pinned on the left while the chart scrolls under them */}
          <svg
            height={height}
            width={m.left}
            className="sticky left-0 z-[2] block shrink-0 overflow-visible bg-card max-md:bg-background"
          >
            {yAxis}
          </svg>
          <svg
            height={height}
            width={width - m.left}
            viewBox={`${m.left} 0 ${width - m.left} ${height}`}
            className="block shrink-0"
          >
            {weekends}
            {xAxis}
            {todayLine}
            {rows}
          </svg>
          {tooltip}
        </div>
      </div>
    </Section>
  );
}
