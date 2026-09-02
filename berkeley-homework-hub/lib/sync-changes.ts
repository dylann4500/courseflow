import type { DashboardData } from './types';

export type SyncSnapshot = {
  courses: { id: string; code: string; sourceType: string; syncStatus: string }[];
  assignments: { id: string; courseId: string; title: string; dueAt: string; dueDateOnly?: boolean }[];
  google: string;
};
export type ChangeNotice = { kind: string; courseCode: string; title: string; message: string };

export function snapshotOf(data: DashboardData, google = 'unknown'): SyncSnapshot {
  return {
    courses: data.courses.map(({ id, code, sourceType, syncStatus }) => ({ id, code, sourceType, syncStatus })),
    assignments: data.assignments.map(({ id, courseId, title, dueAt, dueDateOnly }) => ({ id, courseId, title, dueAt, dueDateOnly })), google,
  };
}

function deadline(item: SyncSnapshot['assignments'][number]) {
  return new Date(item.dueAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric',
    ...(item.dueDateOnly ? {} : { hour: 'numeric', minute: '2-digit' }) }) + (item.dueDateOnly ? ' (date only)' : ' PT');
}

export function findSyncChanges(before: SyncSnapshot, after: SyncSnapshot): ChangeNotice[] {
  const notices: ChangeNotice[] = [];
  for (const course of after.courses) {
    const oldCourse = before.courses.find(old => old.id === course.id);
    const add = (kind: string, title: string, message: string) => notices.push({ kind, courseCode: course.code, title, message });
    if (!oldCourse) continue; // Adding a class is a user action, not a deadline-change alert.
    if (oldCourse.sourceType !== course.sourceType) {
      add('source_changed', 'Assignment source updated', course.sourceType === 'bcourses' ? 'Your personal bCourses feed now takes priority. Previous-source assignments were replaced.'
        : course.sourceType === 'browser_extension' ? 'Your signed-in Gradescope page now supplies this class. Previous-source assignments were replaced.'
          : 'This class is now using a different assignment source.');
      continue;
    }
    if (course.syncStatus === 'needs_attention' && oldCourse.syncStatus !== 'needs_attention') add('source_error', 'Source needs attention', 'The latest check failed. Saved assignments are still available; open Sync & integrations to review the source.');
    if (course.syncStatus === 'pending' && ['verified', 'partial'].includes(oldCourse.syncStatus)) add('source_pending', 'Waiting for published deadlines', 'The source no longer provides a usable published schedule. Saved assignments are retained while Courseflow checks again.');
    if (['verified', 'partial'].includes(course.syncStatus) && !['verified', 'partial'].includes(oldCourse.syncStatus)) add('source_ready', 'Assignment feed is available', 'Published deadlines were found and checked.');
    const oldItems = new Map(before.assignments.filter(a => a.courseId === course.id).map(a => [a.id, a]));
    const newItems = after.assignments.filter(a => a.courseId === course.id);
    const added: string[] = [];
    for (const item of newItems) {
      const old = oldItems.get(item.id);
      if (!old) { added.push(item.title); continue; }
      if (new Date(old.dueAt).getTime() !== new Date(item.dueAt).getTime() || !!old.dueDateOnly !== !!item.dueDateOnly) add('deadline_changed', item.title, `${deadline(old)} → ${deadline(item)}`);
      else if (old.title !== item.title) add('assignment_changed', 'Assignment renamed', `${old.title} → ${item.title}`);
      oldItems.delete(item.id);
    }
    if (added.length) add('assignments_added', `${added.length} new assignment${added.length === 1 ? '' : 's'}`, added.slice(0, 4).join(' · ') + (added.length > 4 ? ` · and ${added.length - 4} more` : ''));
    if (oldItems.size) add('assignments_removed', `${oldItems.size} assignment${oldItems.size === 1 ? '' : 's'} removed from source`, [...oldItems.values()].slice(0, 4).map(a => a.title).join(' · '));
  }
  if (after.google === 'failed' && before.google !== 'failed') notices.push({ kind: 'calendar_error', courseCode: 'Google Calendar', title: 'Calendar sync needs attention', message: 'Assignments are saved in Courseflow, but Google Calendar did not finish updating. Retry from Sync & integrations.' });
  return notices;
}
