import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  deleteEvent,
  formatDateKey,
  getMonthGrid,
  getWeekGrid,
  loadEvents,
  parseDateKey,
  saveEvents,
  upsertEvent,
  type CalendarEvent,
} from "./calendar.mjs";

type ViewMode = "week" | "month";

interface EventDraft {
  id?: string;
  title: string;
  date: string;
  time: string;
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
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [storageError, setStorageError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const dialogRef = useRef<HTMLDialogElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const weekHeaderRef = useRef<HTMLDivElement>(null);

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
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (draft && !dialog.open) dialog.showModal();
    if (!draft && dialog.open) dialog.close();
  }, [draft]);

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

  function openNewEvent(date = selectedDate) {
    setDraft({ title: "", date: formatDateKey(date), time: "" });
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
      time: draft.time,
    };
    if (persist(upsertEvent(events, savedEvent))) {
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

  function eventsForDate(date: Date) {
    const key = formatDateKey(date);
    return events
      .filter((event) => event.date === key)
      .sort((left, right) => left.time.localeCompare(right.time));
  }

  function renderEventButton(event: CalendarEvent, className: string) {
    return (
      <button
        className={className}
        key={event.id}
        type="button"
        onClick={() => setDraft({ ...event })}
        aria-label={`Edit ${event.title}${event.time ? ` at ${formatTime(event.time)}` : ", all day"}`}
      >
        {event.time && <span className="event-chip-time">{formatTime(event.time)}</span>}
        <span className="event-chip-title">{event.title}</span>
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
      <div className="week-view">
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
            const dayEvents = eventsForDate(date).filter((event) => !event.time);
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
                  {dayEvents.map((event) => renderEventButton(event, "event-chip all-day-chip"))}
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
              const dayEvents = eventsForDate(date).filter((event) => event.time);
              const currentMinutes = now.getHours() * 60 + now.getMinutes();
              return (
                <div className="schedule-day" key={key}>
                  {HOURS.map((hour) => (
                    <div className="hour-line" key={hour} style={{ top: `${hour * 60}px` }} />
                  ))}
                  {dayEvents.map((event) => {
                    const [hour, minute] = event.time.split(":").map(Number);
                    return (
                      <div
                        className="timed-event-position"
                        key={event.id}
                        style={{ top: `${hour * 60 + minute}px` }}
                      >
                        {renderEventButton(event, "event-chip timed-event")}
                      </div>
                    );
                  })}
                  {key === todayKey && (
                    <div className="current-time-line" style={{ top: `${currentMinutes}px` }} aria-label={`Current time ${timeFormatter.format(now)}`}>
                      <span className="current-time-dot" />
                      <span className="current-time-label">{timeFormatter.format(now)}</span>
                    </div>
                  )}
                  <button
                    className="day-add-hitbox"
                    type="button"
                    onClick={() => openNewEvent(date)}
                    aria-label={`Add event on ${longDateFormatter.format(date)}`}
                  />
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
                    renderEventButton(event, `event-chip month-event ${event.time ? "" : "month-all-day"}`),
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
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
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
          disabled={Boolean(storageError)}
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
          </div>
        </header>

        {storageError && <p className="storage-notice" role="alert">{storageError}</p>}
        <section className="calendar-content" aria-label={`${view} calendar`}>
          {view === "week" ? renderWeekView() : renderMonthView()}
        </section>
        <footer className="calendar-footer">
          <span><span className="footer-dot" /> Local calendar</span>
          <span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
        </footer>
      </main>

      <dialog
        className="event-dialog"
        ref={dialogRef}
        onCancel={(event) => {
          event.preventDefault();
          setDraft(null);
        }}
      >
        {draft && (
          <form onSubmit={saveDraft}>
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">{draft.id ? "UPDATE YOUR PLAN" : "MAKE A PLAN"}</span>
                <h2>{draft.id ? "Edit event" : "New event"}</h2>
              </div>
              <button className="icon-button close-dialog" type="button" onClick={() => setDraft(null)} aria-label="Close dialog">×</button>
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
              <div>
                <label className="field-label" htmlFor="event-time">Time <span className="optional">(optional)</span></label>
                <input
                  id="event-time"
                  name="time"
                  type="time"
                  value={draft.time}
                  onChange={(event) => setDraft({ ...draft, time: event.target.value })}
                />
              </div>
            </div>
            <div className="dialog-actions">
              {draft.id && <button className="delete-button" type="button" onClick={removeDraftEvent}>Delete event</button>}
              <span className="action-spacer" />
              <button className="cancel-button" type="button" onClick={() => setDraft(null)}>Cancel</button>
              <button className="save-button" type="submit">{draft.id ? "Save changes" : "Save event"}</button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}

export default App;
