import test from "node:test";
import assert from "node:assert/strict";

import {
  STORAGE_KEY,
  THEME_STORAGE_KEY,
  CALENDAR_GROUPS_STORAGE_KEY,
  SHOW_WEEKENDS_STORAGE_KEY,
  deleteEvent,
  getEventLinkError,
  getEventRangeError,
  formatDateKey,
  getDateSegments,
  getMonthEventDisplayCount,
  getMonthGrid,
  getWeekGrid,
  getTimedEventDurationMinutes,
  getTimedEventSegment,
  isLongTimedEvent,
  loadEvents,
  loadCalendarGroups,
  loadShowWeekends,
  loadTheme,
  layoutTimedEvents,
  moveTimedEvent,
  parseDateKey,
  resizeAllDayEvent,
  resizeTimedEvent,
  saveEvents,
  saveCalendarGroups,
  saveShowWeekends,
  saveTheme,
  shiftEventDates,
  upsertEvent,
} from "../src/calendar.mjs";
import { SINGAPORE_HOLIDAY_EVENTS } from "../src/singaporeHolidays.mjs";

function createStorage(initialValue = null, initialGroups = null) {
  const values = new Map();
  if (initialValue !== null) values.set(STORAGE_KEY, initialValue);
  if (initialGroups !== null) values.set(CALENDAR_GROUPS_STORAGE_KEY, initialGroups);
  return {
    getItem(key) {
      assert.ok([STORAGE_KEY, THEME_STORAGE_KEY, CALENDAR_GROUPS_STORAGE_KEY, SHOW_WEEKENDS_STORAGE_KEY].includes(key));
      return values.get(key) ?? null;
    },
    setItem(key, nextValue) {
      assert.ok([STORAGE_KEY, THEME_STORAGE_KEY, CALENDAR_GROUPS_STORAGE_KEY, SHOW_WEEKENDS_STORAGE_KEY].includes(key));
      values.set(key, nextValue);
    },
  };
}

test("saves and reloads events from local storage", () => {
  const storage = createStorage();
  const events = [{
    id: "event-1",
    title: "Coffee",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "09:30",
    endTime: "10:30",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "Library",
    link: "https://example.com/meeting",
    notes: "",
  }];

  saveEvents(events, storage);

  assert.deepEqual(loadEvents(storage), events);
});

test("returns an empty list when no events have been saved", () => {
  assert.deepEqual(loadEvents(createStorage()), []);
});

test("migrates saved events without optional location and link fields", () => {
  const storage = createStorage(JSON.stringify([{
    id: "legacy",
    title: "Keep",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "09:00",
    endTime: "10:00",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    notes: "Keep these notes",
  }]));

  assert.deepEqual(
    [loadEvents(storage)[0].location, loadEvents(storage)[0].link, loadEvents(storage)[0].notes],
    ["", "", "Keep these notes"],
  );
});

test("accepts only optional http and https event links", () => {
  assert.equal(getEventLinkError(""), null);
  assert.equal(getEventLinkError("https://example.com/path"), null);
  assert.equal(getEventLinkError("http://example.com"), null);
  assert.equal(getEventLinkError("javascript:alert(1)"), "Enter a valid http or https link.");
  assert.equal(getEventLinkError("ftp://example.com"), "Enter a valid http or https link.");
});

test("rejects unsafe imported event links", () => {
  const event = {
    id: "unsafe-link",
    title: "Unsafe link",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "09:00",
    endTime: "10:00",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "javascript:alert(1)",
    notes: "",
  };

  assert.throws(() => loadEvents(createStorage(JSON.stringify([event]))), /saved calendar data is invalid/i);
});

test("migrates saved single-date events to start and end dates and times", () => {
  const storage = createStorage(JSON.stringify([{
    id: "event-1",
    title: "Coffee",
    date: "2026-12-28",
    time: "09:30",
    duration: 60,
  }]));

  assert.deepEqual(loadEvents(storage), [{
    id: "event-1",
    title: "Coffee",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "09:30",
    endTime: "10:30",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  }]);
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)), loadEvents(storage));
});

test("migrates all-day events without changing their original date", () => {
  const storage = createStorage(JSON.stringify([{
    id: "holiday",
    title: "Holiday",
    date: "2027-01-01",
    time: "",
    allDay: true,
    duration: 1440,
    notes: "Keep this note",
  }]));

  assert.deepEqual(loadEvents(storage), [{
    id: "holiday",
    title: "Holiday",
    startDate: "2027-01-01",
    endDate: "2027-01-01",
    startTime: "",
    endTime: "",
    allDay: true,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "Keep this note",
  }]);
});

test("migrates old events into the default Personal calendar", () => {
  const storage = createStorage(JSON.stringify([{
    id: "legacy",
    title: "Keep",
    date: "2026-12-28",
    time: "",
    allDay: true,
  }]));
  assert.equal(loadEvents(storage)[0].calendarId, "personal");
});

test("keeps a long timed event's dates and times across local storage reloads", () => {
  const storage = createStorage();
  const event = {
    id: "long-timed",
    title: "Work block",
    startDate: "2026-12-28",
    endDate: "2026-12-30",
    startTime: "10:00",
    endTime: "15:00",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };
  saveEvents([event], storage);
  const [reloaded] = loadEvents(storage);

  assert.deepEqual(reloaded, event);
  assert.equal(getTimedEventDurationMinutes(reloaded), 3180);
  assert.equal(isLongTimedEvent(reloaded), true);
});

test("splits a timed event shorter than 24 hours across midnight", () => {
  const event = {
    id: "overnight",
    title: "Late shift",
    startDate: "2026-12-28",
    endDate: "2026-12-29",
    startTime: "23:30",
    endTime: "00:45",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };

  assert.equal(getTimedEventDurationMinutes(event), 75);
  assert.equal(isLongTimedEvent(event), false);
  assert.deepEqual(getTimedEventSegment(event, "2026-12-28"), { startMinute: 1410, endMinute: 1440 });
  assert.deepEqual(getTimedEventSegment(event, "2026-12-29"), { startMinute: 0, endMinute: 45 });
});

test("moves a timed event across the year boundary without changing its duration", () => {
  const event = {
    id: "overnight-move",
    title: "Late shift",
    startDate: "2026-12-28",
    endDate: "2026-12-29",
    startTime: "23:30",
    endTime: "00:45",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };
  const moved = moveTimedEvent(event, "2026-12-31", "23:45");

  assert.deepEqual(
    [moved.startDate, moved.startTime, moved.endDate, moved.endTime],
    ["2026-12-31", "23:45", "2027-01-01", "01:00"],
  );
  assert.equal(getTimedEventDurationMinutes(moved), 75);
  assert.equal(getEventRangeError(moved), null);
});

test("resizes timed events across dates and enforces a 15-minute minimum", () => {
  const event = {
    id: "long-resize",
    title: "Long shift",
    startDate: "2026-12-28",
    endDate: "2026-12-30",
    startTime: "10:00",
    endTime: "15:00",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };
  const extended = resizeTimedEvent(event, "2026-12-31", "15:00");
  const shortened = resizeTimedEvent(event, "2026-12-28", "10:00");

  assert.deepEqual(
    [extended.startDate, extended.startTime, extended.endDate, extended.endTime],
    ["2026-12-28", "10:00", "2026-12-31", "15:00"],
  );
  assert.equal(getTimedEventDurationMinutes(extended), 77 * 60);
  assert.deepEqual(
    [shortened.endDate, shortened.endTime],
    ["2026-12-28", "10:15"],
  );
  assert.equal(getEventRangeError(shortened), null);
});

test("date shifts preserve timed endpoints and all-day resizing stays inclusive", () => {
  const event = {
    id: "date-shift",
    title: "Work block",
    startDate: "2026-12-28",
    endDate: "2026-12-30",
    startTime: "10:00",
    endTime: "15:00",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };
  const shifted = shiftEventDates(event, 3);
  const holiday = resizeAllDayEvent({ ...event, allDay: true, startTime: "", endTime: "" }, "2026-12-27");

  assert.deepEqual(
    [shifted.startDate, shifted.startTime, shifted.endDate, shifted.endTime],
    ["2026-12-31", "10:00", "2027-01-02", "15:00"],
  );
  assert.equal(holiday.endDate, holiday.startDate);
});

test("rejects imported timed events whose end time is not after their start", () => {
  const invalidEvent = {
    id: "invalid-import",
    title: "Invalid imported event",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "10:00",
    endTime: "09:45",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    notes: "",
  };
  const storage = createStorage(JSON.stringify([invalidEvent]));

  assert.equal(getEventRangeError(invalidEvent), "The end date and time must be after the start date and time.");
  assert.throws(() => loadEvents(storage), /end date and time must be after/i);
});

test("loads the default subscribed and personal calendars and persists visibility", () => {
  const storage = createStorage();
  const groups = loadCalendarGroups(storage);
  const subscribed = groups.find((group) => group.id === "subscribed");
  assert.equal(subscribed.name, "Subscribed");
  assert.equal(subscribed.readOnly, true);
  assert.equal(subscribed.visible, true);
  assert.deepEqual(subscribed.calendars.map((calendar) => [calendar.name, calendar.readOnly, calendar.visible]), [
    ["Singapore Holidays", true, true],
  ]);
  assert.ok(groups.some((group) => group.calendars.some((calendar) => calendar.id === "personal")));

  const hiddenGroups = groups.map((group) => group.id === "subscribed" ? { ...group, visible: false } : group);
  saveCalendarGroups(hiddenGroups, storage);
  assert.equal(loadCalendarGroups(storage).find((group) => group.id === "subscribed").visible, false);
});

test("protects the required Subscribed group from removal", () => {
  const groups = loadCalendarGroups(createStorage());
  assert.throws(() => saveCalendarGroups(groups.filter((group) => group.id !== "subscribed"), createStorage()), /invalid/i);
});

test("stores the requested 2027 Singapore public holiday dates", () => {
  assert.deepEqual(
    SINGAPORE_HOLIDAY_EVENTS.map(({ title, startDate, endDate }) => [title, startDate, endDate]),
    [
      ["New Year's Day", "2027-01-01", "2027-01-01"],
      ["Chinese New Year", "2027-02-06", "2027-02-07"],
      ["Chinese New Year holiday", "2027-02-08", "2027-02-08"],
      ["Hari Raya Puasa", "2027-03-10", "2027-03-10"],
      ["Good Friday", "2027-03-26", "2027-03-26"],
      ["Labour Day", "2027-05-01", "2027-05-01"],
      ["Hari Raya Haji", "2027-05-17", "2027-05-17"],
      ["Vesak Day", "2027-05-20", "2027-05-20"],
      ["National Day", "2027-08-09", "2027-08-09"],
      ["Deepavali", "2027-10-28", "2027-10-28"],
      ["Christmas Day", "2027-12-25", "2027-12-25"],
    ],
  );
});

test("recovers corrupted storage after saving a valid calendar", () => {
  const storage = createStorage("{");

  assert.throws(() => loadEvents(storage), SyntaxError);
  saveEvents([], storage);
  assert.deepEqual(loadEvents(storage), []);
});

test("rejects malformed or invalid saved data", () => {
  assert.throws(() => loadEvents(createStorage("{")), SyntaxError);
  assert.throws(() => loadEvents(createStorage(JSON.stringify([{ id: "1" }]))), /valid start and end dates|invalid/i);
  const duplicateId = {
    id: "same",
    title: "Duplicate",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "",
    endTime: "",
    allDay: true,
    calendarId: "personal",
    color: "sage",
    notes: "",
  };
  assert.throws(() => loadEvents(createStorage(JSON.stringify([duplicateId, duplicateId]))), /invalid/i);
});

test("creates a 42-day month grid that starts on Sunday", () => {
  const dates = getMonthGrid(2026, 11);

  assert.equal(dates.length, 42);
  assert.equal(dates[0].getDay(), 0);
  assert.equal(formatDateKey(dates[0]), "2026-11-29");
  assert.equal(formatDateKey(dates[2]), "2026-12-01");
});

test("counts month overflow after reserving a row for the more button", () => {
  assert.deepEqual(getMonthEventDisplayCount(20, 3), { visibleCount: 2, hiddenCount: 18 });
  assert.deepEqual(getMonthEventDisplayCount(3, 3), { visibleCount: 3, hiddenCount: 0 });
  assert.deepEqual(getMonthEventDisplayCount(4, 0), { visibleCount: 0, hiddenCount: 4 });
});

test("creates a week grid starting on Sunday for the supplied local date", () => {
  const dates = getWeekGrid(new Date(2026, 11, 28, 12));

  assert.equal(dates.length, 7);
  assert.equal(formatDateKey(dates[0]), "2026-12-27");
  assert.equal(formatDateKey(dates[1]), "2026-12-28");
  assert.equal(formatDateKey(dates[6]), "2027-01-02");
});

test("parses local calendar dates and rejects impossible dates", () => {
  assert.equal(formatDateKey(parseDateKey("2024-02-29")), "2024-02-29");
  assert.throws(() => parseDateKey("2025-02-29"), /Invalid event date/);
});

test("adds and edits events without creating duplicate ids", () => {
  const original = {
    id: "event-1",
    title: "Coffee",
    startDate: "2026-12-28",
    endDate: "2026-12-28",
    startTime: "09:30",
    endTime: "10:30",
    allDay: false,
    calendarId: "personal",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };
  const edited = { ...original, title: "Coffee with Sam" };

  assert.deepEqual(upsertEvent([], original), [original]);
  assert.deepEqual(upsertEvent([original], edited), [edited]);
});

test("deletes only the selected event", () => {
  const events = [
    { id: "event-1", title: "Coffee", startDate: "2026-12-28", endDate: "2026-12-28", startTime: "", endTime: "", allDay: true, color: "sage", notes: "" },
    { id: "event-2", title: "Walk", startDate: "2026-12-28", endDate: "2026-12-28", startTime: "", endTime: "", allDay: true, color: "sage", notes: "" },
  ];

  assert.deepEqual(deleteEvent(events, "event-1"), [events[1]]);
});

test("loads and persists the selected light or dark theme", () => {
  const storage = createStorage();

  assert.equal(loadTheme(storage), "light");
  saveTheme("dark", storage);
  assert.equal(loadTheme(storage), "dark");
  assert.throws(() => saveTheme("solarized", storage), /invalid calendar theme/i);
});

test("loads weekends as visible by default and persists the selected visibility", () => {
  const storage = createStorage();

  assert.equal(loadShowWeekends(storage), true);
  saveShowWeekends(false, storage);
  assert.equal(loadShowWeekends(storage), false);
  saveShowWeekends(true, storage);
  assert.equal(loadShowWeekends(storage), true);
  assert.throws(() => saveShowWeekends("false", storage), /invalid weekend visibility/i);
});

test("assigns separate columns to overlapping events and reuses columns after they end", () => {
  const events = [
    { id: "a", title: "A", startDate: "2026-12-28", endDate: "2026-12-28", startTime: "09:00", endTime: "10:00", allDay: false, calendarId: "personal", color: "sage", notes: "" },
    { id: "b", title: "B", startDate: "2026-12-28", endDate: "2026-12-28", startTime: "09:30", endTime: "10:30", allDay: false, calendarId: "personal", color: "blue", notes: "" },
    { id: "c", title: "C", startDate: "2026-12-28", endDate: "2026-12-28", startTime: "10:30", endTime: "11:00", allDay: false, calendarId: "personal", color: "rose", notes: "" },
  ];

  assert.deepEqual(
    layoutTimedEvents(events).map(({ event, column, columns }) => [event.id, column, columns]),
    [["a", 0, 2], ["b", 1, 2], ["c", 0, 1]],
  );
});

test("splits continuous event bars at week boundaries and through year changes", () => {
  const event = {
    id: "new-year",
    title: "New year break",
    startDate: "2026-12-31",
    endDate: "2027-01-04",
    startTime: "",
    endTime: "",
    allDay: true,
    calendarId: "singapore-holidays",
    color: "sage",
    location: "",
    link: "",
    notes: "",
  };
  const monthDates = getMonthGrid(2026, 11);

  assert.deepEqual(
    getDateSegments([event], monthDates).map((segment) => [
      segment.weekIndex,
      segment.startColumn,
      segment.endColumn,
      segment.row,
      segment.continuesBefore,
      segment.continuesAfter,
    ]),
    [
      [4, 4, 6, 0, false, true],
      [5, 0, 1, 0, true, false],
    ],
  );
  assert.deepEqual(
    getDateSegments([event], getWeekGrid(new Date(2027, 0, 1))).map((segment) => [
      segment.startColumn,
      segment.endColumn,
      segment.continuesBefore,
      segment.continuesAfter,
    ]),
    [[4, 6, false, true]],
  );
});

test("rejects event ranges ending before their start or with nonpositive timed duration", () => {
  const event = {
    id: "event-1",
    title: "Invalid",
    startDate: "2027-01-02",
    endDate: "2027-01-01",
    startTime: "",
    endTime: "",
    allDay: true,
    color: "sage",
    notes: "",
  };
  assert.throws(() => saveEvents([event], createStorage()), /invalid/i);
  assert.throws(() => saveEvents([{
    ...event,
    endDate: event.startDate,
    allDay: false,
    startTime: "10:00",
    endTime: "09:45",
    calendarId: "personal",
  }], createStorage()), /invalid/i);
});
