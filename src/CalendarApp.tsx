import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Moon, Sun, X } from "lucide-react";
import { Button } from "./components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./components/ui/dialog";
import {
  EVENT_COLORS,
  deleteEvent,
  formatDateKey,
  getEventLinkError,
  getEventRangeError,
  getDateSegments,
  getMonthEventDisplayCount,
  getMonthGrid,
  getWeekGrid,
  getTimedEventDurationMinutes,
  getTimedEventSegment,
  isLongTimedEvent,
  loadCalendarGroups,
  loadEvents,
  loadShowWeekends,
  loadTheme,
  layoutTimedEvents,
  moveTimedEvent,
  parseDateKey,
  resizeAllDayEvent,
  resizeTimedEvent,
  saveCalendarGroups,
  saveEvents,
  saveShowWeekends,
  saveTheme,
  shiftEventDates,
  upsertEvent,
  type CalendarEvent,
  type CalendarGroup,
  type CalendarTheme,
  type EventColor,
} from "./calendar.mjs";
import { SINGAPORE_HOLIDAY_EVENTS } from "./singaporeHolidays.mjs";

type ViewMode = "week" | "month";

interface EventDraft {
  id?: string;
  title: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  calendarId: string;
  color: EventColor;
  location: string;
  link: string;
  notes: string;
}

interface GroupDraft {
  id?: string;
  name: string;
  color: EventColor;
}

interface CalendarDraft {
  groupId: string;
  name: string;
}

interface EventGesture {
  kind: "create" | "move" | "resize";
  pointerId: number;
  originDate: string;
  originPointerDate: string;
  originStart: number;
  pointerOffset: number;
  topRow: boolean;
  initialX: number;
  initialY: number;
  captureTarget: HTMLElement;
  event?: CalendarEvent;
}

interface GesturePreview {
  event: CalendarEvent;
  pointerX: number;
  pointerY: number;
  durationMinutes: number;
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
const eventDateFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const weekdayInitials = Array.from({ length: 7 }, (_, index) => weekdayFormatter.format(new Date(2024, 0, 7 + index)).slice(0, 1));
const dateInputOrder = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  calendar: "gregory",
}).formatToParts(new Date(2001, 10, 22))
  .flatMap((part) => part.type === "year" || part.type === "month" || part.type === "day" ? [part.type] : []);
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function shiftDate(date: Date, amount: number) {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + amount);
  return shifted;
}

function shiftMonth(date: Date, amount: number) {
  const month = new Date(date.getFullYear(), date.getMonth() + amount, 1);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  month.setDate(Math.min(date.getDate(), lastDay));
  return month;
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

function dateTimeAfterMinutes(date: string, time: string, duration: number) {
  const endMinute = minuteFromTime(time) + duration;
  const endDate = parseDateKey(date);
  endDate.setDate(endDate.getDate() + Math.floor(endMinute / 1440));
  return {
    endDate: formatDateKey(endDate),
    endTime: timeFromMinutes(endMinute % 1440),
  };
}

function dayDifference(from: string, to: string) {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  return (Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / 86_400_000;
}

function formatDuration(minutes: number) {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainingMinutes = minutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return remainingMinutes ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  return `${remainingMinutes}m`;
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
  const Icon = direction === "left" ? ChevronLeft : ChevronRight;
  return (
    <Icon aria-hidden="true" className={`chevron chevron-${direction}`} />
  );
}

function getPopoverPosition(anchor: DOMRect, popover: HTMLElement) {
  const edge = 8;
  const width = Math.min(popover.offsetWidth, window.innerWidth - edge * 2);
  const height = Math.min(popover.offsetHeight, window.innerHeight - edge * 2);
  const left = clamp(anchor.left, edge, window.innerWidth - width - edge);
  const below = anchor.bottom + 6;
  const top = below + height <= window.innerHeight - edge
    ? below
    : Math.max(edge, anchor.top - height - 6);
  return { left, top };
}

function dateFromInput(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const values = value.trim().split(/[./\-\s]+/);
    if (values.length !== 3 || values.some((part) => !/^\d+$/.test(part))) return null;
    if (values[dateInputOrder.indexOf("year")].length !== 4) return null;
    const parts: Partial<Record<"year" | "month" | "day", number>> = {};
    dateInputOrder.forEach((part, index) => { parts[part] = Number(values[index]); });
    if (parts.year === undefined || parts.month === undefined || parts.day === undefined) return null;
    value = `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  }
  try {
    return parseDateKey(value);
  } catch {
    return null;
  }
}

interface DatePickerFieldProps {
  id: string;
  name: string;
  label: string;
  value: string;
  theme: CalendarTheme;
  portalContainer?: HTMLElement | null;
  minDate?: string;
  onChange: (value: string) => void;
  required?: boolean;
}

function DatePickerField({
  id,
  name,
  label,
  value,
  theme,
  portalContainer,
  minDate,
  onChange,
  required = false,
}: DatePickerFieldProps) {
  const selectedDate = dateFromInput(value);
  const [isOpen, setIsOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const initialDate = selectedDate ?? dateFromInput(minDate ?? "") ?? new Date();
    return new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);
  });
  const [focusedDate, setFocusedDate] = useState(value);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocusDate = useRef<string | null>(null);
  const skipFocusOpen = useRef(false);
  const monthDays = useMemo(
    () => getMonthGrid(visibleMonth.getFullYear(), visibleMonth.getMonth()),
    [visibleMonth],
  );
  const todayKey = formatDateKey(new Date());
  const minimumDate = dateFromInput(minDate ?? "");
  const minimumKey = minimumDate ? formatDateKey(minimumDate) : undefined;
  const monthTitle = monthFormatter.format(visibleMonth);

  function openPicker() {
    const initialDate = selectedDate ?? minimumDate ?? new Date();
    const initialKey = formatDateKey(initialDate);
    setVisibleMonth(new Date(initialDate.getFullYear(), initialDate.getMonth(), 1));
    setFocusedDate(initialKey);
    setIsOpen(true);
  }

  function setFocusDate(date: Date) {
    const key = formatDateKey(date);
    pendingFocusDate.current = key;
    setFocusedDate(key);
    setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  }

  function changeMonth(amount: number) {
    const nextMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + amount, 1);
    setVisibleMonth(nextMonth);
    const focused = dateFromInput(focusedDate);
    const day = Math.min(focused?.getDate() ?? 1, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate());
    setFocusedDate(formatDateKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), day)));
  }

  function selectDate(date: Date) {
    const key = formatDateKey(date);
    if (minimumKey && key < minimumKey) return;
    onChange(key);
    setIsOpen(false);
    focusInput();
  }

  function focusInput() {
    skipFocusOpen.current = true;
    inputRef.current?.focus();
    window.requestAnimationFrame(() => { skipFocusOpen.current = false; });
  }

  useLayoutEffect(() => {
    if (!isOpen || !pendingFocusDate.current) return;
    dayRefs.current.get(pendingFocusDate.current)?.focus();
    pendingFocusDate.current = null;
  }, [focusedDate, isOpen, visibleMonth]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const updatePosition = () => {
      const anchor = inputRef.current?.getBoundingClientRect();
      const popover = popoverRef.current;
      if (anchor && popover) setPosition(getPopoverPosition(anchor, popover));
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)
        || inputRef.current?.contains(target)
        || popoverRef.current?.contains(target)) return;
      setIsOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setIsOpen(false);
      focusInput();
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen]);

  function handleDayKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, date: Date) {
    let nextDate: Date | null = null;
    if (event.key === "ArrowLeft") nextDate = shiftDate(date, -1);
    if (event.key === "ArrowRight") nextDate = shiftDate(date, 1);
    if (event.key === "ArrowUp") nextDate = shiftDate(date, -7);
    if (event.key === "ArrowDown") nextDate = shiftDate(date, 7);
    if (event.key === "Home") nextDate = shiftDate(date, -date.getDay());
    if (event.key === "End") nextDate = shiftDate(date, 6 - date.getDay());
    if (event.key === "PageUp") {
      nextDate = shiftMonth(date, -(event.shiftKey ? 12 : 1));
    }
    if (event.key === "PageDown") {
      nextDate = shiftMonth(date, event.shiftKey ? 12 : 1);
    }
    if (!nextDate) return;
    if (minimumDate && nextDate < minimumDate) nextDate = minimumDate;
    event.preventDefault();
    setFocusDate(nextDate);
  }

  return (
    <div className="date-picker-field" data-theme={theme}>
      <input
        className="date-picker-input"
        id={id}
        name={name}
        type="text"
        autoComplete="off"
        placeholder="YYYY-MM-DD"
        value={value}
        onChange={(event) => {
          const date = dateFromInput(event.target.value);
          onChange(date ? formatDateKey(date) : event.target.value);
        }}
        onFocus={() => {
          if (skipFocusOpen.current) {
            skipFocusOpen.current = false;
            return;
          }
          openPicker();
        }}
        onClick={openPicker}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openPicker();
            const key = formatDateKey(selectedDate ?? minimumDate ?? new Date());
            pendingFocusDate.current = key;
            window.requestAnimationFrame(() => dayRefs.current.get(key)?.focus());
          }
        }}
        ref={inputRef}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={`${id}-calendar`}
        required={required}
      />
      <button
        className="date-picker-trigger"
        type="button"
        aria-label={`Choose ${label.toLowerCase()}`}
        onClick={openPicker}
      >
        <CalendarDays aria-hidden="true" />
      </button>
      {isOpen && createPortal(
        <div
          className="date-picker-popover"
          data-theme={theme}
          id={`${id}-calendar`}
          role="dialog"
          aria-label={`${label} calendar`}
          ref={popoverRef}
          style={position}
        >
          <div className="date-picker-heading">
            <strong>{monthTitle}</strong>
            <div>
              <button className="icon-button mini-arrow" type="button" onClick={() => changeMonth(-1)} aria-label="Previous month">
                <Chevron direction="left" />
              </button>
              <button className="icon-button mini-arrow" type="button" onClick={() => changeMonth(1)} aria-label="Next month">
                <Chevron direction="right" />
              </button>
            </div>
          </div>
          <div className="date-picker-grid" role="grid" aria-label={monthTitle}>
            {weekdayInitials.map((day, index) => <span className="date-picker-weekday" key={`${index}-${day}`}>{day}</span>)}
            {monthDays.map((date) => {
              const key = formatDateKey(date);
              const disabled = minimumKey !== undefined && key < minimumKey;
              return (
                <button
                  className={[
                    "date-picker-day",
                    date.getMonth() !== visibleMonth.getMonth() ? "date-picker-outside" : "",
                    key === todayKey ? "date-picker-today" : "",
                    key === value ? "date-picker-selected" : "",
                  ].filter(Boolean).join(" ")}
                  key={key}
                  type="button"
                  ref={(element) => {
                    if (element) dayRefs.current.set(key, element);
                    else dayRefs.current.delete(key);
                  }}
                  onClick={() => selectDate(date)}
                  onKeyDown={(event) => handleDayKeyDown(event, date)}
                  aria-label={longDateFormatter.format(date)}
                  aria-pressed={key === value}
                  disabled={disabled}
                  tabIndex={key === focusedDate && !disabled ? 0 : -1}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>
        </div>,
        portalContainer ?? document.body,
      )}
    </div>
  );
}

function App() {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [miniMonth, setMiniMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [view, setView] = useState<ViewMode>("week");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => window.matchMedia("(max-width: 700px)").matches,
  );
  const [eventDialogContainer, setEventDialogContainer] = useState<HTMLDivElement | null>(null);
  const [theme, setTheme] = useState<CalendarTheme>("light");
  const [showWeekends, setShowWeekends] = useState(true);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [gesturePreview, setGesturePreview] = useState<GesturePreview | null>(null);
  const [calendarGroups, setCalendarGroups] = useState<CalendarGroup[]>([]);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [groupDraft, setGroupDraft] = useState<GroupDraft | null>(null);
  const [calendarDraft, setCalendarDraft] = useState<CalendarDraft | null>(null);
  const [groupToDelete, setGroupToDelete] = useState<CalendarGroup | null>(null);
  const [monthEventCapacities, setMonthEventCapacities] = useState<Record<string, number>>({});
  const [moreEventsDate, setMoreEventsDate] = useState<Date | null>(null);
  const [moreEventsPosition, setMoreEventsPosition] = useState({ left: 8, top: 8 });
  const [readOnlyEvent, setReadOnlyEvent] = useState<CalendarEvent | null>(null);
  const [storageError, setStorageError] = useState("");
  const [themeError, setThemeError] = useState("");
  const [formError, setFormError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const timelineRef = useRef<HTMLDivElement>(null);
  const weekHeaderRef = useRef<HTMLDivElement>(null);
  const monthEventListRefs = useRef(new Map<string, HTMLDivElement>());
  const moreEventsPopoverRef = useRef<HTMLDivElement>(null);
  const moreEventsTriggerRef = useRef<HTMLButtonElement>(null);
  const gestureRef = useRef<EventGesture | null>(null);
  const suppressClickRef = useRef(false);

  const todayKey = formatDateKey(now);
  const weekDays = useMemo(() => getWeekGrid(selectedDate), [selectedDate]);
  const visibleWeekDays = useMemo(
    () => showWeekends ? weekDays : weekDays.filter((date) => date.getDay() !== 0 && date.getDay() !== 6),
    [showWeekends, weekDays],
  );
  const miniDays = useMemo(
    () => getMonthGrid(miniMonth.getFullYear(), miniMonth.getMonth()),
    [miniMonth],
  );
  const weekdays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => weekdayFormatter.format(new Date(2024, 0, 7 + index))),
    [],
  );
  const calendars = useMemo(
    () => calendarGroups.flatMap((group) => group.calendars),
    [calendarGroups],
  );
  const writableCalendars = useMemo(
    () => calendars.filter((calendar) => !calendar.readOnly),
    [calendars],
  );
  const visibleCalendarIds = useMemo(
    () => new Set(calendarGroups.flatMap((group) =>
      group.visible ? group.calendars.filter((calendar) => calendar.visible).map((calendar) => calendar.id) : [],
    )),
    [calendarGroups],
  );
  const visibleEvents = useMemo(
    () => [...events, ...SINGAPORE_HOLIDAY_EVENTS]
      .filter((event) => visibleCalendarIds.has(event.calendarId)),
    [events, visibleCalendarIds],
  );
  const displayedEvents = useMemo(
    () => gesturePreview
      ? visibleEvents.map((event) => event.id === gesturePreview.event.id ? gesturePreview.event : event)
      : visibleEvents,
    [gesturePreview, visibleEvents],
  );
  const title = view === "week" ? getWeekTitle(weekDays) : monthFormatter.format(selectedDate);

  useEffect(() => {
    try {
      setEvents(loadEvents());
    } catch (error) {
      setStorageError(`Saved events could not be loaded. ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      setCalendarGroups(loadCalendarGroups());
    } catch (error) {
      setStorageError(`Calendar groups could not be loaded. ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      setTheme(loadTheme());
    } catch (error) {
      setThemeError(`Your saved theme could not be loaded. ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      setShowWeekends(loadShowWeekends());
    } catch (error) {
      setStorageError(`Weekend visibility could not be loaded. ${error instanceof Error ? error.message : String(error)}`);
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (view !== "month" || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      setMonthEventCapacities((current) => {
        let changed = false;
        const next = { ...current };
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.date;
          if (!key) continue;
          const capacity = Math.floor((entry.contentRect.height + 3) / 22);
          if (next[key] !== capacity) {
            next[key] = capacity;
            changed = true;
          }
        }
        return changed ? next : current;
      });
    });
    monthEventListRefs.current.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [selectedDate, view]);

  useLayoutEffect(() => {
    if (!moreEventsDate) return;
    const updatePosition = () => {
      const anchor = moreEventsTriggerRef.current?.getBoundingClientRect();
      const popover = moreEventsPopoverRef.current;
      if (anchor && popover) setMoreEventsPosition(getPopoverPosition(anchor, popover));
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [moreEventsDate]);

  useEffect(() => {
    if (!moreEventsDate) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)
        || moreEventsTriggerRef.current?.contains(target)
        || moreEventsPopoverRef.current?.contains(target)) return;
      setMoreEventsDate(null);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setMoreEventsDate(null);
      moreEventsTriggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [moreEventsDate]);

  useEffect(() => {
    if (!readOnlyEvent) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setReadOnlyEvent(null);
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [readOnlyEvent]);

  useEffect(() => {
    function cancelGestureOnEscape(event: KeyboardEvent) {
      const gesture = gestureRef.current;
      if (event.key !== "Escape" || !gesture) return;
      event.preventDefault();
      gestureRef.current = null;
      setGesturePreview(null);
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      if (gesture.captureTarget.hasPointerCapture(gesture.pointerId)) {
        gesture.captureTarget.releasePointerCapture(gesture.pointerId);
      }
    }

    window.addEventListener("keydown", cancelGestureOnEscape);
    return () => window.removeEventListener("keydown", cancelGestureOnEscape);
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
    setGroupDraft(null);
    setCalendarDraft(null);
    setGroupToDelete(null);
    const startDate = formatDateKey(date);
    const activeCalendar = calendarGroups
      .filter((group) => group.visible)
      .flatMap((group) => group.calendars)
      .find((calendar) => calendar.visible && !calendar.readOnly)
      ?? writableCalendars[0];
    setDraft({
      title: "",
      startDate,
      ...dateTimeAfterMinutes(startDate, time, 60),
      startTime: time,
      allDay: false,
      calendarId: activeCalendar?.id ?? "personal",
      color: activeCalendar?.color ?? "sage",
      location: "",
      link: "",
      notes: "",
    });
  }

  function openEvent(event: CalendarEvent) {
    if (getCalendar(event.calendarId)?.readOnly) return;
    setFormError("");
    setDraft({ ...event });
  }

  function getCalendar(calendarId: string) {
    return calendars.find((calendar) => calendar.id === calendarId);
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

  function persistCalendarGroups(nextGroups: CalendarGroup[]) {
    try {
      saveCalendarGroups(nextGroups);
      setCalendarGroups(nextGroups);
      setStorageError("");
      return true;
    } catch (error) {
      setStorageError(`Calendar changes could not be saved. ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  function saveGroupDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!groupDraft || !groupDraft.name.trim()) return;
    const nextGroups = groupDraft.id
      ? calendarGroups.map((group) => group.id === groupDraft.id
        ? {
          ...group,
          name: groupDraft.name.trim(),
          color: groupDraft.color,
          calendars: group.calendars.map((calendar) => ({ ...calendar, color: groupDraft.color })),
        }
        : group)
      : [...calendarGroups, {
        id: crypto.randomUUID(),
        name: groupDraft.name.trim(),
        color: groupDraft.color,
        visible: true,
        readOnly: false,
        calendars: [{
          id: crypto.randomUUID(),
          name: `${groupDraft.name.trim()} calendar`,
          color: groupDraft.color,
          visible: true,
          readOnly: false,
        }],
      }];
    if (persistCalendarGroups(nextGroups)) setGroupDraft(null);
  }

  function saveCalendarDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!calendarDraft || !calendarDraft.name.trim()) return;
    const group = calendarGroups.find((item) => item.id === calendarDraft.groupId);
    if (!group || group.readOnly) return;
    const nextGroups = calendarGroups.map((item) => item.id === group.id
      ? {
        ...item,
        calendars: [...item.calendars, {
          id: crypto.randomUUID(),
          name: calendarDraft.name.trim(),
          color: group.color,
          visible: true,
          readOnly: false,
        }],
      }
      : item);
    if (persistCalendarGroups(nextGroups)) setCalendarDraft(null);
  }

  function toggleGroupVisibility(groupId: string, visible: boolean) {
    persistCalendarGroups(calendarGroups.map((group) => group.id === groupId ? { ...group, visible } : group));
  }

  function toggleCalendarVisibility(groupId: string, calendarId: string, visible: boolean) {
    persistCalendarGroups(calendarGroups.map((group) => group.id === groupId
      ? {
        ...group,
        calendars: group.calendars.map((calendar) => calendar.id === calendarId
          ? { ...calendar, visible }
          : calendar),
      }
      : group));
  }

  function removeGroup() {
    if (!groupToDelete || groupToDelete.readOnly) return;
    const calendarIds = new Set(groupToDelete.calendars.map((calendar) => calendar.id));
    if (!writableCalendars.some((calendar) => !calendarIds.has(calendar.id))) {
      setStorageError("Keep at least one editable calendar before deleting this group.");
      return;
    }
    const nextEvents = events.filter((event) => !calendarIds.has(event.calendarId));
    const nextGroups = calendarGroups.filter((group) => group.id !== groupToDelete.id);
    try {
      saveEvents(nextEvents);
      saveCalendarGroups(nextGroups);
      setEvents(nextEvents);
      setCalendarGroups(nextGroups);
      setStorageError("");
      setGroupToDelete(null);
    } catch (error) {
      try {
        saveEvents(events);
        saveCalendarGroups(calendarGroups);
      } catch (rollbackError) {
        setStorageError(`Calendar deletion failed. ${error instanceof Error ? error.message : String(error)} The previous data could not be fully restored: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
        return;
      }
      setStorageError(`Calendar deletion failed. ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const savedEvent: CalendarEvent = {
      id: draft.id ?? crypto.randomUUID(),
      title: draft.title.trim(),
      startDate: draft.startDate,
      endDate: draft.endDate,
      startTime: draft.allDay ? "" : draft.startTime,
      endTime: draft.allDay ? "" : draft.endTime,
      allDay: draft.allDay,
      calendarId: draft.calendarId,
      color: draft.color,
      location: draft.location.trim(),
      link: draft.link.trim(),
      notes: draft.notes.trim(),
    };
    const linkError = getEventLinkError(savedEvent.link);
    if (linkError) {
      setFormError(linkError);
      return;
    }
    const rangeError = getEventRangeError(savedEvent);
    if (rangeError) {
      setFormError(rangeError);
      return;
    }
    let nextEvents: CalendarEvent[];
    if (!writableCalendars.some((calendar) => calendar.id === savedEvent.calendarId)) {
      setFormError("Choose a calendar that can be edited.");
      return;
    }
    try {
      nextEvents = upsertEvent(events, savedEvent);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
      return;
    }
    if (persist(nextEvents)) {
      const date = parseDateKey(savedEvent.startDate);
      setSelectedDate(date);
      setMiniMonth(new Date(date.getFullYear(), date.getMonth(), 1));
      setDraft(null);
    }
  }

  function removeDraftEvent() {
    if (!draft?.id || getCalendar(draft.calendarId)?.readOnly) return;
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

  function changeWeekendVisibility(visible: boolean) {
    setShowWeekends(visible);
    try {
      saveShowWeekends(visible);
      setStorageError("");
    } catch (error) {
      setStorageError(`Weekend visibility could not be saved. ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function eventsForDate(date: Date) {
    const key = formatDateKey(date);
    return displayedEvents
      .filter((event) => event.startDate <= key && event.endDate >= key)
      .sort((left, right) => left.startTime.localeCompare(right.startTime));
  }

  function eventDateTimeLabel(event: CalendarEvent) {
    const startDate = parseDateKey(event.startDate);
    const endDate = parseDateKey(event.endDate);
    const startLabel = eventDateFormatter.format(startDate);
    const endLabel = eventDateFormatter.format(endDate);
    if (event.allDay) {
      return event.startDate === event.endDate
        ? `${startLabel} · All day`
        : `${startLabel} – ${endLabel} · All day`;
    }
    if (event.startDate === event.endDate) {
      return `${startLabel} · ${formatTime(event.startTime)} – ${formatTime(event.endTime)}`;
    }
    return `${startLabel} ${formatTime(event.startTime)} – ${endLabel} ${formatTime(event.endTime)}`;
  }

  function renderMoreEventsPopover() {
    if (!moreEventsDate) return null;
    const dayEvents = eventsForDate(moreEventsDate);
    return createPortal(
      <div
        className="more-events-popover"
        data-theme={theme}
        role="dialog"
        aria-label={`Events for ${longDateFormatter.format(moreEventsDate)}`}
        ref={moreEventsPopoverRef}
        style={moreEventsPosition}
      >
        <div className="more-events-heading">
          <strong>{longDateFormatter.format(moreEventsDate)}</strong>
          <button
            className="icon-button"
            type="button"
            aria-label="Close day events"
            onClick={() => {
              setMoreEventsDate(null);
              moreEventsTriggerRef.current?.focus();
            }}
          >
            ×
          </button>
        </div>
        <div className="more-events-list">
          {dayEvents.map((event) => {
            const readOnly = getCalendar(event.calendarId)?.readOnly ?? false;
            return (
              <button
                className="more-event-item"
                type="button"
                key={event.id}
                data-color={event.color}
                aria-label={`${event.title}, ${eventDateTimeLabel(event)}${readOnly ? ", read-only" : ""}`}
                onClick={() => {
                  setMoreEventsDate(null);
                  if (readOnly) {
                    setReadOnlyEvent(event);
                  } else {
                    openEvent(event);
                  }
                }}
              >
                <span className="more-event-color" aria-hidden="true" />
                <span className="more-event-copy">
                  <strong>{event.title}</strong>
                  <span>{eventDateTimeLabel(event)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>,
      document.body,
    );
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
    const originPointerDate = formatDateKey(date);
    const originDate = event?.startDate ?? originPointerDate;
    const grid = timelineRef.current?.querySelector<HTMLElement>(".schedule-grid");
    const originPointerMinute = grid ? minuteAtPointer(pointer.clientY, grid) : 0;
    const originStart = event
      ? (event.allDay ? 0 : minuteFromTime(event.startTime))
      : originPointerMinute;
    const topRow = event ? event.allDay || isLongTimedEvent(event) : false;
    gestureRef.current = {
      kind,
      pointerId: pointer.pointerId,
      originDate,
      originPointerDate,
      originStart,
      pointerOffset: dayDifference(originDate, originPointerDate) * 1440
        + originPointerMinute - originStart,
      topRow,
      initialX: pointer.clientX,
      initialY: pointer.clientY,
      captureTarget: pointer.currentTarget,
      event,
    };
  }

  function minuteAtPointer(clientY: number, grid: HTMLElement) {
    return clamp(Math.round((clientY - grid.getBoundingClientRect().top) / 15) * 15, 0, 1425);
  }

  function autoScrollAtPointer(pointer: ReactPointerEvent<HTMLDivElement>) {
    const scroll = timelineRef.current;
    if (!scroll) return;
    const bounds = scroll.getBoundingClientRect();
    const edgeSize = 42;
    if (pointer.clientY < bounds.top + edgeSize) {
      scroll.scrollTop -= 18;
    } else if (pointer.clientY > bounds.bottom - edgeSize) {
      scroll.scrollTop += 18;
    }
    if (pointer.clientX < bounds.left + edgeSize) {
      scroll.scrollLeft -= 18;
    } else if (pointer.clientX > bounds.right - edgeSize) {
      scroll.scrollLeft += 18;
    }
  }

  function getGestureEvent(gesture: EventGesture, pointer: ReactPointerEvent<HTMLDivElement>, grid: HTMLElement) {
    if (!gesture.event) return null;
    const event = gesture.event;
    const targetDate = dateAtPointer(pointer.clientX, grid);
    const targetMinute = minuteAtPointer(pointer.clientY, grid);

    if (gesture.kind === "move") {
      if (event.allDay || gesture.topRow) {
        const dayShift = dayDifference(gesture.originPointerDate, targetDate);
        return shiftEventDates(event, dayShift);
      }

      const absoluteStart = dayDifference(gesture.originPointerDate, targetDate) * 1440
        + targetMinute - gesture.pointerOffset;
      const snappedStart = Math.round(absoluteStart / 15) * 15;
      const startDayShift = Math.floor(snappedStart / 1440);
      const startDate = formatDateKey(shiftDate(parseDateKey(gesture.originPointerDate), startDayShift));
      const startTime = timeFromMinutes(snappedStart - startDayShift * 1440);
      return moveTimedEvent(event, startDate, startTime);
    }

    if (event.allDay) {
      return resizeAllDayEvent(event, targetDate);
    }

    if (gesture.topRow) {
      return resizeTimedEvent(event, targetDate, event.endTime);
    }

    return resizeTimedEvent(event, targetDate, timeFromMinutes(targetMinute));
  }

  function handleGestureMove(pointer: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== pointer.pointerId || !gesture.event) return;
    const moved = Math.abs(pointer.clientX - gesture.initialX) > 5
      || Math.abs(pointer.clientY - gesture.initialY) > 5;
    if (!moved) return;
    autoScrollAtPointer(pointer);
    const grid = pointer.currentTarget.querySelector<HTMLElement>(".schedule-grid");
    if (!grid) return;
    const event = getGestureEvent(gesture, pointer, grid);
    if (!event) return;
    setGesturePreview({
      event,
      pointerX: pointer.clientX,
      pointerY: pointer.clientY,
      durationMinutes: event.allDay
        ? (dayDifference(event.startDate, event.endDate) + 1) * 1440
        : getTimedEventDurationMinutes(event),
    });
  }

  function handleGestureEnd(pointer: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== pointer.pointerId) return;
    gestureRef.current = null;
    const moved = Math.abs(pointer.clientX - gesture.initialX) > 5 || Math.abs(pointer.clientY - gesture.initialY) > 5;
    const grid = pointer.currentTarget.querySelector<HTMLElement>(".schedule-grid");
    if (!grid) {
      setGesturePreview(null);
      return;
    }
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);

    if (gesture.kind === "create") {
      const minute = minuteAtPointer(pointer.clientY, grid);
      const start = moved ? Math.min(gesture.originStart, minute) : gesture.originStart;
      const end = moved ? Math.max(gesture.originStart, minute) : start;
      const duration = moved
        ? clamp(end - start, 15, 1440 - start)
        : Math.min(60, 1440 - start);
      const date = parseDateKey(gesture.originDate);
      openNewEvent(date, timeFromMinutes(start));
      setDraft((current) => current
        ? { ...current, ...dateTimeAfterMinutes(current.startDate, current.startTime, duration) }
        : current);
      return;
    }
    if (!gesture.event) {
      setGesturePreview(null);
      return;
    }
    if (!moved) {
      setGesturePreview(null);
      openEvent(gesture.event);
      return;
    }

    const updatedEvent = getGestureEvent(gesture, pointer, grid);
    setGesturePreview(null);
    if (!updatedEvent) return;
    const rangeError = getEventRangeError(updatedEvent);
    if (rangeError) {
      setStorageError(`The event was not moved. ${rangeError}`);
      return;
    }
    try {
      persist(upsertEvent(events, updatedEvent));
    } catch (error) {
      setStorageError(`The event was not moved. ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function dateAtPointer(clientX: number, grid: HTMLElement) {
    const rect = grid.getBoundingClientRect();
    const timeAxis = grid.querySelector<HTMLElement>(".time-axis");
    if (!timeAxis) throw new Error("The week grid is missing its time axis.");
    const dayStart = timeAxis.getBoundingClientRect().right;
    const dayWidth = (rect.right - dayStart) / visibleWeekDays.length;
    const dayIndex = clamp(Math.floor((clientX - dayStart) / dayWidth), 0, visibleWeekDays.length - 1);
    return formatDateKey(visibleWeekDays[dayIndex]);
  }

  function renderEventButton(
    event: CalendarEvent,
    className: string,
    date: Date,
    draggable = false,
    style?: CSSProperties,
    timeLabel?: string,
    sourceEvent: CalendarEvent = event,
    rangeSegmentEnds = true,
  ) {
    const readOnly = getCalendar(sourceEvent.calendarId)?.readOnly ?? false;
    const isPreview = gesturePreview?.event.id === sourceEvent.id;
    const canDrag = draggable && !readOnly && !isPreview;
    const rangeEvent = sourceEvent.allDay || isLongTimedEvent(sourceEvent);
    const canResize = canDrag
      && (rangeEvent ? rangeSegmentEnds : formatDateKey(date) === sourceEvent.endDate);
    const resolvedClassName = `${className}${isPreview ? " is-gesture-preview" : ""}`;
    return (
      <button
        className={resolvedClassName}
        key={sourceEvent.id}
        type="button"
        data-color={sourceEvent.color}
        style={style}
        disabled={readOnly}
        onClick={() => {
          if (suppressClickRef.current || readOnly || isPreview) return;
          openEvent(sourceEvent);
        }}
        onPointerDown={canDrag ? (pointer) => beginGesture(pointer, "move", date, sourceEvent) : undefined}
        aria-label={`${readOnly ? "Read-only" : "Edit"} ${sourceEvent.title}${sourceEvent.allDay ? ", all day" : ` from ${formatTime(sourceEvent.startTime)} to ${formatTime(sourceEvent.endTime)}`}`}
      >
        <span className="event-chip-title">{sourceEvent.title}</span>
        {!sourceEvent.allDay && (
          <span className="event-chip-time">
            {timeLabel ?? formatTime(event.startTime)}
          </span>
        )}
        {canResize && (rangeEvent
          ? (
            <span
              className="event-range-resize-handle"
              role="presentation"
              onPointerDown={(pointer) => beginGesture(pointer, "resize", date, sourceEvent)}
              aria-hidden="true"
            />
          )
          : (
            <span
              className="event-resize-handle"
              role="presentation"
              onPointerDown={(pointer) => beginGesture(pointer, "resize", date, sourceEvent)}
              aria-hidden="true"
            />
          ))}
      </button>
    );
  }

  function renderCalendarGroups() {
    return (
      <section className="calendar-groups" aria-label="Calendar groups">
        <div className="calendar-groups-heading">
          <span className="sidebar-section-title">Calendars</span>
          <button
            className="icon-button calendar-add-button"
            type="button"
            aria-label="Create calendar group"
            title="Create calendar group"
            onClick={() => {
              setDraft(null);
              setCalendarDraft(null);
              setGroupToDelete(null);
              setFormError("");
              setGroupDraft({ name: "", color: "sage" });
            }}
          >
            +
          </button>
        </div>
        {calendarGroups.map((group) => {
          const groupCalendarIds = new Set(group.calendars.map((calendar) => calendar.id));
          const hasWritableCalendarOutsideGroup = writableCalendars.some((calendar) => !groupCalendarIds.has(calendar.id));
          return (
            <div className="calendar-group" key={group.id}>
              <div className="calendar-group-heading">
                <label className="calendar-group-toggle">
                  <input
                    type="checkbox"
                    checked={group.visible}
                    onChange={(event) => toggleGroupVisibility(group.id, event.target.checked)}
                    aria-label={`Show ${group.name}`}
                  />
                  <span className={`calendar-color-dot color-${group.color}`} />
                  <span className="calendar-group-name">{group.name}</span>
                </label>
                {!group.readOnly && (
                  <span className="calendar-group-actions">
                    <button
                      className="icon-button calendar-action-button"
                      type="button"
                      aria-label={`Edit ${group.name}`}
                      onClick={() => {
                        setDraft(null);
                        setCalendarDraft(null);
                        setGroupToDelete(null);
                        setFormError("");
                        setGroupDraft({ id: group.id, name: group.name, color: group.color });
                      }}
                    >
                      ⋯
                    </button>
                    <button
                      className="icon-button calendar-action-button"
                      type="button"
                      aria-label={`Delete ${group.name}`}
                      disabled={!hasWritableCalendarOutsideGroup}
                      title={hasWritableCalendarOutsideGroup ? "Delete group" : "Keep at least one editable calendar"}
                      onClick={() => {
                        setDraft(null);
                        setGroupDraft(null);
                        setCalendarDraft(null);
                        setGroupToDelete(group);
                      }}
                    >
                      ×
                    </button>
                  </span>
                )}
              </div>
              <div className="calendar-group-calendars">
                {group.calendars.map((calendar) => (
                  <label className="calendar-item" key={calendar.id}>
                    <input
                      type="checkbox"
                      checked={calendar.visible}
                      onChange={(event) => toggleCalendarVisibility(group.id, calendar.id, event.target.checked)}
                      aria-label={`Show ${calendar.name}`}
                    />
                    <span className={`calendar-color-dot color-${calendar.color}`} />
                    <span className="calendar-item-name">{calendar.name}</span>
                    {calendar.readOnly && <span className="calendar-read-only">Read-only</span>}
                  </label>
                ))}
                {!group.readOnly && (
                  <button
                    className="calendar-add-link"
                    type="button"
                    onClick={() => {
                      setDraft(null);
                      setGroupDraft(null);
                      setGroupToDelete(null);
                      setFormError("");
                      setCalendarDraft({ groupId: group.id, name: "" });
                    }}
                  >
                    + Add calendar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>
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
    const allDayEvents = displayedEvents.filter((event) => event.allDay || isLongTimedEvent(event));
    const visibleDayColumns = new Map(visibleWeekDays.map((date, index) => [formatDateKey(date), index]));
    const occupiedColumns: number[][] = [];
    const allDaySegments = getDateSegments(allDayEvents, weekDays).flatMap((segment) => {
      const columns = weekDays
        .slice(segment.startColumn, segment.endColumn + 1)
        .map((date) => visibleDayColumns.get(formatDateKey(date)))
        .filter((column): column is number => column !== undefined);
      if (columns.length === 0) return [];
      const startColumn = columns[0];
      const endColumn = columns[columns.length - 1];
      let row = 0;
      while (occupiedColumns[row]?.some((column) => column >= startColumn && column <= endColumn)) row += 1;
      if (!occupiedColumns[row]) occupiedColumns[row] = [];
      for (let column = startColumn; column <= endColumn; column += 1) {
        occupiedColumns[row].push(column);
      }
      return [{ ...segment, startColumn, endColumn, row }];
    });
    const allDayRows = Math.max(1, ...allDaySegments.map((segment) => segment.row + 1));
    return (
      <div
        className={`week-view ${showWeekends ? "" : "weekdays-only"}`}
        onPointerMove={handleGestureMove}
        onPointerUp={handleGestureEnd}
      >
        <div
          className="week-header"
          ref={weekHeaderRef}
          onScroll={(event) => {
            if (timelineRef.current) timelineRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }}
        >
          <div className="week-gutter" />
          {visibleWeekDays.map((date) => {
            const key = formatDateKey(date);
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
              </div>
            );
          })}
          <div
            className="week-gutter week-all-day-gutter"
            style={{ gridRow: 2 }}
          />
          <div
            className="week-all-day-grid"
            style={{ gridTemplateRows: `repeat(${allDayRows}, 22px)` }}
            aria-label="All-day and multi-day events"
          >
            {allDaySegments.map((segment) => renderEventButton(
              segment.event,
              [
                "event-chip",
                "all-day-chip",
                segment.continuesBefore ? "continues-before" : "",
                segment.continuesAfter ? "continues-after" : "",
              ].filter(Boolean).join(" "),
              visibleWeekDays[segment.startColumn],
              true,
              {
                gridColumn: `${segment.startColumn + 1} / ${segment.endColumn + 2}`,
                gridRow: segment.row + 1,
              },
              segment.event.allDay
                ? undefined
                : `${formatTime(segment.event.startTime)} – ${formatTime(segment.event.endTime)}`,
              segment.event,
              !segment.continuesAfter,
            ))}
          </div>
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
            {visibleWeekDays.map((date) => {
              const key = formatDateKey(date);
              const dayEvents = eventsForDate(date)
                .filter((event) => !event.allDay && !isLongTimedEvent(event))
                .map((event) => {
                  const segment = getTimedEventSegment(event, key);
                  if (!segment) return null;
                  return {
                    ...event,
                    startTime: timeFromMinutes(segment.startMinute),
                    endTime: timeFromMinutes(segment.endMinute),
                  };
                })
                .filter((event): event is CalendarEvent => event !== null);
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
                    const sourceEvent = eventsForDate(date).find((item) => item.id === event.id);
                    if (!sourceEvent) return null;
                    const [hour, minute] = event.startTime.split(":").map(Number);
                    const duration = minuteFromTime(event.endTime) - minuteFromTime(event.startTime);
                    return (
                      <div
                        className="timed-event-position"
                        key={event.id}
                        style={{
                          top: `${hour * 60 + minute}px`,
                          height: `${duration}px`,
                          left: `${column * 100 / columns}%`,
                          width: `${100 / columns}%`,
                        }}
                      >
                        {renderEventButton(
                          event,
                          "event-chip timed-event",
                          date,
                          true,
                          undefined,
                          formatTime(event.startTime),
                          sourceEvent,
                        )}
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
        {gesturePreview && (
          <div
            className="gesture-live-label"
            role="status"
            aria-live="polite"
            style={{
              left: `${Math.max(8, Math.min(gesturePreview.pointerX + 14, window.innerWidth - 300))}px`,
              top: `${Math.max(8, gesturePreview.pointerY - 38)}px`,
            }}
          >
            {gesturePreview.event.allDay
              ? `All day · ${formatDuration(gesturePreview.durationMinutes)}`
              : `${eventDateFormatter.format(parseDateKey(gesturePreview.event.startDate))} ${formatTime(gesturePreview.event.startTime)} – ${eventDateFormatter.format(parseDateKey(gesturePreview.event.endDate))} ${formatTime(gesturePreview.event.endTime)} · ${formatDuration(gesturePreview.durationMinutes)}`}
          </div>
        )}
      </div>
    );
  }

  function renderMonthView() {
    const monthDays = getMonthGrid(selectedDate.getFullYear(), selectedDate.getMonth());
    const monthEvents = displayedEvents.filter((event) => event.allDay || isLongTimedEvent(event));
    const monthSegments = getDateSegments(monthEvents, monthDays);
    return (
      <div className="month-view">
        <div className="month-weekdays">
          {weekdays.map((day) => <div className="month-weekday" key={day}>{day}</div>)}
        </div>
        <div className="month-grid" role="grid" aria-label={monthFormatter.format(selectedDate)}>
          {Array.from({ length: 6 }, (_, weekIndex) => {
            const weekDates = monthDays.slice(weekIndex * 7, weekIndex * 7 + 7);
            const weekSegments = monthSegments.filter((segment) => segment.weekIndex === weekIndex);
            return (
              <div className="month-week-row" key={formatDateKey(weekDates[0])}>
                {weekDates.map((date, columnIndex) => {
                  const key = formatDateKey(date);
                  const spanningRows = weekSegments.reduce(
                    (count, segment) => segment.startColumn <= columnIndex && segment.endColumn >= columnIndex
                      ? Math.max(count, segment.row + 1)
                      : count,
                    0,
                  );
                  const dayEvents = eventsForDate(date)
                    .filter((event) => !event.allDay && !isLongTimedEvent(event))
                    .map((event) => {
                      const segment = getTimedEventSegment(event, key);
                      return segment ? {
                        displayEvent: {
                          ...event,
                          startTime: timeFromMinutes(segment.startMinute),
                          endTime: timeFromMinutes(segment.endMinute),
                        },
                        sourceEvent: event,
                      } : null;
                    })
                    .filter((item): item is { displayEvent: CalendarEvent; sourceEvent: CalendarEvent } => item !== null);
                  const eventDisplay = getMonthEventDisplayCount(
                    dayEvents.length,
                    monthEventCapacities[key] ?? 3,
                  );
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
                      <div
                        className="month-events"
                        data-date={key}
                        ref={(element) => {
                          if (element) monthEventListRefs.current.set(key, element);
                          else monthEventListRefs.current.delete(key);
                        }}
                        style={{ marginTop: `${spanningRows * 20}px` }}
                      >
                        {dayEvents.slice(0, eventDisplay.visibleCount).map((event) =>
                          renderEventButton(
                            event.displayEvent,
                            "event-chip month-event",
                            date,
                            false,
                            undefined,
                            formatTime(event.displayEvent.startTime),
                            event.sourceEvent,
                          ),
                        )}
                        {eventDisplay.hiddenCount > 0 && (
                          <button
                            className="more-events"
                            type="button"
                            aria-label={`Show ${eventDisplay.hiddenCount} more events for ${longDateFormatter.format(date)}`}
                            onClick={(event) => {
                              moreEventsTriggerRef.current = event.currentTarget;
                              setMoreEventsDate(date);
                            }}
                          >
                            +{eventDisplay.hiddenCount} more
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="month-span-layer" aria-label="All-day and multi-day events">
                  {weekSegments.map((segment) => renderEventButton(
                    segment.event,
                    [
                      "event-chip",
                      "month-event",
                      "month-span-event",
                      segment.event.allDay ? "month-all-day" : "",
                      segment.continuesBefore ? "continues-before" : "",
                      segment.continuesAfter ? "continues-after" : "",
                    ].filter(Boolean).join(" "),
                    parseDateKey(segment.event.startDate),
                    false,
                    {
                      gridColumn: `${segment.startColumn + 1} / ${segment.endColumn + 2}`,
                      gridRow: segment.row + 1,
                    },
                  ))}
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
            <span className="sidebar-label">Daymark</span>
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
          <span className="sidebar-label">Create event</span>
        </button>

        <div
          className="sidebar-expandable"
          aria-hidden={sidebarCollapsed}
          inert={sidebarCollapsed}
        >
          {renderMiniCalendar()}
          {renderCalendarGroups()}
        </div>
        <div
          className="sidebar-note sidebar-expandable"
          aria-hidden={sidebarCollapsed}
          inert={sidebarCollapsed}
        >
          <span className="note-dot" />
          <span>Make room for what matters.</span>
        </div>
      </aside>

      <main className={`main-panel ${view === "month" ? "month-mode" : ""}`}>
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
            {view === "week" && (
              <label className="weekends-toggle">
                <input
                  type="checkbox"
                  checked={showWeekends}
                  onChange={(event) => changeWeekendVisibility(event.target.checked)}
                />
                Show weekends
              </label>
            )}
            <button
              className="icon-button theme-toggle"
              type="button"
              onClick={() => changeTheme(theme === "light" ? "dark" : "light")}
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light"
                ? <Moon aria-hidden="true" size={18} />
                : <Sun aria-hidden="true" size={18} />}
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

      {renderMoreEventsPopover()}

      <Dialog open={Boolean(draft)} onOpenChange={(open) => { if (!open) setDraft(null); }}>
        {draft && (
          <DialogContent
            ref={setEventDialogContainer}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) {
                event.preventDefault();
                setDraft(null);
              }
            }}
          >
            <section
              className="event-panel event-dialog-panel"
              data-theme={theme}
              aria-label={draft.id ? "Edit event" : "Create event"}
            >
              <form onSubmit={saveDraft}>
                <div className="dialog-heading">
                  <div>
                    <span className="eyebrow">{draft.id ? "UPDATE YOUR PLAN" : "MAKE A PLAN"}</span>
                    <DialogTitle>{draft.id ? "Edit event" : "New event"}</DialogTitle>
                    <DialogDescription className="sr-only">
                      Add event details and save them to your calendar.
                    </DialogDescription>
                  </div>
                  <Button
                    className="icon-button close-dialog"
                    variant="ghost"
                    size="icon"
                    type="button"
                    onClick={() => setDraft(null)}
                    aria-label="Close event panel"
                  >
                    <X aria-hidden="true" />
                  </Button>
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
                <label className="field-label" htmlFor="event-calendar">Calendar</label>
                <select
                  id="event-calendar"
                  name="calendarId"
                  value={draft.calendarId}
                  onChange={(event) => {
                    const calendar = writableCalendars.find((item) => item.id === event.target.value);
                    setDraft({
                      ...draft,
                      calendarId: event.target.value,
                      color: calendar?.color ?? draft.color,
                    });
                  }}
                  required
                >
                  {writableCalendars.map((calendar) => (
                    <option key={calendar.id} value={calendar.id}>
                      {calendar.name}{calendar.visible ? "" : " (hidden)"}
                    </option>
                  ))}
                </select>
                <div className="field-row date-field-row">
                  <div>
                    <label className="field-label" htmlFor="event-start-date">Start date</label>
                    <DatePickerField
                      id="event-start-date"
                      name="startDate"
                      value={draft.startDate}
                      label="Start date"
                      theme={theme}
                      portalContainer={eventDialogContainer}
                      onChange={(startDate) => setDraft({
                        ...draft,
                        startDate,
                        endDate: dateFromInput(startDate) && draft.endDate < startDate ? startDate : draft.endDate,
                      })}
                      required
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="event-end-date">End date</label>
                    <DatePickerField
                      id="event-end-date"
                      name="endDate"
                      value={draft.endDate}
                      label="End date"
                      theme={theme}
                      portalContainer={eventDialogContainer}
                      minDate={dateFromInput(draft.startDate) ? draft.startDate : undefined}
                      onChange={(endDate) => setDraft({ ...draft, endDate })}
                      required
                    />
                  </div>
                </div>
                <div className="field-row">
                  <label className="all-day-field">
                    <input
                      type="checkbox"
                      checked={draft.allDay}
                      onChange={(event) => setDraft({
                        ...draft,
                        allDay: event.target.checked,
                        startTime: event.target.checked ? "" : draft.startTime || "09:00",
                        endTime: event.target.checked ? "" : draft.endTime || "10:00",
                      })}
                    />
                    All day
                  </label>
                </div>
                {!draft.allDay && (
                  <div className="field-row">
                    <div>
                      <label className="field-label" htmlFor="event-start-time">Start time</label>
                      <input
                        id="event-start-time"
                        name="startTime"
                        type="time"
                        value={draft.startTime}
                        onChange={(event) => setDraft({ ...draft, startTime: event.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="event-end-time">End time</label>
                      <input
                        id="event-end-time"
                        name="endTime"
                        type="time"
                        value={draft.endTime}
                        onChange={(event) => setDraft({ ...draft, endTime: event.target.value })}
                        required
                      />
                    </div>
                  </div>
                )}
                <label className="field-label" htmlFor="event-location">Location <span className="optional">(optional)</span></label>
                <input
                  id="event-location"
                  name="location"
                  type="text"
                  value={draft.location}
                  onChange={(event) => setDraft({ ...draft, location: event.target.value })}
                  maxLength={200}
                  placeholder="Add a place"
                />
                <label className="field-label" htmlFor="event-link">Link <span className="optional">(optional)</span></label>
                <input
                  id="event-link"
                  name="link"
                  type="url"
                  value={draft.link}
                  onChange={(event) => setDraft({ ...draft, link: event.target.value })}
                  maxLength={2048}
                  placeholder="https://"
                />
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
                  {draft.id && (
                    <Button className="delete-button" variant="destructive" size="sm" type="button" onClick={removeDraftEvent}>
                      Delete event
                    </Button>
                  )}
                  <span className="action-spacer" />
                  <Button className="cancel-button" variant="outline" size="sm" type="button" onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                  <Button className="save-button" size="sm" type="submit">
                    {draft.id ? "Save changes" : "Save event"}
                  </Button>
                </div>
              </form>
            </section>
          </DialogContent>
        )}
      </Dialog>
      {readOnlyEvent && (
        <aside className="event-panel read-only-event-panel" role="dialog" aria-label="Event details">
          <div className="dialog-heading">
            <div>
              <span className="eyebrow">EVENT DETAILS</span>
              <h2>{readOnlyEvent.title}</h2>
            </div>
            <button className="icon-button close-dialog" type="button" onClick={() => setReadOnlyEvent(null)} aria-label="Close event details">×</button>
          </div>
          <dl className="event-details">
            <div>
              <dt>Date and time</dt>
              <dd>{eventDateTimeLabel(readOnlyEvent)}</dd>
            </div>
            <div>
              <dt>Calendar</dt>
              <dd>{getCalendar(readOnlyEvent.calendarId)?.name ?? "Calendar"}</dd>
            </div>
            {readOnlyEvent.location && (
              <div>
                <dt>Location</dt>
                <dd>{readOnlyEvent.location}</dd>
              </div>
            )}
            {readOnlyEvent.link && (
              <div>
                <dt>Link</dt>
                <dd><a href={readOnlyEvent.link} target="_blank" rel="noreferrer">{readOnlyEvent.link}</a></dd>
              </div>
            )}
            {readOnlyEvent.notes && (
              <div>
                <dt>Notes</dt>
                <dd>{readOnlyEvent.notes}</dd>
              </div>
            )}
          </dl>
          <div className="dialog-actions">
            <span className="action-spacer" />
            <button className="cancel-button" type="button" onClick={() => setReadOnlyEvent(null)}>Close</button>
          </div>
        </aside>
      )}
      {groupDraft && (
        <aside className="event-panel" aria-label={groupDraft.id ? "Edit calendar group" : "Create calendar group"}>
          <form onSubmit={saveGroupDraft}>
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">CALENDAR ORGANIZATION</span>
                <h2>{groupDraft.id ? "Edit group" : "New group"}</h2>
              </div>
              <button className="icon-button close-dialog" type="button" onClick={() => setGroupDraft(null)} aria-label="Close group panel">×</button>
            </div>
            <label className="field-label" htmlFor="calendar-group-name">Group name</label>
            <input
              id="calendar-group-name"
              name="groupName"
              type="text"
              value={groupDraft.name}
              onChange={(event) => setGroupDraft({ ...groupDraft, name: event.target.value })}
              maxLength={50}
              required
              autoFocus
            />
            <span className="field-label">Group colour</span>
            <div className="color-options" role="group" aria-label="Group colour">
              {EVENT_COLORS.map((color) => (
                <button
                  className={`color-option color-${color} ${groupDraft.color === color ? "selected" : ""}`}
                  type="button"
                  key={color}
                  onClick={() => setGroupDraft({ ...groupDraft, color })}
                  aria-label={`${color} colour`}
                  aria-pressed={groupDraft.color === color}
                />
              ))}
            </div>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <div className="dialog-actions">
              <span className="action-spacer" />
              <button className="cancel-button" type="button" onClick={() => setGroupDraft(null)}>Cancel</button>
              <button className="save-button" type="submit">{groupDraft.id ? "Save group" : "Create group"}</button>
            </div>
          </form>
        </aside>
      )}
      {calendarDraft && (
        <aside className="event-panel" aria-label="Create calendar">
          <form onSubmit={saveCalendarDraft}>
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">CALENDAR ORGANIZATION</span>
                <h2>New calendar</h2>
              </div>
              <button className="icon-button close-dialog" type="button" onClick={() => setCalendarDraft(null)} aria-label="Close calendar panel">×</button>
            </div>
            <label className="field-label" htmlFor="calendar-name">Calendar name</label>
            <input
              id="calendar-name"
              name="calendarName"
              type="text"
              value={calendarDraft.name}
              onChange={(event) => setCalendarDraft({ ...calendarDraft, name: event.target.value })}
              maxLength={50}
              required
              autoFocus
            />
            <p className="calendar-form-note">
              Added to {calendarGroups.find((group) => group.id === calendarDraft.groupId)?.name}.
            </p>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <div className="dialog-actions">
              <span className="action-spacer" />
              <button className="cancel-button" type="button" onClick={() => setCalendarDraft(null)}>Cancel</button>
              <button className="save-button" type="submit">Create calendar</button>
            </div>
          </form>
        </aside>
      )}
      {groupToDelete && (
        <aside className="event-panel" role="alertdialog" aria-modal="true" aria-label={`Delete ${groupToDelete.name}`}>
          <div className="group-delete-panel">
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">REMOVE CALENDAR GROUP</span>
                <h2>Delete {groupToDelete.name}?</h2>
              </div>
              <button className="icon-button close-dialog" type="button" onClick={() => setGroupToDelete(null)} aria-label="Close delete confirmation">×</button>
            </div>
            <p className="calendar-form-note">
              This also permanently deletes {events.filter((event) =>
                groupToDelete.calendars.some((calendar) => calendar.id === event.calendarId),
              ).length} saved event(s) in this group from this device.
            </p>
            <div className="dialog-actions">
              <span className="action-spacer" />
              <button className="cancel-button" type="button" onClick={() => setGroupToDelete(null)}>Cancel</button>
              <button className="delete-button" type="button" onClick={removeGroup}>Delete group and events</button>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}

export default App;
