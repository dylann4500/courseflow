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
  notifications?: SyncNotification[];
  syncInfo?: { lastCompletedAt: string | null; lastError: string | null; running: boolean; queued: boolean; backgroundConfigured?: boolean };
};

export type SyncNotification = { id: string; kind: string; courseCode: string; title: string; message: string; createdAt: string };

export type CourseRequestResult = {
  status: 'found' | 'bcourses' | 'gradescope' | 'not_found';
  message: string;
  sourceUrl?: string;
  platform?: string;
  evidenceUrls: string[];
  data?: DashboardData;
};

export type CourseRequestInput = { code: string; name?: string; instructor?: string; section?: string; website?: string };
