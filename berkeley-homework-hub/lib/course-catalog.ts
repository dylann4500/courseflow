export type CourseAvailability = 'public' | 'partial' | 'pending' | 'reference' | 'unconfirmed';
export type CatalogCourse = {
  id: string;
  code: string;
  name: string;
  subject: 'CS' | 'MATH' | 'DATA' | 'MBN' | 'MELC';
  section: string;
  sourceType: string;
  sourceUrl: string;
  instructor: string;
  platform: string;
  term: 'Fall 2026';
  accent: string;
  availability: CourseAvailability;
  note: string;
  evidenceUrl: string;
  syllabusUrl?: string;
  aliases?: string[];
};

export const CATALOG_CHECKED_ON = '2026-08-27';
const mathOfferings = 'https://math.berkeley.edu/courses/course-offerings/fall-2026';
const math51Page = 'https://math.berkeley.edu/~apaulin/51%20(Fall%202026).html';

// Offering verification is separate from homework availability. Never promote
// enrollment pages or past-semester materials to an assignment feed.
export const FALL_2026_SOURCES = {
  cs61a: {
    id: 'cs61a', code: 'CS 61A', name: 'Structure and Interpretation of Computer Programs', subject: 'CS', section: 'All lectures',
    sourceType: 'cs61a', sourceUrl: 'https://cs61a.org/fa26/', instructor: 'John DeNero · Kay Ousterhout',
    platform: 'Pensieve + OK', term: 'Fall 2026', accent: 'blue', availability: 'public',
    note: 'Public course schedule. Only explicitly dated assignments are imported.', evidenceUrl: 'https://cs61a.org/fa26/',
  },
  math54: {
    id: 'math54', code: 'MATH 54', name: 'Linear Algebra and Differential Equations', subject: 'MATH', section: 'LEC 001 / 002',
    sourceType: 'math54_fa26', sourceUrl: 'https://math.berkeley.edu/~kwohm/Homework54-FA26.html', instructor: 'Ko Woon Ohm',
    platform: 'Gradescope', term: 'Fall 2026', accent: 'gold', availability: 'public',
    note: 'Ohm’s public homework page; submit on Gradescope.', evidenceUrl: mathOfferings,
  },
  cs61b: {
    id: 'cs61b', code: 'CS 61B', name: 'Data Structures', subject: 'CS', section: 'All lectures',
    sourceType: 'cs61b_fa26', sourceUrl: 'https://fa26.datastructur.es/', instructor: 'Joshua Hug · Manuel Sabin',
    platform: 'Gradescope + GitHub', term: 'Fall 2026', accent: 'green', availability: 'partial',
    note: 'Site is under construction. Only finalized, released schedule entries sync; undated labs and draft rows are excluded. Confirm submission times on Gradescope.',
    evidenceUrl: 'https://fa26.datastructur.es/', syllabusUrl: 'https://fa26.datastructur.es/policies/',
  },
  data8: {
    id: 'data8', code: 'DATA 8', name: 'Foundations of Data Science', subject: 'DATA', section: 'All lectures',
    sourceType: 'data8_fa26', sourceUrl: 'https://data8.org/fa26/', instructor: 'Lisa Yan',
    platform: 'Pensive + DataHub', term: 'Fall 2026', accent: 'purple', availability: 'public',
    note: 'Public course schedule. Invalid dates are excluded.', evidenceUrl: 'https://data8.org/fa26/', aliases: ['DATA C8', 'COMPSCI C8', 'STAT C8'],
  },
  cs70: {
    id: 'cs70', code: 'CS 70', name: 'Discrete Mathematics and Probability Theory', subject: 'CS', section: 'All lectures',
    sourceType: 'cs70_fa26', sourceUrl: 'https://www.eecs70.org/', instructor: 'Joshua Hug · Manuel Sabin',
    platform: 'Gradescope + Ed', term: 'Fall 2026', accent: 'purple', availability: 'pending',
    note: 'Fall 2026 site warns of stale information. Homework has no explicit due dates yet; no dates are inferred from lecture weeks. Add to check this source on sync.',
    evidenceUrl: 'https://www.eecs70.org/', syllabusUrl: 'https://www.eecs70.org/policies/',
  },
  cs61c: {
    id: 'cs61c', code: 'CS 61C', name: 'Great Ideas in Computer Architecture (Machine Structures)', subject: 'CS', section: 'All lectures',
    sourceType: 'cs61c_fa26', sourceUrl: 'https://cs61c.org/fa26/', instructor: 'Dan Garcia',
    platform: 'PrairieLearn (HW) · Gradescope (labs/projects)', term: 'Fall 2026', accent: 'blue', availability: 'public',
    note: 'Published schedule. Only released rows with an explicit due date are imported; confirm submission times on PrairieLearn or Gradescope.',
    evidenceUrl: 'https://cs61c.org/fa26/', syllabusUrl: 'https://cs61c.org/fa26/policies/',
  },
  datac88c: {
    id: 'datac88c', code: 'DATA C88C', name: 'Computational Structures in Data Science', subject: 'DATA', section: 'All lectures',
    sourceType: 'c88c_fa26', sourceUrl: 'https://c88c.org/fa26/', instructor: 'John DeNero',
    platform: 'Gradescope + Ed', term: 'Fall 2026', accent: 'green', availability: 'public',
    note: 'Public course schedule. Only explicitly dated assignments are imported.',
    evidenceUrl: 'https://c88c.org/fa26/', syllabusUrl: 'https://c88c.org/fa26/syllabus/',
    aliases: ['CS 88', 'COMPSCI C88C', 'DATA 88C', 'C88C'],
  },
  math51: {
    id: 'math51', code: 'MATH 51', name: 'Calculus I', subject: 'MATH', section: 'LEC 001 / 002 · shared homework',
    sourceType: 'math51_paulin_fa26', sourceUrl: math51Page, instructor: 'Alexander Paulin',
    platform: 'Gradescope · Google Sheets · bCourses', term: 'Fall 2026', accent: 'gold', availability: 'partial',
    note: 'Public homework/project schedule for both lectures. Section-specific quizzes are excluded. Contradictory midterm-week homework dates are withheld. Project times are not published.',
    evidenceUrl: mathOfferings, syllabusUrl: math51Page, aliases: ['MATH 1A', 'Calculus 1'],
  },
  math52_001: {
    id: 'math52_001', code: 'MATH 52', name: 'Calculus II', subject: 'MATH', section: 'LEC 001',
    sourceType: 'math52_001_reference', sourceUrl: 'https://math.berkeley.edu/~stankova/', instructor: 'Zvezdelina Stankova',
    platform: 'Fall 2026 assignment platform unconfirmed', term: 'Fall 2026', accent: 'gold', availability: 'reference',
    note: 'Fall 2026 instructor verified, but the personal page still describes Fall 2025. Reference link only; no homework sync.', evidenceUrl: mathOfferings, aliases: ['MATH 1B', 'Calculus 2'],
  },
  math52_002: {
    id: 'math52_002', code: 'MATH 52', name: 'Calculus II', subject: 'MATH', section: 'LEC 002',
    sourceType: 'math52_002_reference', sourceUrl: 'https://math.berkeley.edu/~hassr/', instructor: 'Ryan A. Hass',
    platform: 'bCourses (sign-in required)', term: 'Fall 2026', accent: 'gold', availability: 'reference',
    note: 'Current instructor links this class to bCourses. No public homework feed found; adding saves a reference link, not an authenticated bCourses connection.', evidenceUrl: mathOfferings, aliases: ['MATH 1B', 'Calculus 2'],
  },
  math53_001: {
    id: 'math53_001', code: 'MATH 53', name: 'Multivariable Calculus', subject: 'MATH', section: 'LEC 001',
    sourceType: 'math53_sethian_fa26', sourceUrl: 'https://math.berkeley.edu/~sethian/math53_2026/homeworks.html', instructor: 'James Sethian',
    platform: 'Public homework page · discussion-section submission', term: 'Fall 2026', accent: 'gold', availability: 'public',
    note: 'Homework is due in your Monday discussion section. Calendar entries mark the day, not 11:59 PM. Hidden old-semester homework is excluded.',
    evidenceUrl: mathOfferings, syllabusUrl: 'https://math.berkeley.edu/~sethian/math53_fall26.html', aliases: ['Calculus 3'],
  },
  math53_002: {
    id: 'math53_002', code: 'MATH 53', name: 'Multivariable Calculus', subject: 'MATH', section: 'LEC 002',
    sourceType: 'math53_002_reference', sourceUrl: 'https://classes.berkeley.edu/node/521143', instructor: 'Edward Frenkel',
    platform: 'Assignment platform unconfirmed', term: 'Fall 2026', accent: 'gold', availability: 'reference',
    note: 'Fall 2026 section verified; no current public assignment feed found. Sethian’s homework must not be used for this lecture.', evidenceUrl: mathOfferings, aliases: ['Calculus 3'],
  },
  math55: {
    id: 'math55', code: 'MATH 55', name: 'Discrete Mathematics', subject: 'MATH', section: 'LEC 001',
    sourceType: 'math55_reference', sourceUrl: 'https://math.berkeley.edu/~marks/', instructor: 'Andrew Marks',
    platform: 'Assignment platform unconfirmed', term: 'Fall 2026', accent: 'gold', availability: 'reference',
    note: 'Fall 2026 instructor verified; no current public homework schedule found. Reference link only.', evidenceUrl: mathOfferings,
  },
  math56: {
    id: 'math56', code: 'MATH 56', name: 'Linear Algebra', subject: 'MATH', section: 'Fall offering unconfirmed',
    sourceType: 'math56_unconfirmed', sourceUrl: mathOfferings, instructor: 'Not confirmed for Fall 2026',
    platform: 'No verified Fall 2026 source', term: 'Fall 2026', accent: 'gold', availability: 'unconfirmed',
    note: 'Not listed in the department’s Fall 2026 offerings. Past Math 56 pages are not current sources; adding is disabled until an offering is verified.', evidenceUrl: mathOfferings,
  },
  mbn10: {
    id: 'mbn10', code: 'MBN 10', name: 'Introduction to Human Nutrition', subject: 'MBN', section: 'LEC 001',
    sourceType: 'mbn10_reference', sourceUrl: 'https://classes.berkeley.edu/content/2026-fall-mbn-10-001-lec-001',
    instructor: 'William Joseph Evans · Marc Hellerstein · Ashley M. Reaver', platform: 'Assignment platform unconfirmed',
    term: 'Fall 2026', accent: 'green', availability: 'reference',
    note: 'Fall 2026 teaching team verified in Berkeley’s class listing. No public syllabus with assignment deadlines found; reference link only.',
    evidenceUrl: 'https://classes.berkeley.edu/taxonomy/term/424?page=27', aliases: ['NUSCTX 10', 'NUTRSCI 10', 'Nutrition'],
  },
  melcr1b_001: {
    id: 'melcr1b_001', code: 'MELC R1B', name: 'Reading and Composition · The Islamic Golden Age', subject: 'MELC', section: 'LEC 001',
    sourceType: 'melcr1b_001_reference', sourceUrl: 'https://classes.berkeley.edu/node/528045', instructor: 'Wihad Al-Tawil',
    platform: 'Assignment platform unconfirmed', term: 'Fall 2026', accent: 'purple', availability: 'reference',
    note: 'Official section and topic verified. No public assignment schedule found; reference link only.',
    evidenceUrl: 'https://classes.berkeley.edu/node/528045', aliases: ['NE STUD R1B', 'Middle Eastern Languages and Cultures', 'Reading and Composition B'],
  },
  melcr1b_002: {
    id: 'melcr1b_002', code: 'MELC R1B', name: 'Reading and Composition · Ishtar: Goddess of War and Sex', subject: 'MELC', section: 'LEC 002',
    sourceType: 'melcr1b_002_reference', sourceUrl: 'https://classes.berkeley.edu/content/2026-fall-melc-r1b-002-lec-002', instructor: 'Rachel Johanna Webberman',
    platform: 'Assignment platform unconfirmed', term: 'Fall 2026', accent: 'purple', availability: 'reference',
    note: 'Official section and topic verified. No public assignment schedule found; reference link only.',
    evidenceUrl: 'https://classes.berkeley.edu/content/2026-fall-melc-r1b-002-lec-002', aliases: ['NE STUD R1B', 'Middle Eastern Languages and Cultures', 'Reading and Composition B'],
  },
} satisfies Record<string, CatalogCourse>;

export const COURSE_CATALOG: CatalogCourse[] = Object.values(FALL_2026_SOURCES);
// Only classes whose source publishes dated homework are offered in the picker.
// Anything else belongs in a student's bCourses feed, not a browsable catalog.
export const HOMEWORK_FEED_AVAILABILITY: CourseAvailability[] = ['public', 'partial'];
// Subjects follow the classes the picker can actually list.
export const CATALOG_SUBJECTS: string[] = ['All', ...new Set(COURSE_CATALOG
  .filter(course => HOMEWORK_FEED_AVAILABILITY.includes(course.availability)).map(course => course.subject))];
export const AVAILABILITY_LABELS: Record<CourseAvailability, string> = {
  public: 'Public homework', partial: 'Partial homework feed', pending: 'Awaiting published deadlines',
  reference: 'Reference only · no homework sync', unconfirmed: 'Fall offering unconfirmed',
};
// Every connected class is fetched on each sync and mirrored to Google Calendar,
// so one account cannot add an unbounded number of sources.
export const MAX_COURSES_PER_USER = 20;

export function normalizeCourseCode(value: string) {
  return value.toUpperCase().replace(/^COMPSCI\s*/, 'CS').replace(/[^A-Z0-9]/g, '');
}

export function catalogBySourceType(sourceType: string) {
  return COURSE_CATALOG.find((course) => course.sourceType === sourceType);
}

export function publicCatalogSourceForCode(code: string, term = 'Fall 2026') {
  if (term !== 'Fall 2026') return undefined;
  return COURSE_CATALOG.find((course) => course.availability === 'public'
    && normalizeCourseCode(course.code) === normalizeCourseCode(code));
}

function urlKey(value: string) {
  const url = new URL(value);
  return `${url.protocol}//${url.host}${decodeURIComponent(url.pathname).replace(/\/$/, '')}`;
}

export function matchCatalogSource(code: string, sourceUrl: string) {
  return COURSE_CATALOG.find((course) => normalizeCourseCode(course.code) === normalizeCourseCode(code)
    && urlKey(course.sourceUrl) === urlKey(sourceUrl));
}

export function searchCourses(query: string, subject = 'All'): CatalogCourse[] {
  const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  return COURSE_CATALOG.filter((course) => {
    if (!HOMEWORK_FEED_AVAILABILITY.includes(course.availability)) return false;
    if (subject !== 'All' && subject !== course.subject) return false;
    const fields = [course.code, course.name, course.instructor, course.section, course.platform, ...(course.aliases ?? []),
      ...(course.subject === 'CS' ? ['Computer Science', course.code.replace('CS', 'COMPSCI')] : [])].map(normalize);
    return terms.every((term) => fields.some((field) => field.includes(term)));
  }).sort((a, b) => {
    const exact = (course: CatalogCourse) => normalize(course.code) === normalize(query) ? 1 : 0;
    return exact(b) - exact(a) || a.code.localeCompare(b.code, undefined, { numeric: true }) || a.section.localeCompare(b.section);
  });
}

export function courseSyncLabel(status: string) {
  return ({ verified: 'Homework synced', partial: 'Partial feed · review source', pending: 'Awaiting published deadlines',
    reference: 'Reference only · no homework sync', needs_attention: 'Check source · saved dates may be stale', ready: 'Not synced yet' } as Record<string, string>)[status] ?? 'Check source';
}
