export type CourseRecord = {
  id: string;
  code: string;
  name: string;
  sourceType: string;
  sourceUrl: string;
  instructor: string;
  platform: string;
  term: string;
  accent: string;
  syncStatus: string;
  lastSyncedAt: string | null;
};

export type AssignmentRecord = {
  id: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  title: string;
  kind: string;
  dueAt: string;
  dueDateOnly?: boolean;
  dueNote?: string;
  status: string;
  sourceUrl: string | null;
  accent: string;
};

export type DashboardData = {
  courses: CourseRecord[];
  assignments: AssignmentRecord[];
  updates: number;
  lastSyncedAt: string | null;
};
