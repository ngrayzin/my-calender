import test from "node:test";
import assert from "node:assert/strict";

import {
  STORAGE_KEY,
  THEME_STORAGE_KEY,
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
} from "../src/calendar.mjs";

function createStorage(initialValue = null) {
  let value = initialValue;
  return {
    getItem(key) {
      assert.ok([STORAGE_KEY, THEME_STORAGE_KEY].includes(key));
      return value;
    },
    setItem(key, nextValue) {
      assert.ok([STORAGE_KEY, THEME_STORAGE_KEY].includes(key));
      value = nextValue;
    },
  };
}

test("saves and reloads events from local storage", () => {
  const storage = createStorage();
  const events = [{
    id: "event-1",
    title: "Coffee",
    date: "2026-12-28",
    time: "09:30",
    allDay: false,
    duration: 60,
    color: "sage",
    notes: "",
  }];

  saveEvents(events, storage);

  assert.deepEqual(loadEvents(storage), events);
});

test("returns an empty list when no events have been saved", () => {
  assert.deepEqual(loadEvents(createStorage()), []);
});

test("migrates events saved before duration, colour, and notes were available", () => {
  const storage = createStorage(JSON.stringify([{
    id: "event-1",
    title: "Coffee",
    date: "2026-12-28",
    time: "09:30",
  }]));

  assert.deepEqual(loadEvents(storage), [{
    id: "event-1",
    title: "Coffee",
    date: "2026-12-28",
    time: "09:30",
    allDay: false,
    duration: 60,
    color: "sage",
    notes: "",
  }]);
});

test("recovers corrupted storage after saving a valid calendar", () => {
  const storage = createStorage("{");

  assert.throws(() => loadEvents(storage), SyntaxError);
  saveEvents([], storage);
  assert.deepEqual(loadEvents(storage), []);
});

test("rejects malformed or invalid saved data", () => {
  assert.throws(() => loadEvents(createStorage("{")), SyntaxError);
  assert.throws(() => loadEvents(createStorage(JSON.stringify([{ id: "1" }]))), /invalid/i);
  const duplicateId = {
    id: "same",
    title: "Duplicate",
    date: "2026-12-28",
    time: "",
    allDay: true,
    duration: 1440,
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
    date: "2026-12-28",
    time: "09:30",
    allDay: false,
    duration: 60,
    color: "sage",
    notes: "",
  };
  const edited = { ...original, title: "Coffee with Sam" };

  assert.deepEqual(upsertEvent([], original), [original]);
  assert.deepEqual(upsertEvent([original], edited), [edited]);
});

test("deletes only the selected event", () => {
  const events = [
    { id: "event-1", title: "Coffee", date: "2026-12-28", time: "", allDay: true, duration: 1440, color: "sage", notes: "" },
    { id: "event-2", title: "Walk", date: "2026-12-28", time: "", allDay: true, duration: 1440, color: "sage", notes: "" },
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

test("assigns separate columns to overlapping events and reuses columns after they end", () => {
  const events = [
    { id: "a", title: "A", date: "2026-12-28", time: "09:00", allDay: false, duration: 60, color: "sage", notes: "" },
    { id: "b", title: "B", date: "2026-12-28", time: "09:30", allDay: false, duration: 60, color: "blue", notes: "" },
    { id: "c", title: "C", date: "2026-12-28", time: "10:30", allDay: false, duration: 30, color: "rose", notes: "" },
  ];

  assert.deepEqual(
    layoutTimedEvents(events).map(({ event, column, columns }) => [event.id, column, columns]),
    [["a", 0, 2], ["b", 1, 2], ["c", 0, 1]],
  );
});
