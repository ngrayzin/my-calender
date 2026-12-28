import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  EVENT_COLORS,
  deleteEvent,
  formatDateKey,
  getMonthGrid,
  getWeekGrid,
  loadEvents,
  loadTheme,
  layoutTimedEvents,
  parseDateKey,
  saveEvents,
  saveTheme,
  upsertEvent,
  type CalendarEvent,
  type CalendarTheme,
  type EventColor,
} from "./calendar.mjs";

type ViewMode = "week" | "month";

interface EventDraft {
  id?: string;
  title: string;
  date: string;
  time: string;
  allDay: boolean;
  duration: number;
  color: EventColor;
  notes: string;
}

interface EventGesture {
  kind: "create" | "move" | "resize";
  pointerId: number;
  originDate: string;
  originStart: number;
  originDuration: number;
  initialX: number;
  initialY: number;
  event?: CalendarEvent;
}

const hourFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const monthNameFormatter = new Intl.DateTimeFormat(undefined, { month: "long" });
const longDateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const monthFormatter = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const monthDayFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function shiftDate(date: Date, amount: number) {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + amount);
  return shifted;
}

function formatTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return timeFormatter.format(new Date(2000, 0, 1, hours, minutes));
}

function timeFromMinutes(minutes: number) {
  const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minute = String(minutes % 60).padStart(2, "0");
  return `${hour}:${minute}`;
}

function minuteFromTime(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function snapMinute(minutes: number) {
  return Math.max(0, Math.min(1425, Math.round(minutes / 15) * 15));
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

function getWeekTitle(days: Date[]) {
  const first = days[0];
  const last = days[6];
  if (first.getMonth() === last.getMonth()) {
    return `${monthNameFormatter.format(first)} ${first.getDate()}–${last.getDate()}, ${first.getFullYear()}`;
  }
  if (first.getFullYear() === last.getFullYear()) {
    return `${monthDayFormatter.format(first)} – ${monthDayFormatter.format(last)}, ${first.getFullYear()}`;
  }
  return `${monthDayFormatter.format(first)}, ${first.getFullYear()} – ${monthDayFormatter.format(last)}, ${last.getFullYear()}`;
}

function CalendarIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M7.5 3.5v3M16.5 3.5v3M4 9.5h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M8 13h2M14 13h2M8 16.5h2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={`chevron chevron-${direction}`}>
      <path d="m7.5 4.5 5.5 5.5-5.5 5.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function App() {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [miniMonth, setMiniMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [view, setView] = useState<ViewMode>("week");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<CalendarTheme>("light");
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [storageError, setStorageError] = useState("");
  const [themeError, setThemeError] = useState("");
  const [formError, setFormError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const timelineRef = useRef<HTMLDivElement>(null);
  const weekHeaderRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<EventGesture | null>(null);
  const suppressClickRef = useRef(false);

  const todayKey = formatDateKey(now);
  const weekDays = useMemo(() => getWeekGrid(selectedDate), [selectedDate]);
  const miniDays = useMemo(
    () => getMonthGrid(miniMonth.getFullYear(), miniMonth.getMonth()),
    [miniMonth],
  );
  const weekdays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => weekdayFormatter.format(new Date(2024, 0, 7 + index))),
    [],
  );
  const title = view === "week" ? getWeekTitle(weekDays) : monthFormatter.format(selectedDate);

  useEffect(() => {
    try {
      setEvents(loadEvents());
    } catch (error) {
      setStorageError(`Saved events could not be loaded. ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      setTheme(loadTheme());
    } catch (error) {
      setThemeError(`Your saved theme could not be loaded. ${error instanceof Error ? error.message : String(error)}`);
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (view === "week" && timelineRef.current) {
      timelineRef.current.scrollTop = 7 * 60;
    }
  }, [view]);

  function changeMainDate(direction: number) {
    const amount = view === "week" ? direction * 7 : direction;
    const next = view === "week"
      ? shiftDate(selectedDate, amount)
      : new Date(selectedDate.getFullYear(), selectedDate.getMonth() + amount, 1);
    setSelectedDate(next);
    setMiniMonth(new Date(next.getFullYear(), next.getMonth(), 1));
  }

  function goToToday() {
    const today = new Date();
    setNow(today);
    setSelectedDate(today);
    setMiniMonth(new Date(today.getFullYear(), today.getMonth(), 1));
  }

  function selectDate(date: Date) {
    setSelectedDate(date);
    setMiniMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  }

  function openNewEvent(date = selectedDate, time = "09:00") {
    setFormError("");
    setDraft({
      title: "",
      date: formatDateKey(date),
      time,
      allDay: false,
      duration: 60,
      color: "sage",
      notes: "",
    });
  }

  function openEvent(event: CalendarEvent) {
    setFormError("");
    setDraft({ ...event });
  }

  function persist(nextEvents: CalendarEvent[]) {
    try {
      saveEvents(nextEvents);
      setEvents(nextEvents);
      setStorageError("");
      return true;
    } catch (error) {
      setStorageError(`Your changes could not be saved. ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const savedEvent: CalendarEvent = {
      id: draft.id ?? crypto.randomUUID(),
      title: draft.title.trim(),
      date: draft.date,
      time: draft.allDay ? "" : draft.time,
      allDay: draft.allDay,
      duration: draft.allDay ? 1440 : Number(draft.duration),
      color: draft.color,
      notes: draft.notes.trim(),
    };
    let nextEvents: CalendarEvent[];
    try {
      nextEvents = upsertEvent(events, savedEvent);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
      return;
    }
    if (persist(nextEvents)) {
      const date = parseDateKey(savedEvent.date);
      setSelectedDate(date);
      setMiniMonth(new Date(date.getFullYear(), date.getMonth(), 1));
      setDraft(null);
    }
  }

  function removeDraftEvent() {
    if (!draft?.id) return;
    if (persist(deleteEvent(events, draft.id))) setDraft(null);
  }

  function changeTheme(nextTheme: CalendarTheme) {
    setTheme(nextTheme);
    try {
      saveTheme(nextTheme);
      setThemeError("");
    } catch (error) {
      setThemeError(`Your theme could not be saved. ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function eventsForDate(date: Date) {
    const key = formatDateKey(date);
    return events
      .filter((event) => event.date === key)
      .sort((left, right) => left.time.localeCompare(right.time));
  }

  function beginGesture(
    pointer: ReactPointerEvent<HTMLElement>,
    kind: EventGesture["kind"],
    date: Date,
    event?: CalendarEvent,
  ) {
    if (pointer.button !== 0) return;
    pointer.preventDefault();
    pointer.stopPropagation();
    pointer.currentTarget.setPointerCapture(pointer.pointerId);
    const originDate = formatDateKey(date);
    gestureRef.current = {
      kind,
      pointerId: pointer.pointerId,
      originDate,
      originStart: event
        ? (event.allDay ? 0 : minuteFromTime(event.time))
        : snapMinute(pointer.clientY - pointer.currentTarget.getBoundingClientRect().top),
      originDuration: event?.duration ?? 60,
      initialX: pointer.clientX,
      initialY: pointer.clientY,
      event,
    };
  }

  function handleGestureEnd(pointer: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== pointer.pointerId) return;
    gestureRef.current = null;
    const moved = Math.abs(pointer.clientX - gesture.initialX) > 5 || Math.abs(pointer.clientY - gesture.initialY) > 5;
    const grid = pointer.currentTarget.querySelector<HTMLElement>(".schedule-grid");
    if (!grid) return;
    const gridRect = grid.getBoundingClientRect();
    const minute = snapMinute(pointer.clientY - gridRect.top);
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);

    if (gesture.kind === "create") {
      const start = moved ? Math.min(gesture.originStart, minute) : gesture.originStart;
      const end = moved ? Math.max(gesture.originStart, minute) : start;
      const duration = moved
        ? clamp(end - start, 15, 1440 - start)
        : Math.min(60, 1440 - start);
      const date = parseDateKey(gesture.originDate);
      openNewEvent(date, timeFromMinutes(start));
      setDraft((current) => current ? { ...current, duration } : current);
      return;
    }
    if (!gesture.event) return;
    if (!moved) {
      openEvent(gesture.event);
      return;
    }

    const delta = Math.round((pointer.clientY - gesture.initialY) / 15) * 15;
    const targetDate = gesture.kind === "move"
      ? dateAtPointer(pointer.clientX, grid)
      : gesture.originDate;
    const nextStart = gesture.kind === "move"
      ? clamp(gesture.originStart + delta, 0, 1440 - gesture.originDuration)
      : gesture.originStart;
    const nextDuration = gesture.kind === "resize"
      ? clamp(Math.round((gesture.originDuration + delta) / 15) * 15, 15, 1440 - nextStart)
      : gesture.originDuration;
    const movedEvent: CalendarEvent = {
      ...gesture.event,
      date: targetDate,
      time: gesture.event.allDay ? "" : timeFromMinutes(snapMinute(nextStart)),
      duration: gesture.event.allDay ? 1440 : nextDuration,
    };
    const nextEvents = upsertEvent(events, movedEvent);
    persist(nextEvents);
  }

  function dateAtPointer(clientX: number, grid: HTMLElement) {
    const rect = grid.getBoundingClientRect();
    const timeAxis = grid.querySelector<HTMLElement>(".time-axis");
    if (!timeAxis) throw new Error("The week grid is missing its time axis.");
    const dayStart = timeAxis.getBoundingClientRect().right;
    const dayWidth = (rect.right - dayStart) / 7;
    const dayIndex = clamp(Math.floor((clientX - dayStart) / dayWidth), 0, 6);
    return formatDateKey(weekDays[dayIndex]);
  }

  function renderEventButton(event: CalendarEvent, className: string, date: Date, draggable = false) {
    return (
      <button
        className={className}
        key={event.id}
        type="button"
        data-color={event.color}
        onClick={() => {
          if (suppressClickRef.current) return;
          openEvent(event);
        }}
        onPointerDown={draggable ? (pointer) => beginGesture(pointer, "move", date, event) : undefined}
        aria-label={`Edit ${event.title}${event.allDay ? ", all day" : ` at ${formatTime(event.time)} for ${event.duration} minutes`}`}
      >
        {!event.allDay && <span className="event-chip-time">{formatTime(event.time)}</span>}
        <span className="event-chip-title">{event.title}</span>
        {draggable && !event.allDay && (
          <span
            className="event-resize-handle"
            role="presentation"
            onPointerDown={(pointer) => beginGesture(pointer, "resize", date, event)}
            aria-hidden="true"
          />
        )}
      </button>
    );
  }

  function renderMiniCalendar() {
    return (
      <div className="mini-calendar" aria-label="Choose a date">
        <div className="mini-calendar-heading">
          <strong>{monthFormatter.format(miniMonth)}</strong>
          <div className="mini-calendar-controls">
            <button
              className="icon-button mini-arrow"
              type="button"
              onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() - 1, 1))}
              aria-label="Previous month"
            >
              <Chevron direction="left" />
            </button>
            <button
              className="icon-button mini-arrow"
              type="button"
              onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() + 1, 1))}
              aria-label="Next month"
            >
              <Chevron direction="right" />
            </button>
          </div>
        </div>
        <div className="mini-grid" role="grid" aria-label={monthFormatter.format(miniMonth)}>
          {weekdays.map((day) => <span className="mini-weekday" key={day}>{day.slice(0, 1)}</span>)}
          {miniDays.map((date) => {
            const key = formatDateKey(date);
            return (
              <button
                className={[
                  "mini-day",
                  date.getMonth() !== miniMonth.getMonth() ? "mini-outside" : "",
                  key === todayKey ? "mini-today" : "",
                  key === formatDateKey(selectedDate) ? "mini-selected" : "",
                ].filter(Boolean).join(" ")}
                key={key}
                type="button"
                onClick={() => selectDate(date)}
                aria-label={longDateFormatter.format(date)}
                aria-pressed={key === formatDateKey(selectedDate)}
              >
                {date.getDate()}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function renderWeekView() {
    return (
      <div className="week-view" onPointerUp={handleGestureEnd}>
        <div
          className="week-header"
          ref={weekHeaderRef}
          onScroll={(event) => {
            if (timelineRef.current) timelineRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }}
        >
          <div className="week-gutter" />
          {weekDays.map((date) => {
            const key = formatDateKey(date);
            const dayEvents = eventsForDate(date).filter((event) => event.allDay);
            return (
              <div className="week-day-heading" key={key}>
                <span className="week-day-name">{weekdayFormatter.format(date)}</span>
                <button
                  className={`week-day-number ${key === todayKey ? "is-current-day" : ""} ${key === formatDateKey(selectedDate) ? "is-selected-day" : ""}`}
                  type="button"
                  onClick={() => selectDate(date)}
                  aria-label={longDateFormatter.format(date)}
                  aria-pressed={key === formatDateKey(selectedDate)}
                >
                  {date.getDate()}
                </button>
                <div className="all-day-events">
                  {dayEvents.map((event) => renderEventButton(event, "event-chip all-day-chip", date, true))}
                </div>
              </div>
            );
          })}
        </div>
        <div
          className="schedule-scroll"
          ref={timelineRef}
          onScroll={(event) => {
            if (weekHeaderRef.current) weekHeaderRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }}
          aria-label="Week schedule"
        >
          <div className="schedule-grid">
            <div className="time-axis" aria-hidden="true">
              {HOURS.map((hour) => (
                <div className="time-label" key={hour} style={{ top: `${hour * 60}px` }}>
                  {hourFormatter.format(new Date(2000, 0, 1, hour))}
                </div>
              ))}
            </div>
            {weekDays.map((date) => {
              const key = formatDateKey(date);
              const dayEvents = eventsForDate(date).filter((event) => !event.allDay);
              const currentMinutes = now.getHours() * 60 + now.getMinutes();
              return (
                <div
                  className="schedule-day"
                  key={key}
                  role="group"
                  tabIndex={0}
                  aria-label={`Schedule for ${longDateFormatter.format(date)}. Click or drag to add an event.`}
                  onPointerDown={(pointer) => beginGesture(pointer, "create", date)}
                  onKeyDown={(keyEvent) => {
                    if (keyEvent.target === keyEvent.currentTarget && (keyEvent.key === "Enter" || keyEvent.key === " ")) {
                      keyEvent.preventDefault();
                      openNewEvent(date, "09:00");
                    }
                  }}
                >
                  {HOURS.map((hour) => (
                    <div className="hour-line" key={hour} style={{ top: `${hour * 60}px` }} />
                  ))}
                  {layoutTimedEvents(dayEvents).map(({ event, column, columns }) => {
                    const [hour, minute] = event.time.split(":").map(Number);
                    return (
                      <div
                        className="timed-event-position"
                        key={event.id}
                        style={{
                          top: `${hour * 60 + minute}px`,
                          height: `${event.duration}px`,
                          left: `${column * 100 / columns}%`,
                          width: `${100 / columns}%`,
                        }}
                      >
                        {renderEventButton(event, "event-chip timed-event", date, true)}
                      </div>
                    );
                  })}
                  {key === todayKey && (
                    <div className="current-time-line" style={{ top: `${currentMinutes}px` }} aria-label={`Current time ${timeFormatter.format(now)}`}>
                      <span className="current-time-dot" />
                      <span className="current-time-label">{timeFormatter.format(now)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderMonthView() {
    const monthDays = getMonthGrid(selectedDate.getFullYear(), selectedDate.getMonth());
    return (
      <div className="month-view">
        <div className="month-weekdays">
          {weekdays.map((day) => <div className="month-weekday" key={day}>{day}</div>)}
        </div>
        <div className="month-grid" role="grid" aria-label={monthFormatter.format(selectedDate)}>
          {monthDays.map((date) => {
            const key = formatDateKey(date);
            const dayEvents = eventsForDate(date);
            return (
              <div
                className={`month-cell ${date.getMonth() !== selectedDate.getMonth() ? "month-outside" : ""}`}
                key={key}
                role="gridcell"
              >
                <button
                  className={`month-day-number ${key === todayKey ? "is-current-day" : ""}`}
                  type="button"
                  onClick={() => selectDate(date)}
                  aria-label={longDateFormatter.format(date)}
                >
                  {date.getDate()}
                </button>
                <div className="month-events">
                  {dayEvents.slice(0, 3).map((event) =>
                    renderEventButton(event, `event-chip month-event ${event.allDay ? "month-all-day" : ""}`, date),
                  )}
                  {dayEvents.length > 3 && (
                    <span className="more-events">+{dayEvents.length - 3} more</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`} data-theme={theme}>
      <aside className="sidebar" aria-label="Calendar navigation">
        <div className="brand-row">
          <a className="brand" href="/" aria-label="Daymark home">
            <span className="brand-mark"><CalendarIcon /></span>
            {!sidebarCollapsed && <span>daymark</span>}
          </a>
          <button
            className="icon-button sidebar-toggle"
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
              <rect x="3" y="3.5" width="14" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
              <path d="M8 4v12" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        </div>

        <button
          className="create-button"
          type="button"
          onClick={() => openNewEvent()}
          aria-label="Create event"
        >
          <span className="create-plus">+</span>
          {!sidebarCollapsed && <span>Create event</span>}
        </button>

        {!sidebarCollapsed && (
          <>
            {renderMiniCalendar()}
            <div className="sidebar-note">
              <span className="note-dot" />
              <span>Make room for what matters.</span>
            </div>
          </>
        )}
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="page-title">
            <span className="eyebrow">{view === "week" ? "YOUR WEEK" : "YOUR MONTH"}</span>
            <h1>{title}</h1>
          </div>
          <div className="toolbar">
            <button className="today-button" type="button" onClick={goToToday}>Today</button>
            <div className="nav-buttons">
              <button className="icon-button nav-arrow" type="button" onClick={() => changeMainDate(-1)} aria-label={view === "week" ? "Previous week" : "Previous month"}>
                <Chevron direction="left" />
              </button>
              <button className="icon-button nav-arrow" type="button" onClick={() => changeMainDate(1)} aria-label={view === "week" ? "Next week" : "Next month"}>
                <Chevron direction="right" />
              </button>
            </div>
            <div className="view-switch" role="group" aria-label="Calendar view">
              <button className={view === "week" ? "active" : ""} type="button" onClick={() => setView("week")} aria-pressed={view === "week"}>Week</button>
              <button className={view === "month" ? "active" : ""} type="button" onClick={() => setView("month")} aria-pressed={view === "month"}>Month</button>
            </div>
            <button
              className="icon-button theme-toggle"
              type="button"
              onClick={() => changeTheme(theme === "light" ? "dark" : "light")}
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light" ? "☾" : "☀"}
            </button>
          </div>
        </header>

        {(storageError || themeError) && <p className="storage-notice" role="alert">{storageError || themeError}</p>}
        <section className="calendar-content" aria-label={`${view} calendar`}>
          {view === "week" ? renderWeekView() : renderMonthView()}
        </section>
        <footer className="calendar-footer">
          <span><span className="footer-dot" /> Local calendar</span>
          <span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
        </footer>
      </main>

      {draft && (
        <aside className="event-panel" aria-label={draft.id ? "Edit event" : "Create event"}>
          <form onSubmit={saveDraft}>
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">{draft.id ? "UPDATE YOUR PLAN" : "MAKE A PLAN"}</span>
                <h2>{draft.id ? "Edit event" : "New event"}</h2>
              </div>
              <button className="icon-button close-dialog" type="button" onClick={() => setDraft(null)} aria-label="Close event panel">×</button>
            </div>
            <label className="field-label" htmlFor="event-title">Event name</label>
            <input
              id="event-title"
              name="title"
              type="text"
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              maxLength={100}
              placeholder="A little something to look forward to"
              required
              autoFocus
            />
            <div className="field-row">
              <div>
                <label className="field-label" htmlFor="event-date">Date</label>
                <input
                  id="event-date"
                  name="date"
                  type="date"
                  value={draft.date}
                  onChange={(event) => setDraft({ ...draft, date: event.target.value })}
                  required
                />
              </div>
              <label className="all-day-field">
                <input
                  type="checkbox"
                  checked={draft.allDay}
                  onChange={(event) => setDraft({
                    ...draft,
                    allDay: event.target.checked,
                    time: draft.time || "09:00",
                    duration: event.target.checked
                      ? 1440
                      : Math.min(60, 1440 - minuteFromTime(draft.time || "09:00")),
                  })}
                />
                All day
              </label>
            </div>
            {!draft.allDay && (
              <div className="field-row">
                <div>
                  <label className="field-label" htmlFor="event-time">Start time</label>
                  <input
                    id="event-time"
                    name="time"
                    type="time"
                    value={draft.time}
                    onChange={(event) => setDraft({
                      ...draft,
                      time: event.target.value,
                      duration: Math.min(draft.duration, 1440 - minuteFromTime(event.target.value || "00:00")),
                    })}
                    required
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="event-duration">Duration (minutes)</label>
                  <input
                    id="event-duration"
                    name="duration"
                    type="number"
                    min="1"
                    max={1440 - minuteFromTime(draft.time || "00:00")}
                    step="1"
                    value={draft.duration}
                    onChange={(event) => setDraft({ ...draft, duration: Number(event.target.value) })}
                    required
                  />
                </div>
              </div>
            )}
            <span className="field-label">Colour</span>
            <div className="color-options" role="group" aria-label="Event colour">
              {EVENT_COLORS.map((color) => (
                <button
                  className={`color-option color-${color} ${draft.color === color ? "selected" : ""}`}
                  type="button"
                  key={color}
                  onClick={() => setDraft({ ...draft, color })}
                  aria-label={`${color} colour`}
                  aria-pressed={draft.color === color}
                />
              ))}
            </div>
            <label className="field-label" htmlFor="event-notes">Notes <span className="optional">(optional)</span></label>
            <textarea
              id="event-notes"
              name="notes"
              value={draft.notes}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              maxLength={2000}
              rows={4}
              placeholder="Add any details you want to remember"
            />
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <div className="dialog-actions">
              {draft.id && <button className="delete-button" type="button" onClick={removeDraftEvent}>Delete event</button>}
              <span className="action-spacer" />
              <button className="cancel-button" type="button" onClick={() => setDraft(null)}>Cancel</button>
              <button className="save-button" type="submit">{draft.id ? "Save changes" : "Save event"}</button>
            </div>
          </form>
        </aside>
      )}
    </div>
  );
}

export default App;
