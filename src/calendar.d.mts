export const STORAGE_KEY: string;

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  time: string;
}

export function formatDateKey(date: Date): string;
export function parseDateKey(value: string): Date;
export function getMonthGrid(year: number, month: number): Date[];
export function getWeekGrid(date: Date): Date[];
export function loadEvents(storage?: Storage): CalendarEvent[];
export function saveEvents(events: CalendarEvent[], storage?: Storage): void;
export function upsertEvent(events: CalendarEvent[], event: CalendarEvent): CalendarEvent[];
export function deleteEvent(events: CalendarEvent[], eventId: string): CalendarEvent[];
