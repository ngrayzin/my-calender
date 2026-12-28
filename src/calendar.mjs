export const STORAGE_KEY = "simple-calendar.events.v1";
export const THEME_STORAGE_KEY = "simple-calendar.theme.v1";
export const EVENT_COLORS = ["sage", "blue", "violet", "rose", "amber"];

export function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid event date.");
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error("Invalid event date.");
  }
  return date;
}

export function getMonthGrid(year, month) {
  const firstDay = new Date(year, month, 1);
  const gridStart = new Date(year, month, 1 - firstDay.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });
}

export function getWeekGrid(date) {
  const weekStart = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart);
    day.setDate(weekStart.getDate() + index);
    return day;
  });
}

function isValidEvent(event) {
  return event !== null
    && typeof event === "object"
    && typeof event.id === "string"
    && event.id.length > 0
    && typeof event.title === "string"
    && event.title.trim().length > 0
    && typeof event.date === "string"
    && isValidDate(event.date)
    && typeof event.time === "string"
    && (event.time === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(event.time))
    && typeof event.allDay === "boolean"
    && (event.allDay ? event.time === "" : event.time !== "")
    && Number.isInteger(event.duration)
    && event.duration > 0
    && (event.allDay
      ? event.duration === 1440
      : getStartMinute(event.time) + event.duration <= 1440)
    && EVENT_COLORS.includes(event.color)
    && typeof event.notes === "string";
}

function isValidEventList(events) {
  return Array.isArray(events)
    && events.every(isValidEvent)
    && new Set(events.map((event) => event.id)).size === events.length;
}

function normalizeEvent(event) {
  if (event === null || typeof event !== "object") {
    throw new Error("Saved calendar data is invalid.");
  }

  const allDay = event.allDay === undefined ? event.time === "" : event.allDay;
  const time = event.time;
  const startMinute = typeof time === "string" && time !== "" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    ? getStartMinute(time)
    : 0;
  const normalized = {
    ...event,
    allDay,
    duration: event.duration ?? (allDay ? 1440 : Math.max(1, Math.min(60, 1440 - startMinute))),
    color: event.color ?? "sage",
    notes: event.notes ?? "",
  };
  if (!isValidEvent(normalized)) {
    throw new Error("Saved calendar data is invalid.");
  }
  return normalized;
}

function getStartMinute(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function isValidDate(value) {
  try {
    parseDateKey(value);
    return true;
  } catch {
    return false;
  }
}

export function loadEvents(storage = window.localStorage) {
  const stored = storage.getItem(STORAGE_KEY);
  if (stored === null) return [];

  const events = JSON.parse(stored);
  if (!Array.isArray(events)) {
    throw new Error("Saved calendar data is invalid.");
  }
  const normalizedEvents = events.map(normalizeEvent);
  if (!isValidEventList(normalizedEvents)) {
    throw new Error("Saved calendar data is invalid.");
  }
  return normalizedEvents;
}

export function saveEvents(events, storage = window.localStorage) {
  if (!isValidEventList(events)) {
    throw new Error("Cannot save invalid calendar data.");
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(events));
}

export function upsertEvent(events, event) {
  if (!isValidEventList(events) || !isValidEvent(event)) {
    throw new Error("Cannot add an invalid calendar event.");
  }
  return events.some((item) => item.id === event.id)
    ? events.map((item) => item.id === event.id ? event : item)
    : [...events, event];
}

export function deleteEvent(events, eventId) {
  return events.filter((event) => event.id !== eventId);
}

export function loadTheme(storage = window.localStorage) {
  const theme = storage.getItem(THEME_STORAGE_KEY);
  return theme === "dark" ? "dark" : "light";
}

export function saveTheme(theme, storage = window.localStorage) {
  if (theme !== "light" && theme !== "dark") {
    throw new Error("Cannot save an invalid calendar theme.");
  }
  storage.setItem(THEME_STORAGE_KEY, theme);
}

export function layoutTimedEvents(events) {
  const sorted = events
    .map((event) => ({ event, start: getStartMinute(event.time), end: getStartMinute(event.time) + event.duration }))
    .sort((left, right) => left.start - right.start || left.end - right.end);
  const positioned = [];
  let cluster = [];
  let clusterEnd = -1;

  function finishCluster() {
    const columnEnds = [];
    for (const item of cluster) {
      let column = columnEnds.findIndex((end) => end <= item.start);
      if (column === -1) column = columnEnds.length;
      columnEnds[column] = item.end;
      positioned.push({ event: item.event, column, columns: 0 });
    }
    for (const item of positioned.slice(-cluster.length)) item.columns = columnEnds.length;
  }

  for (const item of sorted) {
    if (cluster.length && item.start >= clusterEnd) {
      finishCluster();
      cluster = [];
      clusterEnd = -1;
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  if (cluster.length) finishCluster();
  return positioned;
}
