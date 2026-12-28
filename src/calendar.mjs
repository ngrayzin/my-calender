export const STORAGE_KEY = "simple-calendar.events.v1";
export const THEME_STORAGE_KEY = "simple-calendar.theme.v1";
export const CALENDAR_GROUPS_STORAGE_KEY = "simple-calendar.groups.v1";
export const SHOW_WEEKENDS_STORAGE_KEY = "simple-calendar.showWeekends.v1";
export const EVENT_COLORS = ["sage", "blue", "violet", "rose", "amber"];

const DEFAULT_GROUPS = [
  {
    id: "subscribed",
    name: "Subscribed",
    color: "blue",
    visible: true,
    readOnly: true,
    calendars: [{
      id: "singapore-holidays",
      name: "Singapore Holidays",
      color: "rose",
      visible: true,
      readOnly: true,
    }],
  },
  {
    id: "my-calendars",
    name: "My calendars",
    color: "sage",
    visible: true,
    readOnly: false,
    calendars: [{
      id: "personal",
      name: "Personal",
      color: "sage",
      visible: true,
      readOnly: false,
    }],
  },
];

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

export function getMonthEventDisplayCount(totalEvents, availableRows) {
  const total = Math.max(0, Math.floor(totalEvents));
  const rows = Math.max(0, Math.floor(availableRows));
  if (total <= rows) return { visibleCount: total, hiddenCount: 0 };
  if (rows === 0) return { visibleCount: 0, hiddenCount: total };
  const visibleCount = rows - 1;
  return { visibleCount, hiddenCount: total - visibleCount };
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
    && typeof event.startDate === "string"
    && isValidDate(event.startDate)
    && typeof event.endDate === "string"
    && isValidDate(event.endDate)
    && event.endDate >= event.startDate
    && typeof event.startTime === "string"
    && typeof event.endTime === "string"
    && typeof event.calendarId === "string"
    && event.calendarId.length > 0
    && typeof event.allDay === "boolean"
    && getEventRangeError(event) === null
    && (event.allDay
      ? event.startTime === "" && event.endTime === ""
      : true)
    && EVENT_COLORS.includes(event.color)
    && typeof event.location === "string"
    && event.location.length <= 200
    && getEventLinkError(event.link) === null
    && typeof event.notes === "string";
}

export function getEventLinkError(link) {
  if (typeof link !== "string" || link.length > 2048) {
    return "Enter a valid http or https link.";
  }
  if (link === "") return null;
  try {
    const url = new URL(link);
    if ((url.protocol === "http:" || url.protocol === "https:") && url.hostname) return null;
  } catch {
    return "Enter a valid http or https link.";
  }
  return "Enter a valid http or https link.";
}

export function getEventRangeError(event) {
  if (!event || !isValidDate(event.startDate) || !isValidDate(event.endDate)) {
    return "Enter valid start and end dates.";
  }
  if (event.endDate < event.startDate) {
    return "The end date cannot be before the start date.";
  }
  if (!event.allDay) {
    if (!isValidTime(event.startTime) || !isValidTime(event.endTime)) {
      return "Enter valid start and end times.";
    }
    if (event.endDate === event.startDate && event.endTime <= event.startTime) {
      return "The end date and time must be after the start date and time.";
    }
  }
  return null;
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

  const { date, time, duration, ...savedFields } = event;
  const allDay = event.allDay === undefined ? time === "" : event.allDay;
  let startDate = event.startDate ?? date;
  let endDate = event.endDate ?? startDate;
  let startTime = event.startTime ?? (allDay ? "" : time);
  let endTime = event.endTime;

  if (endTime === undefined) {
    if (allDay) {
      endTime = "";
    } else {
      const startMinute = typeof startTime === "string" && isValidTime(startTime)
        ? getStartMinute(startTime)
        : 0;
      const eventDuration = duration ?? 60;
      const finishMinute = startMinute + eventDuration;
      if (finishMinute > 1440) {
        throw new Error("Saved calendar data is invalid.");
      }
      if (finishMinute === 1440) {
        endDate = formatDateKey(shiftCalendarDate(parseDateKey(startDate), 1));
        endTime = "00:00";
      } else {
        endTime = timeFromMinute(finishMinute);
      }
    }
  }

  const normalized = {
    ...savedFields,
    startDate,
    endDate,
    startTime,
    endTime,
    allDay,
    calendarId: savedFields.calendarId ?? "personal",
    color: savedFields.color ?? "sage",
    location: savedFields.location ?? "",
    link: savedFields.link ?? "",
    notes: savedFields.notes ?? "",
  };
  if (!isValidEvent(normalized)) {
    throw new Error(getEventRangeError(normalized) ?? "Saved calendar data is invalid.");
  }
  return normalized;
}

function getStartMinute(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function timeFromMinute(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function isValidTime(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function shiftCalendarDate(date, amount) {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + amount);
  return shifted;
}

function addMinutesToDateTime(date, time, minutes) {
  const endMinute = getStartMinute(time) + minutes;
  return {
    endDate: formatDateKey(shiftCalendarDate(parseDateKey(date), Math.floor(endMinute / 1440))),
    endTime: timeFromMinute(endMinute % 1440),
  };
}

export function shiftEventDates(event, dayShift) {
  return {
    ...event,
    startDate: formatDateKey(shiftCalendarDate(parseDateKey(event.startDate), dayShift)),
    endDate: formatDateKey(shiftCalendarDate(parseDateKey(event.endDate), dayShift)),
  };
}

export function moveTimedEvent(event, startDate, startTime) {
  const end = addMinutesToDateTime(startDate, startTime, getTimedEventDurationMinutes(event));
  return { ...event, startDate, startTime, ...end };
}

export function resizeTimedEvent(event, endDate, endTime) {
  const minimumEnd = addMinutesToDateTime(event.startDate, event.startTime, 15);
  if (endDate < minimumEnd.endDate
    || (endDate === minimumEnd.endDate && endTime < minimumEnd.endTime)) {
    return { ...event, ...minimumEnd };
  }
  return { ...event, endDate, endTime };
}

export function resizeAllDayEvent(event, endDate) {
  return { ...event, endDate: endDate < event.startDate ? event.startDate : endDate };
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
  const migrated = JSON.stringify(normalizedEvents);
  if (migrated !== stored) storage.setItem(STORAGE_KEY, migrated);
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

export function loadShowWeekends(storage = window.localStorage) {
  const stored = storage.getItem(SHOW_WEEKENDS_STORAGE_KEY);
  if (stored === null || stored === "true") return true;
  if (stored === "false") return false;
  throw new Error("Saved weekend visibility is invalid.");
}

export function saveShowWeekends(showWeekends, storage = window.localStorage) {
  if (typeof showWeekends !== "boolean") {
    throw new Error("Cannot save invalid weekend visibility.");
  }
  storage.setItem(SHOW_WEEKENDS_STORAGE_KEY, String(showWeekends));
}

function isValidCalendar(calendar) {
  return calendar !== null
    && typeof calendar === "object"
    && typeof calendar.id === "string"
    && calendar.id.length > 0
    && typeof calendar.name === "string"
    && calendar.name.trim().length > 0
    && EVENT_COLORS.includes(calendar.color)
    && typeof calendar.visible === "boolean"
    && typeof calendar.readOnly === "boolean";
}

function isValidCalendarGroups(groups) {
  if (!Array.isArray(groups)
    || !groups.every((group) => group !== null
      && typeof group === "object"
      && typeof group.id === "string"
      && group.id.length > 0
      && typeof group.name === "string"
      && group.name.trim().length > 0
      && EVENT_COLORS.includes(group.color)
      && typeof group.visible === "boolean"
      && typeof group.readOnly === "boolean"
      && Array.isArray(group.calendars)
      && group.calendars.length > 0
      && group.calendars.every(isValidCalendar))
    || new Set(groups.map((group) => group.id)).size !== groups.length) {
    return false;
  }
  const calendars = groups.flatMap((group) => group.calendars);
  return new Set(calendars.map((calendar) => calendar.id)).size === calendars.length
    && groups.some((group) => group.id === "subscribed"
      && group.name === "Subscribed"
      && group.readOnly
      && group.calendars.length === 1
      && group.calendars[0].id === "singapore-holidays"
      && group.calendars[0].name === "Singapore Holidays"
      && group.calendars[0].readOnly);
}

function copyDefaultGroups() {
  return DEFAULT_GROUPS.map((group) => ({
    ...group,
    calendars: group.calendars.map((calendar) => ({ ...calendar })),
  }));
}

export function loadCalendarGroups(storage = window.localStorage) {
  const stored = storage.getItem(CALENDAR_GROUPS_STORAGE_KEY);
  if (stored === null) return copyDefaultGroups();

  const groups = JSON.parse(stored);
  if (!Array.isArray(groups)) {
    throw new Error("Saved calendar groups are invalid.");
  }
  const defaultSubscribedGroup = copyDefaultGroups()[0];
  const groupsWithSubscription = groups.some((group) => group?.id === "subscribed")
    ? groups
    : [...groups, defaultSubscribedGroup];
  if (!isValidCalendarGroups(groupsWithSubscription)) {
    throw new Error("Saved calendar groups are invalid.");
  }

  const validGroups = groupsWithSubscription.filter((group) => group.id !== "subscribed");
  const existingSubscribed = groups.find((group) => group?.id === "subscribed");
  const subscribedGroup = existingSubscribed
    ? {
      ...defaultSubscribedGroup,
      visible: existingSubscribed.visible,
      calendars: [{
        ...defaultSubscribedGroup.calendars[0],
        visible: existingSubscribed.calendars?.find((calendar) => calendar?.id === "singapore-holidays")?.visible ?? true,
      }],
    }
    : defaultSubscribedGroup;
  const normalizedGroups = [subscribedGroup, ...validGroups];
  const normalizedValue = JSON.stringify(normalizedGroups);
  if (normalizedValue !== stored) storage.setItem(CALENDAR_GROUPS_STORAGE_KEY, normalizedValue);
  return normalizedGroups;
}

export function saveCalendarGroups(groups, storage = window.localStorage) {
  if (!isValidCalendarGroups(groups)) {
    throw new Error("Cannot save invalid calendar groups.");
  }
  storage.setItem(CALENDAR_GROUPS_STORAGE_KEY, JSON.stringify(groups));
}

export function layoutTimedEvents(events) {
  const sorted = events
    .map((event) => ({ event, start: getStartMinute(event.startTime), end: getStartMinute(event.endTime) }))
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

function getDateDifference(startDate, endDate) {
  const [startYear, startMonth, startDay] = startDate.split("-").map(Number);
  const [endYear, endMonth, endDay] = endDate.split("-").map(Number);
  return (Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86_400_000;
}

export function getTimedEventDurationMinutes(event) {
  return getDateDifference(event.startDate, event.endDate) * 1440
    + getStartMinute(event.endTime)
    - getStartMinute(event.startTime);
}

export function isLongTimedEvent(event) {
  return !event.allDay && getTimedEventDurationMinutes(event) >= 1440;
}

export function getTimedEventSegment(event, date) {
  const dateKey = typeof date === "string" ? date : formatDateKey(date);
  if (event.allDay || dateKey < event.startDate || dateKey > event.endDate) return null;
  const startMinute = dateKey === event.startDate ? getStartMinute(event.startTime) : 0;
  const endMinute = dateKey === event.endDate ? getStartMinute(event.endTime) : 1440;
  return endMinute > startMinute ? { startMinute, endMinute } : null;
}

export function getDateSegments(events, dates) {
  if (dates.length === 0 || dates.length % 7 !== 0) {
    throw new Error("Calendar dates must contain complete weeks.");
  }

  const segments = [];
  for (let weekIndex = 0; weekIndex < dates.length / 7; weekIndex += 1) {
    const weekStart = formatDateKey(dates[weekIndex * 7]);
    const weekEnd = formatDateKey(dates[weekIndex * 7 + 6]);
    const weekEvents = events
      .filter((event) => event.startDate <= weekEnd && event.endDate >= weekStart)
      .sort((left, right) => left.startDate.localeCompare(right.startDate)
        || right.endDate.localeCompare(left.endDate)
        || left.title.localeCompare(right.title));
    const occupiedColumns = [];

    for (const event of weekEvents) {
      const startColumn = Math.max(0, Math.round(
        (parseDateKey(event.startDate) - dates[weekIndex * 7]) / 86_400_000,
      ));
      const endColumn = Math.min(6, Math.round(
        (parseDateKey(event.endDate) - dates[weekIndex * 7]) / 86_400_000,
      ));
      let row = 0;
      while (occupiedColumns[row]?.some((column) => column >= startColumn && column <= endColumn)) row += 1;
      if (!occupiedColumns[row]) occupiedColumns[row] = [];
      for (let column = startColumn; column <= endColumn; column += 1) {
        occupiedColumns[row].push(column);
      }
      segments.push({
        event,
        weekIndex,
        startColumn,
        endColumn,
        row,
        continuesBefore: event.startDate < weekStart,
        continuesAfter: event.endDate > weekEnd,
      });
    }
  }
  return segments;
}
