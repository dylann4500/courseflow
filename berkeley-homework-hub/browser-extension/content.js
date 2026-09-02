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

  function scan() {
    const match = location.pathname.match(/^\/courses\/(\d+)/);
    if (!match) return { error: 'Open a Gradescope course assignments page first.' };
    const heading = clean(document.querySelector('h1, .courseHeader--title, [class*="courseHeader"]')?.textContent || document.title);
    const code = courseCode(heading) || courseCode(document.title);
    const name = heading.replace(COURSE_RE, '').replace(/^[\s·:–—-]+|[\s·:–—-]+$/g, '') || heading || 'Gradescope course';
    const rows = [...document.querySelectorAll('tr, [role="row"]')];
    const assignments = new Map();
    for (const row of rows) {
      const link = row.querySelector('a[href*="/assignments/"]');
      if (!link) continue;
      const url = new URL(link.href, location.href);
      const id = url.pathname.match(/\/assignments\/(\d+)/)?.[1];
      const title = clean(link.textContent || link.getAttribute('aria-label'));
      if (!id || !title || assignments.has(id)) continue;
      const cell = dueCell(row);
      const time = cell?.querySelector('time[datetime]') || row.querySelector('[data-due-date]');
      const dueAt = deadline(cell?.textContent || row.textContent, time?.getAttribute('datetime') || time?.getAttribute('data-due-date'));
      if (!dueAt) continue;
      assignments.set(id, { externalId: id, title, kind: kind(title), dueAt, sourceUrl: url.toString() });
    }
    return {
      provider: 'gradescope',
      course: { externalId: match[1], code, name: name.slice(0, 160), term: 'Fall 2026', sourceUrl: `https://${location.hostname}/courses/${match[1]}` },
      assignments: [...assignments.values()],
      page: { rows: rows.length, skipped: rows.filter(row => row.querySelector('a[href*="/assignments/"]')).length - assignments.size }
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
