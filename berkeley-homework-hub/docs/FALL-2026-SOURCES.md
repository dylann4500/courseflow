# Fall 2026 course-source audit

Reviewed August 27, 2026. Course offerings, public homework availability, and successful sync are different claims. The class picker displays them separately. The catalog is curated, not an AI-generated list of guessed URLs or dates.

## Requested courses

| Course / lecture | Verified instructor(s) | Source and current import support |
| --- | --- | --- |
| CS 70 | Joshua Hug, Manuel Sabin | [Course site](https://www.eecs70.org/) and [policies](https://www.eecs70.org/policies/). Gradescope submissions, Ed announcements. Site explicitly warns of stale content. Trackable, but no homework imported until the warning clears and explicit deadlines are published. Lecture-week dates are not homework due dates. |
| CS 61B | Joshua Hug, Manuel Sabin | [Fall site](https://fa26.datastructur.es/), [policies](https://fa26.datastructur.es/policies/). Gradescope/GitHub. Only finalized rows with released links and explicit due dates are imported. Currently HW1, August 28. Draft rows and undated labs are excluded; time is marked unspecified. |
| CS 61C | Dan Garcia | [Fall site](https://cs61c.org/fa26/), [policies](https://cs61c.org/fa26/policies/). PrairieLearn homework; Gradescope labs/projects. Rechecked September 19, 2026: the tentative warning is gone and the schedule table now publishes released rows with explicit due dates, so this is a listed feed. Dates are date-only; submission times are confirmed on the course platform. |
| DATA C88C (CS 88) | John DeNero | [Fall site](https://c88c.org/fa26/), [syllabus](https://c88c.org/fa26/syllabus/). Added September 19, 2026. Publishes the same syllabus-item markup as CS 61A and reuses that parser: 26 labs, homeworks, projects, and project checkpoints parsed with explicit due dates. |
| MATH 51, LEC 001/002 | Alexander Paulin | [Current syllabus and schedule](https://math.berkeley.edu/~apaulin/51%20(Fall%202026).html). Shared homework/projects imported; Gradescope submissions, linked Google Sheet homework, bCourses materials. Section-dependent quizzes are excluded. |
| MATH 52, LEC 001 | Zvezdelina Stankova | [Instructor page](https://math.berkeley.edu/~stankova/) still describes Fall 2025. Fall 2026 offering verified separately; reference only, current assignment platform unconfirmed. |
| MATH 52, LEC 002 | Ryan A. Hass | [Current instructor page](https://math.berkeley.edu/~hassr/) links this class to bCourses. No public homework feed found; reference only. |
| MATH 53, LEC 001 | James Sethian | [Current course site](https://math.berkeley.edu/~sethian/math53_fall26.html), [homework](https://math.berkeley.edu/~sethian/math53_2026/homeworks.html), [mechanics](https://math.berkeley.edu/~sethian/math53_2026/course_mechanics.html). One visible problem set due August 31 in Monday discussion. Old material is hidden in HTML comments and must not be imported. |
| MATH 53, LEC 002 | Edward Frenkel | [Official section listing](https://classes.berkeley.edu/node/521143). No verified public Fall homework feed found. Never substitute Sethian’s assignments. |
| MATH 55, LEC 001 | Andrew Marks | [Instructor page](https://math.berkeley.edu/~marks/). Offering verified, public Fall assignment feed not found. Reference only. |
| MATH 56 | Not confirmed | Absent from the department’s current [Fall offerings](https://math.berkeley.edu/courses/course-offerings/fall-2026). Discoverable with an explanation, but adding disabled. This is not a claim that the course can never be offered. |
| MBN 10, LEC 001 | William Joseph Evans, Marc Hellerstein, Ashley M. Reaver | [Official listing](https://classes.berkeley.edu/taxonomy/term/424?page=27), corroborated by [Hellerstein’s teaching listing](https://vcresearch.berkeley.edu/faculty/marc-hellerstein). No public Fall syllabus with homework deadlines found; platform unconfirmed, reference only. |
| MELC R1B, LEC 001 | Wihad Al-Tawil | [Official topic/section listing](https://classes.berkeley.edu/node/528045): Islamic Golden Age. No public homework schedule found; reference only. |
| MELC R1B, LEC 002 | Rachel Johanna Webberman | [Official topic/section listing](https://classes.berkeley.edu/content/2026-fall-melc-r1b-002-lec-002): Ishtar. No public homework schedule found; reference only. |

Math lecture/instructor assignments were cross-checked against the [department’s Fall 2026 offerings](https://math.berkeley.edu/courses/course-offerings/fall-2026). Some Class Search detail pages reject automated fetches; searchable official listings and accessible departmental pages were used instead. Sethian’s current pages were fetched directly over HTTPS when the research browser could not open them.

## Important date decisions

- MATH 51: homework uses the explicitly published 11:59 PM Pacific policy. Projects have published dates but no verified time. The schedule headings for HW5 and HW10 say Friday after the midterm, while adjacent notes say before the midterm. Those two homework deadlines are withheld while that conflict remains. Currently 11 homework and 5 project deadlines are eligible.
- MATH 53: the listed Monday is a day marker. The note says due **in discussion**, not at 11:59 PM. The exact discussion time is not known. Non-Monday dates are rejected rather than rolling old dates or guessing holiday exceptions.
- CS 61B: the existing implementation imported unfinalized rows and assumed 11:59 PM. It now imports only released/finalized entries and marks the time unspecified. A successful reconciliation removes previously imported draft assignments from Courseflow; the next Google sync removes their managed calendar events.
- Date-only assignments retain a Berkeley end-of-day value for sorting, plus `due_date_only` and `due_note`. It is **not** a claimed timestamp: the UI, Google event description, and ICS export preserve date-only/section-time semantics.
- Scrapers ignore HTML comments, reject invalid dates, check the Fall 2026 identity, and preserve saved data when fetching fails or no published deadlines can be confirmed. Source status warns when a feed is pending/stale. No placeholder deadlines are generated for new additions.

## Catalog and maintenance

The shared catalog is in `lib/course-catalog.ts`. The UI sends a catalog ID; server code resolves authoritative metadata. Course-code/source matching requires an exact known host/path and matching course code. Known lecture variants have separate source types, and syncing does not overwrite one lecture with another lecture’s source. Only one section of a course may be connected per user; remove it before switching.

Search accepts compact codes (`cs61b`), instructors, titles, section numbers, and aliases (`MATH 1A`, `NUSCTX 10`, `NE STUD R1B`). Subject and public-feed filters compose; added/unavailable classes are disabled.

Reference-only classes save a source link and instructor metadata, not an authenticated connection to bCourses. They produce no homework or calendar events. Adding one does not enable private-page scraping. To enable a newly available feed, verify its term, instructor, publication state, actual due-date labels, and submission platform, then add/update its adapter and tests.

## Deployment / verification

No new environment variables or Google scopes. Existing Neon schema initialization adds two backward-compatible assignment columns (`due_date_only`, `due_note`). Existing records default to timestamp semantics. Commit and push through the existing GitHub-to-Vercel workflow; no Sites deployment is needed.

Automated tests cover catalog matching, section isolation, hidden/draft content, invalid dates, time precision, pending states, DST, and date-only Google/ICS output. The class picker lists only sources that publish dated homework; every other offering stays in the catalog for saved courses but is reached through a student's own bCourses feed. A live recheck on September 19, 2026 parsed CS61A 33, DATA C88C 26, DATA8 21, Math51 16, CS61C 8, CS61B 6, Math54 4, and Sethian Math53 4 entries. CS 70 still publishes no explicit homework deadlines, and CS 168, CS 161, CS 162, CS 186, CS 188, CS 189, CS 10, Stat 20, Data 100, and EECS 16A/16B were reviewed the same day without a parseable public deadline schedule. Live Neon writes and the deployed multi-user Google flow are not exercised by the local tests.
