export const STORAGE_KEY = "simple-calendar.events.v1";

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
    && (event.time === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(event.time));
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
  if (!Array.isArray(events) || !events.every(isValidEvent)) {
    throw new Error("Saved calendar data is invalid.");
  }
  return events;
}

export function saveEvents(events, storage = window.localStorage) {
  if (!Array.isArray(events) || !events.every(isValidEvent)) {
    throw new Error("Cannot save invalid calendar data.");
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(events));
}

export function upsertEvent(events, event) {
  if (!Array.isArray(events) || !isValidEvent(event)) {
    throw new Error("Cannot add an invalid calendar event.");
  }
  return events.some((item) => item.id === event.id)
    ? events.map((item) => item.id === event.id ? event : item)
    : [...events, event];
}

export function deleteEvent(events, eventId) {
  return events.filter((event) => event.id !== eventId);
}
