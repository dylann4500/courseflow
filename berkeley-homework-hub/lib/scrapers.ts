import { fetchPublicPage, type Resolver } from './safe-fetch.ts';

const MAX_SOURCE_BYTES = 5_000_000;

export type ScrapedAssignment = {
  title: string;
  kind: string;
  dueAt: string;
  sourceUrl: string;
  dueDateOnly?: boolean;
  dueNote?: string;
};

export class SourcePendingError extends Error {}

const entityMap: Record<string, string> = {
  '&amp;': '&', '&nbsp;': ' ', '&#39;': "'", '&quot;': '"', '&ndash;': '–', '&mdash;': '—',
};

const monthNumbers: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function withoutComments(value: string) {
  // Some instructor pages leave the old semester in an unclosed HTML comment.
  return value.replace(/<!--[\s\S]*?(?:-->|$)/g, ' ');
}

function cleanHtml(value: string) {
  return withoutComments(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|nbsp|#39|quot|ndash|mdash);/g, (match) => entityMap[match] ?? match)
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => {
      const value = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
      return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function semesterYear(url: string) {
  const match = url.match(/(?:^|[\/_-])(?:fa|sp|su)(\d{2})(?:[\/_.-]|$)/i);
  return match ? 2000 + Number(match[1]) : 2026;
}

function pacificDueDate(year: number, month: number, day: number, hour = 23, minute = 59) {
  if (!isValidDateParts(year, month, day, hour, minute)) throw new Error('Invalid source date');
  const pad = (value: number) => String(value).padStart(2, '0');
  const probe = new Date(Date.UTC(year, month - 1, day, hour + 8, minute));
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' }).formatToParts(probe);
  const isDaylight = zone.some((part) => part.type === 'timeZoneName' && part.value === 'GMT-7');
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00${isDaylight ? '-07:00' : '-08:00'}`;
}

function isValidDateParts(year: number, month: number, day: number, hour = 0, minute = 0) {
  if (month < 1 || month > 12 || day < 1 || hour < 0 || hour > 23 || minute < 0 || minute > 59) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Custom course URLs are user-supplied, so sync uses the same private-network,
// redirect, and size guards as course discovery.
export async function scrapeCoursePage(sourceType: string, sourceUrl: string, fetcher: typeof fetch = fetch, resolver?: Resolver): Promise<ScrapedAssignment[]> {
  const page = await fetchPublicPage(sourceUrl, {
    fetcher, resolver, maxBytes: MAX_SOURCE_BYTES, timeoutMs: 8000,
    userAgent: 'Courseflow/1.1 (+Fall 2026 assignment sync)',
  });
  return parseCoursePage(sourceType, page.html, sourceUrl);
}

export function parseCoursePage(sourceType: string, html: string, sourceUrl: string): ScrapedAssignment[] {
    const visible = cleanHtml(html);
    if (sourceType !== 'custom' && !/(?:Fall\s*2026|2026\s*Fall|FA26)/i.test(visible)
      && !(sourceType === 'math53_sethian_fa26' && /Lecture\s*1:[^<>]*2026/i.test(visible))) {
      throw new SourcePendingError('The source does not identify the current Fall 2026 semester.');
    }
    if (['cs70_fa26', 'cs61c_fa26'].includes(sourceType) && /under construction|all (?:content|dates and policies) (?:is|are) tentative/i.test(visible)) {
      throw new SourcePendingError('The course has not finalized its Fall 2026 source.');
    }
    // Data C88C publishes the same syllabus-item markup as CS 61A.
    if (sourceType === 'cs61a' || sourceType === 'c88c_fa26') return parseCS61A(html, sourceUrl);
    if (sourceType === 'math54_fa26') return parseMath54Fall2026(html, sourceUrl);
    if (sourceType === 'cs61b_fa26') return parseCS61BFall2026(html, sourceUrl);
    if (sourceType === 'data8_fa26') return parseData8Fall2026(html, sourceUrl);
    if (sourceType === 'math51_paulin_fa26') return parseMath51Fall2026(html, sourceUrl);
    if (sourceType === 'math53_sethian_fa26') return parseMath53Fall2026(html, sourceUrl);
    if (sourceType === 'cs61c_fa26' || sourceType === 'cs70_fa26') return parseExplicitTableDeadlines(html, sourceUrl);
    return parseGenericCoursePage(html, sourceUrl);
}

export function parseCS61BFall2026(html: string, sourceUrl: string): ScrapedAssignment[] {
  const year = semesterYear(sourceUrl);
  const results: ScrapedAssignment[] = [];
  const visible = withoutComments(html).replace(/<tr\b[^>]*class=["'][^"']*\bunfinalized-row\b[^"']*["'][^>]*>[\s\S]*?<\/tr>/gi, '');
  const pattern = /<a[^>]+href=["']([^"']+)["'][^>]*>((?:(?!<\/a>)[\s\S])*?)<\/a>\s*(?:<[^>]+>\s*)*\(due\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\)/gi;
  const months = Object.fromEntries(Object.entries(monthNumbers).map(([name, value]) => [name.slice(0, 3), value]));
  for (const match of visible.matchAll(pattern)) {
    if (/\bsecret-link\b|\bdisabled-link\b/.test(match[0])) continue;
    const title = cleanHtml(match[2]);
    if (!/(?:HW|Homework|Project|Lab)/i.test(title)) continue;
    if (!isValidDateParts(year, months[match[3].toLowerCase()], Number(match[4]))) continue;
    results.push({
      title,
      kind: /project/i.test(title) ? 'Project' : /lab/i.test(title) ? 'Lab' : 'Homework',
      dueAt: pacificDueDate(year, months[match[3].toLowerCase()], Number(match[4])),
      dueDateOnly: true,
      dueNote: 'Due date from the finalized schedule. Confirm the submission time on Gradescope.',
      sourceUrl: new URL(match[1], sourceUrl).toString(),
    });
  }
  return results;
}

export function parseMath51Fall2026(html: string, sourceUrl: string): ScrapedAssignment[] {
  const results: ScrapedAssignment[] = [];
  const visible = withoutComments(html);
  const hasHomeworkTime = /due each Wednesday at 11[.:]59\s*pm/i.test(cleanHtml(visible));
  // Only the assignment headings carry deadlines. Lecture/material rows contain
  // the same homework numbers but are release dates, not due dates.
  for (const block of visible.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>([\s\S]*?)(?=<button\b|$)/gi)) {
    const header = cleanHtml(block[1]);
    if (!/^Assignments\s*-/i.test(header)) continue;
    const conflictingHomework = /Friday after Midterm/i.test(header) && /homework is due the day before the midterm/i.test(cleanHtml(block[2]));
    for (const match of header.matchAll(/(Homework|Project)\s+(\d+)\s*\((\d{1,2})\/(\d{1,2})(?=[,)])/gi)) {
      const homework = match[1].toLowerCase() === 'homework';
      if (homework && conflictingHomework) continue;
      const month = Number(match[3]);
      const day = Number(match[4]);
      if (month < 8 || month > 12 || !isValidDateParts(2026, month, day)) continue;
      results.push({ title: `${homework ? 'Homework' : 'Project'} ${match[2]}`, kind: homework ? 'Homework' : 'Project',
        dueAt: pacificDueDate(2026, month, day), sourceUrl,
        dueDateOnly: !homework || !hasHomeworkTime,
        dueNote: homework && hasHomeworkTime ? '11:59 PM Pacific, per the homework policy.' : 'Date published; confirm the submission time on Gradescope.',
      });
    }
  }
  return results;
}

export function parseMath53Fall2026(html: string, sourceUrl: string): ScrapedAssignment[] {
  const visible = withoutComments(html);
  if (!/due in your section on Monday of the listed week/i.test(cleanHtml(visible))) {
    throw new SourcePendingError('The section deadline policy changed; source review is required.');
  }
  const results: ScrapedAssignment[] = [];
  for (const heading of visible.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)) {
    const match = cleanHtml(heading[1]).match(/(?:Homework\s+(?:Work\s+)?(?:from|for)\s+)?Week\s+(\w+):\s*Due Week of\s+(August|September|Sept\.?|October|Oct\.?|November|Nov\.?|December|Dec\.?)\s+(\d{1,2})/i);
    if (!match) continue;
    const month = Object.entries(monthNumbers).find(([name]) => name.startsWith(match[2].toLowerCase().replace('.', '')))?.[1];
    const day = Number(match[3]);
    if (!month || !isValidDateParts(2026, month, day)) continue;
    // Never guess a holiday exception or roll a stale semester date forward.
    if (new Date(Date.UTC(2026, month - 1, day)).getUTCDay() !== 1) continue;
    results.push({ title: `Homework — Week ${match[1]}`, kind: 'Written Problem Set', dueAt: pacificDueDate(2026, month, day),
      dueDateOnly: true, dueNote: 'Due in your Monday discussion section, not at the end of the day. Check your section time.', sourceUrl });
  }
  return results;
}

// CS70/61C have not published a usable finalized feed yet. Only explicit due
// labels on released links are eligible once their construction warning clears.
export function parseExplicitTableDeadlines(html: string, sourceUrl: string): ScrapedAssignment[] {
  const results: ScrapedAssignment[] = [];
  for (const cell of withoutComments(html).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)) {
    if (/disabled-link|secret-link/i.test(cell[1])) continue;
    const anchor = cell[1].match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    const title = cleanHtml(anchor[2]);
    if (!/^(?:Homework|HW|Lab|Project)\s*\d/i.test(title)) continue;
    const url = new URL(anchor[1], sourceUrl);
    if (url.protocol !== 'https:') continue;
    const text = cleanHtml(cell[1]);
    for (const due of text.matchAll(/(?:\b([AB]):\s*)?\bDue\s*:?[ \t]*(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?:\s+(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm))?/gi)) {
      if (due[4] && due[4] !== '2026') continue;
      const month = Number(due[2]);
      const day = Number(due[3]);
      const hour = due[5] ? Number(due[5]) % 12 + (due[7].toLowerCase() === 'pm' ? 12 : 0) : 23;
      const minute = due[6] ? Number(due[6]) : 59;
      if (month < 8 || month > 12 || !isValidDateParts(2026, month, day, hour, minute)) continue;
      results.push({ title: `${title}${due[1] ? ` — Part ${due[1].toUpperCase()}` : ''}`,
        kind: /^lab/i.test(title) ? 'Lab' : /^project/i.test(title) ? 'Project' : 'Homework',
        dueAt: pacificDueDate(2026, month, day, hour, minute), dueDateOnly: !due[5],
        dueNote: due[5] ? '' : 'Date published; confirm the submission time on the course platform.', sourceUrl: url.toString() });
    }
  }
  return results;
}

export function parseData8Fall2026(html: string, sourceUrl: string): ScrapedAssignment[] {
  const year = semesterYear(sourceUrl);
  const text = cleanHtml(html);
  const results: ScrapedAssignment[] = [];
  const pattern = /((?:Homework|Lab)\s+\d+|Project\s+\d+(?:\s*:?\s*(?:Checkpoint|Entire project))?)\s*(?:[^()]{0,80})?\((?:Checkpoint\s+|Entire project\s+)?due\s+(\d{1,2})\/(\d{1,2})\)/gi;
  for (const match of text.matchAll(pattern)) {
    const title = match[1].replace(/\s+/g, ' ').trim();
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = /^Homework/i.test(title) ? 10 : 17;
    if (!isValidDateParts(year, month, day, hour)) continue;
    results.push({
      title,
      kind: /^Lab/i.test(title) ? 'Lab' : /^Project/i.test(title) ? 'Project' : 'Homework',
      dueAt: pacificDueDate(year, month, day, hour, 0),
      sourceUrl,
    });
  }
  return Array.from(new Map(results.map((item) => [`${item.title}-${item.dueAt}`, item])).values());
}

export function parseCS61A(html: string, sourceUrl: string): ScrapedAssignment[] {
  const year = semesterYear(sourceUrl);
  const results: ScrapedAssignment[] = [];
  const itemPattern = /<div class=["']syllabus-item["'][^>]*>([\s\S]*?)<\/div>/gi;
  for (const match of withoutComments(html).matchAll(itemPattern)) {
    const item = match[1];
    const label = item.match(/label-(homework-released|homework|lab|project)[^"']*["'][^>]*>([^<]+)<\/strong>/i);
    const fullText = cleanHtml(item);
    const due = fullText.match(/\bdue\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?\s*(\d{1,2})\/(\d{1,2})/i);
    if (!label || !due) continue;
    const labelText = cleanHtml(label[2]);
    const kind = label[1].startsWith('homework') ? 'Homework' : `${label[1][0].toUpperCase()}${label[1].slice(1)}`;
    const topic = fullText.replace(labelText, '').replace(/\(due[\s\S]*$/i, '').trim();
    const href = item.match(/href=["']([^"']+)["']/i)?.[1];
    const assignmentUrl = href ? new URL(href, sourceUrl).toString() : sourceUrl;
    results.push({
      title: topic ? `${labelText}: ${topic}` : labelText,
      kind,
      dueAt: pacificDueDate(year, Number(due[1]), Number(due[2])),
      sourceUrl: assignmentUrl,
    });
    if (kind === 'Project') {
      for (const checkpoint of fullText.matchAll(/\bcheckpoint(?:\s+(\d+))?\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?\s*(\d{1,2})\/(\d{1,2})/gi)) {
        results.push({
          title: `${labelText} Checkpoint${checkpoint[1] ? ` ${checkpoint[1]}` : ''}${topic ? `: ${topic}` : ''}`,
          kind: 'Project checkpoint',
          dueAt: pacificDueDate(year, Number(checkpoint[2]), Number(checkpoint[3])),
          sourceUrl: assignmentUrl,
        });
      }
    }
  }
  return results;
}

export function parseMath54Fall2026(html: string, sourceUrl: string): ScrapedAssignment[] {
  const year = semesterYear(sourceUrl);
  const results: ScrapedAssignment[] = [];
  const sectionPattern = /<section[^>]*class=["'][^"']*\bassignment\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/gi;
  for (const match of withoutComments(html).matchAll(sectionPattern)) {
    const section = match[1];
    const title = cleanHtml(section.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? '');
    const due = cleanHtml(section).match(/Due:\s*(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?,?\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,\s*(\d{4}))?,\s*(\d{1,2}):(\d{2})\s*(am|pm)/i);
    if (!title || !due) continue;
    let hour = Number(due[4]);
    const meridiem = due[6].toLowerCase();
    if (meridiem === 'pm' && hour !== 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    results.push({
      title,
      kind: 'Written Problem Set',
      dueAt: pacificDueDate(Number(due[3] ?? year), monthNumbers[due[1].toLowerCase()], Number(due[2]), hour, Number(due[5])),
      sourceUrl,
    });
  }
  return results;
}

export function parseGenericCoursePage(html: string, sourceUrl: string): ScrapedAssignment[] {
  const text = cleanHtml(html);
  const year = semesterYear(sourceUrl);
  const results: ScrapedAssignment[] = [];
  const pattern = /((?:homework|assignment|problem set|worksheet|quiz|lab|project)\s*[#:]?\s*\d+[^.]{0,100}?)\s+(?:due\s*)?(\d{1,2})\/(\d{1,2})/gi;
  for (const match of text.matchAll(pattern)) {
    const raw = match[1].replace(/\s+/g, ' ').trim();
    const kind = raw.match(/homework|assignment|problem set|worksheet|quiz|lab|project/i)?.[0] ?? 'Assignment';
    results.push({
      title: raw.slice(0, 120),
      kind: kind.replace(/\b\w/g, (letter) => letter.toUpperCase()),
      dueAt: pacificDueDate(year, Number(match[2]), Number(match[3])),
      sourceUrl,
    });
  }
  return results.slice(0, 30);
}
