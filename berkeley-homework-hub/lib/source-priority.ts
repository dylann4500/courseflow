import { catalogBySourceType } from './course-catalog.ts';

export function prefersBcourses(course: { sourceType: string; syncStatus?: string; term?: string }, feedLabel: string) {
  const catalog = catalogBySourceType(course.sourceType);
  // A course code alone is not enough to silently switch across semesters.
  const fall2026 = /\b(?:fall[\s_-]*2026|2026[\s_-]*fall|fa[\s_-]*26)\b/i.test(feedLabel);
  return !!catalog && fall2026 && catalog.availability !== 'public' && course.syncStatus !== 'verified';
}
