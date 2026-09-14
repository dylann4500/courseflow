'use client';

import { useMemo, useState } from 'react';
import type { AssignmentRecord } from '../lib/types';
import { assignmentsByDay, calendarDateKey, calendarDays, civilDate, shiftCalendar, CALENDAR_TIME_ZONE, type CalendarView } from '../lib/dashboard-calendar';
import UiIcon from './ui-icon';

const label = (key: string, options: Intl.DateTimeFormatOptions) => civilDate(key).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

export default function AssignmentCalendar({ assignments, currentTime, showPast, onTogglePast, onExport }: { assignments: AssignmentRecord[]; currentTime: string; showPast: boolean; onTogglePast: () => void; onExport: () => void }) {
  const today = calendarDateKey(currentTime);
  const [view, setView] = useState<CalendarView>('week');
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState<string | null>(null);
  const grouped = useMemo(() => assignmentsByDay(assignments), [assignments]);
  const days = calendarDays(anchor, view);
  const selectedItems = selected ? grouped.get(selected) ?? [] : [];
  const title = view === 'month' ? label(anchor, { month: 'long', year: 'numeric' }) : `${label(days[0], { month: 'short', day: 'numeric' })} – ${label(days[6], { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const move = (direction: number) => { setAnchor(shiftCalendar(anchor, view, direction)); setSelected(null); };

  return <section className="week-card assignment-calendar" id="calendar" aria-labelledby="calendar-heading">
    <div className="calendar-heading"><div><span className="section-kicker">YOUR DEADLINES · PACIFIC TIME</span><h2 id="calendar-heading" aria-live="polite">{title}</h2></div><div className="calendar-actions"><button aria-pressed={showPast} className={showPast ? 'calendar-history active' : 'calendar-history'} onClick={onTogglePast}>{showPast ? 'Hide past' : 'Show past'}</button><button className="calendar-export" onClick={onExport}>Export calendar →</button></div></div>
    <div className="calendar-toolbar"><div className="calendar-paging"><button aria-label={`Previous ${view}`} onClick={() => move(-1)}><UiIcon name="left"/></button><button onClick={() => { setAnchor(today); setSelected(today); }}>Today</button><button aria-label={`Next ${view}`} onClick={() => move(1)}><UiIcon name="right"/></button></div><div className="calendar-view" role="group" aria-label="Calendar view">{(['week', 'month'] as const).map(mode => <button key={mode} aria-pressed={view === mode} onClick={() => setView(mode)}>{mode === 'week' ? 'Week' : 'Month'}</button>)}</div></div>
    <div className="calendar-weekdays" aria-hidden="true">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => <span key={day}>{day}</span>)}</div>
    <div className={`calendar-grid ${view}`} aria-label={`${view === 'week' ? 'Week' : 'Month'} dates`}>{days.map(key => {
      const count = grouped.get(key)?.length ?? 0;
      return <button className={`calendar-day ${key === today ? 'is-today' : ''} ${key === selected ? 'is-selected' : ''} ${view === 'month' && key.slice(0, 7) !== anchor.slice(0, 7) ? 'outside-month' : ''}`} key={key} aria-label={`${label(key, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${count} assignment${count === 1 ? '' : 's'} due${key === today ? ', today' : ''}`} aria-current={key === today ? 'date' : undefined} aria-expanded={selected === key} aria-controls="calendar-day-details" onClick={() => setSelected(selected === key ? null : key)}><span className="calendar-day-number">{civilDate(key).getUTCDate()}</span>{count > 0 && <span className="calendar-day-count"><i aria-hidden="true"/>{count}<span className="calendar-due-word"> due</span></span>}</button>;
    })}</div>
    <p className="calendar-hint">Open assignments across all classes. Past deadlines are hidden unless you choose “Show past.”</p>
    <div id="calendar-day-details" hidden={!selected} className="calendar-details" aria-live="polite">{selected && <><div className="calendar-details-heading"><h3>{label(selected, { weekday: 'long', month: 'long', day: 'numeric' })} <span>· {selectedItems.length} due</span></h3><button onClick={() => setSelected(null)} aria-label="Close day details">×</button></div>{selectedItems.length ? <ul>{selectedItems.map(item => <li key={item.id}><span className={`course-badge ${item.accent}`}>{item.courseCode.replace(/[^0-9A-Z]/g, '').slice(-3)}</span><div><small>{item.courseCode} · {item.kind}</small><strong>{item.sourceUrl ? <a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.title} ↗</a> : item.title}</strong><span>{item.dueDateOnly ? 'Due this day · no exact time provided' : `Due ${new Date(item.dueAt).toLocaleTimeString('en-US', { timeZone: CALENDAR_TIME_ZONE, hour: 'numeric', minute: '2-digit' })} PT`}</span>{item.dueNote && <p>{item.dueNote}</p>}</div></li>)}</ul> : <p className="calendar-empty">No open assignments due on this date.</p>}</>}</div>
  </section>;
}
