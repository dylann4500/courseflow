(() => {
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const COURSE_RE = /\b(COMPSCI|CS|MATH|DATA|STAT|EECS|EE|BIO|CHEM|PHYSICS|ECON|MBN|MELC)\s*([CR]?\d+[A-Z]?)\b/i;

  function clean(value) {
    return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function courseCode(text) {
    const match = clean(text).match(COURSE_RE);
    if (!match) return '';
    const subject = match[1].toUpperCase() === 'COMPSCI' ? 'CS' : match[1].toUpperCase();
    return `${subject} ${match[2].toUpperCase()}`;
  }

  // Convert a Berkeley wall-clock deadline to an exact instant without assuming
  // that the student's computer is already set to Pacific time.
  function pacificInstant(year, month, day, hour, minute) {
    const wall = Date.UTC(year, month, day, hour, minute, 0);
    const formatter = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });
    let instant = wall;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
      const shown = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      if (shown === wall) return new Date(instant).toISOString();
      instant += wall - shown;
    }
    return null;
  }

  function deadline(text, datetime) {
    if (datetime) {
      const value = new Date(datetime);
      if (Number.isFinite(value.getTime())) return value.toISOString();
    }
    const value = clean(text).replace(/\b(?:due(?: date)?|deadline)\b\s*:?/i, '').replace(/\b(?:PDT|PST|Pacific)\b/gi, '').trim();
    const match = value.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,?\s+(20\d{2}))?(?:\s+(?:at\s+)?)?(\d{1,2}):(\d{2})\s*([ap]m)\b/i);
    if (!match) return null;
    const month = MONTHS[match[1].slice(0, match[1].toLowerCase().startsWith('sept') ? 4 : 3).toLowerCase()];
    const year = Number(match[3] || 2026);
    let hour = Number(match[4]) % 12;
    if (match[6].toLowerCase() === 'pm') hour += 12;
    const day = Number(match[2]);
    const minute = Number(match[5]);
    if (month === undefined || day < 1 || day > 31 || minute > 59) return null;
    return pacificInstant(year, month, day, hour, minute);
  }

  function kind(title) {
    if (/\blab\b/i.test(title)) return 'Lab';
    if (/\b(project|checkpoint)\b/i.test(title)) return 'Project';
    if (/\b(quiz|exam|midterm|final)\b/i.test(title)) return 'Exam';
    if (/\bworksheet\b/i.test(title)) return 'Worksheet';
    return 'Homework';
  }

  function dueCell(row) {
    const cells = [...row.querySelectorAll(':scope > th, :scope > td')];
    const table = row.closest('table');
    const headers = table ? [...table.querySelectorAll('thead th')].map(node => clean(node.textContent)) : [];
    let index = headers.findIndex(header => /^(due|due date|deadline)$/i.test(header));
    if (index < 0) index = headers.findIndex(header => /\bdue\b/i.test(header) && !/late/i.test(header));
    if (index >= 0 && cells[index]) return cells[index];
    return cells.find(cell => /\b(?:due|deadline)\b/i.test(cell.textContent || '') && !/late due/i.test(cell.textContent || '')) || null;
  }

  function mainDueTime(row) {
    // Gradescope's current student dashboard renders assignment names as
    // buttons and exposes semantic labels on its time elements. Prefer those
    // labels over column position so the Release and Late Due dates cannot be
    // mistaken for the actual deadline.
    const times = [...row.querySelectorAll('time[datetime]')];
    return times.find(node => /\bdue at\b/i.test(node.getAttribute('aria-label') || '')
      && !/released|late due/i.test(node.getAttribute('aria-label') || '')) || null;
  }

  function titleElement(row) {
    return row.querySelector('button.js-submitAssignment, button[data-assignment-id], a[href*="/assignments/"]')
      || row.querySelector(':scope > th:first-child button, :scope > th:first-child a, :scope > td:first-child button, :scope > td:first-child a');
  }

  function assignmentIdentity(element, courseId, title) {
    const direct = element?.getAttribute?.('data-assignment-id');
    if (direct && /^\d+$/.test(direct)) return direct;
    const href = element?.getAttribute?.('href') || element?.href || '';
    const fromLink = href.match(/\/assignments\/(\d+)/)?.[1];
    if (fromLink) return fromLink;
    const fromAction = element?.getAttribute?.('onclick')?.match(/\b(\d{3,})\b/)?.[1];
    if (fromAction) return fromAction;
    // Current Gradescope buttons normally expose data-assignment-id. This
    // deterministic fallback keeps an unusual row stable across due-date edits.
    let hash = 2166136261;
    for (const character of `${courseId}:${title.toLowerCase()}`) { hash ^= character.charCodeAt(0); hash = Math.imul(hash, 16777619); }
    return `row-${(hash >>> 0).toString(16)}`;
  }

  function courseName(heading, code) {
    const cleanedHeading = clean(heading).replace(COURSE_RE, '').replace(/\b(?:Fall|Spring|Summer|Winter)\s+20\d{2}\b/ig, '')
      .replace(/\bCourse\s*ID\s*:\s*\d+\b/ig, '').replace(/^[\s·:–—-]+|[\s·:–—-]+$/g, '');
    const candidates = [...document.querySelectorAll('h1,h2,h3,[class*="course"][class*="name"],[class*="course"][class*="title"]')]
      .map(node => clean(node.textContent)).filter(text => text.length > 4 && text.length <= 160 && text !== code
        && !/^(dashboard|instructors?|course actions?|regrade requests?)$/i.test(text)
        && !/\bCourse\s*ID\b/i.test(text) && !/^Fall 2026$/i.test(text));
    const descriptive = candidates.find(text => !COURSE_RE.test(text) && /[A-Za-z]{4}/.test(text));
    return (descriptive || cleanedHeading || `${code || 'Gradescope course'} assignments`).slice(0, 160);
  }

  function scan() {
    const match = location.pathname.match(/^\/courses\/(\d+)/);
    if (!match) return { error: 'Open a Gradescope course assignments page first.' };
    const heading = clean(document.querySelector('h1, .courseHeader--title, [class*="courseHeader"]')?.textContent || document.title);
    const code = courseCode(heading) || courseCode(document.title);
    const name = courseName(heading, code);
    const rows = [...document.querySelectorAll('table tbody tr, [role="row"]')];
    const assignments = new Map();
    let candidates = 0;
    let undated = 0;
    for (const row of rows) {
      const element = titleElement(row);
      if (!element) continue;
      candidates += 1;
      const title = clean(element.textContent || element.getAttribute('aria-label'));
      if (!title) continue;
      const id = assignmentIdentity(element, match[1], title);
      if (assignments.has(id)) continue;
      const href = element.getAttribute?.('href') || element.href;
      const url = href ? new URL(href, location.href) : new URL(`/courses/${match[1]}/assignments/${id}`, location.origin);
      const cell = dueCell(row);
      const time = mainDueTime(row) || cell?.querySelector('time[datetime]') || row.querySelector('[data-due-date]');
      const dueAt = deadline(cell?.textContent || row.textContent, time?.getAttribute('datetime') || time?.getAttribute('data-due-date'));
      if (!dueAt) { undated += 1; continue; }
      assignments.set(id, { externalId: id, title, kind: kind(title), dueAt, sourceUrl: url.toString() });
    }
    return {
      provider: 'gradescope',
      course: { externalId: match[1], code, name: name.slice(0, 160), term: 'Fall 2026', sourceUrl: `https://${location.hostname}/courses/${match[1]}` },
      assignments: [...assignments.values()],
      page: { rows: rows.length, candidates, skipped: undated }
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.type === 'SCAN_COURSE') respond(scan());
  });

  // Auto-sync is conservative: it runs only after a complete, identifiable
  // Gradescope course page has rendered and the user enabled it in the popup.
  window.setTimeout(() => {
    const payload = scan();
    if (!payload.error && payload.course.code && payload.assignments.length) chrome.runtime.sendMessage({ type: 'PAGE_SCAN_READY', payload });
  }, 2500);
})();
