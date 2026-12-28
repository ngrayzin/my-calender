export const STORAGE_KEY: string;
export const THEME_STORAGE_KEY: string;
export const EVENT_COLORS: readonly EventColor[];

export type EventColor = "sage" | "blue" | "violet" | "rose" | "amber";
export type CalendarTheme = "light" | "dark";

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  time: string;
  allDay: boolean;
  duration: number;
  color: EventColor;
  notes: string;
}

export function formatDateKey(date: Date): string;
export function parseDateKey(value: string): Date;
export function getMonthGrid(year: number, month: number): Date[];
export function getWeekGrid(date: Date): Date[];
export function loadEvents(storage?: Storage): CalendarEvent[];
export function saveEvents(events: CalendarEvent[], storage?: Storage): void;
export function upsertEvent(events: CalendarEvent[], event: CalendarEvent): CalendarEvent[];
export function deleteEvent(events: CalendarEvent[], eventId: string): CalendarEvent[];
export function loadTheme(storage?: Storage): CalendarTheme;
export function saveTheme(theme: CalendarTheme, storage?: Storage): void;
export function layoutTimedEvents(events: CalendarEvent[]): Array<{
  event: CalendarEvent;
  column: number;
  columns: number;
}>;
