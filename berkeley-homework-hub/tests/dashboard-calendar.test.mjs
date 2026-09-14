import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentsByDay, calendarDateKey, calendarDays, isPastDeadline, shiftCalendar } from '../lib/dashboard-calendar.ts';

test('week grid is Monday-first and crosses month/year boundaries', () => {
  assert.deepEqual(calendarDays('2026-01-01', 'week'), ['2025-12-29','2025-12-30','2025-12-31','2026-01-01','2026-01-02','2026-01-03','2026-01-04']);
});
test('month grids include every date and fill their boundary weeks', () => {
  const august = calendarDays('2026-08-27', 'month');
  assert.equal(august.length, 42);
  assert.equal(august[0], '2026-07-27');
  assert.equal(august.at(-1), '2026-09-06');
  assert.equal(august.filter(day => day.startsWith('2026-08')).length, 31);
  assert.ok(calendarDays('2028-02-15', 'month').includes('2028-02-29'));
  assert.equal(calendarDays('2027-02-01', 'month').length, 28);
});
test('navigation clamps end-of-month dates and stays stable across DST', () => {
  assert.equal(shiftCalendar('2026-01-31', 'month', 1), '2026-02-28');
  assert.equal(shiftCalendar('2028-01-31', 'month', 1), '2028-02-29');
  assert.equal(shiftCalendar('2026-12-15', 'month', 1), '2027-01-15');
  assert.equal(shiftCalendar('2026-01-15', 'month', -1), '2025-12-15');
  assert.equal(shiftCalendar('2026-10-29', 'week', 1), '2026-11-05');
  assert.equal(shiftCalendar('2026-03-05', 'week', 1), '2026-03-12');
});
test('deadline counts use Pacific dates, exclude completed work and sort exact times', () => {
  const items = [
    { id:'late', title:'Lab', dueAt:'2026-09-02T06:59:00Z', status:'open' },
    { id:'early', title:'Reading', dueAt:'2026-09-01T14:00:00-07:00', status:'open' },
    { id:'done', title:'Done', dueAt:'2026-09-01T12:00:00-07:00', status:'complete' },
    { id:'invalid', title:'Unknown', dueAt:'invalid', status:'open' },
    { id:'date-only', title:'Essay', dueAt:'2026-09-02T23:59:00-07:00', dueDateOnly:true, status:'open' },
  ];
  const grouped = assignmentsByDay(items);
  assert.deepEqual(grouped.get('2026-09-01').map(item => item.id), ['early','late']);
  assert.equal(grouped.get('2026-09-02')[0].id, 'date-only');
  assert.equal(grouped.size, 2);
  assert.equal(calendarDateKey('2026-11-02T07:59:00Z'), '2026-11-01');
});

test('past-deadline filtering changes immediately after the exact deadline', () => {
  assert.equal(isPastDeadline('2026-09-14T19:00:00-07:00', '2026-09-14T18:59:59-07:00'), false);
  assert.equal(isPastDeadline('2026-09-14T19:00:00-07:00', '2026-09-14T19:00:01-07:00'), true);
  assert.equal(isPastDeadline('invalid', '2026-09-14T19:00:01-07:00'), false);
});
