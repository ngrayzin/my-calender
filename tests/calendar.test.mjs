import test from "node:test";
import assert from "node:assert/strict";

import {
  STORAGE_KEY,
  deleteEvent,
  formatDateKey,
  getMonthGrid,
  getWeekGrid,
  loadEvents,
  parseDateKey,
  saveEvents,
  upsertEvent,
} from "../src/calendar.mjs";

function createStorage(initialValue = null) {
  let value = initialValue;
  return {
    getItem(key) {
      assert.equal(key, STORAGE_KEY);
      return value;
    },
    setItem(key, nextValue) {
      assert.equal(key, STORAGE_KEY);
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
  }];

  saveEvents(events, storage);

  assert.deepEqual(loadEvents(storage), events);
});

test("returns an empty list when no events have been saved", () => {
  assert.deepEqual(loadEvents(createStorage()), []);
});

test("rejects malformed or invalid saved data", () => {
  assert.throws(() => loadEvents(createStorage("{")), SyntaxError);
  assert.throws(() => loadEvents(createStorage(JSON.stringify([{ id: "1" }]))), /invalid/i);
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
  };
  const edited = { ...original, title: "Coffee with Sam" };

  assert.deepEqual(upsertEvent([], original), [original]);
  assert.deepEqual(upsertEvent([original], edited), [edited]);
});

test("deletes only the selected event", () => {
  const events = [
    { id: "event-1", title: "Coffee", date: "2026-12-28", time: "" },
    { id: "event-2", title: "Walk", date: "2026-12-28", time: "" },
  ];

  assert.deepEqual(deleteEvent(events, "event-1"), [events[1]]);
});
