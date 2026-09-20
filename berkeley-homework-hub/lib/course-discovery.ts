import { COURSE_CATALOG, matchCatalogSource, normalizeCourseCode } from './course-catalog.ts';
import { parseCoursePage, parseGenericCoursePage, type ScrapedAssignment } from './scrapers.ts';
import { fetchPublicPage, resolveAddresses, safePublicUrl, type Resolver } from './safe-fetch.ts';

export { safePublicUrl };

export type CourseDiscoveryInput = {
  code: string;
  name?: string;
  instructor?: string;
  section?: string;
  website?: string;
};

export type CourseDiscoveryResult = {
  status: 'found' | 'bcourses' | 'gradescope' | 'not_found';
  message: string;
  sourceUrl?: string;
  platform?: string;
  assignments?: ScrapedAssignment[];
  evidenceUrls: string[];
};

const MAX_HTML_BYTES = 1_500_000;
const TERM = 'Fall 2026';

function decodeHtml(value: string) {
  return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/gi, '/');
}

function visibleText(html: string) {
  return decodeHtml(html.replace(/<!--([\s\S]*?)(?:-->|$)/g, ' ').replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function fetchHtml(value: string, fetcher: typeof fetch, resolver: Resolver) {
  return fetchPublicPage(value, {
    fetcher, resolver, maxBytes: MAX_HTML_BYTES, timeoutMs: 6000, requireHtml: true,
    userAgent: 'Courseflow/1.2 (+public course source discovery)',
  });
}

function pageLinks(html: string, base: string) {
  const links: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = visibleText(match[2]);
    if (!/(?:homework|assignments?|schedule|calendar|syllabus|course\s*website)/i.test(`${label} ${match[1]}`)) continue;
    try {
      const url = new URL(decodeHtml(match[1]), base);
      if (url.protocol === 'https:') links.push(url.toString());
    } catch { /* Ignore malformed links. */ }
  }
  return [...new Set(links)].slice(0, 8);
}

function searchLinks(html: string) {
  const links: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["']/gi)) {
    try {
      const raw = decodeHtml(match[1]);
      const wrapper = new URL(raw, 'https://html.duckduckgo.com');
      const target = wrapper.searchParams.get('uddg') ?? (wrapper.hostname.endsWith('duckduckgo.com') ? '' : wrapper.toString());
      if (target && new URL(target).protocol === 'https:') links.push(target);
    } catch { /* Ignore malformed results. */ }
  }
  return [...new Set(links)].slice(0, 8);
}

function identityScore(input: CourseDiscoveryInput, html: string, url: string) {
  const text = visibleText(html).toLowerCase();
  const compact = text.replace(/[^a-z0-9]/g, '');
  const code = normalizeCourseCode(input.code).toLowerCase();
  let score = compact.includes(code) ? 4 : 0;
  if (/(?:fall\s*2026|2026\s*fall|fa26)/i.test(text) || /(?:fa26|fall.?2026)/i.test(url)) score += 4;
  if (input.instructor) {
    const last = input.instructor.trim().split(/\s+/).at(-1)?.toLowerCase();
    if (last && text.includes(last)) score += 2;
  }
  if (input.section && text.includes(input.section.toLowerCase())) score += 1;
  if (/berkeley|calnet|bcourses/i.test(`${text.slice(0, 10000)} ${url}`)) score += 1;
  return score;
}

function platformOnPage(html: string) {
  const text = visibleText(html);
  const gradescope = /gradescope/i.test(text) || /gradescope\.com/i.test(html);
  const bcourses = /\bbcourses\b/i.test(text) || /bcourses\.berkeley\.edu/i.test(html);
  return { gradescope, bcourses };
}

async function inspect(input: CourseDiscoveryInput, urls: string[], fetcher: typeof fetch, resolver: Resolver) {
  const evidence: string[] = [];
  let sawGradescope = false;
  let sawBcourses = false;
  const visited = new Set<string>();
  const queue = [...urls];
  for (let round = 0; round < 2 && queue.length; round += 1) {
    const batch = queue.splice(0, 8).filter(url => !visited.has(url));
    batch.forEach(url => visited.add(url));
    const pages = await Promise.all(batch.map(url => fetchHtml(url, fetcher, resolver).catch(() => null)));
    for (const page of pages) {
      if (!page) continue;
      const score = identityScore(input, page.html, page.url);
      if (score < 5) continue;
      evidence.push(page.url);
      const platform = platformOnPage(page.html);
      sawGradescope ||= platform.gradescope;
      sawBcourses ||= platform.bcourses;
      let assignments: ScrapedAssignment[] = [];
      try {
        const catalog = matchCatalogSource(input.code, page.url);
        assignments = catalog ? parseCoursePage(catalog.sourceType, page.html, page.url) : parseGenericCoursePage(page.html, page.url);
      } catch { /* Invalid dates or an unready source make this candidate unusable. */ }
      if (assignments.length) return { page, assignments, evidence, sawGradescope, sawBcourses };
      queue.push(...pageLinks(page.html, page.url).filter(url => !visited.has(url)));
    }
  }
  return { evidence, sawGradescope, sawBcourses };
}

export async function discoverCourseSource(input: CourseDiscoveryInput, fetcher: typeof fetch = fetch, resolver: Resolver = resolveAddresses): Promise<CourseDiscoveryResult> {
  const code = input.code.trim().toUpperCase();
  const catalog = COURSE_CATALOG.find(course => normalizeCourseCode(course.code) === normalizeCourseCode(code)
    && (!input.instructor || course.instructor.toLowerCase().includes(input.instructor.toLowerCase())));
  const seeds: string[] = [];
  if (input.website) seeds.push((await safePublicUrl(input.website, resolver)).toString());
  if (catalog && catalog.availability !== 'unconfirmed') seeds.push(catalog.sourceUrl);

  if (!seeds.length) {
    const terms = [code, input.name, input.instructor, input.section, TERM, 'homework assignments schedule Berkeley'].filter(Boolean).join(' ');
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(terms)}`;
    try {
      const search = await fetchHtml(searchUrl, fetcher, resolver);
      seeds.push(...searchLinks(search.html));
    } catch { /* A known website can still be verified when search is unavailable. */ }
  }

  const result = await inspect({ ...input, code }, [...new Set(seeds)], fetcher, resolver);
  if ('page' in result && result.page) {
    const platform = result.sawGradescope ? 'Gradescope + public course website' : result.sawBcourses ? 'bCourses + public course website' : 'Public course website';
    return { status: 'found', message: `Found and verified a public assignment schedule for ${code}.`, sourceUrl: result.page.url,
      platform, assignments: result.assignments, evidenceUrls: [...new Set(result.evidence)] };
  }
  if (result.sawBcourses) return { status: 'bcourses', message: `The public course information points to bCourses, but no public deadline schedule was verified. Import your bCourses calendar feed.`, evidenceUrls: result.evidence };
  if (result.sawGradescope) return { status: 'gradescope', message: `The course appears to use Gradescope, but no public deadline schedule was verified. Connect the Gradescope companion while signed in.`, evidenceUrls: result.evidence };
  return { status: 'not_found', message: `No safe public Fall 2026 assignment schedule was verified. Check bCourses first, then Gradescope; this request has been saved for review.`, evidenceUrls: result.evidence };
}
