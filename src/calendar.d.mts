export const STORAGE_KEY: string;
export const THEME_STORAGE_KEY: string;
export const CALENDAR_GROUPS_STORAGE_KEY: string;
export const SHOW_WEEKENDS_STORAGE_KEY: string;
export const EVENT_COLORS: readonly EventColor[];

export type EventColor = "sage" | "blue" | "violet" | "rose" | "amber";
export type CalendarTheme = "light" | "dark";

export interface Calendar {
  id: string;
  name: string;
  color: EventColor;
  visible: boolean;
  readOnly: boolean;
}

export interface CalendarGroup {
  id: string;
  name: string;
  color: EventColor;
  visible: boolean;
  readOnly: boolean;
  calendars: Calendar[];
}

export interface CalendarEvent {
  id: string;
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

export interface EventDateSegment {
  event: CalendarEvent;
  weekIndex: number;
  startColumn: number;
  endColumn: number;
  row: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export function formatDateKey(date: Date): string;
export function parseDateKey(value: string): Date;
export function getMonthGrid(year: number, month: number): Date[];
export function getMonthEventDisplayCount(totalEvents: number, availableRows: number): { visibleCount: number; hiddenCount: number };
export function getWeekGrid(date: Date): Date[];
export function loadEvents(storage?: Storage): CalendarEvent[];
export function saveEvents(events: CalendarEvent[], storage?: Storage): void;
export function loadCalendarGroups(storage?: Storage): CalendarGroup[];
export function saveCalendarGroups(groups: CalendarGroup[], storage?: Storage): void;
export function upsertEvent(events: CalendarEvent[], event: CalendarEvent): CalendarEvent[];
export function deleteEvent(events: CalendarEvent[], eventId: string): CalendarEvent[];
export function getEventRangeError(event: CalendarEvent): string | null;
export function getEventLinkError(link: string): string | null;
export function loadTheme(storage?: Storage): CalendarTheme;
export function saveTheme(theme: CalendarTheme, storage?: Storage): void;
export function loadShowWeekends(storage?: Storage): boolean;
export function saveShowWeekends(showWeekends: boolean, storage?: Storage): void;
export function layoutTimedEvents(events: CalendarEvent[]): Array<{
  event: CalendarEvent;
  column: number;
  columns: number;
}>;
export function getTimedEventDurationMinutes(event: CalendarEvent): number;
export function isLongTimedEvent(event: CalendarEvent): boolean;
export function moveTimedEvent(event: CalendarEvent, startDate: string, startTime: string): CalendarEvent;
export function resizeTimedEvent(event: CalendarEvent, endDate: string, endTime: string): CalendarEvent;
export function resizeAllDayEvent(event: CalendarEvent, endDate: string): CalendarEvent;
export function shiftEventDates(event: CalendarEvent, dayShift: number): CalendarEvent;
export function getTimedEventSegment(event: CalendarEvent, date: string | Date): {
  startMinute: number;
  endMinute: number;
} | null;
export function getDateSegments(events: CalendarEvent[], dates: Date[]): EventDateSegment[];
