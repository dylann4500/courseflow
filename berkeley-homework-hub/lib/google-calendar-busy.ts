export type BusyGoogleEvent = {
  status?: string;
  transparency?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
};

export function googleEventBusyPeriods(event: BusyGoogleEvent, windowStart: Date, windowEnd: Date) {
  if (event.extendedProperties?.private?.courseflow === '1') return [];
  if (event.status === 'cancelled' || event.transparency === 'transparent') return [];
  if (event.start?.date && event.end?.date) return [{ start: windowStart, end: windowEnd }];
  const eventStart = new Date(event.start?.dateTime ?? '');
  const eventEnd = new Date(event.end?.dateTime ?? '');
  return Number.isFinite(eventStart.getTime()) && Number.isFinite(eventEnd.getTime())
    ? [{ start: eventStart, end: eventEnd }]
    : [];
}
