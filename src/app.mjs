import {
  deleteEvent,
  formatDateKey,
  getMonthGrid,
  loadEvents,
  parseDateKey,
  saveEvents,
  upsertEvent,
} from "./calendar.mjs";

const monthLabel = document.querySelector("#month-label");
const calendarGrid = document.querySelector("#calendar-grid");
const agendaTitle = document.querySelector("#agenda-title");
const eventList = document.querySelector("#event-list");
const emptyState = document.querySelector("#empty-state");
const addEventButton = document.querySelector("#add-event");
const eventDialog = document.querySelector("#event-dialog");
const eventForm = document.querySelector("#event-form");
const eventTitle = document.querySelector("#event-title");
const eventDate = document.querySelector("#event-date");
const eventTime = document.querySelector("#event-time");
const deleteEventButton = document.querySelector("#delete-event");
const storageNotice = document.querySelector("#storage-notice");

const today = new Date();
let displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let selectedDate = formatDateKey(today);
let events = [];
let editingEventId = null;
let storageReady = true;

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const monthFormatter = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});
const shortWeekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });

try {
  events = loadEvents();
} catch (error) {
  storageReady = false;
  storageNotice.hidden = false;
  storageNotice.textContent = `Saved events could not be loaded. Editing is disabled to protect your data. ${error.message}`;
}

function renderCalendar() {
  monthLabel.textContent = monthFormatter.format(displayedMonth);
  calendarGrid.replaceChildren();

  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(2024, 0, 7 + index);
    return shortWeekdayFormatter.format(date);
  });
  for (const weekday of weekdays) {
    const heading = document.createElement("span");
    heading.className = "weekday";
    heading.setAttribute("role", "columnheader");
    heading.textContent = weekday;
    calendarGrid.append(heading);
  }

  for (const date of getMonthGrid(displayedMonth.getFullYear(), displayedMonth.getMonth())) {
    const dateKey = formatDateKey(date);
    const dayEvents = events.filter((event) => event.date === dateKey);
    const dayButton = document.createElement("button");
    dayButton.className = "day-button";
    dayButton.type = "button";
    dayButton.setAttribute("role", "gridcell");
    dayButton.setAttribute("aria-label", `${dateFormatter.format(date)}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}` : ""}`);
    dayButton.setAttribute("aria-pressed", String(dateKey === selectedDate));
    if (date.getMonth() !== displayedMonth.getMonth()) dayButton.classList.add("outside-month");
    if (dateKey === formatDateKey(today)) dayButton.classList.add("is-today");
    if (dateKey === selectedDate) dayButton.classList.add("is-selected");

    const number = document.createElement("span");
    number.className = "day-number";
    number.textContent = String(date.getDate());
    dayButton.append(number);

    if (dayEvents.length > 0) {
      const eventCount = document.createElement("span");
      eventCount.className = "event-count";
      eventCount.textContent = `${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}`;
      dayButton.append(eventCount);
    }

    dayButton.addEventListener("click", () => {
      selectedDate = dateKey;
      displayedMonth = new Date(date.getFullYear(), date.getMonth(), 1);
      render();
    });
    calendarGrid.append(dayButton);
  }
}

function renderAgenda() {
  const date = parseDateKey(selectedDate);
  agendaTitle.textContent = dateFormatter.format(date);
  eventList.replaceChildren();

  const dayEvents = events
    .filter((event) => event.date === selectedDate)
    .sort((left, right) => left.time.localeCompare(right.time));

  for (const event of dayEvents) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.className = "event-item";
    button.type = "button";
    button.setAttribute("aria-label", `Edit ${event.title}${event.time ? ` at ${event.time}` : ""}`);

    const time = document.createElement("span");
    time.className = "event-time";
    time.textContent = event.time || "All day";
    const title = document.createElement("span");
    title.className = "event-title";
    title.textContent = event.title;
    button.append(time, title);
    button.addEventListener("click", () => openEventDialog(event));
    item.append(button);
    eventList.append(item);
  }
  emptyState.hidden = dayEvents.length > 0;
  addEventButton.disabled = !storageReady;
}

function render() {
  renderCalendar();
  renderAgenda();
}

function openEventDialog(event = null) {
  if (!storageReady) return;
  editingEventId = event?.id ?? null;
  eventForm.reset();
  eventTitle.value = event?.title ?? "";
  eventDate.value = event?.date ?? selectedDate;
  eventTime.value = event?.time ?? "";
  document.querySelector("#dialog-title").textContent = event ? "Edit event" : "New event";
  document.querySelector("#save-event").textContent = event ? "Save changes" : "Save event";
  deleteEventButton.hidden = !event;
  eventDialog.showModal();
  eventTitle.focus();
}

function persist(nextEvents) {
  try {
    saveEvents(nextEvents);
    events = nextEvents;
    return true;
  } catch (error) {
    storageNotice.hidden = false;
    storageNotice.textContent = `Your changes could not be saved. ${error.message}`;
    return false;
  }
}

addEventButton.addEventListener("click", () => openEventDialog());
document.querySelector("#previous-month").addEventListener("click", () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() - 1, 1);
  renderCalendar();
});
document.querySelector("#next-month").addEventListener("click", () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
  renderCalendar();
});
document.querySelector("#today").addEventListener("click", () => {
  displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  selectedDate = formatDateKey(today);
  render();
});
document.querySelector("#close-dialog").addEventListener("click", () => eventDialog.close());
document.querySelector("#cancel-dialog").addEventListener("click", () => eventDialog.close());

eventForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!eventForm.reportValidity()) return;

  const nextEvent = {
    id: editingEventId ?? crypto.randomUUID(),
    title: eventTitle.value.trim(),
    date: eventDate.value,
    time: eventTime.value,
  };
  const nextEvents = upsertEvent(events, nextEvent);

  if (persist(nextEvents)) {
    selectedDate = nextEvent.date;
    const date = parseDateKey(selectedDate);
    displayedMonth = new Date(date.getFullYear(), date.getMonth(), 1);
    eventDialog.close();
    render();
  }
});

deleteEventButton.addEventListener("click", () => {
  if (!editingEventId) return;
  const nextEvents = deleteEvent(events, editingEventId);
  if (persist(nextEvents)) {
    eventDialog.close();
    render();
  }
});

render();
