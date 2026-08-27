export type ScrapedAssignment = {
  title: string;
  kind: string;
  dueAt: string;
  sourceUrl: string;
};

const entityMap: Record<string, string> = {
  '&amp;': '&', '&nbsp;': ' ', '&#39;': "'", '&quot;': '"', '&ndash;': '–', '&mdash;': '—',
};

const monthNumbers: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function withoutComments(value: string) {
  return value.replace(/<!--[\s\S]*?-->/g, ' ');
}

function cleanHtml(value: string) {
  return withoutComments(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|nbsp|#39|quot|ndash|mdash);/g, (match) => entityMap[match] ?? match)
    .replace(/\s+/g, ' ')
    .trim();
}

function semesterYear(url: string) {
  const match = url.match(/(?:^|[\/_-])(?:fa|sp|su)(\d{2})(?:[\/_.-]|$)/i);
  return match ? 2000 + Number(match[1]) : 2026;
}

function pacificDueDate(year: number, month: number, day: number, hour = 23, minute = 59) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const probe = new Date(`${year}-${pad(month)}-${pad(day)}T12:00:00Z`);
  const isDaylight = probe.getUTCMonth() > 2 && probe.getUTCMonth() < 10;
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00${isDaylight ? '-07:00' : '-08:00'}`;
}

function isValidDateParts(year: number, month: number, day: number, hour = 0, minute = 0) {
  if (month < 1 || month > 12 || day < 1 || hour < 0 || hour > 23 || minute < 0 || minute > 59) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export async function scrapeCoursePage(sourceType: string, sourceUrl: string): Promise<ScrapedAssignment[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(sourceUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'Courseflow/1.1 (+Fall 2026 assignment sync)' },
    });
    if (!response.ok) throw new Error(`Source returned ${response.status}`);
    const html = await response.text();
    if (sourceType === 'cs61a') return parseCS61A(html, sourceUrl);
    if (sourceType === 'math54_fa26') return parseMath54Fall2026(html, sourceUrl);
    if (sourceType === 'cs61b_fa26') return parseCS61BFall2026(html, sourceUrl);
    if (sourceType === 'data8_fa26') return parseData8Fall2026(html, sourceUrl);
    return parseGenericCoursePage(html, sourceUrl);
  } finally {
    clearTimeout(timeout);
  }
}

export function parseCS61BFall2026(html: string, sourceUrl: string): ScrapedAssignment[] {
  const year = semesterYear(sourceUrl);
  const results: ScrapedAssignment[] = [];
  const visible = withoutComments(html);
  const pattern = /<a[^>]+href=["']([^"']+)["'][^>]*>((?:(?!<\/a>)[\s\S])*?)<\/a>\s*(?:<[^>]+>\s*)*\(due\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\)/gi;
  const months = Object.fromEntries(Object.entries(monthNumbers).map(([name, value]) => [name.slice(0, 3), value]));
  for (const match of visible.matchAll(pattern)) {
    const title = cleanHtml(match[2]);
    if (!/(?:HW|Homework|Project)/i.test(title)) continue;
    results.push({
      title,
      kind: /project/i.test(title) ? 'Project' : 'Homework',
      dueAt: pacificDueDate(year, months[match[3].toLowerCase()], Number(match[4])),
      sourceUrl: new URL(match[1], sourceUrl).toString(),
    });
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
    const due = cleanHtml(item).match(/\(due\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?\s*(\d{1,2})\/(\d{1,2})\)/i);
    if (!label || !due) continue;
    const labelText = cleanHtml(label[2]);
    const kind = label[1].startsWith('homework') ? 'Homework' : `${label[1][0].toUpperCase()}${label[1].slice(1)}`;
    const fullText = cleanHtml(item);
    const topic = fullText.replace(labelText, '').replace(/\(due[\s\S]*$/i, '').trim();
    const href = item.match(/href=["']([^"']+)["']/i)?.[1];
    results.push({
      title: topic ? `${labelText}: ${topic}` : labelText,
      kind,
      dueAt: pacificDueDate(year, Number(due[1]), Number(due[2])),
      sourceUrl: href ? new URL(href, sourceUrl).toString() : sourceUrl,
    });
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
