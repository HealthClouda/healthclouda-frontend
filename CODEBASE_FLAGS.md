# Codebase Flags

> Known issues, logged shortcuts, and anything noticed but not fixed.
>
> **Why this file exists:** our North Star is *progressive hardening, not a rewrite*. `develop` may
> carry shortcuts — **only if they are logged here.** An undocumented shortcut is the real problem;
> a documented one is a plan. Real patient data (PHI) is arriving, so everything we let slide now
> has to be findable later.
>
> **How flags are created:** during a **review**, "let's fix that" means *add a flag here* — not
> edit source. Fixes happen in their own session, branch, and PR.

---

## FLAG number ranges

Each dev owns a range, so numbers never collide between agents that cannot see each other's memory.
Frontend numbering is **independent** of the backend repo's.

| Range | Owner |
|---|---|
| 001–199 | @Bastoh |
| 200–399 | @Qeeyat |
| 400+ | unallocated — assign the next block when a dev joins |

**Always take the next free number in your own range.** Never renumber someone else's flag.

**The number follows who *raised* it; the `Owner:` line says who *fixes* it.** Those are not always
the same person, and the number must never be taken from the other dev's range — their agent cannot
see this file mid-session and would pick the same next number. Example: FLAG-013/014/015 were raised
by @Bastoh (so they sit in 001–199) but are owned by @Qeeyat, who was concurrently adding FLAG-205…209
in open PRs. Numbering them 210+ would have collided with work already in flight.

🔑 **An unmerged PR reserves a flag number — but so does a *review comment*, and only the file is
checked for collisions.** (@Qeeyat's formulation, 2026-08-19, after it bit us.) A number quoted in a
review is already load-bearing: the author may write it into code before it is ever written into this
file. That is exactly how FLAG-013 ended up in three merged source comments meaning one thing while
this file meant another. **Before renumbering anything you have already named in a review, grep the
codebase for the old number** — and if it has landed, change the docs, not the code.

⚠️ **Check the live file, not your memory, before taking a number.** FLAG-012 was very nearly issued
twice on 2026-08-17 for exactly this reason — a stale local `develop` didn't yet contain it.
`git fetch` first.

## Legend

**Severity** — `P0` breaks a core workflow or exposes data · `P1` must be fixed before PHI lands ·
`P2` should fix before beta · `P3` hygiene / cleanup

**Status** — `OPEN` · `IN PROGRESS` · `FIXED` (add the PR) · `WONTFIX` (add the reasoning)

Every flag needs a **Done when** that someone else can verify without asking the author.

---

## Open flags

### FLAG-030 — `GET /receptionist/check-ins/` is a hand-built `{count, results}` dict, not real DRF pagination
**Severity:** P3 · **Area:** Receptionist / Contract · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-09-11, building the check-in write path (POST/PATCH)

Read from backend source (`apps/patients/receptionist_views.py`,
`PatientCheckInListCreateView.get`): the view builds its own envelope —

```python
serializer = PatientCheckInListSerializer(queryset, many=True)
return Response({'count': queryset.count(), 'results': serializer.data})
```

There is no `next`, no `previous`, and `page_size` in the query string is **read by nothing** — the
queryset is never sliced. The frontend nonetheless calls this endpoint exactly like a real paginated
DRF list: `OverviewPage` does `useApi<Paginated<CheckIn>>(ENDPOINTS.REC_CHECK_INS + '?page_size=6')`
and `CheckInsPage` does `usePaginatedList<CheckIn>(ENDPOINTS.REC_CHECK_INS + query)` — both call sites
predate this PR.

**Consequence:** on any org with more than a handful of check-ins in a day, the ignored `page_size`
means the *entire* day's queue comes back in one response every time, and `usePaginatedList`'s own
page-count math (`Math.ceil(count / results.length)`) always resolves to 1 page because `count` and
`results.length` are the same number — the pager renders but has nothing to page to. Not a
correctness bug against small seed data (which is why it has shipped unnoticed), but a real
scalability/UX gap once a receptionist org has a real day's volume.

Left alone deliberately in this PR — the task that found it was building the check-in *write* path,
not restructuring how the *list* is fetched, and this is a backend pagination gap, not a frontend
read-the-wrong-field bug.

**Done when:** either the backend actually paginates this endpoint (`page`/`page_size` honoured,
`next`/`previous` populated) and the frontend is verified to page correctly against real volume, or —
if it stays a same-day queue by design — the frontend stops pretending it is paginated and calls
`useAllPages` (or a plain `useApi<CheckIn[]>` if the response is always small by construction) instead
of `usePaginatedList`.

---

### FLAG-002 — Backend base URL is stale in three committed places
**Severity:** P1 · **Area:** Config / Deploy · **Owner:** @Bastoh · **Status:** ⚠️ **PARTIALLY FIXED**
— codebase purged in PR `fix/tier1-infra-batch` (2026-08-12, sprint item A2). **Still open on the
infra half:** Vercel per-environment env vars are not yet set and no deployed build has been
verified against the new backend. Closes when B1/B3 land.
**Found:** 2026-08-08

The backend URL changed. The old Railway URL is still hardcoded in:

- `next.config.ts:3` — `const BACKEND = …`, baked into the CSP `connect-src`
- `.env.example` — documented as the production value
- `CLAUDE.md` — *(corrected 2026-08-09: now carries a warning instead of the URL)*

Runtime severity is low because the browser only ever calls same-origin `/api/*`, which
`connect-src 'self'` already covers — the constant is effectively vestigial. The real cost is that
it mis-documents the contract seam in the first two places a new dev looks, and it blocks live
schema verification (see FLAG-003).

**Done when:** the new URL is confirmed, `.env.example` and `next.config.ts` are updated, Vercel
env vars are checked per environment, and a request from a deployed build is verified against the
new backend.

---

### FLAG-003 — Contract claims are unverified against the live schema
**Severity:** P1 · **Area:** Backend contract · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-08

The live `/api/v1/schema/` could not be reached during the survey (URL change, FLAG-002). Every
contract claim currently in these docs — including FLAG-004 — is sourced from the July
`CONTRACT-AUDIT.md`, **not from today's schema.** Several `useApi<>` call sites hedge their types
(`Ward[] | Paginated<Ward>`) precisely because nobody has confirmed which shape comes back.

Our stated rule is that the live schema is the single source of truth, so the docs are currently
asserting things we have not checked.

**Done when:** the live schema has been re-fetched against the new URL, every `ENDPOINTS` entry in
`src/lib/config.ts` is confirmed to exist, the hedged union types are narrowed to the real shape,
and the BACKEND CONTRACT NOTES banner in `HANDOFF.md` reflects verified findings with the date.

---

### FLAG-005 — `serverFetch` swallows every failure as `null`
**Severity:** P2 · **Area:** Observability / Error handling · **Owner:** @Bastoh · **Status:** 🟡 **PARTIALLY FIXED 2026-08-28** — two of three clauses done; see below
**Found:** 2026-08-08 (originally AUTH-6; partially mitigated, root cause remains)

`src/lib/server-fetch.ts:20-24` turns auth errors, 500s, network failures, and malformed JSON all
into `null` — indistinguishable from "no data". Dashboards mitigate by re-fetching client-side when
`initialStats` is null, but nothing is ever logged.

Production incidents will present as a silently empty dashboard with no signal anywhere.

**Done when:** `serverFetch` distinguishes error from empty (throws, or returns a discriminated
result), failures are logged server-side with status and path, and callers render an error state
rather than an empty one.

> 🟡 **Two of the three clauses are done (2026-08-28).** `serverFetchResult()` returns a discriminated
> `{ok:true,data} | {ok:false,status,reason}` with reasons `unauthorized | forbidden | not_found |
> server | network | malformed | no_token`, and every failure is logged as
> `[serverFetch] <reason> status=<n> path=<endpoint>`.
>
> **Status and path only — never the body, never the token.** Response bodies from this API carry
> patient data, and a log line is the wrong place for it.
>
> `no_token` is deliberately **not** logged: a logged-out visitor on a server-rendered route is a
> normal state, and logging it would produce an error line per anonymous page view — noise that would
> get the whole log ignored.
>
> ⚠️ **`serverFetch()` keeps its exact contract** (`T | null`). That is on purpose: `requireDashboardUser()`
> (FLAG-001) treats `null` as DENY, which is correct fail-closed behaviour for an authorization gate.
> This change adds signal without moving that goalpost, and every existing caller gets logging for free.
>
> **What remains — the third clause, narrower than the flag implies.** Dashboards already render
> `ErrorState` for their *client-side* fetches (`useApi` / `usePaginatedList`), so the gap is only the
> **server-rendered stat cards**: on failure they show `—` as though the data were empty. Closing it
> means threading an error prop through all six dashboard components.
>
> **Deliberately not done in this PR:** those six files are the design lane's active work surface
> (D4/D5/D6), and a wide mechanical edit across them would collide with @Qeeyat's open branches for a
> cosmetic gain. Better folded into whichever design PR next touches each dashboard. Recorded rather
> than quietly dropped.

---

### FLAG-007 — Login rate limiter is per-instance memory
**Severity:** P2 · **Area:** Security · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-08

`src/app/api/auth/login/route.ts:14` holds attempt counts in an in-memory `Map`. On Vercel that is
per-lambda-instance and resets on every cold start, so it is close to decorative against a real
attacker distributing attempts. The code comment already concedes this.

**Done when:** rate limiting is backed by shared state (Redis/Upstash or equivalent) **or** we
confirm the backend enforces login throttling itself and this layer is documented as defence in
depth only.

---

### FLAG-008 — Dead constants imply a session timeout that doesn't exist
**Severity:** P3 · **Area:** Cleanup · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-08

`TOKEN_KEYS` and `SESSION_TIMEOUT_MS` in `src/lib/config.ts` have **zero references** in `src/` —
leftovers from the localStorage-era vanilla app. `SESSION_TIMEOUT_MS = 30 minutes` in particular
implies an idle-session timeout that **is not implemented anywhere**.

That's actively misleading: a reader (human or agent) reasonably concludes idle sessions expire.
For a medical records product on shared clinic machines, they arguably should.

**Done when:** both constants are deleted, **and** a decision on idle-session timeout is recorded —
either implemented, or logged as a deliberate deferral in `BETA_READINESS.md`.

---

### FLAG-009 — The API reference is gitignored, contradicting the contract-seam rule
**Severity:** P3 · **Area:** Docs / Process · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-08

`API-doc.md` and `FRONTEND_HANDOFF.pdf` are in `.gitignore`, so they exist only on one machine.
Any other dev — and every other dev's agent — cannot see them. Meanwhile `MIGRATION-PLAN.md` is
complete history and `CONTRACT-AUDIT.md` is partially stale, with no marking to say so.

If a local file is load-bearing for understanding the API, the docs channel between agents is
broken by design.

**Done when:** the live schema is the only referenced API source; `CONTRACT-AUDIT.md` and
`MIGRATION-PLAN.md` are either updated or clearly marked historical; and no committed doc points a
reader at a gitignored file.

---

### FLAG-010 — Backend's login `redirect_to` drops the org slug (unused today, loaded gun)
**Severity:** P3 · **Area:** Backend contract · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-12, while researching A8 in the backend repo ·
**Reproduced live 2026-08-13** on the newly seeded `api-dev`: `POST /auth/login/demo-clinic/` as
`doctor@demo.test` returned `redirect_to: "/doctor/"`. Previously this was read out of their source
only — it is now confirmed in the deployed build, so the field is live and wrong, not theoretical.

`healthclouda-backend` builds the login response's `redirect_to` from `FRONTEND_ROLE_PATHS`
(`healthclouda/settings/base.py:406`), which has **no org slug in it**:

```python
FRONTEND_ROLE_PATHS = {'DOCTOR': '/doctor/', 'NURSE': '/nurse/', ...}

# apps/accounts/views.py:217 — takes org_slug, then ignores it
def _get_redirect_url(self, user, org_slug):
    role_paths = getattr(settings, 'FRONTEND_ROLE_PATHS', {})
    return role_paths.get(user.role, '/signin')
```

Our staff routes are `/[slug]/doctor`, so `/doctor/` would be resolved as an **org slug named
"doctor"**, hit `notFound()`, and 404.

**Impact today is zero, and that's exactly the risk.** We never read `redirect_to` — the only
redirect we consume is `redirect_url` from the **400** staff-on-general-portal response
(`src/types/auth.ts:72`), which is correctly built. So nothing is broken, nothing will go red, and
the field sits there looking usable. The next person to wire "redirect after login" from the
response they're already parsing gets a 404 for every staff role, in a codebase where invented and
half-wired contract fields are a known recurring bug class.

Deliberately **not** bundled into backend issue #107 (A8 / `FRONTEND_URL` tiering) — different
concern, and #107 is time-critical for the beta tiers.

**Done when:** either the backend prefixes the org slug (`/<org_slug>/doctor/`) and we consume
`redirect_to`, **or** we record that we ignore the field by design and the backend drops it. Any
future use of `redirect_to` must be checked against `src/lib/router.ts` first.

---

### FLAG-011 — Dashboard design tokens fail WCAG AA contrast
**Severity:** P2 · **Area:** Accessibility · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-12, reviewing PR #67 (DASH-1 shared shell)

The dashboard token block added to `src/app/globals.css` fails AA at the sizes it is used. Measured,
not eyeballed:

| Token | Used for | Ratio | AA needs |
|---|---|---|---|
| `--color-nav-muted: #c0c8d8` | sidebar section labels, 10.5px bold | **1.68:1** | 4.5:1 |
| `--color-placeholder: #b0bcc8` | input placeholders | **1.93:1** | 4.5:1 |
| `--color-warning` on `--color-warning-bg` | status badges, 11px bold | **2.86:1** | 4.5:1 |
| `--color-success` on `--color-success-bg` | status badges | **3.00:1** | 4.5:1 |
| `--color-danger` on `--color-danger-bg` | status badges | **3.95:1** | 4.5:1 |
| `--color-info` on `--color-info-bg` | status badges | **4.24:1** | 4.5:1 |

`--color-text-soft` (4.83:1) and `--color-text-mid` (10.31:1) pass. Badge text is 11px **bold**,
which does **not** qualify as WCAG "large text" (that needs 18.66px bold / 24px regular), so 4.5:1
is the bar for all of the above.

**These come from `design_handoff_dashboards/README.md` — PR #67 implemented them faithfully.** This
is a flaw in the spec, not in that PR, which is why it is logged here rather than raised as a change
request against it. Precedent: the 2:1 favicon squashed into a square slot (`fix/brand-assets`,
2026-07-13) was also inherited from a design file.

**Why it matters beyond compliance:** status badges are how staff scan a list — an occupied bed, a
suspended org, a denied access request. Low-contrast state colour on a ward monitor at an angle, or
for a colour-vision-deficient clinician, is a misread rather than an annoyance. Fixing it at the
token level is one change; fixing it after DASH-2…6 inherit it is six.

**Done when:** every token pair used for text meets 4.5:1 at its rendered size (or the size is
raised to qualify as large text), the fix is made in `globals.css` **once** rather than per
component, the design source is updated or the deviation recorded, and a contrast check is part of
the T8 accessibility pass.

---

### FLAG-012 — Two contradictory punctuation conventions, and the visible one is the old one
**Severity:** P3 · **Area:** Copy / Design system · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-13, reviewing PR #73

PR #73 removed em dashes from UI copy across all six `design_handoff_dashboards/*.dc.html` files,
replacing each with the mark that fits the sentence. Good change, correctly scoped away from the
`'—'` empty-value placeholders, and landed **before** DASH-2…6 are built from those files.

But the convention now exists in exactly one place. It is **not** applied to:

- `design_handoff_prelogin/` — 16 em dashes in the Auth Pages design, 26 in Landing, 4 in Org Landing.
- **Shipped application copy**, including the public landing page: `src/app/page.tsx` carries
  *"your records and referrals move with you — securely"* and *"Patient accounts are created at any
  registered HealthClouda facility — not online"*, with the same pattern across the org landing and
  auth screens.

So the repo holds two contradictory conventions and **the one a visitor actually sees is the old
one.** Nothing in `CLAUDE.md` or either design README states a punctuation rule, so the only record
of the decision is a PR title. The next person building D4 Receptionist from a `.dc.html` has no way
to tell which is right, and the likeliest outcome is that em dashes get reintroduced by whoever
writes the next piece of copy — which is the same failure mode as an undocumented shortcut.

Cosmetic in isolation. Logged because it is a **decision that was made but not written down**, and
this repo's whole premise is that undocumented decisions are invisible to the other dev's agent.

**Done when:** the intended scope is stated in writing where an agent will read it (`CLAUDE.md` or
the design READMEs) — either "dashboard design system only, deliberately", or "repo-wide", in which
case the prelogin designs and shipped copy get the same pass in their own PR.

---

### FLAG-013 — `?page_size=` is not a supported param on most list endpoints
**Severity:** P2 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN — **confirmed
live; partially fixed by PR #76**
**Found:** 2026-08-17, reviewing PR #76 (Superadmin pages) ·
**Raised by** @Bastoh, **assigned to** @Qeeyat ·
**Confirmed by measurement** by @Qeeyat 2026-08-17 (PR #76, commit `b6fa74c`)

> **Numbering note:** this is **013** deliberately, matching the three in-code comments already merged
> on `develop` (`SuperadminDashboard.tsx:127`, `:476`, `SuperadminDashboard.test.tsx:90`). The
> reviewer's first pass called it 013, renumbered it to 014 mid-review after finding FLAG-012 already
> taken, then settled back on 013 so merged source did not have to be edited to match a docs file.
> **Do not "tidy" this back to 014** without changing those three comments in the same PR.

`usePaginatedList` (`src/hooks/use-api.ts`) appends `?page_size=20` to **every** list request and
then derives `totalPages` from that same 20. `DataTable` separately renders "1–20 of N" from a
`pageSize` prop callers pass by hand.

**Verified against the live schema 2026-08-17** (`https://api-dev.healthclouda.com/api/v1/schema/`):
`page_size` is documented on exactly **two** endpoints in the entire API —
`/org/{slug}/announcements/` and `/org/contacts/`. It is **not** on `/org/`, `/auth/users/` or
`/audit/logs/`, which document only `ordering`/`page`/`search` plus the audit filters. DRF's
`PageNumberPagination` ignores `page_size` unless `page_size_query_param` is configured.

🔬 **That schema reasoning is NOT what settled this — copy the method, not the inference.** Absence
from the schema is *not* evidence of non-support on this backend: several apps are hand-rolled
`APIView`s documenting no params at all, not even the pagination they demonstrably have. FLAG-205 was
partly disproven exactly this way (`?role=` works despite being undocumented). The schema reading
justified *going and measuring*; only the measurement below is evidence.

**Settled by measurement against `api-dev` 2026-08-17 — the param is genuinely ignored:**

```
GET /audit/logs/              count 162, results 20, next ?page=2
GET /audit/logs/?page_size=5  count 162, results 20   <- ignored
GET /auth/users/?page_size=1  count 7,   results 7    <- ignored
```

**The real page size is 20 and `?page=` works.** So `usePaginatedList`'s hardcoded 20 is currently
correct — **by coincidence, not by contract.** Nothing errors, and the footer happens not to lie
today. The day the backend changes its `PAGE_SIZE`, every list in the app silently mis-paginates and
later pages become unreachable (at a real page size of 10 with 57 records the pager would offer 3
pages and rows 31–57 could not be reached at all). Same silent-ignore class as GLOBAL-2 and FLAG-004,
**pre-existing and repo-wide** — every list on all six dashboards — not introduced by PR #76.

⚠️ **The trap that hid this since July:** the `next` URL in the response **echoes `page_size` back**
while ignoring it, so the payload looks like the param was honoured. Anyone re-checking this by
eyeballing a response will conclude it works. Measure `results.length`, not `next`.

**Already fixed in PR #76** (`b6fa74c`), so don't re-report these:
- Overview "Recent Organisations" asked for `?page_size=5` and rendered whatever the server returned
  — a **present-tense bug from the 6th organisation onward**, masked only by a single-org fixture.
  Now capped client-side with a test that fails without the cap.

**Still open:**
1. `usePaginatedList` still sends the ignored `?page_size=` on every list request, and still derives
   `totalPages` from an assumed 20 rather than from what came back.
2. `SuperadminDashboard`'s invite dropdown is capped at the first 20 organisations, so a superadmin
   **cannot invite a user into the 21st organisation** — the option simply isn't there, with no
   error. Documented in-code in #76 and deliberately left; it needs paging or a searchable picker.

⚠️ **Do not "fix" this by deriving page size from `results.length`.** That was this flag's original
prescription and it is **worse than the current assumption** — @Qeeyat caught it in review. On a
partial last page it poisons the total: 57 records at 20/page means page 3 returns 17 rows, and
`ceil(57 / 17)` = **4 phantom pages**, two of which 404. The safe signals are the presence of
`next`/`previous`, or `results.length` **from the first page only** — never from whichever page
happens to be loaded.

**Done when:** `usePaginatedList` stops sending a param the server ignores and derives page count
from `next`/`previous` (or first-page length), not from an assumed 20 nor from the current page's
length, with a regression test asserting the requested URL; the
invite dropdown pages properly or uses a searchable picker; and the measured behaviour above is
recorded in the BACKEND CONTRACT NOTES banner in `HANDOFF.md` with its date, since "the server
ignores `page_size` but echoes it in `next`" is a contract fact no schema states.

---

### FLAG-014 — The brand blue fails WCAG AA as a background for white text
**Severity:** P2 · **Area:** Accessibility · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-17, reviewing PR #77 (Button/ErrorState/Pagination token cleanup) ·
**Raised by** @Bastoh, **assigned to** @Qeeyat (design-token lane)

`--color-primary: #0075ff` carries white text in most of the app's primary actions. Measured, not
eyeballed:

| Pair | Ratio | AA needs |
|---|---|---|
| white on `--color-primary` #0075ff | **4.21:1** | 4.5:1 |
| white on `--color-primary-dark` #005fcc (hover only) | 5.98:1 | ✅ passes |
| `--color-primary` **as text** on white | **4.21:1** | 4.5:1 |

This is a **brand-token flaw, not a component flaw**, and it is app-wide rather than new: white on
`bg-primary` is already how the landing CTAs (`src/app/page.tsx:120`, `:290`), the auth submit button
(`src/components/forms/authStyles.ts:10`), the 404 action (`src/app/not-found.tsx:49`), the org
landing nav (`src/app/[slug]/page.tsx:63`) and the sidebar badge (`Sidebar.tsx:103`) all work.

**Why it surfaced in PR #77 specifically:** that PR moved `Button` from `bg-blue-600` (#2563eb,
**5.17:1**, passing) onto `bg-primary` (4.21:1, failing). At those call sites it is a measurable step
down — but the change was *correct*, because it brought a stray component into line with the system.
Blocking it would have preserved one accessible button inside an inaccessible system. Same reasoning
as FLAG-011: the spec is the problem, the implementation is faithful.

Note the resting state fails while the **hover** state passes — so a primary button becomes *more*
readable when you point at it, which is backwards.

**Done when:** one of these, re-measured afterwards rather than assumed —

1. the brand blue is darkened to clear 4.5:1 under white text (≈#0068e0 or darker), **or**
2. primary actions use `--color-primary-dark` at rest, reserving `--color-primary` for large text and
   non-text use, **or**
3. the deviation is accepted in writing **in this entry**, with a stated reason and a named decider.

Options 1 and 2 are both a single change in `globals.css`, not a per-component fix.

⚠️ **Option 3 says "in this entry" deliberately.** It previously routed the write-up to
`SECURITY_BASELINE.md` / `BETA_READINESS.md` — **neither file exists.** That is the silent-skip trap
`CLAUDE.md` §4 already warns about: a step pointing at nothing reads as satisfied, because nothing
errors. If those files are written later, move the acceptance there and update this line; until then
the acceptance has a real home.

---

### FLAG-015 — Table row-action buttons fail AA contrast
**Severity:** P2 · **Area:** Accessibility · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-17, reviewing PR #76 (Superadmin pages) ·
**Raised by** @Bastoh, **assigned to** @Qeeyat

The per-row action buttons in `SuperadminDashboard` (Organisations and Users tables) use status
colour as **text** at 11.5px semibold. Measured against white:

| Button | Token | Ratio | AA needs |
|---|---|---|---|
| **Activate** | `text-success` #16a34a | **3.30:1** | 4.5:1 |
| **Verify** / **Resend** | `text-primary` #0075ff | **4.21:1** | 4.5:1 |
| Suspend | `text-danger` #dc2626 | 4.83:1 | ✅ passes |

11.5px semibold does not qualify as WCAG "large text" (that needs 18.66px bold / 24px regular), so
4.5:1 is the bar for all three.

✅ **Target size is NOT a problem — an earlier version of this flag claimed it was, and was wrong.**
It asserted "~22px tall, under the 24×24 minimum (WCAG 2.5.8)", measured off the content box.
@Qeeyat recomputed it from the actual classes in review, and the border box clears the bar:

```
11.5px × 1.5 (Tailwind preflight line-height, not overridden) = 17.25   content
+ 4px + 4px   py-1                                            =  8
+ 1px + 1px   border                                          =  2
                                                              = 27.25px
```

The claim is retracted rather than deleted, so nobody re-derives it from the same content-box
mistake. **The contrast half stands and is the whole point of this flag** — the two were raised
together and only one of them was real.

**Why this matters beyond compliance, and why it's FLAG-011's argument again:** these are the controls
that suspend an organisation, verify one, or re-send a staff invite. They are read at a glance, off a
reception or ward monitor, often at an angle. "Activate" at 3.30:1 is the **lowest measured ratio
anywhere in the dashboard set** — lower than any badge in FLAG-011 — and it sits on a
suspend/activate pair where misreading which button is which has a real consequence.

This is FLAG-011's underlying token problem surfacing at **new call sites** (status colour as small
text on white, rather than badge text on a tint). Fixing FLAG-011 at the token level may or may not
fix this depending on how it is fixed — check both, and don't close one assuming the other.

**Done when:** every row-action label meets 4.5:1 at its rendered size, confirmed by measurement in
the T8 accessibility pass rather than by eye (compute from the border box, per the retraction above).
Coordinate with FLAG-011 and FLAG-014 so the tokens move once, not three times.

---

### FLAG-017 — Vercel deployment protection is OFF, and beta will inherit that
**Severity:** P2 · **Area:** Security / Deploy · **Owner:** @Bastoh · **Status:** OPEN — **deliberate, reversible, and dated**
**Found:** 2026-08-28, standing up the dev tier (B1/B3)

`dev.healthclouda.com` came up returning **302 → `vercel.com/sso-api`**: the project had
`ssoProtection: {"deploymentType":"all_except_custom_domains"}`, and that exemption only covers
**production** custom domains. `dev.` is a *preview*-target deployment, so it was gated to Vercel team
members — meaning the backend team could not run UAT through it and @Qeeyat could not screenshot it
(sprint plan **B5**).

**Password protection was the preferred fix and is not available:** the API refuses it with
*"Advanced Deployment Protection is not enabled on your team"* — it needs a paid plan; we are on Hobby.

So SSO was **disabled for the whole project**, with @Bastoh's explicit decision, to unblock B5.

**What this does and does not expose.** The dev tier holds **synthetic seed data only**, and the app
itself is still login-gated — this removes a layer, it does not open the records. Note also that the
apex was *already* public under the old setting, so what actually changed is that **preview URLs**
(every PR) are now world-reachable.

🔴 **The part that matters, and the reason this is a flag rather than a footnote:**
`beta.healthclouda.com` will also be a **preview**-target deployment, and **beta carries real PHI from
3 Sep.** With protection off project-wide, beta would be publicly reachable the moment it is attached.

**Done when:** protection is back on and the beta org's testers can still get in — **completed at beta
stand-up, verified before 3 Sep.**

> 🔑 **DECIDED 2026-08-28 by @Bastoh: re-enable SSO and invite the beta testers to the Vercel team.**
> Not password protection (needs a paid tier we don't have) and not accepting public hosts.
>
> ⏰ **Deliberately NOT done today, and this is the part to get right.** `beta.` does not exist yet, so
> there is nothing to protect — while flipping it now would instantly re-block **`dev.`**, which is the
> backend team's UAT host and the only screenshot target @Qeeyat has. The exposure this flag describes
> begins when beta is attached, so the fix belongs to the **same runbook step**, not to today.
>
> **Runbook — at beta stand-up (Mon 31 Aug), in this order:**
> 1. Invite the beta org's testers to the Vercel team; confirm each one can sign in **before** step 3.
> 2. Set the `staging`-scoped `NEXT_PUBLIC_API_URL` to `api-beta`, then attach `beta.healthclouda.com`
>    (order per the deployment section in `HANDOFF.md` — reversed, beta serves the dev backend).
> 3. Re-enable protection:
>    ```
>    PATCH /v9/projects/<id>?teamId=<team>
>      {"ssoProtection":{"deploymentType":"all_except_custom_domains"}}
>    ```
> 4. 🚨 **Verify `dev.` afterwards.** This setting is **project-wide**, and `all_except_custom_domains`
>    exempts only *production* custom domains — `dev.` and `beta.` are both **preview**-target, so this
>    re-blocks `dev.` too. That is exactly how the flag was found. If UAT still needs `dev.` open at
>    that point, the testers must be invited before it flips, or `dev.` work stops dead.
>
> ⚠️ **Unresolved, and it may reopen the decision: Vercel team seats are usually a PAID feature, and we
> are on Hobby.** If testers cannot be invited without a plan upgrade, this choice collapses into the
> paid option it was chosen over. @Bastoh to confirm on the billing page — our project-scoped token
> returns 403 on `/v2/teams` and cannot read it.
>
> **Worth stating plainly either way:** protection is the OUTER layer. The app is login-gated and every
> request is authorised server-side by DRF, so this is defence in depth, not the thing standing between
> the internet and the records.

Re-enabling is one call, the exact inverse of what was run:

```
PATCH /v9/projects/<id>?teamId=<team>
  {"ssoProtection":{"deploymentType":"all_except_custom_domains"}}
```

---

### FLAG-018 — Production is six weeks stale and cannot currently be redeployed
**Severity:** P1 · **Area:** Config / Deploy · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-28, while verifying the dev tier

Two separate problems that hide each other, both measured against the live Vercel project:

**1. The live apex is a build from 13 July, cut from `develop` — not `main`.**

```
production deployments (target=production):
  2026-07-13T21:13  READY  develop
  2026-07-13T20:25  READY  develop
  2026-06-12T09:35  READY  develop
```

`healthclouda.com` serves the **full application, including a Sign in page** — not the marketing-only
site the tier map describes. So the apex today is an unhardened six-week-old app build: it predates
A2 (stale host purge), A4 (fail-loud config), A3 (cookie scoping) and every dashboard fix since.

**2. The next production deploy will fail the build.** Production has **no `NEXT_PUBLIC_API_URL`**, and
A4 makes that throw at build time (`config.ts:33`) — deliberately, since one build serves exactly one
tier. That guard is right; the consequence is that `main` is currently **un-redeployable**, and nobody
noticed because nothing has tried to deploy it since 13 July.

🪤 **Why this stayed invisible:** the apex returns a healthy **200**, so every casual check passes. A
stale deployment and a working deployment are indistinguishable from the outside — which is the same
class of trap as FLAG-013's `next` URL echoing a param it ignored.

**Why P1:** production is one deploy away from breaking, and the tier map's central claim — *"apex
marketing-only"* — is not what is deployed. Both need settling before 3 Sep, when a real organisation
is pointed at this product.

**Done when:** the production branch and its expected content are decided (marketing-only page, or the
app), `main` builds green with whatever `NEXT_PUBLIC_API_URL` that decision implies, and a fresh
production deployment has been made and verified — so the apex is a build somebody chose.

---

### FLAG-019 — CSP allows `unsafe-inline` and `unsafe-eval` on the pages that render PHI
**Severity:** P2 · **Area:** Security / Headers · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-28, surveying controls for `SECURITY_BASELINE.md` (A7)

The Content-Security-Policy served on every route (`next.config.ts`) includes:

```
script-src 'self' 'unsafe-inline' 'unsafe-eval'
style-src  'self' 'unsafe-inline'
```

**`unsafe-inline` on `script-src` disables the main thing CSP is for.** The policy's value against XSS
is that injected `<script>` and inline handlers do not execute; allowing inline scripts permits exactly
those. `unsafe-eval` additionally allows `eval`/`new Function` on strings an attacker may influence.

**Verified served live** on `dev.healthclouda.com` 2026-08-28 — this is the deployed policy, not just
the committed one.

**Why it is P2 and not P1.** It is a *mitigation* gap, not a live vulnerability: it does not by itself
leak anything, and we have no known XSS. But it is the layer that would contain one, and the pages in
question render patient records — so the cost of being wrong is high even though the probability is
unknown.

⚠️ **The rest of the policy is genuinely good** and should not be lost in a rewrite: `connect-src
'self'` (the browser never calls the backend directly), `frame-ancestors 'none'`, and `default-src
'self'` are all correct and deliberate. This flag is about two directives, not the policy.

**Why the values are there:** Next.js App Router injects inline bootstrap/hydration scripts, so a
naive removal breaks the app immediately. The supported fix is **nonce-based CSP** — generate a nonce
per request in `middleware.ts`, emit `script-src 'self' 'nonce-<value>' 'strict-dynamic'`, and let
Next attach it. `unsafe-eval` can usually go first and independently; it is rarely needed in a
production build and is the cheaper half.

**Done when:** `script-src` no longer contains `unsafe-inline`; a nonce (or hash) mechanism is in
place; the app still renders and hydrates on a real deployment — **verified in a browser, not only by
a passing build**, since CSP failures appear at runtime in the console and a build cannot see them.
Dropping `unsafe-eval` alone is a valid, smaller first step.

---

### FLAG-020 — Two concurrent refreshes still cost a session, and now there are two refreshers
**Severity:** P2 · **Area:** Auth / Session · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-30, fixing the hourly-logout regression on PR #99

SimpleJWT **rotates and blacklists** refresh tokens: the moment one exchange succeeds, the token it
consumed is dead. So two refreshes genuinely in flight at the same time end with one of them
presenting a blacklisted token, and that user is signed out with a session that was perfectly alive.

`client-api.ts` has always guarded this with a single-flight promise, and `CLAUDE.md` §5 calls that
path load-bearing. **PR #99 adds a second refresher** — `middleware.ts` now resumes a server-rendered
navigation whose access cookie has aged out, because a Server Component cannot set cookies and the
A5 gate needs a live token *during* the render.

**The two do not race in the common case**, which is why this is P2 and not P1:

- `/api/*` returns from middleware before the resume ever runs, so the client's own refresh call is
  never intercepted.
- The client refreshes only after a 401 on a data call, i.e. on a page that has already rendered.
  Middleware refreshes only on a navigation that has no access cookie at all. Those are different
  moments.
- Next does not fully render dynamic routes on `<Link>` prefetch, so a prefetch does not silently
  fire a second resume.

**The window that remains** is genuinely simultaneous requests that each arrive with no access
cookie — most plausibly two browser tabs restored at once after an hour idle, or a hard reload
racing an open tab's background call. The loser gets `rejected`, which clears the cookies, and the
user is bounced to signin holding what *was* a good session. This is **the same class of race the
client path already accepts**, not a new one; PR #99 widens it rather than opening it.

⚠️ **It cannot be fixed by coordinating in middleware.** Middleware runs per-request on the edge with
no shared state, and the loser's request was already sent before the winner's `Set-Cookie` existed —
there is nothing for it to observe. A real fix belongs on the backend (a short grace window where a
just-rotated token is still accepted, which SimpleJWT does not do today) or in a single serialising
session store on our side. Both are architecture, not a patch.

**Done when:** either the backend accepts a just-rotated refresh token inside a short grace window
(needs a backend `api-request` issue), or refreshes are serialised through one server-side holder;
and a test proves two simultaneous expired navigations leave the session intact. **Accepting it in
writing is also a valid close** — say so in `SECURITY_BASELINE.md` with the window named.


### FLAG-021 — The small-screen gate cannot stop the one fetch that sits above it
**Severity:** P3 · **Area:** Security / PHI · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-30, reviewing PR #106 (FLAG-203)

PR #106 makes `DashboardShell` decide in JS whether the dashboard **mounts** below 768px, which is
what finally stops the client-side PHI fetches: React never invokes a component passed as
`children`, so none of its hooks run. That mechanism is correct and it closes the channel FLAG-203
is mostly about.

**It cannot reach a hook that runs before the shell renders**, and there is exactly one, repeated
identically in all six dashboards:

```ts
// NurseDashboard.tsx:489 — and the same line in Doctor, OrgAdmin, Receptionist, Superadmin, Patient
const { data: fetchedStats } = useApi<NurseStats>(initialStats ? null : ENDPOINTS.NURSE_STATS);
```

`NurseDashboard` is the *parent* of `DashboardShell`, so this runs on a phone regardless of the
gate. It is `null` — and therefore silent — **whenever the server supplied `initialStats`**, which
is the normal path. It fires only when the server-side fetch came back empty, which since #103 is a
silent `null` on any 401, 500, or network blip.

**Why P3 and not P1:** the payload is aggregate counts (episode totals, appointment counts), not
patient-identifiable records, and it needs a server-side failure to trigger at all. FLAG-203's
serious half — names, HCL-IDs, prescriptions — is genuinely closed by #106.

**Why it is still worth a number:** it is the same bug class as the flag it survives, and #106's own
argument ("React does not run a component's hooks until it is rendered") is true of `children` and
not of the component doing the rendering. Someone reading that sentence later will reasonably
believe the gate covers everything below the route. It does not.

⚠️ **Do not fix this by hoisting the gate into the six `page.tsx` files** without reading FLAG-203's
channel-1 note first: the client gate tests the **viewport**, any server-side gate tests the
**device**, and those are different predicates. This one is a client-side fetch, so it belongs with
the client gate.

**Done when:** the stats fallback does not fire on a viewport the gate would refuse — e.g. each
dashboard reads `useWideViewport()` and passes `null` unless `'wide'` — and a test asserts no
request is made when the viewport is narrow *and* `initialStats` is absent. **Explicitly accepting
it in `SECURITY_BASELINE.md` is also a valid close**, naming what a phone can still receive.

---

### FLAG-022 — `Avatar` renders a remote `<img>`; next/image needs a per-tier host in `next.config.ts`
**Severity:** P3 · **Area:** Performance / Config · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-31, landing the ESLint gate (E8 / FLAG-006)

`src/components/ui/Avatar.tsx:37` renders a plain `<img src={src}>` when a user has an avatar URL.
`@next/next/no-img-element` fires on it: no lazy-loading, no responsive `srcset`, no format
negotiation, and it counts against LCP on every dashboard that shows a staff list.

**Why it was not fixed in the same PR.** `src` is an arbitrary URL served by the backend, so
`next/image` requires `images.remotePatterns` in `next.config.ts` naming the host that serves it —
and **that host is per tier** (`api-dev` today, `api-beta` from 31 Aug, a production host later).
Putting a backend host in `next.config.ts` is exactly what **A2** purged from that file and what
**A4** exists to prevent: the file is not env-aware, so the value would either be hardcoded (wrong on
two tiers out of three) or need a fourth environment variable that nothing else reads.

So the real fix is a small tier-aware config decision, not a component edit — and it is not worth
making that decision in the week real PHI arrives, on a P3.

⚠️ **The rule is disabled at that single line, not repo-wide**, with a comment pointing here. The
lint job gates at `--max-warnings=0`, so an undocumented `<img>` added later still fails CI. This is
the one deliberate exception and it is visible in the diff.

**Done when:** either `Avatar` uses `next/image` with `remotePatterns` derived from the same
per-environment value as `NEXT_PUBLIC_API_URL` (never a literal host), **or** a written decision here
records that a plain `<img>` is correct for avatars and the disable comment is made permanent with
that reasoning. Verify by deleting the `eslint-disable-next-line` and running
`npx eslint . --max-warnings=0`: it must pass.

---

### FLAG-023 — The proxy boundary that attaches the JWT has zero test coverage
**Severity:** P1 · **Area:** Testing / Security · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-08-31, the first coverage run this repo has ever produced (B7)

`CLAUDE.md` §5 states the security model in one sentence: *"The browser **never** calls the backend
directly. All browser traffic goes through our own proxy routes (`/api/data` reads, `/api/action`
writes), which attach the JWT server-side."*

**Every one of those routes reports 0% coverage.** Measured, not inferred — `npm run test:coverage`:

```
  0%   src/app/api/data/route.ts                     (12 stmts)  ← every browser read
  0%   src/app/api/action/route.ts                   (15 stmts)  ← every browser write
  0%   src/app/api/auth/setup-password/route.ts      (19 stmts)
  0%   src/app/api/access-request/respond/route.ts   (19 stmts)
  0%   src/app/api/auth/{logout,verify-otp,reset-password,forgot-password}/route.ts
```

`src/lib/security-headers.test.ts` mentions these paths, which is why a grep looks reassuring — it
does not exercise the handlers, and coverage is what showed that.

**Why P1 rather than hygiene.** This is the single layer standing between a browser and the backend,
and it is where the access token is read and attached. The invariants that live here are exactly the
ones a refactor can silently drop:

- `getAccessToken()` returning nothing must yield **401**, never an unauthenticated upstream call
- the token must go to the **upstream request** and never into a response body or a log
- a non-2xx upstream status must be **forwarded**, not flattened into a 200 with an empty body
  (the FLAG-005 failure mode, one layer up)

Nothing currently fails if any of those changes. A test asserting them would have to be written to
fail first — none exists to fail.

⚠️ **Related but distinct from FLAG-221.** FLAG-221 is *tests that assert the wrong property*. This is
*no test at all*, which is the more basic condition and was invisible until coverage existed. Both were
found the same way: by running a measurement nobody had run before, the same way the first T5 run found
FLAG-222 in its first screenshot.

📋 **Also 0%, recorded here so the list is not re-derived:** `SigninForm.tsx` (42 stmts — the entry
point to every role), the six `[slug]/<role>/page.tsx` role gates (rewritten with tests in unmerged
**#99**, so that half closes when it lands), and all four landing/contact form components.

**Done when:** `/api/data` and `/api/action` have tests covering the three invariants above — at
minimum: no token → 401 with no upstream call · upstream 4xx/5xx forwarded with its status · the token
never appears in the response. Verify with `npm run test:coverage` showing both files non-zero, and by
deleting the `if (!token)` guard and watching a test fail.

---

### FLAG-024 — 9 of 13 Playwright e2e tests fail on `develop`, and nothing was reporting it
**Severity:** P2 · **Area:** Testing · **Owner:** @Bastoh · **Status:** 🟡 **PARTIALLY FIXED** — #118 (merged 2026-09-07) repaired the specs (13/13). Still open: no CI job runs the credential-free e2e subset, so the "runs in CI as a gating job" half of **Done when** is unmet (checked `.github/workflows/ci.yml`, 2026-10-16).
**Found:** 2026-09-01, evaluating whether the e2e suite could be added to CI (B8)

`npm test` runs **vitest only**. The Playwright suite is a separate script (`npm run test:e2e`), it
has never run in CI, and it is not part of any pre-PR ritual — so nothing has executed it in a long
time. Run now, it fails:

```
npx playwright test e2e/landing.spec.ts e2e/auth.spec.ts --project=chromium
  9 failed
  4 passed
```

**The failures are not environmental.** Run twice — once against `api-dev` and once against an
unroutable `https://api-ci.invalid/api/v1` — the result is **identical, 9 failed / 4 passed**. So this
is not a missing backend, missing credentials, or a network problem. The specs describe a UI that no
longer exists.

**Confirmed cause on the largest group.** `e2e/landing.spec.ts:8` asserts the headline matches
`/Modern EHR Built for/i`. The landing page's `<h1>` (`src/app/page.tsx:112`) actually reads:

> One patient record. Every facility, connected.

The landing page was redesigned and the specs were never updated with it. Most of the remaining
landing failures are the same class (navbar buttons, features section, footer, mobile menu).

**Why this blocks B8 rather than being fixed inside it.** Adding a red suite to CI creates exactly
what **FLAG-370** describes on the backend — *"a permanently-red check nobody could read, which also
masked any NEW lint issue a PR introduced."* The e2e job is worth having and is deliberately **not**
added until the specs are green, for that reason and no other.

⚠️ **Two further blockers specific to the T5 design specs** (`e2e/design/*`), separate from the
staleness above and needing a decision, not just a fix:

1. **They sign in for real.** `helpers.ts` requires `E2E_<ROLE>_EMAIL` / `_PASSWORD` against whatever
   `NEXT_PUBLIC_API_URL` points at. Running them in CI means putting demo credentials in GitHub
   Secrets and pointing CI at a live tier — a deliberate decision about CI touching a real backend,
   which is a different question from "should e2e run in CI".
2. **The committed baselines are Windows-only.** Every reference shot is named
   `*-chromium-win32.png`. A Linux runner generates `-linux.png`, matches nothing, and writes new
   baselines instead of comparing — a green job that verified nothing. Cross-platform baselines have
   to be generated on the runner OS, or the job pinned to a Windows runner.

**Done when:** `npm run test:e2e` is green for the credential-free specs (`landing`, `auth`) and that
subset runs in CI as a gating job. The design specs are a separate decision, recorded above, and
should not be bundled into the same change.

---

### FLAG-027 — A doctor has no endpoint to find a receiving organization's ID, so the referral-create form can't offer a picker
**Severity:** P2 · **Area:** Referrals / Contract gap · **Owner:** @Bastoh · **Status:** 🟡 PARTIALLY RESOLVED
**Found:** 2026-09-08, building the doctor "create referral" form (the wedge feature)

**2026-09-08, same day — the organization half is closed.** Backend PR #181 (FLAG-566 on that side)
shipped `GET /api/v1/referrals/target-organizations/?search=` — paginated, `id/org_id/name/org_type/
city/state`, DOCTOR/ORGANIZATION_ADMIN only, never the caller's own org, active only, and a backend
test feeds every returned row into the real `validate_to_organization` so nothing it offers can 400 on
submit. `NewReferralPanel`'s `to_organization` field is now a search-as-you-type picker
(`OrganizationPicker` in `DoctorDashboard.tsx`) instead of a raw UUID input — see the "Done when" below,
now met for organizations.
**Still open:** the colleague-doctor half, for an INTERNAL (same-org) referral — no endpoint lists a
doctor's colleagues yet, so internal referral creation stays out of scope. Re-titling this flag would
break the FLAG-566 cross-reference above; leaving the number as-is and narrowing what it still covers.

`POST /api/v1/referrals/` requires `to_organization` as a UUID (backend
`apps/referrals/serializers.py` — `ReferralCreateSerializer`). Read every path a DOCTOR-role user has
to an Organization's UUID, source, not schema:

- `GET /api/v1/organizations/` — `OrganizationViewSet.get_queryset()` (`apps/organizations/views.py`)
  returns `Organization.objects.none()` for anyone who isn't `SUPERADMIN` or the org's own
  `ORGANIZATION_ADMIN`. A doctor gets an empty list, silently — the 200 looks like "there are no
  organizations" rather than "you can't see any."
- `GET /api/v1/organizations/by-slug/<slug>/` — public (`AllowAny`), but `OrganizationBrandingSerializer`
  deliberately excludes `id` (`name, slug, org_id, org_type, city, state, country_name, logo_url,
  page_title, clinic_*` only — verified against the serializer, not the schema). It exists for
  login-page branding, not identity resolution, and the FLAG-128 comment next to it says the
  back-office fields are withheld on purpose.
- No other endpoint in `apps/organizations/`, `apps/patients/doctor_views.py`, or
  `apps/patients/receptionist_views.py` lists or resolves organizations for a non-admin role.

So there is genuinely no way, today, for a doctor to discover which UUID to send as `to_organization`
— not a missing frontend picker, a missing backend capability. The create form (this branch) ships
with a plain "Receiving organization ID" text field and inline copy saying the ID has to come from the
receiving org directly, because inventing a client-side directory backed by nothing would be worse
than an honest text field.

**Done when (organizations — MET 2026-09-08):** a doctor-and-org-admin-readable endpoint exists that
lists active organizations with just `id`, `name`, `org_type`, `city`, `state`. Shipped as
`GET /referrals/target-organizations/` rather than a change to `OrganizationViewSet` — that viewset is
deliberately locked down and the fix is purpose-scoped instead, per backend PR #181's own reasoning.

**Done when (remaining, colleagues):** a doctor-and-org-admin-readable endpoint exists that lists
active DOCTOR-role staff at the caller's own organization — `id`, `name` — enough to build the same
kind of picker for an internal referral's `referred_to_doctor`. Cross-lane: backend change. Filed here
because the frontend found it building the wedge feature; the backend repo is private and this file
cannot carry the fix.

---

### FLAG-026 — The hourly-logout fix depends on a backend token lifetime we neither control nor can see
**Severity:** P3 · **Area:** Auth / Session · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-09-02, reviewing PR #99 before its re-review

PR #99's middleware resume fires on exactly one condition: the access **cookie** is absent and the
refresh cookie is present (`middleware.ts`). That works because the cookie and the token it carries
expire at the same time — and those two numbers are set in **different repositories**.

```ts
// src/lib/auth.ts:19
maxAge: 60 * 60, // 1 hour — matches DRF default access token lifetime
```

The comment is honest about what it is: a **default** on the backend, changeable there with no
signal here. Two consequences follow, and the second is the one that matters.

**1. A narrow skew window exists today.** The token's clock starts when the backend mints it; the
cookie's clock starts a few hundred milliseconds later, when our login route writes the response.
The token therefore dies *first*, by the round-trip time. A request landing in that gap carries a
live cookie and a dead token: middleware sees a cookie so it does not resume,
`requireDashboardUser()` gets a 401 from `/auth/me/`, `serverFetch` returns `null` (FLAG-005), and
the user is redirected to signin. Low probability — sub-second per hour per user — but it is the
exact failure #99 exists to remove, not a new one.

**2. If the backend ever shortens `ACCESS_TOKEN_LIFETIME`, the hourly logout returns in full.**
The cookie would then outlive the token by the whole difference, and every request in that widening
window takes the path above. Nothing here would change, no test would fail, and CI would stay green:
the frontend has no way to observe the backend's token lifetime, and — per FLAG-225 — the schema
does not publish it either. It would present as *"the app keeps logging me out"*, the same symptom
@Qeeyat traced on this PR, arriving with no code change to blame.

⚠️ **This is not a security hole and it is not a reason to hold #99.** It fails closed, which is the
safe direction, and #99 is a large net improvement over authorizing from a client-writable cookie.
It is logged rather than fixed because re-opening a settled security PR the week PHI arrives is the
worse trade — `CLAUDE.md` §6: during a review, the output is a written record.

**Done when:** middleware decides freshness from the token's **own `exp` claim** rather than from
cookie presence — decode the access token (no signature verification needed; it is only a freshness
hint, and authorization still comes from `/auth/me/`), treat expired-or-expiring-within-a-few-seconds
as absent, and resume. A test asserting that a dashboard request carrying a **live cookie with an
expired token** resumes rather than redirecting would fail today and pass after. That test is the
real deliverable: it is what makes consequence 2 impossible to reintroduce silently.

---

### FLAG-025 — The mobile nav drawer is hidden by transform, so its controls stay focusable when closed
**Severity:** P3 · **Area:** Accessibility · **Owner:** @Bastoh · **Status:** OPEN
**Found:** 2026-09-01, fixing the stale e2e specs (FLAG-024)

`LandingNav.tsx:102` renders the mobile drawer **unconditionally** and hides it with a class swap:

```tsx
className={`fixed top-0 right-0 ... transition-transform ... ${
  open ? 'translate-x-0' : 'translate-x-full'
}`}
```

The overlay above it is conditionally mounted (`{open && ...}`); the drawer itself never is. So when
the menu is closed, its five nav buttons, the "For organisations" button and the `/signin` link are
**still in the DOM, still in the accessibility tree, and still in tab order** — just painted
off-screen.

**What a user hits.** Tabbing the landing page on a phone walks into controls that cannot be seen. A
screen-reader user meets a second copy of the whole navigation with nothing announcing it as hidden.
There is no `aria-hidden`, no `inert`, and no `hidden` attribute.

🔁 **This is FLAG-203's pattern again, one component over.** That flag was *"`SmallScreenGate` hides
the dashboard visually, not functionally"* and it shipped PHI to phones. **This one carries no PHI**
— it is a marketing nav — which is exactly why it is P3 and not P1. Worth recording anyway: the same
mistake in two independently written components is a pattern, not an accident, and the next instance
may be somewhere that matters.

**How it surfaced.** It is why `landing.spec.ts`'s "mobile menu opens and closes" could not be
repaired by simply updating strings. `expect(menu).not.toBeVisible()` can never pass against a
transform-hidden element, and clicking the hamburger a second time to close it fails differently —
the open drawer intercepts the pointer event. The spec now asserts the drawer's **position** relative
to the viewport, with that reasoning inline, and closes via the "Close menu" button.

**Done when:** the closed drawer is genuinely inert — unmounted when `!open`, or marked `inert` /
`aria-hidden="true"` with its focusable children removed from tab order. Verify by tabbing the
landing page at 375px wide with the menu closed: focus must never land on a drawer control. The
position assertion in `landing.spec.ts` can then be replaced with a visibility assertion, which is
the clearer test.

---

### FLAG-200 — `npm install` reports 7 high severity dependency vulnerabilities
**Severity:** P2 · **Area:** Dependencies / Supply chain · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-10, first `npm install` this session

Fresh `npm install` (461 packages) reports 7 high severity advisories via `npm audit`. Not yet
triaged — could be transitive/dev-only with low real risk, or something that matters before PHI
lands. Ties into the supply-chain concern Bastoh raised for `SECURITY_BASELINE.md` ("every npm
dep runs with full DOM access").

**Done when:** `npm audit` output triaged advisory-by-advisory (transitive/dev-only vs.
runtime-reachable), fixes applied via `npm audit fix` or explicit version bumps in their own PR,
and any remaining accepted risk is documented here or in `SECURITY_BASELINE.md`.

---

### FLAG-201 — `Modal` focus handling is nominal, not a real trap ✅ RESOLVED 2026-12-20
**Severity:** P2 · **Area:** Accessibility · **Owner:** @Qeeyat · **Status:** RESOLVED (group 5 PR, @Bastoh)

**Resolution:** every "done when" point, in `Modal.tsx`, which every confirm and form dialog sits on: Tab and
Shift+Tab wrap inside the open dialog; focus goes back to whatever opened it; the page behind does not
scroll while it is open (and the previous value is restored); title and description ids come from
`useId()`. Also: a dialog with a text box puts the cursor in it. Tests in `Modal.test.tsx`, each RED first.
**Found:** 2026-08-13, reviewing PR #69 (DASH-1 overlays)

`src/components/ui/Modal.tsx` focuses the panel once on open, but that's the extent of it:

- Tab walks straight out of the dialog into the page behind it — no containment.
- Focus isn't restored to the trigger element on close.
- No body-scroll lock — the page behind the modal still scrolls.
- `id="modal-title"` (and `modal-description`) are hardcoded, so two `Modal`s open at once would
  duplicate IDs and break `aria-labelledby`/`aria-describedby` for both.

Pre-existing before PR #69, but that PR promotes `Modal` to the shared base every DASH-2…6 confirm
dialog and form modal sits on, which changes the blast radius from "one dashboard" to "five."

**Done when:** Tab/Shift+Tab stay contained inside the open dialog, focus returns to the trigger on
close, body scroll is locked while open, and the title/description IDs are generated per-instance
(e.g. `useId()`).

---

### FLAG-202 — New entrance animations have no `prefers-reduced-motion` guard
**Severity:** P3 · **Area:** Accessibility · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-13, reviewing PR #69 (DASH-1 overlays)

`hc-panel-in`, `hc-modal-in`, `hc-toast-in` (`src/app/globals.css`) run unconditionally. Same gap
as the pre-existing `hc-blink`/`hc-pop` on the auth screens — repo-wide, not introduced by this PR,
but the dashboard set adds three more instances of it.

**Done when:** a single `@media (prefers-reduced-motion: reduce)` block disables/shortens all five
keyframes (or swaps to opacity-only), fixed once rather than per animation.

---

### FLAG-203 — `SmallScreenGate` hides the dashboard visually, not functionally
**Severity:** P1 · **Area:** Security / PHI · **Owner:** @Qeeyat · **Status:** 🟡 **HALF FIXED
2026-08-29** — the client channel is closed; the server-rendered channel is still open
**Found:** 2026-08-13, reviewing PR #69 (DASH-1 overlays)

`DashboardShell`'s `smallScreenGateFor` prop hides the shell below 768px with `hidden md:flex`
(pure CSS, no JS breakpoint check). The dashboard's children still mount, still call `/api/data`,
and the fetched PHI still lands in that device's DOM and memory — it's `display: none`, not absent.
The notice text ("This dashboard needs a bigger screen") reads as a guarantee the implementation
doesn't make.

**Chosen deliberately, not a bug found late:** a JS breakpoint check would avoid the fetch but costs
an SSR/hydration flash (server can't know the client's viewport), and server-side UA sniffing is a
bigger change than this PR's scope. CSS-only was the right call for a first pass — this flag exists
so the tradeoff is a recorded decision instead of a silent side effect, per the reviewer's ask.

**Why P1 and not P2/P3 like the others above:** this is a live PHI leakage channel once beta data
is real (3 Sep) — it belongs in the PHI-leakage-channels section of the still-unwritten
`SECURITY_BASELINE.md`, alongside bfcache/URL-history/screenshot channels, not just as a frontend
polish item.

> ⚠️ **Update 2026-08-29 (@Qeeyat) — this flag's own "Done when" was wrong, and measuring the live
> deployment is what showed it.** Logged into `dev.healthclouda.com` through its own proxy as
> `doctor@demo.test` and fetched `/demo-clinic/doctor` twice, once with an iPhone user-agent and once
> with a desktop one:
>
> ```
> iPhone UA   -> 200, 29,750 bytes
> desktop UA  -> 200, 29,750 bytes
> byte-identical: YES
> ```
>
> **There are two leak channels here, not one, and they need different fixes:**
>
> | Channel | What it carries | Closed by a JS breakpoint check? |
> |---|---|---|
> | **1. Server-rendered props** | the full `user` object (name, email, UUID, role, org) and `initialStats` — measured live: `active_episodes: 14`, `admissions_under_care: 2`, `todays_appointments: 1` | ❌ **no** |
> | **2. Client fetches on mount** | the patient-level PHI — names, HCL-IDs, episodes, prescriptions, ~7 `useApi`/`usePaginatedList` calls | ✅ yes |
>
> The original "Done when (a)" proposed *"a JS check that accepts a brief flash"*. **That closes
> channel 2 only.** `page.tsx` calls `serverFetch` and passes `initialStats` into the client
> component before any client JS exists, so the payload is already in the HTML — identical for a
> phone and a desktop, as measured above. A criterion that would have been marked satisfied while
> half the leak remained.

**Fixed so far (channel 2):** `DashboardShell` now decides in **JS** whether the dashboard subtree
mounts at all, via `useWideViewport()` (`src/hooks/use-wide-viewport.ts`). React does not invoke a
component — or run its hooks, or fire its fetches — until it is rendered, so returning early is what
stops the requests. It **fails closed**: until `matchMedia` answers (server render, first paint, or
any runtime without it) the state is `unknown` and nothing mounts. The mirrored CSS classes
(`hidden md:flex` on the shell, `md:hidden` on the notice) are **gone** — two CSS mechanisms deciding
the same thing is what let the dashboard sit mounted underneath. Cost: one frame of a neutral
placeholder on desktop, which is the trade this flag anticipated. Resizing a window across 768px now
unmounts the dashboard rather than hiding it.

🪤 **A test was asserting the bug.** `NurseDashboard.test.tsx` checked only that the notice was
*rendered*, with the note *"the md: breakpoint is a media query JSDOM cannot evaluate, so visibility
is not assertable here"* — true of the CSS gate, and precisely what hid the problem: the notice and
the whole dashboard were both in the DOM and the test passed on a build that shipped records to the
phone. It now asserts `dataGetMock` was never called. **"Is the notice rendered" was never the
question; "did any PHI leave the server" is.**

🚨 **And nothing defended the control at all on four of five dashboards.** The gate is one opt-in
prop. Measured, not assumed: deleting `smallScreenGateFor="Doctor"` outright left the suite at
**161/161 green**. `src/components/dashboard/small-screen-gate.test.tsx` now covers all five, and
re-running that mutation fails exactly one test. **This test weakness is a class, not an incident —
written up as [[FLAG-221]], where a third instance is still open and currently hides the session bug
in PR #99.**

📏 **The residual is bounded, and asserted as a bound.** With `initialStats` null (the server fetch
failed) each dashboard falls back to a client stats fetch from a hook *above* the shell, which the
gate cannot stop. Measured 2026-08-29 — a narrow screen makes exactly **one** request per dashboard,
always its own `dashboard/stats` endpoint, never a patient-bearing one. The test asserts that limit
rather than blessing the call, so it fails the day someone moves a patient list above the shell.

**Done when (revised):** channel 1 also closed — the page must not `serverFetch` or serialise PHI
props for a device it should not serve. That needs a **server-side** signal (`Sec-CH-UA-Mobile`
client hint, or UA inspection) in the six `page.tsx` files, **or** explicit acceptance in
`SECURITY_BASELINE.md` naming what remains: staff PII plus aggregate clinical counts, but no
patient-level records.

⚠️ **Sequencing note:** channel 1 was deliberately *not* fixed in the same PR. It requires editing all
six `page.tsx` files, which **#99 rewrites and #100 deletes one of**. Doing both at once would have
meant a three-way conflict during UAT week. Channel 2 lives entirely in `DashboardShell` /
`SmallScreenGate`, so it conflicts with nothing.

⚠️ **And the two fixes test different predicates, which is worth stating before anyone "unifies"
them:** the client gate tests the **viewport**; any server-side hint tests the **device**. They do
not agree — a desktop with a narrowed window is a trusted device with a small viewport, and the
server cannot know a viewport on the first request at all. Whatever closes channel 1 should say
plainly which predicate it is enforcing.

---

### FLAG-204 — Persistent toasts have no cap, dedupe, or dismiss-all
**Severity:** P3 · **Area:** UX · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-13, reviewing PR #69 (DASH-1 overlays)

Error/warning toasts now persist until manually dismissed (fix for the auto-dismiss timing gap
above). `add()` in `src/store/toast.ts` appends to the list unconditionally — no cap, no
deduplication of an identical repeated message, no "dismiss all."

**Checked before raising, not just theorised:** all six current `toast.error` call sites are
user-initiated actions, not per-keystroke, so today's usage is bounded — a user has to click
something five times to get five stacked toasts. Not urgent, but DASH-2…6 add a lot more write
actions onto this same surface, and a retried failing action (e.g. a flaky save) now stacks
permanent toasts off the top of a fixed-position container with no way to clear them at once.

**Done when:** `useToastStore` either caps the visible list (oldest auto-removed or a "+N more"
summary), deduplicates an identical consecutive message, or a "Clear all" affordance exists —
whichever fits the actual DASH-2…6 usage once it's written, rather than guessed now.

---

### FLAG-205 — Org/User list endpoints don't support the filters the design assumes
**Severity:** P3 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** ⚠️ **PARTLY
DISPROVEN** — the `?role=` half is wrong and is being fixed in **PR #82**; the `/org/` half stands.
See the correction inside this entry.
**Found:** 2026-08-14/15, building D1 Superadmin pages, verified against the live schema

`design_handoff_dashboards`'s Organisations page has Type + Status filter dropdowns; the Users page
has Role + Status + Organisation dropdowns. The live schema for both list endpoints
(`auth_users_list`, `org_list`) documents exactly three query params: `search`, `ordering`, `page`.
No `type`, `status`, `role`, or `organization` filter param exists on either.

**Dropped rather than invented** — adding `?org_type=` or `?role=` would be exactly the
invented-query-param bug class this repo has hit before (GLOBAL-2, FLAG-004): DRF would silently
ignore it and the dropdown would look functional while doing nothing. `src/components/dashboard/
superadmin/SuperadminDashboard.tsx` ships search + column sort only on both tables.

**Done when:** either the backend adds the filter params (an `api-request` issue, not filed yet —
low urgency, these are UX conveniences with client-visible workarounds: search covers most of the
same need) or the filters are implemented as accepted client-side-only filtering of the current
page (misleading across pages, so not done here without a product decision either way).

> ⚠️ **Correction (2026-08-19) — this flag was half wrong, and the reasoning behind it was wrong.**
> Tested live against `api-dev` with a superadmin token instead of read off the schema:
>
> ```
> /auth/users/?role=DOCTOR      7 → 2   ["DOCTOR","DOCTOR"]   ← WORKS
> /auth/users/?is_active=true   7 → 7   ignored
> /org/?org_type=CLINIC         2 → 2   ignored
> /org/?is_active=true          2 → 2   ignored
> ```
>
> **`?role=` works despite being undocumented**, so the Users page's Role dropdown was dropped for a
> reason that isn't true. The `/org/` Type and Status dropdowns *were* correctly dropped — those are
> genuinely ignored. Control: `?bogus=xyz` returns all rows, so the `?role=` narrowing is real
> server-side filtering and not coincidence.
>
> **The generalisable lesson, which is bigger than this flag:** on this backend, *absence from the
> schema is not evidence of non-support.* Several apps are hand-rolled `APIView`s that document no
> parameters at all — not even the pagination they demonstrably have. Schema absence justifies
> **verifying**, never **concluding**. This is the mirror image of the invented-param bug class
> (GLOBAL-2, FLAG-004): that one ships a param that does nothing, this one drops a param that works.
> Both come from trusting a document over a request.
>
> **Restoring the Role dropdown is a change to already-merged code (PR #76) and is not done here** —
> it needs its own branch and @Bastoh's call, since he owns the review that removed it.

---

### FLAG-206 — No backend concept of "pending invite"; inferred from `last_login == null`
**Severity:** P3 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-14/15, building D1 Superadmin pages, verified against the live schema

The design's Users page shows a per-user "Invite pending" state and a Dashboard-level "Pending
Invites" stat card + list. Neither `UserList` nor `UserDetail` in the live schema has a dedicated
field for it (no `is_pending`, no `has_set_password`). Implemented the per-row badge as
`last_login == null` — a reasonable proxy (a user literally cannot have logged in without having
set a password first), but never confirmed as the backend's own definition.

**Bigger gap, deliberately not built:** the Dashboard-level "Pending Invites" stat card and list
from the design are **not implemented**. `SuperadminStats` has no `pending_invites` field, and
there's no filter param (see FLAG-205) to fetch an accurate global count — only a page-restricted
`last_login == null` count would be available, which undercounts past page 1 and would present a
wrong number confidently. Overview keeps the four stat cards that already have real values
(Total Users, Organisations, Active Orgs, Total Patients) instead.

**Done when:** the backend either adds `pending_invites` to the stats response, adds a filter param
so an accurate count is fetchable, or confirms `last_login == null` is the intended definition and
documents it — then the stat card and dashboard-level pending-invites list can be built for real.
---

### FLAG-208 — Staff activate/deactivate endpoint exists; body shape doesn't, so it isn't built
**Severity:** P3 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-17, building D2 Org Admin

`PATCH /org-admin/staff/<id>/status/` is real (confirmed in the live schema), but the schema
documents no request body for it — same under-documentation as the rest of the `org-admin` app.
Unlike a read-only filter param (silently ignored, wrong data with no error — FLAG-205's class),
a wrong PATCH body fails **loudly** with a 400, so the risk of guessing is different in kind. Still
chose not to guess: today's row was "staff invite, read-only access requests" specifically, and
Staff stayed read-only-for-status exactly as before this PR — no regression, just no new capability
here. (Also noted in passing: `/org-admin/staff/` documents no search/filter params either, same
pattern as FLAG-205 on a different endpoint — one `api-request` covering the `org-admin` app's
missing param docs generally would probably be more useful than filing each endpoint separately.)

**Done when:** the backend documents (or confirms via a quick empirical test once someone has
working `api-dev` credentials in-session) the PATCH body shape — most likely `{is_active: boolean}`
matching the field name used everywhere else in this API — then Staff gets the same
activate/deactivate row action Superadmin's Users page has.

---

### FLAG-209 — Resend-invite for org-admin-created staff: endpoint exists, permission scope doesn't
**Severity:** P3 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-17, building D2 Org Admin

The design's Staff page wants a per-row "Resend invite." The only resend endpoint in the schema is
`POST /auth/users/<id>/resend-setup-email/` (superadmin's — confirmed working there). The OpenAPI
`security` block just says `jwtAuth`, generically, for every endpoint — it doesn't expose which
**roles** DRF's permission classes actually allow, so whether an org admin can call this for their
own staff is unknown, not just unbuilt. Not built today rather than guessed.

**Done when:** either confirmed empirically (org-admin token, real staff id, watch for 200 vs 403)
once credentials are usable in a session, or the backend documents the permission explicitly.


---

### FLAG-212 — The two bed sources disagree, and one bed belongs to no ward
**Severity:** ~~P3~~ **P2** (raised 2026-09-04) · **Area:** Backend contract / data · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED 2026-10-16 in the PR that logs it (`fix/flag-212-room-beds`).** Problem 2 closed on its own (2026-09-04, below). Problem 1: the `ward: null` bed is **legitimate**. It's a room bed: backend `Bed` has the check constraint `bed_in_ward_or_room_not_both` (a ward OR a room, never neither), and the nurse stats count room beds on purpose (`apps/ward/nurse_views.py`: "include both ward and room beds"). So the tile's 11 was right. The board now lists room beds on a **Rooms** card (bed, room name and number, patient, status, but no counts the backend didn't send), so it shows all 11. No `api-request` was needed. *Moves to Resolved once #193 (the flags cleanup) has merged; it isn't moved here to avoid a conflict with it.*
**Found:** 2026-08-19, building the D3 ward board — visible only once real beds were rendered

Measured live as `nurse@demo.test`, 2026-08-19:

```
GET /ward/beds/             7 beds → General Ward 6, ward: null 1
GET /nurse/wards/overview/  General Ward  total 6, available 4, occupied 2   ✓ consistent
                            Maternity Ward total 4, available 0, occupied 0   ✗
```

Two separate problems:

1. **A bed with `ward: null`.** It cannot be grouped under any ward, so it renders on no ward board
   anywhere in the app and is effectively invisible. Whether that is seed-data debris or a real
   possibility (a bed awaiting assignment) decides whether the UI needs an "unassigned beds" bucket.
2. **Maternity's counts are internally inconsistent** — `total 4` with `available 0` and
   `occupied 0`, which does not add up on its own terms, and `/ward/beds/` lists no maternity beds
   at all. So the ward card shows "4 total beds" above an empty bed list. Note the **org-admin**
   wards endpoint reported Maternity as `0` beds on the same day, so the two ward endpoints
   disagree with each other as well as internally.

**Not worked around in the UI, deliberately.** The board renders what `/ward/beds/` actually
returns; inventing a placeholder row per missing bed would make a data problem look like a display
and hide it from whoever can fix it. This is a case where the honest render *is* the bug report.

**Done when:** the backend confirms whether `ward: null` beds are legitimate (and if so the board
grows an unassigned bucket), and Maternity's counts either reconcile with `/ward/beds/` or the
discrepancy is explained. Likely a seed-data issue rather than a code one — worth checking before
filing an `api-request`.

> 🔄 **Re-measured 2026-09-04**, on the first-ever T5 render of the Nurse dashboard
> (`e2e/design/roles.spec.ts`). Live capture as the nurse against `api-dev` — payloads, not the
> schema:
>
> ```
> GET /nurse/dashboard/stats/   total_beds 11 · occupied_beds 2 · occupancy_rate 18.2
> GET /nurse/wards/overview/    General Ward 6/2/4 · Maternity Ward 4/0/4   → sum total_beds = 10
> GET /ward/beds/               count 11 → General Ward 6, Maternity Ward 4, ward: null 1
> ```
>
> **Half of this flag has closed on its own, and half has not.**
>
> - ✅ **Problem 2 (Maternity) is gone.** It now reports `total 4, occupied 0, available 4`, which
>   adds up on its own terms, and `/ward/beds/` lists four maternity beds (MW-01…04) that render on
>   the board. Nothing in this repo changed — the seed data did, which is what this flag guessed.
> - ❌ **Problem 1 (the `ward: null` bed) is unchanged**, still exactly one.
>
> 🔴 **What is new is the consequence, and it is worse than "a bed renders nowhere".** Now that
> Maternity has beds, the orphan bed is the *only* difference between the two sources, so the Nurse
> dashboard displays **two bed totals that disagree, on the same screen, both unlabelled**:
>
> | Where | What it says | Denominator |
> |---|---|---|
> | Overview → **Bed Occupancy** tile | **18.2%**, delta "2 of **11** beds occupied" | stats, counts the orphan |
> | Ward Overview → the board | General 6 + Maternity 4 = **10** beds, 2 occupied → **20%** | wards, cannot see the orphan |
>
> A nurse who reads the tile and then counts the board finds a bed that does not exist on any ward.
> **This is not a rounding difference and there is no view in the app that reconciles them** — the
> orphan is unreachable from the ward board by construction.
>
> ⚠️ **The tile is not wrong and must not be "fixed" to 20%.** `occupancy_rate: 18.2` is the
> backend's own number over its own denominator; recomputing it client-side from the ward sum would
> hide the orphan bed a second time and put a locally-invented statistic on a clinical screen. The
> fault is upstream — one bed with no ward — and it stays visible until the backend resolves it.
>
> **Severity raised P3 → P2.** It was P3 as "one invisible bed in seed data". It is now a visible
> numerical contradiction on a dashboard a nurse reads bed availability from, four days after this
> tier's data model goes near real patients.

---

> ⚠️ **Filing note (2026-10-16): the block below is not about FLAG-212.** It records the patient-portal fix
> (FLAG-210: the slug-less `/patient` route) and was appended under this flag by mistake.

> ✅ **Fixed 2026-08-28, and the architecture question it was waiting on is now answered.**
>
> 🔑 **@Bastoh's decision:** the apex (`healthclouda.com`) is **marketing + the patient portal**;
> organisation staff use `beta.`. So the answer is a **slug-less `/patient` route**, not a backend
> home-org — which also means no `api-request` was needed and nothing waits on the backend.
>
> What changed: new `app/patient/page.tsx` · `app/[slug]/patient/` **removed** · `patient` added to
> `RESERVED_PATHS` so no org slug can shadow the portal · `roleDashboardPath(PATIENT)` returns
> `/patient` and **ignores any slug passed to it** · `middleware.ts` treats `/patient` as a top-level
> dashboard (it was previously read as an *org slug*, so a logged-out visitor was sent to
> `/patient/signin` — a portal for an organisation that does not exist) · `SigninForm` no longer
> demands a slug for `PATIENT`.
>
> **The nuance this flag always had, now settled in code:** `organization: null` on a patient is the
> *correct* answer, not missing data — records move with the patient between facilities
> (`CLAUDE.md` §1). The bug was never the backend's; it was that every route we had needed an org.
>
> ⚠️ **This confirms FLAG-010's nuance too:** the backend's slug-less `redirect_to: "/patient/"` is
> exactly right for patients, and now matches a route that exists.
>
> 📌 **Follow-up for the backend, not blocking:** the apex will point at `api-beta` from 3 Sep, so a
> beta patient's invite email must link to the **apex**, while staff invites link to `beta.`.
> `FRONTEND_URL` is one value per tier (A8 / backend #107), so that split needs raising with them
> before onboarding.

---

### FLAG-213 — `Appointment` and `CheckIn` describe shapes the API does not return
**Severity:** P1 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-19, capturing the receptionist payloads **before** starting D4 — deliberately,
after the same bug class shipped in D2 (see the correction inside FLAG-205 and PR #85)

Captured live as `reception@demo.test`, 2026-08-19.

**✅ Already correct, no action:** `ReceptionistStats`, `OnDutyDoctor` and `PatientSearchResult` all
match their endpoints field for field.

#### `Appointment` — wrong, and shipped

```
type:  appointment_date, appointment_time?, doctor_name?, patient_name?
live:  scheduled_at, duration_minutes, doctor{}, patient{}, booked_by{},
       reason, notes, cancelled_at, cancellation_reason, created_at
```

`appointment_date` and `appointment_time` **do not exist**, and `doctor` is a nested object, not a
`doctor_name` string. Consumers rendering the missing fields **on `develop` right now**:

- `src/components/dashboard/receptionist/ReceptionistDashboard.tsx:208-210`
- `src/components/dashboard/doctor/DoctorDashboard.tsx:101, 310-311`

So both appointment tables currently show a blank/invalid date and `—` for the doctor against real
data. Same failure mode as the Org Admin tables: rows render, so the table looks fine, and every
human-readable cell is empty.

**Note `PatientAppointment` is NOT affected** — it was verified live on 2026-07-09 and already uses
`scheduled_at`/`duration_minutes`. One of the two appointment types was checked against the API and
the other was not, which is why they disagree.

#### `CheckIn` — wrong on three fields, and D4 is built entirely on it

```
type:  check_in_time, assigned_doctor?: string | null, chief_complaint?
live:  checked_in_at, assigned_doctor{}, reason_for_visit,
       + queue_number, called_at, completed_at, checked_in_by{}
```

`queue_number` is exactly what a receptionist queue UI needs and is being returned and ignored.

#### 🪤 `/receptionist/check-ins/` defaults to TODAY

```
GET /receptionist/check-ins/                  → count 0
GET /receptionist/check-ins/?date=2026-08-13  → count 5
GET /receptionist/check-ins/?status=WAITING   → count 0   (date filter applies first)
```

The 5 seeded check-ins are dated 13 Aug, so **against seed data the queue looks empty and broken**,
and filtering by status alone returns nothing. This is correct behaviour for a "today's queue"
endpoint, but it will read as a bug to whoever builds D4 — it cost time here and it is written down
so it does not cost it again.

#### Minor

`GET /receptionist/emergency-beds/` returns `{"emergency_wards": [...]}` — a bare keyed object, not
a DRF envelope, so `usePaginatedList` is the wrong tool for it.

**Done when:** `Appointment` and `CheckIn` are re-typed from the captured payloads with fixtures
derived from them (not hand-written), the Receptionist and Doctor tables render real dates and
doctors, and the check-ins date default is handled explicitly rather than discovered. **Sequencing:**
the receptionist half rides with **D4** and the doctor half with **D5**, since both rewrite those
components anyway — fixing the types in isolation first would mean touching the same files twice.
### FLAG-214 — Client-side "today" and "active" filters only see the first page
**Severity:** P2 · **Area:** Correctness / Pagination · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-22, introduced deliberately by the FLAG-004 fix in PR #90

> 📎 **Forward reference:** FLAG-213 is referenced here and in several code comments from PR #90, but
> its entry lands with **PR #87**, which is still open. If you are reading this on `develop` and
> cannot find FLAG-213, that is why — not a numbering mistake.

The doctor Overview now filters today's appointments and active episodes **client-side**, because
`?today=true` was invented and `?status=` cannot be confirmed as supported (FLAG-004). That is
correct whether or not the server participates — but it filters **only the rows the server chose to
return on page 1**, which is ~20 (`?page_size=` is ignored, FLAG-013).

```
GET /doctor/appointments/     → 20 rows, ordering undocumented
  .filter(isToday)            → correct for those 20, blind to the rest
```

So **a doctor with more than a page of appointments can have today's appointment fall on page 2 and
not appear on their Overview at all.** The panel would say "No appointments scheduled for today"
while one exists — a silent wrong answer, which is the same failure mode FLAG-004 was about.

**Why it was shipped this way anyway:** the alternative is guessing an ordering or filter param that
isn't in the schema, which is precisely the invented-param bug class being removed. A wrong guess
here fails silently too, and would be *harder* to spot. Bounded and written down beats unbounded and
assumed.

**Not currently reachable on seed data** — `demo-clinic` has 7 appointments total, well inside one
page — so this cannot be demonstrated today and will not appear in UAT. It becomes real with a busy
real-world doctor, i.e. after PHI arrives.

**Done when:** one of —
1. the backend confirms a supported filter (`?date=`, `?status=`) and the panels use it — note
   `/receptionist/check-ins/` **already defaults to today** (FLAG-213), so the capability probably
   exists and just isn't documented; **or**
2. the backend documents ordering, and the panel is proven to only need the first page; **or**
3. the Overview fetches with an explicit bound and shows an honest "showing first N" affordance.

Worth filing as an `api-request` if (1) turns out to be unsupported.

---

### FLAG-235 — Two of the three content masks in the design harness match strings the app never emits, so every baseline holding a relative time is a slow time bomb → ✅ **RESOLVED BY REMOVAL (2026-11-21, @Bastoh)**
**Severity:** P2 · **Area:** Test reliability / design verification · **Owner:** @Qeeyat · **Status:** ✅ RESOLVED (removed)

> ✅ **Resolved by removing the screenshot harness, not by fixing the masks (owner's decision, 2026-11-21).**
> #221 carried a fix where the masks really matched (`timeAgo()`'s `12d ago`, the `(13d)` counter), and
> review showed **a mask cannot fix this bug**: it paints a box over an element but does not stop it
> changing width, and the Admitted cell is `whitespace-nowrap`, so `(9d)` → `(10d)` still pushed every
> later column. Patient age (`34y`) and the "today / this week / this month" counters drifted the same way.
> A working fix existed (freeze the browser clock with `page.clock`, pin the backend's date-derived fields
> in the API replies; 8/8 tests, both positive controls RED), but it fixed a harness whose job is done:
> the baselines existed to match the Claude Design exports while the dashboards were built, and were last
> refreshed 26 Sep. So the 35 baselines and the screenshot tests were deleted, #221 was closed, and the two
> checks that never depended on pixels moved to `e2e/contract/` (stat tiles, FLAG-222; small-screen gate,
> FLAG-203), to run before each staging promotion (`npm run test:contract`).
> 🎯 **Reusable lesson:** a mask hides pixels, not layout. Anything that changes a string's width moves its
> neighbours, so drift has to be stopped at the clock that produces it, or not photographed at all.
**Found:** 2026-09-09, while re-running the T5 harness looking for something else entirely

`e2e/design/roles.spec.ts` → *"nurse — desktop structure › My Patients @ desktop"* fails against its
committed baseline, and **it will keep failing, by a larger margin each day, forever.**

**The mechanism, confirmed rather than guessed:**

- `NurseDashboard.tsx:75` renders the Admitted column as
  `formatDate(a.admitted_at)` followed by `({a.length_of_stay}d)`.
  **`length_of_stay` is computed by the backend from the admission date**, so it increments every
  day on its own — no deploy, no data change, no code change required.
- `masksFor()` (`roles.spec.ts:236-244`) masks `nextjs-portal`,
  `/\d+ (second|minute|hour|day)s? ago/i` and `/Today,/i`. **None of those matches `(13d)`.**
- **Nurse is the only view that takes this branch.** `admissionColumns(..., { admittedAsDate: true })`
  is passed at `NurseDashboard.tsx:163` and nowhere else; every other role's admitted column renders
  `timeAgo(...)`, which the mask **does** catch.

That asymmetry is the whole diagnosis, and it is why the failure looked like flakiness rather than a
defect: **doctor's `My Patients` passes on the same run, from the same table component.**

🪤 **What made it hard to read: the diff looks like a layout regression, not a text change.** The
committed baseline froze `(8d)` on 2026-09-04; the app now renders `(13d)`. The string is *wider*, so
the column re-lays out and **every data column in the row shifts a few pixels** — the diff shows
Age/Sex, Ward/Bed, Complaint, Admitted and Vitals all doubled at an offset, while the patient names
and the nav stay clean. **4325 pixels differed on a change of two characters.** Anyone reading that
diff would reasonably conclude the table layout had broken.

⚠️ **Two near-misses recorded, because both were mine and both are the interesting part:**

1. **I first attributed a DIFFERENT failure in the same run to baseline rot from #107.** The
   receptionist `Patient Search` screenshot also failed — and **passed on a clean re-run**. It was
   noise. The story I had built ("#107 changed the receptionist UI on 7 Sep and never refreshed its
   baseline") was plausible, fit the merge dates, and was **wrong**. A re-run cost 24 seconds and a
   correction cost nothing; publishing it would have sent someone hunting a regression that does not
   exist.
2. **The failure magnitude looked non-deterministic (35 → 598 → 4325 px) and that pointed away from
   the truth.** Those were three different tests in one interleaved log, not one test varying. A
   genuinely stable failure read as flake because of how the numbers were being skimmed.

🔴 **Why it is P2 and not cosmetic.** The T5 harness is the only tool in this repo that has found a
real bug on *every* run — FLAG-222, FLAG-227, FLAG-231 all came from it. A visual suite carrying one
permanently-red test trains the reader to skim past red, which is precisely the argument
[[FLAG-228]] makes about the Google Fonts flake and [[FLAG-233]] makes about the 5s timeout. This is
the third instance of the same failure mode in this repo: **a check that cries wolf costs more than
no check.**

📌 **It also means no committed baseline can be trusted to age well.** Any screenshot containing a
server-computed relative value is a time bomb with a slow fuse. The mask list is currently a list of
*known* offenders written by hand — it catches what someone thought of, and `(13d)` is what nobody
thought of.

> 🔴 **ESCALATED 2026-09-09, hours after logging it — the diagnosis above is correct but far too
> narrow, and the real defect is worse.** Found while capturing the first-ever Patient baselines and
> noticing `12d ago` sitting unmasked in the notifications feed.
>
> `masksFor()` (`roles.spec.ts:236-244`) has three content masks. **Two of them match strings this
> application never emits:**
>
> | Mask | Matches | Does the app ever render it? |
> |---|---|---|
> | `page.locator('nextjs-portal')` | the dev-tools indicator | ✅ yes — this one works |
> | `/\d+ (second\|minute\|hour\|day)s? ago/i` | `"12 days ago"` | ❌ **never.** `timeAgo()` (`utils.ts:68-78`) returns `12d ago`, `3h ago`, `5m ago`, `just now` — **abbreviated**. `grep` for `days? ago` across `src/` returns **zero** non-test hits |
> | `/Today,/i` | `"Today,"` | ❌ **never.** The only hit in `src/` is `isToday,` inside an *import list* |
>
> 🎯 **So the mask was never protecting the thing it was written to protect.** Every committed
> baseline that displays a `timeAgo()` value is date-dependent and has been since capture. The nurse
> row is not the defect — it is **the first one to cross a pixel threshold**, because `(13d)` is
> *wider* than `(8d)` and re-laid out a whole table, whereas a `timeAgo` string going from `11d ago`
> to `12d ago` keeps the same width and slips under the diff tolerance. **The others are not passing
> because they are correct. They are passing because their drift has not been wide enough yet.**
>
> 🪤 **This is the failure mode this repo keeps writing flags about, one layer out.** A mask list
> *looks* like protection and is *named* like protection, and had never been checked against a single
> string the app actually produces. **It is [[FLAG-221]] applied to a safeguard rather than a test** —
> not an assertion about the wrong property, but a guard over a value that does not exist. Nothing
> errors, nothing warns, and Playwright silently masks zero elements.
>
> 📌 **Consequence for today, recorded as a decision:** the first-ever Patient baselines captured
> 2026-09-09 were **deliberately not committed**. `patient-overview-desktop` alone carries `12d ago`
> **twice**. Committing them before the mask is fixed would bake two fresh time bombs into the repo
> on the same day this flag was raised.

**Done when** — all three:
- [ ] `masksFor()` matches the formats `timeAgo()` **actually returns** — `/\d+[dhm] ago/` and
      `just now` — plus the length-of-stay counter `/\(\d+d\)/`. Delete the `/Today,/i` mask or make
      it match something real; a mask that matches nothing is worse than no mask, because it reads
      as coverage.
- [ ] **Every** baseline is regenerated once, after the mask lands — not only nurse. The others
      hold unmasked `timeAgo` values too; they are passing on tolerance, not on correctness.
- [ ] The suite is run on **two different days** and is green both times. That is the only assertion
      that actually tests this defect; a single green run is what let it ship.

⛓️ Related: **FLAG-229** (the harness photographs only landing states) is the reason the surface area
here is small enough that one unmasked value shows up at all — as the harness is extended to forms
and panels, every new capture is another chance to bake in a timestamp. Fixing the mask matters more
as that work happens, not less.

### FLAG-240 — One-row In Flight claim PRs conflict with each other and are now a large share of the review queue
**Severity:** P3 · **Area:** Process · **Owner:** @Qeeyat · **Status:** OPEN — a decision for both devs, not a fix
**Found:** 2026-09-14, reviewing @Bastoh's queue

On 14 Sep, **5 of the 11 PRs awaiting review** (#132, #134, #138, #140, #144) each did nothing but add one
In Flight row, **at the same line**. Measured with `git merge-tree`:
- #132×#138 and #138×#140 conflict with each other.
- #134 and #144 conflict with #141.
- **Three of the five rows were already stale when reviewed.** #132 says "DON'T MERGE" over a P1 fixed
  five days earlier. #138 under-states the files #139 touches. #140 describes a `witnessed_by` picker that
  backend #190 deleted.

The rule behind it is right: `CLAUDE.md` §3 says claim **before** cutting a branch. But the ruleset
requires a reviewed PR for every change to `develop` (`bypass_actors: []`), and build agents open branches
far faster than a claim can be approved. So a claim reaches `develop` **after** the work it announces,
which is the failure the rule exists to prevent, at five times the review cost.

**Done when:** both devs agree in writing (`CLAUDE.md` §3) on one of:
- claiming in the feature PR's first commit,
- one batched claims PR per day, or
- another mechanism that lands a claim before its branch is visible.

⚠️ **This PR's own In Flight row is the same deviation**, made on purpose: the row travels with the
change it claims, which is option (a).

---

### FLAG-249 — 🔴 Promotion gate: `api-beta` lacks the admission filters and endpoints `develop` already relies on
**Severity:** P1 at the next `develop` → `staging` promotion (nothing exposed today) · **Area:** Infra / tier parity · **Owner:** @Bastoh (`[INFRA]`, promotions) · **Status:** 🟠 **OPEN — a precondition, not a bug in code**
**Found:** 2026-10-03, reviewing #176

Measured 2026-10-03 against both live schemas and by probe:

| | `api-dev` | `api-beta` |
|---|---|---|
| `GET /ward/admissions/` documented params | `mine, needs_doctor_review, ordering, page, page_size, patient_id, search, status, unassigned, ward_id` | **`ordering, page, search`** only |
| `GET /doctor/queue/` (backend #243) | **401**: exists, needs auth | **404**: does not exist |

`develop` already scopes doctor views with `?mine=true` and `?needs_doctor_review=true`, and #175
and #176 add `/doctor/queue/` and `?unassigned=true`. **DRF silently ignores a filter it doesn't
have**, so on today's `api-beta` a doctor's "my admissions" lists **every admission in the
organisation**, and #176's "Unassigned" section would list them all with a **Take over** button.

**Why nothing is exposed today:** `staging` is still `develop` as of 13 Sep (#98, `7eeeea0`), and it
has no `?mine=true` code. `beta.healthclouda.com` doesn't resolve (NXDOMAIN, 3 Oct).

**The precondition:** before the next `develop` → `staging` promotion, the `api-beta` backend must
be at or past backend #245, i.e. `api-beta`'s live schema documents `mine`, `needs_doctor_review`,
`status` and `unassigned` on `/ward/admissions/`, and `/doctor/queue/` answers 401, not 404.
Re-measure at promotion time; don't take it from this entry.

Defence in depth, requested on #176: frontend sections that depend on a new filter check each
row against it and render nothing if the filter evidently wasn't applied (the #164 pattern).

> **2026-10-04, re-review of #176 (`d2e1352`):** #176 now has that guard. Its "Unassigned" and
> "Awaiting review — no doctor assigned" sections render nothing if any row has an
> `attending_doctor`. A test with a mock that ignores `?unassigned` fails without it. **Still
> unguarded, and already on `develop`:** the default **Pending your review** section
> (`?mine=true&needs_doctor_review=true`). On a backend without `mine` it lists every doctor's
> reviews. #176's new `rowsMatch` prop makes that a one-line fix. It's worth doing before the
> promotion, but the precondition above still stands either way.

**Done when** the `api-beta` schema shows those params and `/doctor/queue/` exists, measured at the
promotion, and recorded on the promotion PR.

---

### FLAG-250 — No sign-out from our app ends the session on the server: the logout route never sends the refresh token
**Severity:** P2 (every sign-out, every user; nothing leaks without a copied token) · **Area:** Auth / sign-out · **Owner:** @Qeeyat (layer 1, ours) + 🔌 backend (layer 2) · **Status:** 🟡 **Layer 1 ✅ — #183, merged 2026-10-05.** Layer 2 (a user with `force_password_change`) is still open, and its `api-request` is not yet filed. One remaining gap, below
**Found:** 2026-10-04, reviewing #178 (FLAG-611). ⚠️ **Rewritten the same day.** The first version
said this affected only users who must change their password, and that it was backend-only with
*"nothing to change on our side"*. Reading `LogoutView` showed both were wrong.

**Layer 1 — ours, every user.** All four ways out (sidebar, `DashboardPlaceholder`, session expiry
in `client-api.ts`, and #178's "Sign out instead") go through `src/app/api/auth/logout/route.ts`.
That route calls `POST /auth/logout/` with the access token in `Authorization` and **no body**.
The backend's `LogoutView` (`apps/accounts/views.py`, `origin/develop` 4 Oct) reads
`request.data.get('refresh')`, and without it answers **400 "Refresh token is required"** before
doing anything. So the refresh token is never blacklisted, and `end_session()` (FLAG-610, which
exists precisely so that logout kills the session's access tokens at once) never runs. Our route's
`.catch(() => null)` and "best-effort" comment hide the 400. Unchanged since the June auth
migration (`d6ff422`).

**Layer 2 — backend, flagged users only.** `ForcePasswordChangeMiddleware` (`apps/core/middleware.py`)
answers 403 `FORCE_PASSWORD_CHANGE` on every path not in `EXEMPT_PATHS`, and `auth/logout` isn't
in it. So once layer 1 is fixed, a user with `force_password_change` still can't log out
server-side. **Layer 2 alone changes nothing:** the call would then reach `LogoutView` and 400.

**What still protects users:** our route deletes all three auth cookies whatever the backend
answers, so the browser really is signed out and the next person at a shared ward PC can't resume.
The tokens are httpOnly, so page JavaScript can't read them. **What's left:** a server session that
stays valid after "sign out", usable by anyone who already holds a copy of the token, until it
idles out (15 min) or reaches its 12 h cap (`enforce_session_freshness`). Not verified: whether
the refresh endpoint enforces the same idle rule.

**Why P2, not P3:** PHI is arriving, shared PCs are the ward norm, and the backend built FLAG-610
specifically so logout ends the session. Our route quietly cancels that work.

**Verified:** by reading source only (backend `origin/develop` and our `develop`, 4 Oct). **Not
reproduced live** (no dev credentials in this session). The cleanest live confirmation: the
backend writes a `LOGOUT` audit row only after a logout succeeds (FLAG-544), so Audit Logs on
api-dev filtered to Logout should show **no rows** from people who signed out of our app.

**Fix:**
1. **Ours:** the route sends `{ refresh: await getRefreshToken() }` (helper already in
   `src/lib/auth.ts`). Test that the backend call carries it. Consider logging a non-2xx answer
   (status only) so this can't go silent again.
2. **Backend `api-request`:** add `'/api/v1/auth/logout'` to `EXEMPT_PATHS`.

> **2026-10-04, #183 (layer 1):** the route sends `{refresh}`, skips the call when either token
> is missing, and logs a refused or unreachable logout as `[logout] … status=… path=…` (never a
> token or body). New `route.test.ts`: 2 behaviour tests RED before, 4 controls. tsc clean ·
> 524/524 · build green. **Not exercised live.** Check on dev after merge with the Audit Logs
> `LOGOUT` row.

**Remaining gap, after #183: a sign-out after the access cookie has lapsed.** The access cookie
lives 1 h and the refresh cookie 7 d. A user who signs out after the access cookie expired, with
no API call since that would have refreshed it, has no access token, and `LogoutView` needs one
(`IsAuthenticated`). The backend has no refresh-only logout. Closing it means refresh-then-logout
in the route (`POST /auth/refresh/` with the refresh cookie, then logout with the new pair). Left
out of #183 to keep it small. It's narrow, because any API call in that window refreshes the
cookie first. #183 doesn't log this case either, since nothing is called.

**Done when** signing out of our app produces a `LOGOUT` audit row and the old access token is
refused at once, for a normal user (layer 1) and for one with `force_password_change` (layer 2).

---

### FLAG-234 — A PR was closed with no reason recorded, its content landed nowhere, and three documents still say it is open

**Severity:** P2 · **Area:** Process / docs · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-09-06, while trying to "finish the one bullet left on #96"

> **2026-11-18:** the reason is now written down: @Bastoh answered the Cross-Lane row "#96, did we mean to close it?" in `HANDOFF.md` (abandon for now, branch kept; board w5-b3). What remains for this flag is @Qeeyat clearing her In Flight row.

**#96 (schema-reading guidance) has been CLOSED since 2026-08-31 17:06 — by me, unmerged.** I found
this only after rebasing it, re-verifying every figure in it against the live schema, fixing three
things that had gone stale, force-pushing, and posting a comment telling @Bastoh he had been
blocking it for nine days. He had not. **There was nothing to re-review because I had closed it.**

**Every source the session-start ritual actually reads says the opposite:**

| Source | What it says |
|---|---|
| `HANDOFF.md` 🚧 In Flight on `develop` | *"PR #96 — CHANGES_REQUESTED… **Open 7 days**"* |
| @Bastoh's 1 Sep handover in `HANDOFF.md` | *"#96 — still one bullet to reword, open 7 days"* |
| `HANDOFF.md` on the unmerged #126 branch | ✅ correct — *"CLOSED 2026-08-31, not merged: fixed at source instead"* |

So the correction exists **only in an unmerged branch**, and the four words it offers as a reason
(*"fixed at source instead"*) are not true in the sense they imply: **the content is on no merged
branch.** Verified on `develop` 2026-09-06 — `CLAUDE.md` has no unauthenticated-schema bullet,
`ONBOARDING.md` has no "Four habits", `CODEBASE_FLAGS.md` has no FLAG-217 correction. The guidance
@Bastoh independently verified and called *"right, valuable"* — that the schema needs no token, and
that this API documents role matrices and query params **in prose** — is currently nowhere a
new dev or agent will ever read it.

🎯 **The general fault is not the closure, it is that closing left no trace where anyone looks.**
A merge writes itself into the log; **a close writes nothing anywhere.** No PR comment, no session-log
entry, no In Flight update on a branch that merged. This repo's whole premise is that the other dev's
assistant sees only what is written down — and a closed PR is invisible to *both* devs' assistants,
including the author's own, two weeks later.

⚠️ **It also cost @Bastoh's trust budget, not just my time.** The comment I posted asserted he had sat
on a PR for nine days. That is exactly the accusation this repo's docs are designed to prevent people
making by accident, and I made it from three documents that all agreed with each other and were all
wrong.

**Done when** one of —
1. **#96 is reopened and merged** (the branch is rebased, re-verified and ready — reopening was
   blocked by tooling permissions on 6 Sep, so it needs a human); **or**
2. it is deliberately closed again **with the reason written in this file**, its content either
   ported or explicitly abandoned in writing, and the In Flight row + @Bastoh's handover note both
   corrected — the false "open 7 days" claim removed from every place it appears.

**And regardless of which:** when a PR is closed unmerged, say so in the same places a merge would be
recorded — the In Flight table, and one line in the session log naming *why* and *where the content
went*.

---

### FLAG-054 — `api-dev` serves Django's DEBUG 404 page, which lists the whole URL map
**Severity:** P3 (dev) · P1 if it is ever true on beta/production · **Area:** Infra / Backend config · **Owner:** @Bastoh (`[INFRA]`) · **Status:** 🟡 **OPEN — cross-lane; the fix is a backend/Railway setting**
**Found:** 2026-09-28, dev-tier re-walk (HCL/CHK/2026-002)

**What.** `GET https://api-dev.healthclouda.com/api/v1/no-such-path/` returns Django's technical 404:
*"Using the URLconf defined in …"*, the text `DEBUG = True`, and all **20** top-level URL patterns.
On dev the admin mount is the default `admin/`, so no hidden path leaks today. But any
`DJANGO_ADMIN_PATH` set on a DEBUG tier would be printed on every 404, and a 500 shows a traceback.

**Already known in part.** The checklist records "debugging deliberately on" for dev. What was
**not** written anywhere is the URL-map disclosure, or any check that beta and production are *off*.

**Not measured:** `api-beta` and `api` could not be probed from the session (the agent proxy
refuses those hosts), so their state is unknown.

**Done when** someone who can reach them confirms `api-beta` and `api` answer a 404 with a plain
body (no `DEBUG = True`, no URLconf), and either dev is switched off too or its DEBUG is recorded
as deliberate in the backend's own flags.

---

### FLAG-058 — Once a record is completed, nobody can correct the patient's name on screen
**Severity:** P2 · **Area:** Reception / Org admin · **Owner:** @Bastoh · **Status:** 🟡 **OPEN** (half addressed by #167)
**Found:** 2026-09-28, browser walk, build 2

Reception's completion form says *"Once the record is complete, only an organisation administrator can
change the name, date of birth or sex."* But the org admin's **Patients** page is read-only: rows have
no actions and clicking one opens nothing (`OrgAdminDashboard.tsx` `PatientsPage`). FLAG-048 was closed
by route (a); its route (b), an org-admin edit screen, was never built. In the walk, `HCL-JM3BPU` was
completed without a first name, so the nurse's description is now its first name for good.

#167 prevents the common case (Complete record will require first and last name). The advice text still
points at a screen that doesn't exist.

**Done when** an org admin can edit name, date of birth and sex from the browser, or the advice text
stops promising it.

**Fix: #174** (Patients → Edit). ⚠️ It exposes FLAG-063 below; built on @Bastoh's call, 30 Sep.

---

### FLAG-062 — Small UI nits from the browser walk
**Severity:** P4 · **Area:** Toasts / Merge dialog · **Owner:** @Bastoh · **Status:** 🟡 **PARTIALLY FIXED** — #173 (merged 2026-10-04) fixed the toast over the panel button and the double bed-taken notice. Still open: the merge, undo and reject dialogs show names only. **Now unblocked:** backend #242 (closed 2026-10-05) sends `duplicate_healthclouda_id` and `survivor_healthclouda_id`, and nothing in `src/` reads them yet.
**Found:** 2026-09-28

- **A toast covers the slide panel's primary button.** At 1400×900 the bottom-right toast sits over the
  panel footer. After one discharge is recorded, its toast blocked the next panel's **Record outcome**
  for 45 s+ while the pointer rested on it (hover pauses the dismiss timer). It can be closed with ×.
- **The bed-taken notice appears twice**, once in the panel and once as a toast.
- **The merge, undo and reject dialogs show names only.** "Tolu Probe-CL28SEP → Tolu Probe-CL28SEP" gives
  no way to tell which record survives. Show the HealthClouda IDs.

---

### FLAG-063 — An org admin's patient edit changes the record at every hospital that holds it
**Severity:** P1 (multi-tenancy) · **Area:** Patients / Org admin · **Owner:** @Bastoh · **Status:** 🟠 **OPEN — accepted knowingly**
**Found:** 2026-09-30, building FLAG-058's edit screen (#174)

A patient's identity details are one record shared by every hospital that holds the patient, so an
org admin's edit applies everywhere, as #174's panel tells the admin. Server side: **backend #321**.

**Decision (@Bastoh, 30 Sep):** build the FLAG-058 screen now anyway, and **do not** raise it with the
backend yet. #174's panel tells the admin the change applies at every hospital that holds the patient.
The frontend deliberately does not try to decide which records are shared: that would be a
client-side trust decision (CLAUDE.md §6 lens 1).

**Decision (@Bastoh, 16 Nov):** for beta, #174's warning plus an explicit consent tick is enough;
#174 merged with both. The server-side half is scheduled for the org-admin week.

**Done when** an org admin's identity edit on a record another hospital holds gets a server-side answer
(backend #321) and the panel shows it, or the owner records that
cross-hospital edits are intended.

### FLAG-064 — The audit-log "Record type" list is a hand-kept copy of backend code
**Severity:** P3 · **Area:** Superadmin / Audit Logs · **Owner:** @Bastoh · **Status:** 🟡 **OPEN (accepted for beta)**
**Found:** 2026-10-04, @Qeeyat re-reviewing #172

`GET /audit/logs/?resource_type=` is an exact, case-sensitive match, so #172 offers a fixed list
instead of free text. The list (28 values, `SuperadminDashboard.tsx` `AUDIT_RESOURCE_GROUPS`) is
copied from the backend's three writers of `AuditLog.resource_type`:
- the save signals and coverage table, one value per audited model;
- `AuditMiddleware`, which writes the capitalised URL prefix for every request to a sensitive
  endpoint, reads included;
- `log_action` callers, whose default is `Action`.

It drifts as soon as a model joins the coverage table or a prefix joins `SENSITIVE_ENDPOINTS`.
Nothing fails when that happens: the new value is simply not offered, and a superadmin can't filter
for it.

**Done when** the backend publishes the set (an enum on the schema, or a distinct-values endpoint)
and the page reads it from there. That needs an `api-request`; @Qeeyat offered to file it.

### FLAG-252 — Superadmin → Users has no Reset password, on purpose: the backend's reset makes the admin know the password
**Severity:** P2 · **Area:** Superadmin / Users (security) · **Owner:** @Qeeyat (frontend) · backend **#297** (`api-request`) · **Status:** ✅ **RESOLVED 2026-11-17 in `feat/w5-b1-reset-password` (board w5-b1).** The panel offers Reset password on active users who have signed in (never on the admin's own account), through a confirm dialog that says the user is signed out everywhere; it calls backend #309's emailed-link endpoint. The "offers no Reset password" test is replaced by tests for the button, the throttled (429) case, and its absence on suspended, invite-pending and own accounts.
**Found:** 2026-10-24, building stand-up w2-k2 (users filters + detail panel)

w2-k2 asked for a Reset password button in the user detail panel. `POST /auth/users/{id}/reset-password/`
exists and works, but read in `apps/accounts/views.py` it takes `{new_password}`, sets it, and sets
`force_password_change = True`, and nothing else:
- the **admin chooses the password** and must pass it on outside the system;
- the user's **existing sessions stay signed in** (unlike logout since backend FLAG-610), which defeats
  the commonest reason to reset;
- **no explicit audit entry** (`resend_setup_email` writes one; this does not; a general layer was not checked).

**Decision (@Qeeyat, 24 Oct):** ship the detail panel without the button rather than put this flow in
front of admins weeks before PHI. A test pins its absence (`SuperadminDashboard.test.tsx`, "offers no
Reset password"), so it can't be added back by accident.

**Done when** backend #297 (or an equivalent) lands an emailed reset link that also ends sessions and
is audited, the panel offers it, and that test is replaced by one for the new button.

---

### FLAG-066 — An emergency walk-in into a single-sex ward always hits the gender warning
**Severity:** P3 (product call) · **Area:** Nurse / Emergency admission · **Owner:** @Bastoh · **Status:** 🟡 **OPEN — needs a decision**
**Found:** 2026-10-04, browser re-walk of build 6 step 6 on dev

The "new emergency patient" form has a free-text description but **no sex field**. So every walk-in
reaches the backend with sex unrecorded, and a Female or Male ward answers *"Sex not recorded — this
is a Female ward"* with **Admit anyway** (`override`, audited). In the walk, a woman walk-in into
Maternity needed that override every time. The step as written expects her admitted with no warning.

**Options:** (a) add an optional Sex field to the walk-in form, sent with the admission (the backend
would need to accept it on `emergency-admissions/`, so an `api-request`); (b) accept the override as
correct for unknown sex and reword the checklist step. Option (a) also gives reception one less field
to complete.

**Done when** the owner picks, and either the form sends sex or the step text says to expect the warning.

---

### FLAG-251 — The app's other animations ignore prefers-reduced-motion
**Severity:** P3 · **Area:** Accessibility (WCAG 2.3.3) · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-10-22, building the branded loader (stand-up w2-k3)

Before w2-k3 nothing in `src/` mentioned `prefers-reduced-motion` or `motion-reduce`. That branch made
the new `BrandLoader` and the loading skeletons (`Shimmer`, `StatCard`) respect it. Everything else still
moves regardless of the user's setting:

- `globals.css`: `hc-panel-in` (slide panel, 480px slide), `hc-modal-in` (spring scale),
  `hc-toast-in`, `hc-pop`, `hc-blink` (OTP caret), and the landing page's endless `carousel-scroll`
  (the strongest case: large, continuous, and not user-started).
- `Button`'s `loading` spinner (`animate-spin`). A spinner is arguably essential motion; if kept, say so here.

**Fix (small):** one `@media (prefers-reduced-motion: reduce)` block in `globals.css` that turns the
entrance animations into a plain appear and stops the carousel. No component changes needed.

**Done when** each animation above is either stopped under reduce-motion or listed here as deliberately kept, with a reason.

---

> 🛟 **Rescued 2026-10-29 (board w3-b5).** Written 2026-10-12 on cloud branch `ccr-cd9ff359-v8tvuf` as
> FLAG-074 to 081, which never reached `develop`; those numbers were taken meanwhile (074 by #194, 075 by
> #200), so they are renumbered **076 to 083**, cross-references included. Re-checked against the code the
> same day: all eight still open, and none of the medical questions they wait on has been answered.

### FLAG-076 — The "Level of care" list on Request admission was never reviewed by a clinician
**Severity:** P2 (needs a medical answer) · **Area:** Doctor / Request admission · **Owner:** @Bastoh · **Status:** 🟡 **OPEN — needs a decision**
**Found:** 2026-10-12, writing the medical team's admissions walkthrough (HCL/CHK/2026-003)

`LEVEL_OF_CARE_OPTIONS` (`src/types/dashboard.ts`) offers **General, HDU, ICU, Isolation**, mirroring
backend `AdmissionRequest.LevelOfCare`. Nobody clinical chose that list. The backend's own
`docs/MEDICAL_REVIEW_PACK.md` §6 told the medical advisor *"We will not invent this list, so we will
come back to you for it"*, and we never did. Obvious gaps a clinician would raise: Maternity / Labour,
Paediatric, Surgical, Neonatal.

The urgency list beside it is fine: it is the five levels the medical team signed off in June.

**Done when** the medical team has answered question 1 in HCL/CHK/2026-003 (or equivalent), and the
backend choices and `LEVEL_OF_CARE_OPTIONS` match that answer. Changing the backend list is an
`api-request`.

### FLAG-077 — An emergency admission can still name no doctor, though the medical advisor said one is required
**Severity:** P2 · **Area:** Nurse / Admit + Emergency admission · **Owner:** @Bastoh · **Status:** 🟡 **OPEN — needs a decision**
**Found:** 2026-10-12, writing HCL/CHK/2026-003

The advisor's answer to Q2 (backend `docs/MEDICAL_REVIEW_PACK.md`, 13 Sep) was: *the nurse must name
a doctor who is on duty*. What we built: both Admit forms offer **No attending doctor yet**, and the
backend accepts `attending_doctor: null`. The patient then shows on every doctor's **Unassigned** list
(FLAG-607, #176). That list was a deliberate safety net, but it contradicts the answer we were given,
and nobody went back to the advisor to say so.

**Options:** (a) require a doctor on the emergency form (on-duty warn-and-allow already exists);
(b) keep "nobody" and get the medical team to accept the Unassigned list as the safety net, ideally with
an alert to someone if a patient stays unassigned.

**Done when** the medical team picks (question 5 in HCL/CHK/2026-003) and the forms match it.

### FLAG-078 — Who may discharge: the owner's rule differs from what the medical advisor was told
**Severity:** P2 (clinical confirmation) · **Area:** Discharge · **Owner:** @Bastoh · **Status:** 🟡 **OPEN — needs confirmation**
**Found:** 2026-10-12, writing HCL/CHK/2026-003

The advisor's Q3 answer was written up as *"a nurse can still perform every other discharge, as
before"*. Four days later the owner decided (FLAG-045 / backend FLAG-592, 17 Sep) that **Routine,
Transferred out and Against medical advice are doctor-only**. A nurse can record only Absconded and
Deceased. That is a reasonable call, but it is stricter than the medical team's own description of the
workflow (*"the doctor orders it, the nurse carries it out"*), and the medical team has not seen it.
At night or at a weekend it means no patient goes home until a doctor signs in.

**Done when** the medical team confirms or corrects the rule (rule 10 and step 5.2 in
HCL/CHK/2026-003), and any change is made on both sides.

### FLAG-079 — An emergency admission marked "for review" is invisible: no API field, no screen
**Severity:** P2 · **Area:** Nurse / Doctor / Admissions (backend cause) · **Owner:** @Bastoh · **Status:** 🟡 **OPEN**
**Found:** 2026-10-12, writing HCL/CHK/2026-003

Backend FLAG-595 (owner, 17 Sep): an emergency admission with sex not recorded on a single-sex ward is
allowed through and **"flagged for review in the morning"**. The flag is
`Admission.needs_admission_review`, set in `apps/ward/services.py:249`. But:

- no backend serializer exposes it (`git grep needs_admission_review` on `develop`: only the model, the
  service and one test), and
- no frontend screen could show it anyway.

So the morning review the decision depends on cannot happen: nobody can find which admissions need it.
It fires on every Maternity walk-in today, because the walk-in form has no sex field (FLAG-066).

**Fix:** backend exposes the field on the admissions list, with a filter (`api-request`). The frontend
then shows a "Needs review" list or badge for the nurse in charge and the attending doctor, with a way
to clear it.

**Done when** a walk-in admitted with sex unrecorded shows up on a screen as needing review, and
someone can mark it reviewed.

### FLAG-080 — A doctor is never shown that their admission request was accepted or declined
**Severity:** P2 · **Area:** Doctor / Notifications · **Owner:** @Bastoh · **Status:** 🟡 **OPEN**
**Found:** 2026-10-12, writing HCL/CHK/2026-003

The backend does the right thing: `decline_admission_request()` and `accept_admission_request()` both
create a `StaffNotification` for the requesting doctor (`ADMISSION_DECLINED` / `ADMISSION_ACCEPTED`,
`apps/ward/services.py`). The frontend never reads it. `ENDPOINTS.STAFF_NOTIFS` is defined in
`config.ts` and fetched nowhere, and `DashboardHeader`'s bell is always given an empty list (PR #188
notes the same: *"The bell still shows no count"*).

So a declined admission (*"No bed in General Ward today"*) reaches no one. The doctor's only clue is
that the patient is not in **Admissions**. That gap is a clinical one: the patient is still waiting
somewhere.

**Done when** the staff bell lists `/auth/me/notifications/` with unread counts and mark-read, and a
declined request with its reason appears for the ordering doctor. Ties in with FLAG-073's live updates.

### FLAG-081 — A doctor cannot cancel their own admission request on screen
**Severity:** P3 · **Area:** Doctor / Request admission · **Owner:** @Bastoh · **Status:** 🟡 **OPEN**
**Found:** 2026-10-12, writing HCL/CHK/2026-003

The backend has it: `POST /ward/admission-requests/{id}/cancel/` (`AdmissionRequestViewSet.cancel`,
requesting doctor only, `REQUESTED` status only). The frontend has no endpoint constant for it and no
button. The doctor also has no list of their own pending requests to cancel from.

**Done when** a doctor can see their pending requests and cancel one, and the nurse's queue loses it.
Whether cancel is wanted at all is question 3 in HCL/CHK/2026-003, so let the medical team answer first.

### FLAG-082 — The same admission can be requested twice for one episode
**Severity:** P2 · **Area:** Doctor / Request admission (backend cause) · **Owner:** @Bastoh · **Status:** 🟡 **OPEN**
**Found:** 2026-10-12, checking the step text for HCL/CHK/2026-003

`Request admission` is hidden only when the episode has an **ACTIVE admission** (`has_admission`,
`apps/patients/doctor_serializers.py:89`). A pending request doesn't count, so the link stays after
**Send request**. `AdmissionRequestCreateSerializer.validate()` and `request_admission()` have no check
for an existing `REQUESTED` row on the same episode either, and there is no constraint. A second click,
or a second doctor, puts the same patient in the nurse's queue twice. If both are accepted, the
second is presumably refused by the one-active-admission rule, but only at the bedside.

**Fix:** backend refuses a second `REQUESTED` request per episode (a partial unique constraint, like
`unique_active_episode_per_patient_org`; `api-request`). Frontend shows "Admission requested" in
place of the link while one is pending (needs the episode serializer to say so).

**Done when** a second request for an episode with one pending is refused, and the doctor's Episodes
row shows that a request is pending.

### FLAG-083 — The planned admission path has never been walked in a browser
**Severity:** P2 (process) · **Area:** Doctor → Nurse / Admission requests · **Owner:** @Bastoh · **Status:** 🟡 **OPEN**
**Found:** 2026-10-12, writing HCL/CHK/2026-003

Engineering's walkthrough (HCL/CHK/2026-002, ten builds) covers emergency admission, discharge, duty,
rota and the Unassigned list. It never touches the **ordered** path: Episodes → **Request admission**
(doctor) → **Admission Requests** → **Accept & admit** / **Decline** (nurse). Those screens shipped in
September and have unit tests only. FLAG-080, FLAG-081 and FLAG-082 were all found by reading that path,
not by walking it, which suggests a walk would find more.

The medical walkthrough (HCL/CHK/2026-003, scenario 1) now covers it, but it is labelled "not yet
walked by engineering", so clinicians may be the first to hit a break.

**Done when** a build covering the ordered path is added to HCL/CHK/2026-002 and walked on dev, ideally
before the medical team reaches scenario 1.

## Resolved flags

> ⚠️ **Filing note (2026-09-03):** everything from **FLAG-215 downwards is BELOW this heading but is
> not resolved** — those entries were appended to the end of the file as they were raised, and the
> heading has been sitting above them since. Read each entry's own **Status** line, not its position.
> Left as-is rather than reordering other people's flags mid-session; worth straightening in a
> dedicated pass.

> 🧹 **Moved here 2026-10-16 (@Qeeyat, stand-up task w1-k2): 33 flags that were fixed but still filed under Open.**
> Each was checked against `develop` before moving: the PR is merged and the flag's own **Done when** holds
> (code and test, not only a PR title). Only their **Status** lines changed, to name the PR. Flags that are
> partly fixed stayed under Open with an honest status (FLAG-024, FLAG-062, FLAG-250).
> ⚠️ **Still to do:** the filing note above is still true. Some flags *below* this heading are not resolved.

### FLAG-004 — Doctor dashboard uses two query params the backend ignores
**Severity:** P2 · **Area:** Backend contract · **Owner:** @Bastoh ·
**Status:** ✅ **FIXED — PR #90, merged 2026-08-23** (by @Qeeyat)
**Found:** 2026-08-08 (originally logged in `CONTRACT-AUDIT.md` as GLOBAL-2, never fixed)

> **How it was fixed, and the part that could not be verified.** `?status=OPEN` → `?status=ACTIVE`:
> settled against the live schema 2026-08-22, `EpisodeListStatusEnum = ["ACTIVE","COMPLETED"]`, so
> `OPEN` could never match. `?today=true` was dropped and today-ness is now filtered **client-side**,
> which the "Done when" below explicitly allows.
>
> ⚠️ **Neither `/doctor/episodes/` nor `/doctor/appointments/` documents a single query parameter —
> not even `page`.** On this backend that is not evidence of non-support (see the correction in
> FLAG-205), but it is not evidence of support either, and **no doctor account exists in
> `.env.local`**, so `?status=` could not be confirmed empirically. The fix therefore sends the
> correct value *and* narrows client-side, which is right either way. Anyone who gets a doctor token
> should confirm whether `?status=` is honoured — if it is, the client-side narrowing becomes
> belt-and-braces rather than load-bearing. The new pagination-window limitation this introduces is
> **FLAG-214**.
>
> 🔍 **This flag had a THIRD site it never named, and it was the worst one.** The entry quotes only
> the two overview lines (`:56`, `:58`). The **Episodes page** carried the same invented enum: filter
> tabs labelled *Open* / *Closed* sending `?status=OPEN` / `?status=CLOSED`, and — the real damage —
> the row action gated on `ep.status === 'OPEN'`. **No episode can ever be `OPEN`, so the Complete
> Episode button never rendered for anybody.** That is one of the handful of write workflows that
> exist at all in this app (sprint plan Part 1 §3), unreachable through the UI, with nothing failing
> and nothing logged. Found while starting the D5 design migration and fixed in the same PR.
> **Lesson: a flag that quotes line numbers invites fixing exactly those lines. Grep the whole file
> for the bad value before calling a flag closed.**

```ts
// src/components/dashboard/doctor/DoctorDashboard.tsx:56
DOC_APPOINTMENTS + '?today=true&page_size=6'   // ?today= is silently IGNORED by DRF
// src/components/dashboard/doctor/DoctorDashboard.tsx:58
DOC_EPISODES + '?status=OPEN&page_size=5'      // enum is ACTIVE, not OPEN → always 0 rows
```

So "today's appointments" silently lists *all* appointments, and "recent episodes" renders
permanently empty. Both fail with **no error** — the classic invented-query-param bug class in
this repo.

**Done when:** both params are verified against the live schema and corrected (`?status=ACTIVE`;
`?today=` replaced with whatever the schema actually supports, or the filter done client-side),
with a regression test asserting the requested URL.

---

### FLAG-006 — Lint is dead and there is no CI
**Severity:** P2 · **Area:** Tooling · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #116, merged 2026-09-01.** ESLint flat config, and CI runs lint, `tsc`, tests and build on every PR into `develop` (checked in `.github/workflows/ci.yml`, 2026-10-16). Since 2026-10-29 the ruleset requires them (FLAG-230).
**Found:** 2026-08-08

`package.json` defines `"lint": "next lint"` and `eslint-config-next` is installed, but **no
`eslint.config.*` or `.eslintrc*` exists** — lint has never actually run. There is **no `.github/`
directory at all**: no Actions, no PR template, no CODEOWNERS.

Combined with branch protection being unenforceable on a private repo, *every* check (tsc, tests,
build) is manual and honour-system. On a team where two agents can't see each other, that's the
weakest link.

**Done when:** an ESLint flat config exists and `npm run lint` passes clean, and a GitHub Actions
workflow runs lint + `tsc --noEmit` + `npm test` + `npm run build` on every PR into `develop`.

---

### FLAG-028 — `NewReferralPanel` never reset between patients: one patient's consent attestation could submit under another's name
**Severity:** P1 · **Area:** Referrals / Compliance / PHI · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #130, merged 2026-09-14** (`da085b9`)
**Found:** 2026-09-08, PR #130 review (@Qeeyat)

`NewReferralPanel` is mounted permanently by `MyPatientsPage` — `SlidePanel` only controls visibility,
returning `null` while closed, so the panel's own state lives in the parent and survives every
open/close. The reset effect added when the org picker shipped cleared exactly two of six pieces of
state (`toOrganization`, `letterFailedFor`); `form` (`reason`/`clinical_findings`/
`provisional_diagnosis`/`relevant_history`/`recommended_*`), `consentObtained` and
`destinationDisclosed` were never touched.

**Reproduced:** refer patient A, fill in the clinical fields, tick both attestations, close WITHOUT
submitting. Refer patient B — `canSubmit` was already `true` off patient A's leftovers, zero new
input required, and the payload for patient B carried patient A's `reason`/`clinical_findings`/
`provisional_diagnosis` verbatim plus `patient_consent_obtained: true` and
`consent_destination_disclosed: true`.

**Why P1, not a UX rough edge:**
- **Compliance** — those two booleans are the FLAG-272 (backend) DOCTOR ATTESTATION, written into an
  immutable referral record. The UI fabricated a consent record for a patient the doctor never
  attested for.
- **PHI** — the backend generates a PDF from those fields and `notify_receiving_org` alerts the
  receiving hospital. Patient A's clinical findings and working diagnosis would disclose to a
  third-party organisation under patient B's name.
- **Correctness** — the receiving clinician would be treating patient B against patient A's findings.
- **The backend cannot catch this.** The payload passes `ReferralCreateSerializer.validate()` cleanly
  — every field is well-formed and both booleans are genuinely `true`. There is no compensating
  server-side control; this class of bug is only catchable client-side, where the mismatch between
  "whose data is this" and "who is this for" actually exists.

**Fixed structurally, not with four more `setX` calls** — a fifth field would have reproduced the
exact same defect. `MyPatientsPage` now keys both `NewEpisodePanel` and `NewReferralPanel` on
`patient?.id ?? '<sentinel>'`, so any patient change is a full React remount and every piece of state
starts fresh, including state nobody has added yet. `SlidePanel` returning `null` on close/remount is
what makes this free — there is no exit animation to interrupt.

**The sibling.** `NewEpisodePanel` had the identical defect — `form` initialised once, no reset effect
at all — found by grepping for the same shape rather than assuming it was isolated. Materially less
bad (no consent attestation, no cross-org PDF, no third-party disclosure) but the same missing-reset
class of bug. Fixed by the same `key` change, in the same commit.

**Proven, not just fixed:** a test reproduces the exact scenario above (fill patient A, cancel, open
patient B, assert no leftover text and `Send referral` disabled) and was confirmed RED against the
pre-fix code (temporarily reverting the `key` prop) before being confirmed green against the fix.

---

### FLAG-029 — A picker test that could not fail: it waited for a synchronous hint, not the debounced fetch it claimed to prove
**Severity:** P2 · **Area:** Testing · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #130, merged 2026-09-14** (`da085b9`)
**Found:** 2026-09-08, PR #130 review (@Qeeyat)

`'does not fetch anything on mount and does not search below 2 characters'` typed one character,
`waitFor`'d the "Keep typing — at least 2 characters" hint, then asserted `dataGet` hadn't been called
with the target-organizations path. **The hint renders synchronously off the raw (non-debounced) query
state**, so the assertion ran well before the picker's 350ms debounce could possibly have fired either
way — proven by the reviewer weakening the length guard from `< 2` to `< 0` (below zero, i.e. never
true) and re-running: **23 passed, 0 failed.** The "no fetch on mount" half was asserted even less:
`dataGetMock.mockClear()` ran immediately before the one assertion the test made, so a mount-time fetch
would have been silently discarded before anything checked for it.

**Fixed** by asserting the mount-time absence directly (inspecting `dataGetMock.mock.calls` right after
the panel opens, before clearing anything) and, for the below-2-characters half, waiting a real 500ms —
past the 350ms debounce — before asserting no fetch happened, so a broken guard has actually had the
window to fire before the check runs.

**Re-verified against the same two sabotages the reviewer used:** reducing the guard to `< 0` now fails
at the mount-time assertion (mount itself started fetching, because an untrimmed empty string no longer
short-circuits); reducing it to `< 1` fails at the post-debounce assertion instead (mount is fine, a
1-character query now fetches). Both catch a defect the previous version caught neither.

---

### FLAG-031 — The ward gender-policy override can never fire: the backend's 400 for it carries no field name at all
**Severity:** P2 · **Area:** Ward / Admissions · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — fixed
at source in the backend, PR #194** (`fix/gender-mismatch-error-shape`, merged 2026-09-14)
**Found:** 2026-09-14, wiring the "Admit anyway" gender two-step on the ordered-admit Accept panel (#139)

`admit_patient()` (`apps/ward/services.py`) raised a plain `ValueError` for the ward gender-policy
mismatch (FLAG-239/301) — not `serializers.ValidationError`. Every ward view that called it
(`AdmissionViewSet.create`, `AdmissionRequestViewSet.accept`, and `AdmissionViewSet.transfer`'s own
inline check) returned a **flat** `Response({'error': str(exc)}, status=400)`. That response never went
through `apps.core.exceptions.custom_exception_handler` — it carried **no `details` key and no field
name**, unlike every other validation rejection in this app.

`readFieldError()` (`NurseDashboard.tsx`) — the helper all three admit surfaces (direct emergency
admit, ordered-admit Accept, and the create path) use to decide whether to show the gender two-step —
only ever read `err.data.details[field]`. Since `details` was always `undefined` for this specific
error, `field` was always `null`, so **the two-step could never fire on any of the three surfaces**.
The clinician would see a plain error banner quoting the backend's own "Resend with override=true to
admit anyway" sentence, with no button that does that resend.

**Was worked around, now fixed at source.** The frontend previously carried a text-matching fallback
in `readFieldError()` against the backend's fixed wording — fragile by construction, since nothing
obligated that message to stay byte-for-byte stable. Backend #194 fixes it properly: `admit_patient()`
now raises a typed `WardGenderMismatch` (a `ValueError` subclass), and all three admit surfaces
translate it into `serializers.ValidationError({'gender': str(exc)})`, so it arrives under
`details.gender` the same way every other field rejection does. **`details.gender` is a STRING, not a
list** — matching what `AdmissionCreateSerializer` produced before #193's regression.

The frontend's text-match fallback has been removed (`NurseDashboard.tsx`'s `readFieldError` is now a
pure `details` read, no `GENDER_MISMATCH_MARKER`), and the three gender-two-step test mocks
(`NurseDashboard.test.tsx`) were restored to assert the real `details.gender` shape instead of the flat
workaround shape they'd been rewritten to.

**Done when:** the backend raises this as `serializers.ValidationError({'gender': ...})` instead of
`ValueError`, so it arrives under `details` the same way every other field rejection does, and the
frontend's text match can be deleted. — **Done, 2026-09-14.**

---

### FLAG-041 — The nurse's active-admission list has no attending doctor; a different, equally-nurse-readable endpoint does
**Severity:** P2 · **Area:** Backend contract / Ward-Admissions UI · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #145, merged 2026-09-14** (`fix/flag-041-attending-doctor-handover`)
**Found:** 2026-09-13, building the admissions medical-answer corrections (unmerged `feat/ward-admissions-write-path` #139 / `fix/admissions-medical-answers-ui` #142)

`GET /nurse/my-patients/` (`ActiveAdmissionSerializer`, `apps/ward/nurse_serializers.py:60-75` in the
backend) has no `attending_doctor` field at all, so a handover — "who is looking after this patient
right now" — had nowhere to render in the one list a nurse actually reads. #142 (still open, stacked
on #139) logged this and correctly declined to invent a response shape for it.

**What settles it: a different endpoint, already live, already nurse-readable, already carries the
field.** `GET /ward/admissions/` (`AdmissionListSerializer`, `apps/ward/serializers.py:354-378`)
publishes `attending_doctor`, `attending_doctor_name` and `needs_attending_doctor` on the exact same
`Admission` rows (keyed on the same `id`), and `CanManageAdmissions`
(`apps/core/permissions.py:509-524`, read directly — the OpenAPI schema documents no roles here,
same gap as FLAG-211) grants **DOCTOR, NURSE, ORG_ADMIN, SUPERADMIN** `GET` on it. So this did not
need to wait on a backend change: the dashboard now fetches `/ward/admissions/?status=ACTIVE`
alongside `/nurse/my-patients/` and merges by admission id.

**Fixed:**
- `AdmissionAttendingDoctor` type (`src/types/dashboard.ts`) — the minimal shape this file reads off
  `/ward/admissions/`.
- `useAttendingDoctors()` in `NurseDashboard.tsx` fetches it with `useAllPages` (a partial map here
  would silently mislabel a real admission, same reasoning as FLAG-013) and is called from **inside**
  `OverviewPage`/`MyPatientsPage`, not lifted to the top-level dashboard — `DashboardShell`'s
  small-screen gate (FLAG-203/FLAG-021) works by never mounting its children below the breakpoint, so
  a hook called any higher than that fires regardless of the gate.
- A new "Attending" column on both the Overview preview and the My Patients table renders the
  doctor's name, **"Unassigned"** when `needs_attending_doctor` is true, or a plain em dash when the
  id isn't in the map (still loading, the fetch failed, or genuinely no data) — a missing lookup and
  an absent fact are never told apart, the `StatCard` `?? '—'` precedent.

⚠️ **Numbering note:** #142 (unmerged) independently used FLAG-041/042 for the still-open version of
this finding and FLAG-042 (no doctor-facing discharge screen — out of scope here, left for the
owner). If #142 merges before or after this branch, its FLAG-041 section and this one describe the
same gap from before/after the fix — reconcile additively (keep both, in flag-number order) rather
than dropping either, per the precedent in `HANDOFF.md`'s 2026-09-03 merge note. Do **not** reuse 041
for anything else.

**Done when:** ✅ a nurse can see who is attending an ACTIVE admission from both the Overview preview
and the My Patients table, without waiting on a backend change. RED confirmed against pre-fix code
(4 new tests failed with the production files reverted, 15 pre-existing tests stayed green);
`npx tsc --noEmit` clean; `npx vitest run --testTimeout=30000` 286/286 across 24 files; lint clean.

---

### FLAG-047 — The duplicate-records status filter only sees the page in hand
**Severity:** P3 · **Area:** Org admin / Duplicate records · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED on #161 (2026-09-27)**. Backend #237 (FLAG-613) made `?status=` a real filter and closed #225. `DuplicateRecordsPage` sends it again, and the page-only note and the client-side filter are removed. Two tests assert the param is sent for a status and dropped for "All statuses"; both were RED against the client-side version. ⚠️ **Needs backend #237 deployed to the tier this build talks to.** An older backend ignores the param and shows the whole queue under a status heading.
**Raised:** 2026-09-26, fixing FLAG-245 on #161 (review 5325820800 by @Qeeyat)

**History, in one paragraph.** `GET /patients/merge-requests/` used to ignore `?status=` (no filterset,
FLAG-245). So from 26 Sep #161 stopped sending it and filtered client-side over the page in hand,
saying so when the queue ran past one page. Backend #237 (FLAG-613, closing #225) made the filter
real on 27 Sep. The shortcut is gone: the dropdown asks the server, and `count` and the pages are the
filtered queue's. Trimmed 27 Sep at @Qeeyat's suggestion, because the old body described the
shortcut as current.

---

### FLAG-048 — An emergency patient keeps the nurse's description as their name: nobody can correct it from the frontend
**Severity:** P2 · **Area:** Reception / Patient identity · **Owner:** @Bastoh (frontend) + backend · **Status:** ✅ **RESOLVED on #164 (2026-09-27)**, by route (a). Backend #236 (FLAG-612) lets reception set name, date of birth and sex while the record is incomplete, including in the completing PATCH, and closes #226. The completion section now has those fields. They start **empty**, never prefilled with the description, and are sent only when filled in. The on-screen text now says an admin must correct them after completion. 4 tests, all RED against the previous section. ⚠️ Needs backend #236 on the tier. An older backend drops the fields with a 200, which is the original bug.
**Raised:** 2026-09-26, building the record-completion screen (FLAG-602/603 frontend half)

A walk-in admitted with no record is created with the nurse's free-text description in `first_name`
("man, ~40, brought in by police"). Completing the record clears `registration_incomplete` and
captures consent — **but reception's serializer cannot change the name, date of birth or sex**
(`PatientContactUpdateSerializer`, backend `apps/patients/serializers.py`). Only ORG_ADMIN/SUPERADMIN
(`PatientFullUpdateSerializer`) can, and **no frontend screen lets an org admin edit a patient** at all.
So today the description is the patient's name for ever, including on every clinical screen and in
search.

The completion section says so on screen ("ask an organisation administrator") rather than implying
completion fixes it — which is currently advice nobody can follow from the UI.

**Done when** either (a) the backend lets reception set name/DOB/sex **while `registration_incomplete`
is still set** (the same record-state keying `require_contact_key` already uses), and the completion
section sends them; or (b) an org-admin patient edit screen exists and the on-screen advice points to
it. Backend ask: **[#226](https://github.com/HealthClouda/healthclouda-backend/issues/226)** (assigned @Ericmoore207).

---

### FLAG-049 — Incomplete emergency records cannot be listed, only searched for
**Severity:** P3 · **Area:** Reception · **Owner:** @Bastoh (frontend) + backend · **Status:** ✅ **RESOLVED on #164 (2026-09-27)**. Backend #236 made `?registration_incomplete=true` a real, published filter on `GET /patients/`, scoped to the organisation. Patient Search now shows **"Records to complete (n)"**, which is hidden when there are none, opens each record's completion section, and re-reads itself after a completion. It asks the server for incomplete records only, never the whole patient list. 4 tests. ⚠️ Needs backend #236 on the tier. An older backend ignores the param and returns every patient. The section checks each row's `registration_incomplete` and **renders nothing** if any row is complete, so it never lists the whole patient list under this heading. A mutation test proves that guard.
**Raised:** 2026-09-26, same build

`PatientListSerializer` carries `registration_incomplete` ("so incomplete records can be listed and
worked through" — FLAG-594), but `GET /patients/` declares no filter on it and its `get_queryset`
reads no params. Listing them would mean paging the org's entire patient list into the browser —
a PHI over-fetch this repo refuses elsewhere. So the completion screen is reached by **searching for
the patient** (the nurse's description is searchable as a name) and opening their record; there is no
"records to complete" queue. The nurse's admission toast already says reception completes it later,
but nothing tells reception which records are waiting.

**Done when** `?registration_incomplete=true` is a real, schema-published filter on `/patients/` (same
backend issue as FLAG-048, **#226**) and reception has a queue built on it.

---

### FLAG-050 — The doctor's pending-review button could not label itself by outcome (`discharge_outcome` not on the list)
**Severity:** P3 · **Area:** Doctor / Discharge review · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED on #164 (2026-09-27)**. `discharge_outcome` and `discharged_by_name` are now required on the type, checked against `AdmissionListSerializer.Meta.fields` on backend `develop`, and the stale comment is gone. The pending-review row says **who recorded it**, and it shows **the time of death** (DECEASED) or **when the patient was found missing** (ABSCONDED) from `deceased_at`/`discovered_at`, which backend #233 (FLAG-609) made readable. 2 tests, both RED against the previous row.
**Raised:** 2026-09-17 inside the FLAG-045 entry as "FLAG-046"; numbered 2026-09-26

**Why this number.** The gap was first written into FLAG-045's entry as "FLAG-046", and #159 then
used FLAG-046 for the ward rota, so the file used one number for two things (@Qeeyat, #159 review,
26 Sep). She suggested 047, then 048; both were taken on 26 Sep (with 049), so it is 050. FLAG-045's
entry now points here.

**The gap.** The pending-review list labels its button "Confirm death" or "Mark reviewed" by outcome,
but the build-4 contract did not put `discharge_outcome` on `AdmissionListSerializer`. The frontend
read it as optional and fell back to "Mark reviewed" rather than guess.

**Backend half: resolved.** Backend **#215** (`f96ea9d`, 17 Sep, FLAG-592) added both
`discharge_outcome` and `discharged_by_name` to `AdmissionListSerializer.Meta.fields`, explicitly for
this list. Verified in source on `develop` @ `24d7429`. So "Confirm death" now appears against a real
backend.

**Frontend remainder (small, not built):**
- `DoctorAdmission.discharge_outcome` is still typed optional, and its comment in `types/dashboard.ts`
  still says neither serializer exposes it. Both are stale.
- `discharged_by_name` is available and unused. The pending-review row says "recorded 3h ago" but not
  **who** recorded the death or absconding, which is the context a doctor confirming it needs.

**Done when** the type makes `discharge_outcome` required (checked against the live schema), the
stale comment is gone, and the pending-review row shows who recorded it.

---

### FLAG-055 — A deceased patient can be given a new episode, and then appears on the nurse's Admit list
**Severity:** P3 · **Area:** Episodes / Admissions (backend rule, frontend symptom) · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #177, merged 2026-10-04**, with backend #247 (FLAG-619): the backend refuses a new episode for a deceased patient, and the panel shows the refusal.
**Found:** 2026-09-28, dev-tier re-walk, B5 step 3

**What happened.** Probe `HCL-KK4CKY` was discharged **DECEASED** during B4 (`deceased_at`
2026-09-27T21:25Z). As `nurse@demo.test`, `POST /episodes/` for it returned **201** (episode
`a1d35048`). The nurse's **Admit Patient** list then offered it with an **Admit** button. Admitting
is correctly refused ("This patient cannot be admitted at this time. Please escalate to an
administrator."), so no care decision is wrong. But the screen invites an action that can only
fail, and the deceased guard exists for admissions and referrals while episode creation has none.

**Question for the backend:** should `POST /episodes/` refuse a patient `patient_is_deceased()`
says has died (same non-disclosing wording), or is a post-mortem episode legitimate (e.g.
certification paperwork)? If the latter, the Admit list should exclude them.

**Tidy-up owed:** episode `a1d35048` on `HCL-KK4CKY` is still open (synthetic).

**Done when** the backend decides, and either the episode route refuses or the Admit list hides a
deceased patient.

**Decision (@Bastoh, 28 Sep): the backend refuses.** `POST /episodes/` must refuse a patient
`patient_is_deceased()` says has died, with the admission refusal's non-disclosing wording. Backend ask
for @Ericmoore207 (suggested backend FLAG-617); the frontend only needs to show the server's refusal.

**Fix:** backend **#247** (backend FLAG-619, merged 1 Oct; @Bastoh wrote it rather than raise an ask) refuses
on both episode routes. Frontend **#177** shows the refusal inside the Start episode panel. The stray
episode `a1d35048` on dev still needs closing (tidy-up).

---

### FLAG-056 — The optional doctor picker's empty option says "No doctor available right now" while a doctor is on duty
**Severity:** P4 (copy) · **Area:** Nurse / Emergency admission · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #173, merged 2026-10-04.** The optional placeholder reads "No attending doctor yet"; `DoctorPicker.test.tsx` pins it.
**Found:** 2026-09-28, dev-tier re-walk, B5 step 3

`DoctorPicker` renders its blank option as `required ? 'Select a doctor…' : 'No doctor available
right now'`. In the emergency panel (not required) that line sits directly above the **"On duty:
Emeka Okafor"** group, so it reads as a false statement. The blank choice means "admit without
naming a doctor". Suggested wording: **"No attending doctor yet"**.

**Also noticed, not a defect claim:** the episode-based **Admit patient** panel has no
attending-doctor picker at all (bed and reason only), so the off-duty warning (FLAG-601) can only be
met from the emergency panel. Worth a design decision alongside backend FLAG-607's open half.

**Done when** the optional placeholder no longer claims no doctor is available.

---

### FLAG-057 — Clicking Sign In before the page has loaded sends the email and password in the URL
**Severity:** P1 (security, before PHI) · **Area:** Auth / Sign-in forms · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #170, merged 2026-10-04.** `auth-forms-no-get.test.tsx` covers it.
**Found:** 2026-09-28, browser walk of HCL/CHK/2026-002

**What happened.** Twice, a sign-in in the automated browser landed on
`/demo-clinic/signin?email=doctor%40demo.test&password=Demo%23Pass1`. `SigninForm.tsx:136`,
`SetPasswordForm.tsx:198` and `ResetPasswordForm.tsx:79` are plain `<form onSubmit=…>` with no `method`,
and react-hook-form gives the inputs `name`s. If the page's JavaScript hasn't loaded (a slow or dropped
chunk), the browser submits the form natively as a **GET**, and the credentials go into the address bar,
browser history, and the Vercel/Cloudflare request logs. In the walk the trigger was a JS chunk that
failed to fetch, which is exactly what happens to a real user on a weak connection.

**Fix (small):** `method="post"` on all three forms (a native POST puts nothing in the URL), and
disable the submit button until hydration, or set `action` to a harmless same-page target.

**Done when** a native submit of each form with JavaScript disabled puts no field value in the URL.

---

### FLAG-059 — The doctor's My Patients page shows no names, and "New episode" / "Refer" send an episode id as the patient
**Severity:** P1 · **Area:** Doctor / My Patients · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #181, merged 2026-10-04** (replaces #171, closed by accident by a closing keyword in #169).
**Found:** 2026-09-28, browser walk

`MyPatientsPage` (`DoctorDashboard.tsx:1013`) reads `/doctor/my-patients/` as a list of flat
`PatientSummary` rows. The endpoint returns **one row per episode**, with the patient nested under
`patient` (`MyPatientsPaginatedResponse`, backend `apps/patients/doctor_views.py:184`). So:
- all 15 rows render as "? — — — —" (no name, phone, date of birth);
- **New episode** opens "Start episode undefined undefined" and posts `patient: <episode id>`, which the
  server refuses with 400 "Invalid pk … object does not exist" (shown only as a toast; an earlier
  version of this entry said no error was shown, which was wrong: the 28 Sep script missed the toast).
- **Refer** starts from the same row, so it carries the wrong id too (not submitted in the walk).

A doctor cannot start a case from My Patients at all today.

**Done when** the page maps the episode-shaped rows (patient from `row.patient`, one row per patient)
and New episode and Refer send the patient's id. **Fix: #171.** Verify against the live
schema's `MyPatientsPaginatedResponse`.

---

### FLAG-060 — A doctor has no browser path to open a case for a newly registered patient
**Severity:** P1 (workflow) · **Area:** Doctor / Reception hand-off · **Owner:** @Bastoh (frontend) + product call · **Status:** ✅ **RESOLVED — #175, merged 2026-10-04**, with backend #243 (FLAG-617): the doctor's Queue page.
**Found:** 2026-09-28, browser walk, build 2

Even with FLAG-059 fixed, **My Patients lists only patients who already have an episode with that
doctor**, so a patient registered at reception can never appear there. Reception's **Check in patient**
with an assigned doctor creates a check-in (`POST /receptionist/check-ins/` → 201, "Queue number: 1"),
but no episode, and no doctor screen shows check-ins or a queue. So the only way in the browser to give a
new patient an episode is the nurse's emergency admission, and that can't find an existing patient
until #168 (FLAG-053).

**Done when** a doctor can go from a reception check-in (or a patient search) to "Start episode" in the
browser. Needs a design decision on where the doctor's queue lives.

**Decision (@Bastoh, 28 Sep): a doctor "Queue" page** listing today's check-ins assigned to that
doctor, each with "Start episode". A patient search is a possible later addition. If no endpoint lets a
doctor read their check-ins, that is a backend `api-request` for @Ericmoore207 first.

**Fix: #175** (doctor Queue page), on backend **#243** (`GET`/`PATCH /doctor/queue/`, backend FLAG-617, merged
30 Sep). There was no such endpoint; @Bastoh chose to write it rather than raise an `api-request`. ⚠️ The
page errors on any tier until #243 is deployed there by Railway.

---

### FLAG-061 — Superadmin Audit Logs show every entry as "System", with no reason
**Severity:** P2 · **Area:** Superadmin / Audit · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #172, merged 2026-10-04.** Who (`user_email`), what and why, with filters. The record-type list it added is FLAG-064.
**Found:** 2026-09-28, browser walk, build 5

`SuperadminDashboard.tsx:746` renders `log.performed_by ?? log.user ?? 'System'`. `/audit/logs/` sends
`user_email` (and `user_role`), so every one of the 4,343 rows reads "System". The Event column shows only
the action word (CREATE/READ) and never `reason`, `resource_type` or the patient, so an audited decision
such as FLAG-601's off-duty override can't be found or checked in the browser. There is no filter either,
although the API supports `?patient=`, `?action=` and `?user_email=`.

**Done when** the page shows who (from `user_email`), what (action + resource + reason), and can be
filtered by patient.

---

### FLAG-065 — Reception search finds nothing when you type a full name
**Severity:** P2 · **Area:** Reception / Patient Search (backend cause) · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — backend #255, merged 2026-10-05** (FLAG-519/523). A whole name now matches the full name; pinned by `test_a_full_name_works_for_the_first_time`. No frontend change.
**Found:** 2026-10-04, browser re-walk of build 2 step 6 on dev

Searching **"Tolu EM-04OCT"** (first and last name) returns no rows. **"Tolu"** alone finds both records.
Backend `GET /receptionist/patients/search/?query=` (`receptionist_views.py`) matches the **whole** text
against each field separately (`first_name__icontains=query | last_name__icontains=query | …`), so no
single field ever contains both words. A receptionist naturally types the whole name, and the empty
result reads as "no such patient". That leads to a duplicate registration, which is the problem the
merge screens exist to clean up.

**Fix (backend, small):** split the query on whitespace and require **every** word to match **some**
field (an AND of ORs). Keep the minimum length per query, not per word.

**Done when** a full-name search finds the patient, and a test pins it.

---

### FLAG-067 — Reception can check in a patient recorded as dead
**Severity:** P3 · **Area:** Reception / Check-in (backend cause) · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — backend #275 (merged 2026-10-17) + this repo's `fix/flag-067-deceased-checkin`.** The backend refuses under `details.patient` ("This patient cannot be checked in at this time. Please escalate to an administrator."), after its org-access check. The panel already surfaced `details.*`, so no product code changed; a test in `ReceptionistDashboard.test.tsx` now pins this sentence inline, no queue number, and no word of ours that says why (proved RED by disabling `readableFieldError`). #275 also refuses **booking** for such a patient; reception has no booking form, so there is nothing to show yet. ⚠️ Not walked on api-dev: no receptionist login in this session.
**Found:** 2026-10-04, walking checklist build 9 on dev

`POST /receptionist/check-ins/` accepted `HCL-KK4CKY` (recorded as dead) and put him in Dr Emeka's
Queue. Nothing unsafe follows: the doctor's **Start episode** is refused (backend FLAG-619, #177), and
admission is refused too. But the front desk is never told, and a dead patient sits in a doctor's
Queue until someone marks a No-show.

**Fix (backend, small):** apply the same non-disclosing deceased guard to check-in that episodes and
admissions already use (`apps/patients/access.py`), with its own sentence. The frontend shows
`details.patient` already.

**Done when** checking in a patient recorded as dead is refused in words that don't say why, and a
test pins it.


---

### FLAG-068 — The sidebar showed only the user's initials: Change password squeezed the name to 1px
**Severity:** P2 (every dashboard, every user) · **Area:** Layout / Sidebar · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #184, merged 2026-10-06**
**Found:** 2026-10-04, @Bastoh walking checklist build 1 ("I can only see the NB logo")

#178 (FLAG-611) added a 44px key button to the sidebar footer, between the name and **Sign out**. The
sidebar is 230px wide, so the name and clinic got **1.3px** (measured on dev: `scrollWidth` 88,
width 1.27) and truncated to nothing, leaving only the avatar initials. The jsdom tests could not see
it: they don't lay anything out.

**Fixed:** the name and clinic keep their own row; **Change password** and **Sign out** sit on a
second row below them, as text buttons (owner's choice, 5 Oct). A menu under the name is the usual
pattern once there are more account settings.

---

### FLAG-069 — A doctor or nurse who signs out still shows as on duty for up to 15 minutes
**Severity:** P2 · **Area:** Duty status (backend cause) · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED 2026-10-05 — backend #252 (backend FLAG-621), merged and live on `api-dev`**
**Found:** 2026-10-04, @Bastoh walking checklist build 1

On duty means *used the app in the last 15 minutes and not switched off* (`User.last_seen_at`,
backend FLAG-569/579). Signing out ended the session (and, since #183, really ends it server-side),
but never touched `last_seen_at`. So reception's doctor list and the nurse's "On duty" group kept
offering a doctor who had just gone home.

**Fix (owner decision, 5 Oct):** on sign-out, if a doctor **or nurse** has **no other device** active in the last
15 minutes, they go off duty at once. Still signed in and active on another device → they stay on
duty. The manual "Go off duty" switch is untouched.

**Not covered** (both drop off duty only after 15 minutes): a sign-out whose access token had already
expired (FLAG-250's remaining gap) never reaches the backend; and a token from before FLAG-610 (no
`sid`) returns from `end_session()` before the duty check. The second has been unreachable since the
12h cap ran out on those tokens (@Qeeyat, review of #184).

**Verified live 5 Oct:** Doctor 2 signed in → on reception's `GET /receptionist/doctors/on-duty/`; signed
out (200) → gone from it at once.

---

### FLAG-070 — The duty button mixed the action with the state, signing in kept a manual "off", and duty changes were not logged
**Severity:** P2 · **Area:** Duty status (doctor + nurse) · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #185, merged 2026-10-08**, with backend #256 (FLAG-622)
**Found:** 2026-10-06, @Bastoh walking checklist build 5 step 2

Three findings from one note:
1. **Wording.** One button read *"Go off duty (On duty)"* or *"Back on duty (Off duty — you switched
   off)"*: the action and the state in the same control, which reads as a contradiction. Now
   `DutyToggle` shows a status badge (**On duty** / **Off duty**) and, beside it, a button that says
   only what a click does (**Go off duty** / **Go on duty**). The banners and the toast lost their
   em dashes too.
2. **Sign-in.** A doctor or nurse who switched off stayed off after signing in again. **Owner decision
   (6 Oct):** signing in puts them on duty. Backend FLAG-622.
3. **The record.** Going on or off duty now writes an audit row (`UPDATE` on record type **Duty**,
   with the reason and the cause: sign-in, sign-out or the switch). Backend FLAG-622. `Duty` is added
   to the superadmin record-type list (FLAG-064 keeps that list by hand). Going off duty by being idle
   is not logged, because nothing happens at that moment to log.

---

### FLAG-071 — Em dashes all over the on-screen text
**Severity:** P3 (owner's style call, 6 Oct) · **Area:** Copy, every dashboard · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #186, merged 2026-10-14**
**Found:** 2026-10-06, @Bastoh walking checklist build 4: "we have to clean the em dashes just like we did with the landing page"

About 170 lines of code put an em dash on screen: ~85 sentences and labels, and ~85 lone "—" standing
in for an empty value. Sentences now use a full stop, comma, colon or brackets ("Emergency:
immediate intervention", "Nobody (unassigned)", "Name (City, State)"). Empty values show an en dash
(–). `src/lib/no-em-dashes.test.ts` scans the source (comments skipped) and fails if one comes back.
Exempt: `src/lib/config.ts` (a developer-only build error) and `DutyToggle.tsx`, reworded in #185;
drop that exemption once #185 is on `develop`.

The backend's user-facing strings (gender warning, merge refusal, the admission-request notification,
the welcome email) are backend FLAG-623.

---

### FLAG-072 — No screen to set up wards: nobody could add, edit or delete a ward in the browser
**Severity:** P2 · **Area:** Org Admin / Wards & Beds · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #187, merged 2026-10-14**, with backend #260 (FLAG-624)
**Found:** 2026-10-06, @Bastoh walking checklist build 6 step 1: "there's no interface to add wards …
we should follow normal practice"

Wards & Beds only listed wards and managed their rota. Wards existed only because they were seeded.
Normal practice (owner, 6 Oct): the hospital administrator sets up wards and beds; nurses run them.

**Fixed:**
- **Add ward** on Wards & Beds, and **Edit** on each ward card, open `WardSetupPanel`: name, type
  (with "what kind?" when Other), patients (anyone / women only / men only) and number of beds.
- Beds are created and numbered by the backend from that number. Lowering it removes every bed nobody
  is in (available, **reserved** and **under maintenance** alike), so the panel asks first ("This
  removes N beds …"). An occupied bed makes the backend refuse, and its words are shown in the panel.
- An emptied bed box is refused, never sent as 0 (`Number('')` is 0, which would have removed every
  free bed). Save stays off until the ward has loaded, so a failed load can't save the previous
  ward's values onto this one. Both found in review on #187 by @Qeeyat.
- **Delete this ward**, behind a confirm step. A ward with a patient in any bed is refused, in the
  backend's words.
- Backend FLAG-624 makes this the org admin's alone: a nurse keeps read access and a bed's status.

**Backend gap (found in the same review, not fixable here):** a *refused* bed reduction still saves
the rest of the PATCH. `WardViewSet.update` calls `serializer.save()` before it returns the 400, and
`@transaction.atomic` only rolls back on an exception, so a rename sent with an impossible bed count
is kept while the panel shows the refusal. Needs a backend fix (validate before saving, or raise).
Filed by @Qeeyat as [backend #264](https://github.com/HealthClouda/healthclouda-backend/issues/264)
(`api-request`), which also asks whether removing RESERVED beds is intended.

**Not in this PR:** rooms (private and VIP rooms with their own beds), naming beds one by one, and a
screen for a nurse to mark a bed under maintenance. The API supports all three.

---

### FLAG-073 — No dashboard refreshed on its own: a new request or check-in showed only after a reload
**Severity:** P2 · **Area:** Data layer / all staff dashboards · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #188, merged 2026-10-14**, with backend #262 (FLAG-625).
**Found:** 2026-10-06, @Bastoh walking checklist builds 1–6: "no live refresh anywhere"

Every list loaded once, when its page opened. A nurse's admission request, a patient checked in at
reception or a death recorded on a ward reached the other person only when they reloaded.

**Why not just a timer.** Every authenticated request counted as activity on the backend. A page that
re-fetched on a timer would keep an unattended ward computer signed in forever and keep a doctor who
walked away "on duty", which is exactly what `use-heartbeat.ts` (build 5 / FLAG-044) forbids. So the
backend gained a **background** marker first (backend FLAG-625).

**Fix.**
- `src/hooks/use-live-updates.ts` (new), mounted once in `DashboardShell` for DOCTOR, NURSE,
  RECEPTIONIST and ORGANIZATION_ADMIN: every 30s, while the tab is visible, `GET /auth/me/updates/`
  (counts and a `changed_at`, no patient details). Polls again the moment a hidden tab is shown; does
  not poll while hidden, or while the small-screen gate is up (FLAG-203: a gated device fetches nothing).
- When `changed_at` moves, a context tick makes every mounted `useApi` / `usePaginatedList` /
  `useAllPages` refetch **silently**: no loading skeleton, and a failure keeps the list on screen.
- Every request the timer causes (the poll, the silent refetches, and any token refresh they trigger)
  carries `X-HC-Background: 1` (`BACKGROUND_HEADER` in `config.ts`), forwarded by `/api/data` and
  `/api/auth/refresh`. Ordinary requests are unchanged.
- Sidebar badges from the counts: doctor Queue (waiting today) and Admissions (reviews: mine +
  nobody's); nurse Admission Requests; reception Check-ins (waiting today); org admin Duplicate
  Records (flagged) and Referrals (pending). Each count is defined on the backend exactly as that
  page filters its list.

**Behaviour change worth knowing:** an idle session in an open tab is now signed out (with the
"inactivity" reason) within about 30s of hitting the 15-minute limit, instead of when the person next
clicks. That is the idle rule doing its job; it also takes records off an unattended screen sooner.

**Not done (deliberately):**
- The header bell still shows nothing. The count is in the response (`unread_notifications`), but the
  bell's dropdown has no list wired, and a number over an empty list is worse than no number.
- `changed_at` is organisation-wide, so any change makes every open staff page refetch its lists once.
  A few extra reads a minute at beta scale; split it per area if it ever matters.
- Pages that fetch with `dataGet` directly (not through the hooks) do not refresh; they are panels
  opened for one record, not lists.

**Tests:** `src/hooks/use-live-updates.test.tsx` (9; the two background assertions were confirmed RED by
removing the marker from the poll and from the silent refetch), `src/app/api/data/route.test.ts` (3),
`src/app/api/auth/refresh/route.test.ts` (+2).

---

### FLAG-074 — The ward set-up panel said lowering the bed count removes reserved beds; since backend #273 it keeps them
**Severity:** P3 · **Area:** Org admin / Wards & Beds · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — `fix/flag-074-reserved-beds-kept`** (board w1-b7)
**Found:** 2026-10-16, by the reviewer on backend #273 (backend FLAG-627, issue #264)

Backend #273 changed `PATCH /ward/<id>/`: a reserved bed now blocks a lower bed count instead of being
removed (owner decision 16 Oct), and a refused request changes nothing. The panel still told the admin, in
the help text and in the "This removes N beds" confirmation, that reserved beds would be removed, so the
admin was promised one thing and then shown a refusal. The contract comment at the top of the file said the
same and still described the refusal as a flat `{error}`.

**Fix:** the help text and the confirmation now say reserved beds and beds with a patient stay; the contract
comment now says RESERVED or occupied beds block the cut with `400 {error, details.total_beds}`. No logic
change: the panel already shows `details.total_beds` next to the bed-count field (`readError`).
**Test:** `WardSetup.test.tsx` "lowering the bed count asks first" now asserts the new confirmation text.
It was RED on the old copy (1 failed, 11 passed) and GREEN after (12 passed).

---

### FLAG-075 — The nurse vitals form still refuses the readings backend #278 made recordable
**Severity:** P1 · **Area:** Nurse / Vitals (clinical safety) · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — `fix/flag-075-vitals-form-limits` (2026-10-21)**
**Found:** 2026-10-20, post-merge review of backend #278 (FLAG-310)
> **Resolved 2026-10-21, completed 2026-11-16 (#200):** the clinical `min`/`max` are gone from `VITAL_FIELDS`, so
> the form holds no limits of its own and can't drift from the backend again; the backend's 400 shows in the
> form's error line. Took the "drop `min`/`max`" option because the advisor answered backend FLAG-014 the same
> day: **no clinical recording limit; flag abnormal readings in red, never refuse them.**
> **Review fixes (16 Nov):** a `step` is a submit rule too, so temperature, weight and height now take
> `step="any"` (Qeeyat: 3.25 kg, 0.85 kg and 36.65 °C were refusable). The whole-number fields keep `step="1"`
> with `min="0"`, which is not a clinical limit (nothing reads below 0): without a `min` the browser counts steps
> from the value attribute React rewrites on blur, so `step="1"` could pass 97.5 and then refuse 97.
> Tests (`NurseDashboard.test.tsx`): *extreme readings* and *fractional reading on whole-number fields* use
> `checkValidity()`, each RED on the code before it; *no rounding rule* asserts `step="any"`. Nurse suite 75/75.
> ⚠️ **Not covered here:** backend #280 shipped confirm-before-save on 29 Oct. A reading outside the backend's
> recording table is still refused with "resend with confirm_out_of_range=true", and this form has no way to
> resend. That is the "save anyway?" prompt, **#208**, next.
> ✅ **Closed 2026-11-21 (#208, `feat/vitals-confirm-out-of-range-208`):** on `VITALS_NEED_CONFIRMATION` the form lists each
> reading with the backend's usual range and offers **Save anyway** (resends the same body + `confirm_out_of_range: true`) or
> **Go back and edit**; editing a value closes the prompt, and a plain 400 stays a normal error. 6 tests, RED first; two positive
> controls (drop the flag / let an edit keep the prompt) each fail exactly one. Ranges still come only from the reply.


Backend #278 (merged 17 Oct, live on dev since 20 Oct) moved the vitals **recording limits** into one
backend table, `VITALS_RECORDING_LIMITS`, and widened the nurse route to match it:
temperature 25–45 °C, pulse 20–300, SpO2 0–100, weight 0.1–500 kg. The nurse form here never heard
about it. `VITAL_FIELDS` in `src/components/dashboard/nurse/NurseDashboard.tsx` (lines 333–340) still
carries the old numbers, copied from the backend in July (*"probed live 2026-07-11"*):

| Vital | This form | Backend now |
|---|---|---|
| Temperature | **min 30** | 25 |
| Pulse | **max 250** | 300 |
| SpO2 | **min 50** | 0 |
| Weight | **min 0.5** | 0.1 |

They are enforced. The inputs are `type="number"` with `min`/`max`, inside a plain `<form onSubmit>`
with no `noValidate`, so **the browser refuses to submit** a value outside them before any request is
made. A nurse on this screen still cannot chart severe hypothermia (28 °C), a peri-arrest saturation
(SpO2 45) or an SVT at 260 bpm, the readings #278 exists for. The doctor's route accepts all three.

The cause is the same as FLAG-310's on the backend: a second copy of numbers that live somewhere else,
with nothing tying the two together.

**Fix (small):** stop keeping our own copy. Either set the form's limits to the backend's table, or
drop `min`/`max` and let the backend's 400 (shown inline) do the refusing. Keep `step`.
⚠️ Do **not** narrow anything toward the age-banded **normal** ranges in the backend's medical notes: that
table is for flagging a reading, and says never to use it to reject one. The temperature floor itself
(25 °C) is still the advisor's open question (backend FLAG-014), so whatever the form does must follow
the backend when that number changes.

**Done when** a nurse can submit 28 °C, SpO2 45 and pulse 260 from this form, and a test pins it (RED on
today's `VITAL_FIELDS`).

---

### FLAG-207 — Dead `ORG_ADMIN_STAFF_MEMBER` endpoint constant, removed
**Severity:** P3 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** ✅ **FIXED — #78, merged 2026-08-19**
**Found:** 2026-08-17, building D2 Org Admin, verified against the live schema

`ORG_ADMIN_STAFF_MEMBER: (id) => '/org-admin/staff/${id}/'` had zero consumers anywhere in `src/`
and pointed at a URL that doesn't exist in the live schema — only `/org-admin/staff/` (list+create)
and `/org-admin/staff/<id>/status/` (the activate/deactivate endpoint) do. Removed rather than
fixed to a guess; `ORG_ADMIN_STAFF_STATUS` added in its place for the endpoint that's actually real.

**Done when:** N/A — already done. Logged for the paper trail, since the removal is referenced by
name (`FLAG-207`) in the `config.ts` comment.

---

### FLAG-211 — Admission write endpoints are documented, but nurse permission is not
**Severity:** P2 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED 2026-09-13 — read from backend source, not guessed and not POSTed against shared seed data**
**Found:** 2026-08-19, building D3 Nurse

Tuesday's sprint row names an **admission** workflow for the nurse dashboard. The contract exists
and is fully documented, unusually for this API:

```
POST /ward/admissions/              AdmissionCreateRequest
                                    required: patient, episode, bed
                                    optional: admission_reason, override
POST /ward/admissions/<id>/discharge/   discharge_summary, discharge_instructions (both optional)
POST /ward/admissions/<id>/transfer/
```

**What is verified (live, nurse token, 2026-08-19):** a nurse can **read** both
`GET /ward/beds/` → 200 (7 beds, with `status` and a nested `current_patient`) and
`GET /ward/admissions/` → 200. The read side is built in this PR — the ward board now shows which
patient is in which bed.

**What is NOT verified:** whether a nurse may **POST** any of the three. The schema's `security`
block says `jwtAuth` generically for every endpoint and never exposes which roles a view's
permission classes allow — the same gap as FLAG-209. A `GET` returning 200 says nothing about
`POST`.

> ⚠️ **Narrowed 2026-08-23, after @Bastoh's review of PR #86.** As first written this entry
> generalised from the doctor endpoints to the whole API, saying the schema documents no
> parameters. **That generalisation is wrong.** It holds for the doctor routes — `/doctor/appointments/`
> and `/doctor/episodes/` really are `200: no response body` with no parameters — but **not** for
> `/ward/beds/`, which documents `page`, `search` and `ordering` and returns a
> `PaginatedBedListList` envelope.
>
> This cost something real rather than being a tidy-up: believing the endpoint documented nothing
> is why the ward board was built with a plain `useApi` and rendered only the first 20 beds. **The
> roles half of the claim still stands** — no endpoint exposes its permission classes, and that is
> the part this flag is actually about. **Read the schema per endpoint; this API is not uniform,
> and assuming it is produced a real bug.**

**Why it wasn't guessed:** the only way to settle it is to POST, and on a shared dev tier that
means creating or discharging a real admission in seed data the other dev may be testing against.
Unlike a silently-ignored filter param, a wrong write here is not invisible — it is *visible to
everyone*, and discharging a seeded admission is only undone by re-admitting.

**Also unresolved even if permission is granted:** `POST /ward/admissions/` needs an **`episode`**
id, and no nurse endpoint exposes a patient's episodes. `/nurse/my-patients/` carries an episode
only for patients who are *already admitted*, which is the wrong direction — admitting needs the
episode of someone not yet in a bed. So the admit flow needs an episode lookup that does not
currently exist for this role.

**Done when:** either (a) the permission is confirmed — ideally by the backend documenting it,
otherwise by one deliberate POST against a disposable record with @Bastoh's agreement — **and** an
episode-lookup route for the nurse role is identified, after which admit/discharge/transfer can be
built; or (b) it is confirmed that admission is an ORG_ADMIN/receptionist workflow rather than a
nurse one, and Tuesday's row is corrected to say so.

> ✅ **Resolved 2026-09-13 by @Bastoh, while scoping FLAG-041 — this is a tracker correction, not a
> code change.** Both open questions are settled by reading the backend source directly, per the
> house rule "schema first because it is free; the source or a live call to conclude" — the schema's
> `security` block was never going to answer this, so the fix was to stop asking it.
>
> **1. The permission IS granted, and it is IN the source, just not in OpenAPI's `security` block —
> same shape as FLAG-209/211's original finding, one layer down.**
> `apps/core/permissions.py:509-524`, `CanManageAdmissions.has_permission`, read directly:
> ```
> VIEW (GET): DOCTOR, NURSE, ORGANIZATION_ADMIN, SUPERADMIN
> CREATE / discharge / transfer (POST): DOCTOR, NURSE, SUPERADMIN
> ```
> A NURSE may `POST /ward/admissions/`, `.../discharge/` and `.../transfer/`. No POST against shared
> seed data was needed — the permission class is the ground truth a 200 on GET could never establish,
> and it settles the question without the blast radius this flag was rightly worried about.
>
> **2. The episode-lookup gap is real but already has an answer, independently confirmed here:**
> the generic `GET /episodes/` (`apps/patients/views.py::EpisodeViewSet`, permission
> `CanAccessEpisode`, `apps/core/permissions.py:329-354`) grants NURSE both list/retrieve and create,
> unscoped to "already admitted" — unlike `/nurse/my-patients/`, which only carries an episode for
> patients already in a bed. That is the episode source an admit flow needs. (The unmerged
> `feat/ward-admissions-write-path` #139 found and used this same endpoint independently, on
> 2026-09-11/13 — the two readings agree.)
>
> **Tuesday's row does not need correcting to (b)** — admission is confirmed as a NURSE (and DOCTOR)
> workflow, not ORG_ADMIN/receptionist-only. Nothing here changed any code; the record now matches
> what the source has said all along.

---

### FLAG-239 — The ordered admission path skips the ward gender policy, and #139 builds an "Admit anyway" step for a check that never runs
**Severity:** P2 · **Area:** Backend contract / Ward-Admissions · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED 2026-09-14** — backend **#192** closed by backend **#193** (`12eb32c`) + **#194**; frontend consumed in #139 (`5262e64`)
**Found:** 2026-09-14, reviewing #139 against backend `develop` source

⚠️ **Numbered 239, not 236.** #137's unmerged code already cites *"FLAG-236/238"* in comments. Skipping
past them avoids a pointer that means two things.

**The rule is enforced on one route to a bed and absent on the other.** Read from `develop`:

| Route | Gender check | `override` field | Override audited |
|---|---|---|---|
| `POST /ward/admissions/` (direct / emergency) | ✅ `AdmissionCreateSerializer` | ✅ | ✅ `gender_override` |
| `POST /ward/admission-requests/{id}/accept/` with `bed` | ❌ none | ❌ absent from `AdmissionRequestAcceptSerializer` | ❌ |

`accept_admission_request()` → `admit_patient()` (`apps/ward/services.py`) checks bed availability and the
deceased guard. It never checks the ward's gender policy. `admit_patient()`'s own docstring says it is the
single place both routes pass through, so a rule added there applies to both. The gender rule never
moved into it.

**Frontend consequence:** #139's `AcceptRequestPanel` sends `{bed, override}` and renders the FLAG-301
two-step. DRF drops the unknown `override`, and the 400 it waits for never arrives, so this is dead code
that **implies a safeguard the backend does not apply**.

**Done when:** backend #192 is answered, and either:
- the check moves into the shared path, and the accept two-step is verified against a real 400, **or**
- the ordered path is confirmed exempt by design, and #139's accept two-step is removed with a comment
  saying why.

---

### FLAG-242 — Discharge times ("Time of death", "Discovered at") are sent with no timezone and stored an hour late
**Severity:** P2 · **Area:** Ward / Discharge · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED** (2026-09-16, @Bastoh, `629c0ef` on #150)
**Found:** 2026-09-15, reviewing #150 against backend `develop` source

> **Fixed in the shape the flag asked for — one shared module, not two copies.** `629c0ef`
> (*"rework #150 per Qeeyat’s review"*) extracted `DischargePanel.tsx` and put the offset fix in its
> `toDischargePayloadValue`, so the nurse and doctor discharge forms are the same component and the
> conversion happens once. Tests on both sides: `DoctorDashboard.test.tsx:989` and
> `NurseDashboard.test.tsx:1463`, each asserting the sent value is **not** the raw `datetime-local`
> string. Verified on `develop` 2026-09-18 — `git grep datetime-local` finds no second copy.
>
> ⚠️ **This entry read OPEN for two days after it was fixed.** Logged here because the same review
> that fixed it (#150) did not come back to close the flag, and #159 then cited FLAG-242 as a live
> lesson while its fix was already merged. The reviewer who raises a flag is usually the only person
> watching for the commit that closes it.

⚠️ **Numbered 242, not 241.** #150 (unmerged) already writes a withdrawn FLAG-241 into this file.

**The value a clinician types is not the instant the backend stores.**
- `NurseDashboard.tsx` `DISCHARGE_OUTCOMES` renders `deceased_at` and `discovered_at` as
  `<input type="datetime-local">`, and the submit loop sends the raw value, for example
  `"2026-09-15T10:00"`. There is no offset and no conversion.
- Backend `healthclouda/settings/base.py`: `TIME_ZONE = 'UTC'`, `USE_TZ = True`.
  `DischargeSerializer.deceased_at` is a plain `DateTimeField`, so DRF makes the naive value aware in
  the server's zone.
- **Result:** 10:00 entered in Lagos (WAT, UTC+1) is stored as 10:00 UTC, which is **11:00 local**.
  That is a time of death on a legal record, one hour late, with no error anywhere.

**Spreading:** #150 copies `DISCHARGE_OUTCOMES` and the panel into `DoctorDashboard.tsx`, so on merge
the defect lives in two places.

**Done when:** both discharge forms send an ISO string with an offset (for example
`new Date(value).toISOString()`, using the browser's zone), there is a test asserting the offset is
present, and ideally the two copies share one module so the fix happens once.

---

### FLAG-243 — The emergency admit creates an ACTIVE episode before the deceased check, and #148's hard stop leaves it orphaned
**Severity:** P3 · **Area:** Ward / Admissions · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED — #161, merged 2026-09-27** (@Bastoh, `feat/emergency-admission-single-call`)
**Found:** 2026-09-15, reviewing #148 against backend `develop` (#199 merged)

> **Resolved by the first "Done when" option, on the backend side.** Build 2 replaced the two
> calls with a single `POST /ward/emergency-admissions/` (backend FLAG-575, #213) that does
> find-or-create patient → access grant → deceased check → episode → admission inside one
> `transaction.atomic()`. There is no longer a client-side window in which an episode exists
> without the admission behind it — the form does not create episodes at all.
>
> **Pinned by a control that was watched failing first:** `sends exactly ONE request and never
> creates an episode of its own — FLAG-243 closed` asserts one call and no `/episodes/` POST.
> Run against the pre-change component it fails, along with 9 of its 14 siblings — checked by
> reverting the component and re-running, not assumed.

`EmergencyAdmitForm` calls `POST /episodes/` first, then `POST /ward/admissions/`. After backend #199,
the admission refuses a deceased patient with `details.patient`. **The episode call has no such
guard.** Every caller of `patient_is_deceased()` on backend `develop` is:
- `apps/referrals/serializers.py`
- `request_admission()`
- `admit_patient()`

None of those is in `apps/patients`.

**Sequence:**
1. The episode is created, ACTIVE.
2. The admission returns 400 with `details.patient`.
3. #148 shows `PatientBlockedNotice` with the backend's message and a Close button. It does not
   mention the episode it just created.
4. That episode now lists the patient under "Patients to admit", and every retry hits the same
   refusal.

**Done when** one of these is true:
- The backend guards episode creation (a Cross-Lane / `api-request` ask).
- The emergency form checks first, or closes the episode on this refusal.
- At minimum, the notice tells the nurse an episode was opened and needs closing.

---

### FLAG-244 — Every 409 on a merge confirm is reported to the admin as "Escalated to a superadmin"
**Severity:** P2 · **Area:** Org Admin / Duplicate records · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #161, merged 2026-09-27.** Verified by @Qeeyat's re-review of `8104eec..9bf5038` (review 5331904389, approved), on a trial merge onto `develop`. Only `body.status === 'ESCALATED'` is called an escalation; "already merged" and "clinical conflict" show as "Not merged" in the backend's words.
**Found:** 2026-09-18, reviewing #161 against backend `origin/develop` source

`DuplicateRecordsPage` (`OrgAdminDashboard.tsx`) decides it is looking at an escalation from the
status code and the action alone:

```ts
const escalated = err instanceof ClientApiError && err.status === 409 && action === 'confirm';
```

**`confirm` returns 409 for three different refusals** (`apps/patients/merge_views.py:186-204`, read
from `origin/develop` 2026-09-18):

| Exception | Body | What actually happened |
|---|---|---|
| `MergeHistoryElsewhere` | the **full serialized record** (now `ESCALATED`) + `error` | a superadmin really has been notified |
| `MergeAlreadyResolved` | `{error: "This merge is already merged."}` | nothing happened; the queue is stale |
| `MergeClinicalConflict` | `{error: …}` | refused; a clinician has to settle it |

The last two are shown under the heading **"Escalated to a superadmin"**, with the backend's
sentence as the explanation, and the queue is refetched as though it had changed. So an admin
confirming a row a colleague merged a minute ago is told a superadmin is now handling it. Nobody was
told anything.

🎯 **This is the same line PR #161 draws for itself in Part A** — it deliberately refuses to tell a
nurse an override is audited when it is not (backend FLAG-601). The merge screen tells an admin a
clinical record has moved to another authority when it has not.

**The discriminator is already present and already typed.** The catch block declares
`body as { error?, resolution_note?, status? }` and never reads `status`. Only the
`MergeHistoryElsewhere` body carries it.

**Done when** the escalation branch is entered only for a body whose `status === 'ESCALATED'`, and
the other two 409s surface as what they are (the row is stale → refetch and say so; a clinical
conflict → the backend's sentence, without the superadmin claim). A test for each of the three 409
bodies, since all three are one status code apart from each other.

---

### FLAG-245 — The org admin's "Filter by merge status" dropdown sends a query param the backend ignores
**Severity:** P2 · **Area:** Org Admin / Contract · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #161, merged 2026-09-27.** Verified by @Qeeyat's re-review of `8104eec..9bf5038` (review 5331904389, approved), on a trial merge onto `develop`. Backend #237 made `?status=` real; she checked the live `api-dev` schema (27 Sep): its enum matches the dropdown's five values. See FLAG-047.
**Found:** 2026-09-18, reviewing #161 against the live schema and backend source

`DuplicateRecordsPage` builds `ENDPOINTS.PATIENT_MERGE_REQUESTS + '?status=' + status`. Nothing on
the backend reads it:

- `PatientMergeRequestViewSet` sets **no `filterset_fields` and no `filterset_class`**
  (`apps/patients/merge_views.py:109-131`). `DjangoFilterBackend` is a project-wide default
  (`healthclouda/settings/base.py:297`), so with no filterset it filters nothing.
- `get_queryset` org-scopes and does nothing else — it does **not** read `request.query_params`,
  which is what makes this different from `?status=ACTIVE` on `/ward/admissions/` (#150), where
  `get_queryset` really does read it by hand.
- The live schema documents exactly four params on `GET /patients/merge-requests/` — `ordering`,
  `page`, `page_size`, `search` (fetched 2026-09-18, HTTP 200).

DRF drops the unknown param silently, so **every option in the dropdown returns the identical
queue** and the admin has no way to tell. No test covers the dropdown, so the suite is green on a
control that does nothing.

⚠️ **`CLAUDE.md` names this exact bug class** — *"Invented query params are a recurring bug class
here… the UI shows wrong data with no error."* Logging it as its own flag rather than folding it
into FLAG-244 because the fix is a choice, not a correction: either filter client-side over the page
we already hold, or ask the backend for `filterset_fields = ['status']` via an `api-request` issue.

**Done when** the filter either filters, or is removed. If the backend route is taken, the row goes
in 📥 Cross-Lane Asks and the issue is opened before the dropdown ships.

---

### FLAG-246 — Three smaller ones from #161's emergency-admission form
**Severity:** P3 · **Area:** Nurse / Emergency admission · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — #161, merged 2026-09-27.** Verified by @Qeeyat's re-review of `8104eec..9bf5038` (review 5331904389, approved), on a trial merge onto `develop`. All three: `resetPatientSelection` clears `patientBlocked`; `maxLength={1000}` on the reason; `withoutResendInstruction` on the generic error path.
**Found:** 2026-09-18, reviewing #161

Grouped because each is a couple of lines and they live in one component.

1. **The deceased hard stop is never cleared when the patient changes.** `resetPatientSelection()`
   clears `patient`, `newPatient`, `description`, `statedHclId`, `genderWarning` and `doctorWarning`
   — but **not `patientBlocked`**, which replaces the entire rest of the form. So after a deceased
   refusal, "Change patient" visibly does nothing: the nurse picks a different patient and still
   faces the previous patient's stop. The only way out is to close and reopen the panel (the
   `emergencyKey` remount). Pre-existing behaviour, but the new helper clears its two siblings and
   not this one, which reads as deliberate. **Done when** `resetPatientSelection` clears it too.

2. **`reason` has no `maxLength` while the schema caps `presenting_complaint` at 1000.**
   `description` (100) and `stated_hcl_id` (64) both match their caps; this one does not, so a long
   reason is only refused after submit. **Done when** the textarea carries the cap, like its
   siblings.

3. **`withoutResendInstruction` is applied only inside `GenderOverrideWarning`.** If a gender or
   on-duty refusal recurs when `override` was already sent, the branch falls through to
   `setFormError(message)` and the nurse is shown the backend's raw *"Resend with
   `attending_doctor_override=true`"* — the instruction that is wrong on this route and loops for
   ever (backend FLAG-601), which is precisely what the helper exists to hide. **Done when** the
   generic `formError` path strips it too.

---

### FLAG-247 — The Patient "My Health" table reads `chief_complaint`, which `GET /episodes/` never sends
**Severity:** P2 · **Area:** Patient portal / My Health · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED 2026-10-03 — #163 merged** (`b366bac`): typed against `EpisodeList`, reads `chief_complaint_summary` / `episode_end`, a test on the published shape, and the five Patient baselines captured after the fix. All three "Done when" parts landed.
**Found:** 2026-09-26, looking at the Patient T5 baselines before committing them

`PatientDashboard.tsx:184` renders `ep.chief_complaint ?? '—'` for rows of
`GET /episodes/?my=true`. The live schema (api-dev, measured 2026-09-26) documents that list as
`PaginatedEpisodeListList` → **`EpisodeList`**: `id, patient, organization, episode_type,
chief_complaint_summary, diagnosis_summary, status, episode_start, episode_end`. **There is no
`chief_complaint` field.** So the column shows "—" on every row for every patient, and it looks like
empty data, not a bug. You can see it in `patient-my-health-desktop-chromium-win32.png`: both
episodes show "—".

- **Why:** the page reuses the Doctor's `Episode` type (`types/dashboard.ts:361`), which is
  shaped for `/doctor/episodes/` (`DoctorEpisodeList`, which *does* send `chief_complaint`). The
  Nurse dashboard reads the same `/episodes/` endpoint correctly via `chief_complaint_summary`
  (`NurseDashboard.tsx:647`, type at `types/dashboard.ts:899`), so the right shape already exists
  in the repo.
- **Stale comment beside it:** `types/dashboard.ts:359-360` still says patients *"cannot sign in
  (FLAG-210), so nobody has captured it. Verify and remove the fallback once they can."* Patients
  can sign in (#100, 3 Sep), and the shape is now captured in the schema.
- **Don't commit the five untracked Patient baselines until this is fixed.** Otherwise they save
  the "—" as the expected render, and the fix then shows up as a visual regression.
- Related, not the same: **FLAG-226** (`?my=true` is still not a documented param on `/episodes/`;
  the schema lists only `ordering, page, page_size, search`).

**Done when** the My Health table is typed against `EpisodeList` and reads
`chief_complaint_summary`, with a test whose fixture has the published shape, and the Patient
baselines are captured after the fix.

---

### FLAG-248 — The two public landing forms can put a visitor's name, email and phone in the URL
**Severity:** P3 (PII, not credentials or PHI) · **Area:** Landing / public forms · **Owner:** @Qeeyat · **Status:** ✅ **RESOLVED — #180, merged 2026-10-05.** Both forms post and wait for hydration; `landing-forms-no-get.test.tsx` covers them.
**Found:** 2026-10-03, reviewing #170 (FLAG-057)

> **2026-10-04, #180:** both forms now declare `method="post"` and keep the submit disabled until
> `useHydrated()`. `landing-forms-no-get.test.tsx` asserts both guards on each form's server HTML,
> plus the premise that the inputs are named. 4 of 6 checks were RED before the fix. tsc clean ·
> 475/475 · build green.

FLAG-057 (#170) gives the five auth forms two guards against a **pre-hydration native submit**:
`method="post"`, and a submit button disabled until React is running (`useHydrated`). The same
bug class exists on the two forms that are server-rendered on public pages:

- `src/components/landing/ContactForm.tsx`: `full_name`, `email`, `organisation`, `phone_number`, `message`
- `src/components/landing/OrgContactForm.tsx`: `name`, `email`, `phone`, `message`

Both are `<form onSubmit>` with no `method`. Their inputs get a `name` from react-hook-form's
`register()`, and the submit button is only disabled while `status === 'loading'`. A click (or
Enter) before the JS has loaded submits as **GET**, so a prospect's contact details land in the
address bar, the browser history and any proxy/CDN log. That's lower severity than FLAG-057
(no password, no patient data), so it was kept out of #170's scope.

Related, also from this review: `/change-password` (#178) server-renders a password form with
neither guard. It doesn't leak today, because its inputs are controlled with **no `name`**, so a
native submit sends no fields. But it's one `register()` refactor away. Noted on #178.

**Done when** both landing forms declare `method="post"` and keep the submit disabled until
hydrated (`useHydrated()` from #170), with the server-HTML test pattern from
`auth-forms-no-get.test.tsx` covering them.

---

### FLAG-001 — Authorization is decided from a client-writable cookie
**Severity:** P1 · **Area:** Security / Auth · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — PR #99, merged 2026-09-03** by @Qeeyat, as a merge commit. Verified on the merge commit from a clean `.next`: tsc clean · lint clean · 211/211 · build green. The fix was re-proven RED-first by running the new middleware tests against the pre-fix middleware (`f4b4832`): **7 failed | 13 passed**. Residual race logged as [FLAG-020]
**Found:** 2026-08-08, codebase survey

The `hc_user` cookie is set `httpOnly: false` (`src/lib/auth.ts:30`) so the UI can read the user's
name and role. But it is also what every role gate reads:

```ts
// src/app/[slug]/doctor/page.tsx:11 — same pattern on all six dashboards
if (!user || user.role !== ROLES.DOCTOR) redirect(`/${slug}/signin`);
```

`src/middleware.ts:68` parses the same cookie for redirect decisions. A user can edit
`document.cookie` to set `role: "DOCTOR"` and any `organization_slug`, then load another org's
dashboard shell.

**Impact today is limited:** every real data fetch carries the bearer token and DRF enforces
permissions server-side, so the attacker lands in an empty skeleton getting 403s. It is not a data
breach. It *is* a client-trusted authorization decision, and that stops being theoretical the
moment PHI arrives.

**Done when:** role/tenant gating decides from a server-trusted source (access token claims or a
server-side lookup), the `hc_user` cookie is display-only, and a test proves a tampered `hc_user`
cookie cannot render another role's or another org's dashboard.

> ✅ **Fixed 2026-08-28.** All six page gates now call `requireDashboardUser()`
> (`lib/auth-server.ts`), which resolves identity from `GET /auth/me/` using the **httpOnly** access
> token. `hc_user` is annotated display-only at its definition and at `getUser()`.
>
> 🔍 **Access-token claims were the cheaper fix and are not available.** Decoded a real token from
> `api-dev` rather than assuming: the payload is stock SimpleJWT —
> `{ token_type, exp, iat, jti, user_id }`, **no role, no organisation**. So a server lookup is the
> only server-trusted option today. It costs one round trip per gated render, held to one by React
> `cache()`. If the backend later adds `role`/`organization` claims, `getAuthorizedUser()` is the
> single function to change and the trip disappears — worth an `api-request`, but it is an
> optimisation, not a blocker.
>
> 🚨 **A second hole was found while fixing the first, and it needed no tampering at all.** The gates
> checked the *role* and never compared the route slug to the user's organisation, so a real doctor at
> `demo-clinic` could open `/other-clinic/doctor` and get that org's dashboard shell by typing a URL.
> Multi-tenancy is the core constraint of this product, so this is now asserted in the same gate and
> covered by its own test.
>
> ⚠️ **The fix fails closed, deliberately.** `serverFetch` returns `null` for everything — no token,
> 401, 500, network blip (FLAG-005) — and the gate treats every one as DENY. The cost is that a
> backend wobble bounces people to signin rather than showing a stale shell. That is the right trade
> for an authorization decision, but it does mean **FLAG-005 now has a UX consequence it did not have
> before**, which is an argument for raising its priority.
>
> Also corrected in passing: the superadmin gate redirected to `/signin`, the **patients-only** portal
> where the backend rejects staff — the same defect PR #84 fixed in `middleware.ts`, still live here.
> It now goes to `/superadmin/signin`.
>
> **Not changed:** `middleware.ts` still reads `hc_user` for its signin-page redirect. That is a
> convenience redirect, not an authorization decision — a tampered cookie can now only send the
> attacker to a dashboard that refuses to render.

---

### FLAG-210 — A patient cannot sign in: they have no organization, but every patient route needs one
**Severity:** P1 · **Area:** Auth / Routing / Multi-tenancy · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — PR #100, merged 2026-09-03** by @Qeeyat, as a merge commit, immediately after #99. Verified from a clean `.next`: tsc clean · lint clean · 211/211 · build green · `/patient` present in the route tree. **Patients can sign in for the first time.** · was OPEN —
**needs an architecture decision, not a one-line fix**
**Found:** 2026-08-19, first live click-through of the app against `api-dev` ·
**Raised by** @Qeeyat, **assigned to** @Bastoh (auth/routing is the `[INFRA]` lane, and the fix
changes the route tree and `RESERVED_PATHS`)

> **Numbering:** opened as FLAG-016 and renumbered to **210** on merge — @Qeeyat raised it, so it
> takes a number from her range; the `Owner:` line is what assigns the work. 016 was not free: once
> PR #79 merged it became the next number @Bastoh's own agent would take, which is precisely the
> collision the ranges exist to prevent. Renumbered by @Bastoh at merge time rather than waiting a
> round-trip, since nothing referenced 016 outside this entry. **Severity is @Qeeyat's P1; see the
> review on #83 for the argument that it is closer to P0.**

**A patient authenticates successfully and is then refused by our own frontend.** Reproduced in a
real browser against `api-dev` on 2026-08-19 with `patient@demo.test` on the general portal:

```
POST /auth/login/          → 200, role PATIENT, redirect_to "/patient/"
UI shows: "Signed in, but your organization could not be determined.
           Please use your organization portal."
```

The advice in that message is itself impossible to follow — the general portal **is** the patient
portal (`CLAUDE.md` §8); there is no other one for them.

**Three things that don't agree:**

```
GET /auth/me/ (patient)  →  "organization": null      correct — patients aren't org staff
roleDashboardPath()      →  `/${orgSlug}/patient`     requires a slug (src/lib/router.ts:16-17)
src/app/                 →  only /[slug]/patient      no slug-less patient route exists
```

`src/components/forms/SigninForm.tsx:87` exempts `SUPERADMIN` from the "no slug" guard but not
`PATIENT`, so every patient is blocked. **The guard is not the bug** — without it,
`roleDashboardPath(PATIENT, undefined)` builds the literal string **`/undefined/patient`**. It is
papering over the real mismatch.

**The real mismatch: patients are org-scoped in our routing but org-less in the data model.**
`organization: null` is correct backend behaviour and follows directly from the product premise in
`CLAUDE.md` §1 — records move *with the patient* between facilities, so a patient belongs to no
single org.

⚠️ **This also nuances FLAG-010.** That flag records the backend's `redirect_to` "dropping the org
slug" as a loaded gun. For **patients specifically, `/patient/` is the correct answer, not a
defect** — the backend is right and our router is wrong. FLAG-010's blanket framing hides that.

**Two ways out, and the choice is the actual work:**

1. **Add a slug-less `/patient` route.** Consistent with `organization: null` and with the backend's
   own `redirect_to`. Requires: a new route tree, `'patient'` added to `RESERVED_PATHS` in
   `src/lib/config.ts` (or an org whose slug is literally `patient` shadows it), and a revisit of
   `DASHBOARD_SEGMENTS`/`isDashboardRoute` in `src/middleware.ts`, which currently assume
   `/[slug]/patient`.
2. **Ask the backend to give patients a home organisation** (an `api-request`). Contradicts the
   multi-facility premise, so this is the weaker option — noted for completeness, not recommended.

**Blocking:** **D6 Patient is Thu 20 Aug's row.** Whichever way this goes, it is the foundation D6
sits on, so it wants deciding before that branch is cut rather than during it.

**Done when:** a patient can sign in at `/signin` and land on a working dashboard URL that contains
no org slug and no `undefined`, with the decision recorded here and in `HANDOFF.md`, and a
regression test covering a `PATIENT` whose `organization` is `null`.

> ⚠️ **Scope note, 2026-09-05 (@Qeeyat) — "resolved" here means the routing bug, not a working
> dashboard.** #100 merged 3 Sep and this flag's own "Done when" is met: `/patient` exists, carries no
> slug and no `undefined`, and the regression test for a `PATIENT` with `organization: null` is in the
> suite. **But `BETA_READINESS.md` item 2 asks a harder question** — *"a patient signs in on the
> general portal and reaches their dashboard, verified with a real patient token"* — and **that has
> never happened**, because no `E2E_PATIENT_*` credentials exist. Item 2 is deliberately still OPEN.
>
> 🔴 **And we now know what the first patient will see:** [[FLAG-231]] — two of four stat tiles read
> fields the published `PatientDashboard` component does not carry, so they will render em dashes.
>
> **Both records are correct; they answer different questions.** Closing the routing bug is not the
> same as the portal working, and this entry should not be read as the second. **DASH-6 has still
> never been rendered by anyone.**

---


---

### FLAG-215 — Two `roleLabel` implementations, and they disagree about what a role is called
**Severity:** P3 · **Area:** Consistency / UX copy · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-24, fixing the Role column for PR #85

There are two independent role-label functions:

| Where | `ORGANIZATION_ADMIN` | `SUPERADMIN` | Unknown role |
|---|---|---|---|
| `lib/utils.ts` → `roleLabel` | **Org Admin** | **Superadmin** | returns the raw value |
| `components/forms/SetPasswordForm.tsx:42` → local `roleLabel` | **Organization Admin** | **Super Admin** | title-cases it |

So a staff member is told they have been created as an *"Organization Admin"* in the invite email
flow, then sees *"Org Admin"* in the staff table of the dashboard they land on. Same product, same
role, two names.

**Not a live bug, and worth being precise about why:** the `SetPasswordForm` copy is *correct* on
its own terms, and its title-case fallback means it would have survived the lowercase-role problem
that FLAG-215's sibling fix (PR #85) had to solve in `utils.ts`. The defect is that there are two
sources of truth for user-facing role names, not that either is broken.

**Why it wasn't fixed in #85:** that PR is a bugfix for a Role column rendering raw `org_admin`.
Changing which words a patient-facing invite screen shows is a **copy decision**, not a bugfix, and
it belongs to whoever owns the wording — silently rewording an invite screen inside a typing PR is
exactly the kind of unreviewed change `CLAUDE.md` §6 exists to prevent.

**Done when:** one `roleLabel` remains, in `lib/utils.ts`, with the labels chosen deliberately
(including which of "Org Admin" / "Organization Admin" is the product's word), `SetPasswordForm`
imports it, and the title-case fallback for unknown roles is kept or dropped on purpose rather than
by accident.

### FLAG-216 — `POST /patients/` returns no identifiers, so the HCL-ID handout cannot be built

> 🔴 **DISPROVEN 2026-08-28 by @Bastoh — the handout CAN be built, and this is now the blocker it
> claimed to be, in reverse.** Recorded here rather than rewritten, because the reasoning is worth
> keeping and the entry is in @Qeeyat's range. **@Qeeyat: this unblocks the D4 item you deliberately
> did not build.**
>
> Backend **closed #137 with no code change**: *"this already works today."* `PatientViewSet.create`
> does not serialise its response with `PatientCreateSerializer` — it re-serialises the saved row with
> `PatientDetailSerializer`, which carries both fields. **The patient is nested, not top-level:**
>
> ```json
> { "message": "Patient registered successfully",
>   "patient": { "id": "…", "healthclouda_id": "HCL-…", … } }
> ```
>
> So the desk reads **`response.patient.healthclouda_id`**. Reading the top level gives `undefined` —
> which looks exactly like "the API doesn't return it".
>
> 🪤 **Why we got it wrong, and why nobody should feel silly about it:** the flag was derived from the
> live schema, which documents the 201 as `PatientCreate` — 19 fields, no identifiers. That is the
> **request** serializer echoed into the response slot. The schema is wrong; the endpoint is right.
>
> 🎯 **Third time today.** `?date=` on the receptionist endpoints was undocumented and *worked*
> (FLAG-213 / PR #94); the `/patients/` role matrix is documented **only** in prose; and here the
> documented response shape is simply not the one returned. **The schema is a lead, never a verdict.**
>
> ⚠️ **Not re-verified live by me, deliberately.** Confirming it means `POST`ing a real patient into
> the seed data @Qeeyat is testing against — her own reasoning for declining, and it still holds. The
> backend verified it on `api-dev` (`201, created HCL-5WO6SE`), which is good enough to act on and
> cheap to confirm the next time someone registers a patient legitimately.
>
> **Still open, and it is the only thing left of this flag:** the frontend does not yet read the
> nested field, so the HCL-ID handout remains unbuilt. That is a D4 follow-up, not a backend gap.
**Severity:** P1 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN — filed upstream
**Found:** 2026-08-24, verifying D4 against the live schema before building

The 201 response to `POST /api/v1/patients/` is the `PatientCreate` serializer: 19 fields and
**no `id`, no `healthclouda_id`**. Read from the component directly, not inferred from an example.

Registering a patient and reading them their HealthClouda ID is the point of the front-desk flow.
It cannot be done, and there is no fallback: without `id` we cannot even follow up with
`GET /patients/{id}/`, and `send-portal-invite` needs that same `patient_id`.

**⚠️ The available workaround was deliberately refused.** We could search for the patient just
created and take the first result. Two patients registered with the same name minutes apart are
indistinguishable that way, and handing someone the **wrong HealthClouda ID** in an EHR attaches
their records to another person — invisibly, at a reception desk, with no error anywhere. A gap the
receptionist can see is safer than a guess they cannot.

**What was built instead:** registration works and says plainly that the ID is not available yet,
with a one-click search for the patient by name. The receptionist gets the ID from the search
result, where it is unambiguous because they can see who they picked.

**Filed:** backend [#137](https://github.com/HealthClouda/healthclouda-backend/issues/137), which
also asks whether the *"email optional, phone required when email omitted"* rule exists —
`PatientCreateRequest` marks only `first_name`/`last_name` required, so if that rule lives in
`validate()` our form cannot mirror it and the receptionist meets it as a 400 after submitting.

**Done when:** the 201 carries `id` and `healthclouda_id`, the registration screen shows the ID
directly, and the "search for them instead" notice is deleted.

---

### FLAG-217 — This API documents permissions and query params in prose, not in the schema fields
**Severity:** P2 · **Area:** Backend contract / process · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-24, reading the live schema for D4

Two discoveries that change how we should read `/api/v1/schema/`, both the opposite of what our own
flags asserted.

**1. `/api/v1/schema/` needs no authentication.** An unauthenticated GET returns 200 and the full
125-path document. Both devs have deferred contract questions believing a token was required —
@Qeeyat did it on PR #86 the same night this was found. **Only live *data* needs auth. Shapes,
params and required fields never did.**

**2. Some endpoints DO document their role permissions — in the `description` string.** The patients
viewset spells it out verbatim:

```
Permissions:
- VIEW (GET): All staff members
- CREATE (POST): SUPERADMIN, RECEPTIONIST only
- UPDATE (PUT/PATCH):
    - SUPERADMIN, ORG_ADMIN: all fields
    - RECEPTIONIST: contact info only
    - DOCTOR, NURSE: medical info only
- DELETE: SUPERADMIN, ORG_ADMIN only
```

This is exactly what FLAG-209 and FLAG-211 say the schema "never" exposes. It is not never — it is
**12 operations across 6 paths**, all of them prose. D4's contact-edit and registration permissions
were both settled from that block rather than by guessing or by POSTing at shared seed data.

**Params hide in the same place.** `/receptionist/appointments/` declares no parameters and its
description says `GET: appointments (?date=&doctor_id=&status=)`. `/ward/admissions/` declares none
and documents `status`, `ward_id`, `patient_id`. Given that inventing query params is a known bug
class here (DRF ignores unknown params silently), **the descriptions are load-bearing and must be
read** — they are frequently the only place a param is written down.

**Where it does NOT help:** `/ward/admissions/` POST documents no permissions, so FLAG-211's actual
question — may a nurse admit? — is still open. Checked, not assumed.

**Done when:** `ONBOARDING.md` and the contract-seam section of `CLAUDE.md` say to read the schema
**description** as well as the parameters, and FLAG-209/211's "the schema never exposes roles"
wording is narrowed to "unless the description says so — check first."

---

### FLAG-218 — Every receptionist write endpoint documents an empty request body
**Severity:** P1 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-24, scoping D4

`POST /receptionist/check-ins/` (check a patient in), `POST /receptionist/appointments/` (book), and
`PATCH /receptionist/check-ins/{id}/` (call / complete / no-show) all carry **no `requestBody` in
the schema at all** — they are hand-rolled APIViews whose descriptions name the *action* but never
the payload. `PATCH /patients/{id}/` is the same: role rules in prose, no documented body.

FLAG-213 captured the **GET** shapes for these endpoints live, but not the write shapes, so there is
no second source either.

**Consequence for D4:** checking a patient in and booking an appointment — two things a receptionist
does constantly — **were not built**, because building them means inventing a request body and
discovering the truth from 400s in front of a patient. Everything D4 *did* ship is backed by either
the schema or a live capture.

What shipped instead: the queue and appointment list read correctly, are filterable by the params
the descriptions document, and doctor assignment (whose body was already known and working) is
unchanged.

**Done when:** the three write bodies are documented — ideally in the schema, otherwise captured
live against a disposable record with @Bastoh's agreement — and check-in creation plus appointment
booking are built. **This is the largest remaining gap in D4** and should be the first thing settled
after backend #137.

### FLAG-219 — Create endpoints return their input back without an `id`, twice now
**Severity:** P2 · **Area:** Backend contract · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-24, building D5 episode create — the second endpoint with this shape in one night

`POST /api/v1/episodes/` returns `EpisodeCreate`, which is the request echoed back:

```
patient, episode_type, chief_complaint, diagnosis, prescribed_drugs,
patient_instructions, vitals, clinical_notes, treatment_plan
```

**No `id`.** So having created an episode we cannot link to it, cannot attach anything to it, and
cannot confirm which record we made — only refetch the list and hope to recognise it.

This is the **same shape as FLAG-216** (`POST /patients/` returning no `id`/`healthclouda_id`), and
two instances in two different apps is a serializer convention, not an oversight in one place.
Filed separately from #137 only because that issue is specifically about the HCL-ID handout; **if
the backend fixes the convention rather than the endpoint, both close together.**

**Impact is lower here than in FLAG-216** and worth saying so plainly: a doctor who has just started
an episode is looking at the patient in front of them, so refetching the list is a mild annoyance.
Handing a patient the wrong HealthClouda ID is not. Same defect, very different blast radius.

**Worth checking before filing more:** whether `POST /referrals/`, `POST /ward/admissions/` and the
other creates share it. Not swept yet.

**Done when:** create responses carry `id`, or the convention is confirmed deliberate and we stop
expecting it.

---

### FLAG-220 — Referral accept/decline moved to ORG_ADMIN, and the doctor-namespaced route is a trap

> ✅ **The capability gap is closed 2026-08-28 (@Bastoh)** — Org Admin now has a **Referrals** page
> with accept/decline. The flag stays open until that PR merges; the *trap* it documents is permanent
> and should not be deleted.
>
> Built against the **generic** `/referrals/<id>/accept/` and `/decline/`, which the schema fully
> specifies, rather than the `/doctor/`-namespaced twins that carry the same ORG_ADMIN rule.
>
> **Contract, read live 2026-08-28:** `ReferralResponseRequest` requires **`response_notes`** on both
> actions; `create_episode`, `chief_complaint` and `diagnosis` are optional and only sent when an
> episode is actually being opened. The submit button stays disabled until notes exist, because a
> missing required field would be a guaranteed 400 in front of a waiting patient.
>
> 🪤 **Two schema errors found on this endpoint, and the type is captured, not derived.**
> `GET /referrals/received/` is documented as returning a single `ReferralDetail` (28 fields). It
> actually returns a **DRF envelope** whose items carry **14** — the list serializer is a subset, and
> `response_notes` / `responded_by` / the clinical fields are detail-only. Do not "tidy" `OrgReferral`
> against the schema.
>
> 🔴 **The action buttons gate by EXCLUSION, and that is deliberate.** The schema documents **no status
> enum for referrals**, and the seeded data only ever showed `ACCEPTED` and `DECLINED` — so the name of
> the pending state is **unverified**. Listing it would mean inventing an enum member, which is exactly
> the FLAG-004 bug class, and a wrong guess would hide the buttons on precisely the rows that need
> them — failing silently. Anything not already resolved is therefore actionable.
>
> ⚠️ **Not exercised end to end against `api-dev`.** Both seeded received-referrals are already
> resolved, so no row in real data currently offers the buttons, and confirming a real accept would
> mutate shared seed data (and create an episode). The test fixture uses a deliberately unfamiliar
> status to prove the gating works for a value we have never seen.
**Severity:** P1 · **Area:** Backend contract / authorisation · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-24, re-reading Swagger before D5 writes — exactly as the sprint plan instructed

The change the sprint plan warned about (*"referral workflow becomes ORG_ADMIN-managed ~20 Aug —
re-read Swagger first, don't build deep"*) **has landed.** From the live schema, verbatim:

> **Authorisation: the receiving organisation's ORGANIZATION_ADMIN only** (FLAG-220) — a doctor can
> no longer self-accept. On accept, a receiving-org Episode is created and the referral is forwarded
> to that org's on-duty doctors.

**🪤 The trap:** the endpoints are still namespaced under `/doctor/`.

```
PATCH /api/v1/doctor/referrals/{id}/accept/
PATCH /api/v1/doctor/referrals/{id}/decline/
```

Their own descriptions say they are the **ORG_ADMIN's** capacity confirmation. So a path that reads
`/doctor/…` requires a role that is not the doctor, and anyone scanning path names to decide what
belongs on the doctor dashboard will get it exactly backwards. There are also two parallel surfaces
(`/referrals/{id}/accept/` POST vs `/doctor/referrals/{id}/accept/` PATCH) with **different verbs**
for the same action.

**Consequence, and why this flag is worth its length:** D5's sprint row lists "referral
accept/decline" as doctor work. Building it would have shipped a button that 403s every time — an
affordance a doctor can neither use nor understand, on a dashboard the backend tests next week. The
doctor's Referrals page is read-only today and **must stay that way**; a test now pins that
(`referral accept/decline is NOT the doctor's to make`).

**Where it belongs instead:** **D2 Org Admin.** The receiving org's admin needs an incoming-referrals
queue with accept/decline, and nothing in D2 covers it — this is currently a hole in the product,
not just a misplaced button.

**Done when:** the sprint plan's D5 row no longer lists referral accept/decline as doctor work, D2
gains the ORG_ADMIN referral queue, and — ideally — the backend is asked why an ORG_ADMIN-only
action lives under `/doctor/`.

---

### FLAG-223 — Three Patient endpoints return bare arrays; the dashboard reads `.results` from all three
**Severity:** P1 · **Area:** Contract / Patient dashboard · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-30, auditing the Patient dashboard against the live schema

The Patient dashboard has **never been rendered by anyone** — FLAG-210 means patients cannot sign
in, so nothing in it has ever been seen against real data. Audited against the live schema instead.

`/patients/me/appointments/`, `/patients/me/notifications/` and `/patients/me/access-requests/` are
each documented as a **bare array**, not a DRF paginated envelope:

```
/api/v1/patients/me/appointments/     ARRAY of PatientAppointment
/api/v1/patients/me/notifications/    ARRAY of PatientNotification
/api/v1/patients/me/access-requests/  ARRAY of PatientAccessRequest
```

`PatientDashboard.tsx` reads `.results` off all three:

```ts
const upcoming   = apptData?.results ?? [];   // :54
const notifs     = notifData?.results ?? [];  // :55
const accessList = arData?.results ?? [];     // :258
usePaginatedList<PatientAppointment>(path);   // :192 — also assumes {count, results}
```

On a bare array `.results` is `undefined`, so every one of them falls through to `?? []` and the
panel renders its **empty state**. That is the Overview appointments panel, the Overview
notifications panel, the whole Appointments page, and the Access tab — i.e. most of the dashboard,
showing "No appointments" to a patient who has them.

⚠️ **The schema does distinguish the two shapes**, which is why I trust it here: `/patients/`,
`/ward/beds/` and `/org/` all carry `PaginatedXList` refs in the same document. These three
deliberately do not.

🪤 **Something already saw this.** Line 255 types referrals as `Paginated<Referral> | Referral[]`
and unwraps both — someone hit an array there live and hedged at that one call site instead of
checking its four neighbours. A hedge is evidence about the endpoints next to it.

**Not yet confirmed live** — confirming needs a patient token, and patients cannot sign in
(FLAG-210), so this is schema-level evidence only. ⚠️ FLAG-216 is precedent that this schema can be
wrong about a *response* shape, so verify before rewriting all four call sites.

**Also unresolved:** `/referrals/my-referrals/` documents its 200 as a **single `ReferralDetail`
object**, which matches neither branch of the hedge above. Three different shapes across five
patient endpoints.

**Done when:** each of the four call sites is confirmed against a live patient response and unwraps
the shape that endpoint actually returns, with a test per shape.

---

### FLAG-224 — The patient "Requested By" column reads a field that does not exist on their serializer
**Severity:** P1 · **Area:** Contract / Consent · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-30, same audit

`PatientDashboard.tsx:274` renders the Access Requests table first column from `ar.staff_name`.
The patient-scoped serializer has no such field:

```
PatientAccessRequest: id, organization_name, reason, status, created_at
```

`staff_name` is optional on our shared `AccessRequest` type (`types/dashboard.ts:501`), which is the
org-admin shape — so TypeScript is satisfied and the column silently renders an em dash on every row.

**Why this is P1 and not cosmetic.** This is the screen where a patient sees *who asked to read
their medical records* and decides whether to allow it. Rendering a dash in that column does not
degrade a nice-to-have; it removes the identity from a consent decision while still presenting the
decision as informed. `organization_name` — the field the backend actually sends, and arguably the
more meaningful answer, since access is granted to an organisation — is right there and unused.

**Same class as FLAG-222**, found the same way: a type permissive enough to hide the mismatch. Two
in one week says the shared-type-across-roles pattern is the bug generator, not the individual field.

**Done when:** the column renders `organization_name`, and a test asserts the requesting
organisation appears — asserted positively, not as "not an em dash" (the FLAG-221 lesson).

---

### FLAG-225 — No dashboard stats endpoint in the entire API documents a response body
**Severity:** P1 · **Area:** Contract / Schema · **Owner:** @Qeeyat (frontend) · **Status:** ✅ **RESOLVED 2026-09-03 by backend #161** — verified against the live schema 2026-09-04, see the note at the end of this entry
**Found:** 2026-08-30, generalising from FLAG-222

FLAG-222 (three of four Superadmin stat cards read fields the API has never returned) is not a
one-off. Every stats/dashboard endpoint in the live schema — **eleven of them** — documents a `200`
with **no response body at all**:

```
/doctor/dashboard/stats/        /nurse/dashboard/stats/       /org-admin/dashboard/stats/
/receptionist/dashboard/stats/  /patients/me/dashboard/       /superadmin/dashboard/
/superadmin/stats/              /doctor/my-patients/          /nurse/my-patients/
/nurse/wards/overview/          /org-admin/wards/overview/
```

So **the stat tiles on all six dashboards are unverifiable from the schema**, by construction. Every
`*DashboardData` / `*Stats` interface in `types/dashboard.ts` is a guess that happens to have been
right, or has not been caught yet. Three of the four dashboards anyone has looked at carried a
contract bug; this flag is why that hit rate is not bad luck.

It also explains the shape of the whole audit trail: **the schema cannot answer the one question the
tiles depend on, so only live capture can.** FLAG-217 established that this API documents contracts
in prose; this is the same gap at the place it costs most.

**Backend #158** already asks for three missing Superadmin stats fields. That is the instance. The
class — *publish response serializers for the stats endpoints* — needs its own ask.

**Done when:** the stats endpoints document their response serializers in `/api/v1/schema/`, or —
failing that — every stat tile in the app has a live-captured payload recorded next to its type, per
role, with the capture date.


> ✅ **RESOLVED by backend #161, merged 2026-09-03. Verified against the live schema 2026-09-04** —
> re-fetched and parsed here, not taken from the PR:
>
> ```
> /api/v1/doctor/dashboard/stats/        HAS BODY   → DoctorDashboardStats
> /api/v1/nurse/dashboard/stats/         HAS BODY   → NurseDashboardStats
> /api/v1/org-admin/dashboard/stats/     HAS BODY   → OrgAdminDashboardStats
> /api/v1/receptionist/dashboard/stats/  HAS BODY   → ReceptionistDashboardStats
> /api/v1/patients/me/dashboard/         HAS BODY   → PatientDashboard
> /api/v1/superadmin/dashboard/          HAS BODY   → SuperadminDashboardStats
> /api/v1/superadmin/stats/              HAS BODY   → SystemStats
> ```
>
> **Seven for seven.** The sentence this flag is named for is no longer true.
>
> 🎯 **It immediately paid for itself twice, on the same day.**
> - It **confirmed [[FLAG-227]] from a second, independent source**: `DoctorDashboardStats` publishes
>   `todays_appointments` (not `appointments_today`) and carries **no `active_prescriptions`** — the
>   phantom field, absent exactly as the live capture said.
> - It **found [[FLAG-231]] on a dashboard nobody can log into.** Two of four Patient tiles read
>   fields `PatientDashboard` does not publish. That check was impossible the day before this landed,
>   and it needed no credentials.
>
> ✅ It also **cleared Nurse from a third source**: `NurseDashboardStats` publishes exactly the eleven
> fields `NurseStats` declares, matching the live capture taken the same day.
>
> ⚠️ **Do not read this as "the schema can now be trusted."** Two limits, both live:
> 1. **[[FLAG-554]] (backend)** — six nested `SerializerMethodField`s in this same batch publish as
>    `string` where the value is an integer or an object. **A published wrong type is more dangerous
>    than a documented absence**, because absence makes a consumer go and measure, and that measuring
>    is what caught FLAG-222 and FLAG-227. Confidence removes the reason to check.
> 2. **This closes the *stats* class only.** The wider count — of the 84 GETs documenting a `200`,
>    48 documented no body — was measured across the whole API on 2026-09-01. Only these seven paths
>    are known to have changed.
>
> **So the rule stands: the schema is a lead, not a verdict.** What changed is that the lead now
> exists for stats endpoints, and a *presence* check against it is cheap and does not need a token —
> which is exactly how FLAG-231 was found.
---

### FLAG-226 — ~~`?my=true` on `/episodes/` is undocumented, and if it is ignored the patient sees other patients episodes~~ → ✅ RESOLVED, not a leak
**Severity:** ~~P1, P0 if unscoped~~ none: the episode list is patient-scoped · **Area:** Security / PHI ·
**Owner:** @Qeeyat · **Status:** ✅ **RESOLVED 2026-11-16 — not a leak** (see the resolution at the end)
**Found:** 2026-08-30, same audit

The patient "My Health Records" page fetches:

```ts
usePaginatedList<Episode>(ENDPOINTS.EPISODES + '?my=true');   // PatientDashboard.tsx:143
```

`/api/v1/episodes/` documents exactly three query params — `ordering`, `page`, `search`. **`my` is
not one of them.** This repo recurring bug class is precisely that DRF ignores unknown params
silently (`CLAUDE.md` §5), and the FLAG-205 correction says absence from the schema justifies
verifying, never concluding — so this is not yet a finding of fact.

**But the two outcomes are very far apart:**

- If the backend scopes `/episodes/` to `request.user` anyway, `?my=true` is dead weight — harmless,
  delete it.
- If it does not, a logged-in patient own health-records page renders **other patients episodes**,
  each row carrying a chief complaint. That is a cross-patient PHI leak on the one screen a patient
  is guaranteed to open, and it would have shipped looking like a working page.

**This is the FLAG-221 lesson pointed forwards.** That flag recorded a test that was green while PHI
leaked, because it asserted the layer rather than the property. Here nothing is asserted at all: the
Patient dashboard has never been rendered, so no test and no human has ever seen this response.

⚠️ **Do not "fix" this by deleting the param.** If the endpoint is unscoped, removing `?my=true`
changes nothing and destroys the evidence that prompted the check.

**Done when:** `GET /episodes/` is captured live with a patient token and it is recorded here
whether the response is user-scoped — and if it is not, the page moves to a patient-scoped endpoint
and a test asserts no foreign patient id appears in the rendered rows.

**Resolution (@Bastoh, 2026-11-16): the first outcome.** Backend source on both `develop` and `staging`
limits a patient's episode list to their own episodes, whatever the query string says. **In-app probe on
api-dev, 16 Nov:** a request through the deployed app as a seeded patient (the only one on dev with a
login and episodes; login forced, so not through a token or the edge), with and without `?my=true`,
inside a rolled-back transaction. Returned episode ids were exactly the patient's own (0 foreign, 0
missing); 49 other patients' episodes were in the database. Not yet captured on staging. Left: deleting the dead `?my=true` is an optional
tidy, not a fix.


---

*Last updated 2026-08-30. FLAG-223/224/225/226 raised 2026-08-30, auditing the Patient dashboard against the live schema — the first time anything in it had been checked, since FLAG-210 means it has never been rendered. FLAG-225 is the generalisation of FLAG-222 and the reason this audit was worth running: the schema documents no response body for any of the eleven stats endpoints, so no stat tile on any dashboard is verifiable without live capture.*

*Earlier history: last updated 2026-08-19. Flags 001–009 raised from the 2026-08-08 codebase survey. FLAG-200 raised
2026-08-10 (Qeeyat's first session). FLAG-010 and FLAG-011 raised 2026-08-12; FLAG-002 partially
fixed by PR #65. FLAG-201/202/203/204 raised 2026-08-13, reviewing PR #69. FLAG-012 raised 2026-08-13
reviewing PR #73. FLAG-205/206 raised 2026-08-14/15, building D1 Superadmin pages (PR #76, merged
2026-08-17) — **FLAG-205 is partly disproven, see the correction in its entry**. FLAG-207/208/209
raised 2026-08-17, building D2 Org Admin (PR #78, merged 2026-08-19) — FLAG-207 fixed same PR.
**FLAG-013/014/015 raised 2026-08-17 reviewing PRs #76/#77/#78 — numbered in @Bastoh's range, owned
by @Qeeyat** (see the note under the range table). FLAG-013 and FLAG-014 were **swapped on
2026-08-19** so that `page_size` is 013, matching three in-code comments already merged on `develop`
— see the numbering note on FLAG-013. FLAG-211/212 raised 2026-08-19, building D3 Nurse.
FLAG-215 raised 2026-08-24, fixing the Role column for PR #85. FLAG-211 was **narrowed** the same
night (see the note inside it): its claim that the schema documents no parameters held for the
doctor endpoints and was wrongly generalised to the whole API. FLAG-219/220 raised 2026-08-24, re-reading Swagger before the D5 write workflows — FLAG-220 is the referral authorisation change the sprint plan told us to check for, and it had landed. FLAG-216/217/218 raised 2026-08-24, verifying D4 against the live schema BEFORE building it — which is how all three were found rather than shipped.*

> 🔁 **The numbering rule bit again, in the third distinct way.** FLAG-016 (patient sign-in, PR #83)
> was renumbered to **FLAG-210** on merge, into @Qeeyat's range. A D3 branch cut before that merge
> then added its own "FLAG-210", and the collision only surfaced when the two files met. So the rule
> now has three cases, not two: an unmerged PR reserves numbers · a **review comment** reserves
> numbers · and a flag that gets **renumbered on merge** silently invalidates any branch that was
> cut while it held its old number. Before numbering: check `develop` **and** open PRs **and**
> whether anything you filed has since been renumbered.


> ⚠️ **FLAG-011 is still OPEN — do not read `HANDOFF.md` as saying otherwise.** Its "Cleared on
> merge" line reads *"FLAG-011 token contrast — PR #68"*, which looks like a fix. PR #68 was
> **docs-only**: it *logged* this flag. The failing token values are unchanged and still live.
> FLAG-014 and FLAG-015 are the same underlying problem at other call sites — fix the tokens once,
> across all three, and re-measure.

---

### FLAG-221 — Tests assert the layer, not the property — and one of them was green on a live PHI leak
**Severity:** P2 (process) · **Area:** Testing / process · **Owner:** @Qeeyat · **Status:** 🟡 two
instances fixed, one open
**Found:** 2026-08-29, while fixing FLAG-203

A test can be green, well-named, and carefully written, and still say nothing about the property it
appears to protect — because it asserts the **layer it can reach** rather than **what the user
gets**. This is not hypothetical here: it is how FLAG-203 shipped a PHI leak past a passing suite,
and it currently hides a session bug in an unmerged PR.

**Instance 1 — the test that asserted the bug (fixed).** `NurseDashboard.test.tsx` checked only that
the small-screen notice was *rendered*, with the note *"the md: breakpoint is a media query JSDOM
cannot evaluate, so visibility is not assertable here."* Every word of that was true, and it is
exactly what hid the problem: with a CSS-only gate, the notice **and the entire dashboard** were both
in the DOM. The test passed on a build that shipped patient records to phones. **The honest question
was never "is the notice rendered" — it is "did any PHI leave the server."** It now asserts
`dataGetMock` was never called.

**Instance 2 — a control that nothing defended (fixed).** The gate is one opt-in prop
(`smallScreenGateFor`) on five dashboard components, and only Nurse had any test naming it. Measured
rather than assumed: deleting `smallScreenGateFor="Doctor"` from `DoctorDashboard` outright left the
suite at **161/161 green**. A PHI control could be removed by a one-line edit with no signal.
`src/components/dashboard/small-screen-gate.test.tsx` now covers all five; re-running the same
mutation fails exactly one test.

**Instance 3 — OPEN, and it matters this week.** `middleware.test.ts:45` is named *"lets a dashboard
nav through when ONLY the refresh cookie is present"* and asserts middleware does not redirect. PR
**#99** breaks precisely that invariant for the user — the new page-level gate reads only the access
token, which expires hourly, so the user is bounced to signin with six days of refresh token left.
**That test stays green, because #99 does not touch `middleware.ts` at all** (verified: zero
middleware files in its diff). Middleware still "lets it through"; the page then throws it out. The
test covers a layer; nobody covers the composition.

> 🎯 **The generalisation worth keeping:** every one of these tests is *correct about its own layer*.
> The failure is scope — the property that matters spans two layers (CSS + mount, middleware + page,
> server render + client fetch), and no test in this repo spans two layers. **A green suite means the
> code matches its tests; it has never meant the code matches its contract.** @Qeeyat wrote almost
> exactly that during Gate 1 about the six fixture tests; this is the same sentence with a different
> cause, so it is worth stating as a standing rule rather than rediscovering a third time.

**The technique that found 2 and 3, which is cheap enough to make routine:** break the control on
purpose and run the suite. If it stays green, the control is undefended. It took about two minutes
per probe and needs no tooling. Worth doing for every item in `SECURITY_BASELINE.md` §2 before beta —
a control with no failing test is a claim, not a control.

**Done when:**
- [x] Instance 1 — nurse test asserts the fetch, not the render (PR #106)
- [x] Instance 2 — all five staff dashboards assert the gate (PR #106)
- [ ] Instance 3 — a test that spans middleware **and** the page gate, so "an expired access token
      with a live refresh token keeps the session" is asserted end to end rather than per layer.
      Belongs with #99's fix, not in a separate PR.
- [ ] Run the mutation probe against each control claimed in `SECURITY_BASELINE.md` §2 and record
      which ones have a test that actually fails when they are removed.

---

### FLAG-222 — Three of four Superadmin stat cards read fields the API has never returned
> 🔴 **Understated — see [[FLAG-232]] (2026-09-05).** This counted *tiles*. The **interface** is worse: **5 of 6 `SuperadminStats` fields are phantom**, only `total_users` survives, and the endpoint publishes **11 fields nothing renders** — including eight `*_trend` / `*_trend_up` values that pair a delta with a direction, i.e. exactly what `StatCard`'s `delta` prop was built for. **The backend has been sending superadmin trend data all along.**
**Severity:** P1 · **Area:** Backend contract / D1 · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-08-29, the first time anyone rendered this dashboard in a browser

`SuperadminStats` is typed against fields `/superadmin/dashboard/` does not send. Measured live on
`api-dev` as `superadmin`, 29 Aug:

```
GET /api/v1/superadmin/dashboard/  -> 200
{ "total_users": 17, "total_orgs": 3, "monthly_revenue": 0, "active_records": 18,
  "users_trend": null, "users_trend_up": null, "orgs_trend": null, "orgs_trend_up": null,
  "revenue_trend": null, "revenue_trend_up": null, "records_trend": null, "records_trend_up": null }
```

| Card | Reads | Exists? | Renders |
|---|---|---|---|
| Total Users | `total_users` | ✅ | **17** |
| Organisations | `total_organizations` | ❌ — it is `total_orgs` | **—** |
| Active Orgs | `active_organizations` | ❌ **no such field at all** | **—** |
| Total Patients | `total_patients` | ❌ — nearest is `active_records` | **—** |

🪤 **On screen this is visibly absurd and nobody saw it:** the "Organisations" tile reads **—** while
the "Recent Organisations" table **directly beneath it lists three organisations**. Screenshot in
PR #106's thread.

**Why the schema could not have caught it:** `/superadmin/dashboard/` documents `200: No response
body` (FLAG-218 class) and its description merely *claims* *"Returns flat dashboard stats matching
the frontend contract."* That sentence is the only contract, and it is false. **A description is
evidence about intent, not about shape.**

**Why 155 green tests did not catch it:** the fixtures assert our own `SuperadminStats` type, so
they agree with the code and never with the API. This is [[FLAG-221]] a fourth time, and Gate 1 said
it in September's words already — *"green means the code matches the fixtures, nothing more."* It is
also the **same bug class as the merged D2 fix (#85, Org Admin) and NURSE-1** — third dashboard, same
cause.

⚠️ **Do NOT map these by name-similarity — two of the three are genuinely unresolvable today:**

- `total_orgs` → **Organisations** is exact and safe.
- **Active Orgs** has *no* corresponding field. It cannot be shown truthfully without one.
- **Total Patients**: `active_records: 18` is **not** a patient count — the seed has 21+ patients
  across orgs. "Records" and "patients" are different nouns and guessing they are the same is how
  this class of bug started. Renaming the read to `active_records` would replace a visible gap with
  an invisible wrong number, which is strictly worse on a dashboard someone makes decisions from.

## The full sweep — it was never only Superadmin

Every dashboard stats endpoint measured live 2026-08-29, comparing our declared type against the
payload:

| Dashboard | We read but the API does NOT send | Verdict |
|---|---|---|
| **Superadmin** | `total_organizations`, `active_organizations`, `total_patients` | 🔴 3 of 4 tiles blank |
| **Doctor** | `appointments_today`, `active_prescriptions` | 🔴 2 of 4 tiles blank |
| Org Admin | — | ✅ clean |
| Receptionist | — | ✅ clean |
| Nurse / Patient | not measured — no credentials; patients still cannot sign in (FLAG-210) | ⏳ |

**Org Admin and Receptionist are clean because #85 and #94 captured their payloads live before
building.** The two broken ones were typed from assumption. That is the whole difference.

**And a third instance in the same dashboard, found by looking at it:** the doctor Episodes table
read `ep.created_at` for its "Opened" column. `/doctor/episodes/` sends **`episode_start`** —
there is no `created_at` — so every row rendered `—`.

## What was fixed, and what could not be

✅ **Fixed, exact and verified:** `total_orgs` (= 3, matches `/org/` count) · `todays_appointments`
(same two words, other order) · `episode_start`.

❌ **Could not be fixed without the backend**, and deliberately not guessed:

- **`active_organizations`** — no such field, and `/org/?is_active=` is **silently ignored**
  (measured: `true` → 3, `false` → 3, unfiltered → 3). Counting `is_active` over the list would
  read page 1 only (FLAG-013) — the ward-board cap bug again.
- **`total_patients`** — `active_records` is **not** it: 18 versus `/patients/` count **30**.
- **`active_prescriptions`** — no candidate field. `/doctor/prescriptions/` does carry
  `count: 10`, but reading it means pulling ~20 prescription records — PHI — into a page that
  displays none of them, to render one integer. That contradicts the FLAG-203 argument and was not
  done.

Those three tiles now show real fields under the backend's own names (**Active Records**,
**Admissions Under Care**) or were removed, rather than rendering `—` forever. **Filed upstream: backend [#158](https://github.com/HealthClouda/healthclouda-backend/issues/158).**

**Done when:**
- [x] `total_orgs` wired to the Organisations tile.
- [ ] An `api-request` filed for a real `active_organizations` and a real patient count — or the two
      tiles are removed rather than shown permanently blank.
      → **2026-09-27 (@Bastoh):** both fields landed (backend issue #158, closed 26 Sep). The tiles
      are restored under **FLAG-051**.
- [ ] A test that fails against the **captured** payload above rather than against our own type.

---

### FLAG-227 — Two Doctor stat tiles read fields `/doctor/dashboard/stats/` does not return
**Severity:** P1 · **Area:** Contract / Doctor dashboard · **Owner:** @Qeeyat · **Status:** ✅ CLOSED — #109
**Found:** 2026-08-31, first T5 render of the Doctor dashboard (`e2e/design/roles.spec.ts`)

The **fourth** dashboard with this bug — after Org Admin (#85), Nurse (NURSE-1) and Superadmin
([[FLAG-222]]). Found the first time anyone rendered the Doctor dashboard in a browser, which is
exactly what Gate 2 predicted would happen.

**Captured live, 2026-08-31**, `GET /doctor/dashboard/stats/` as `doctor@demo.test` against
`api-dev` — the payload, not the schema, which documents `200: No response body` ([[FLAG-225]]):

```json
{"todays_appointments":0,"active_episodes":14,"patients_in_queue":0,
 "pending_referrals":0,"admissions_under_care":2,"completed_episodes_this_week":0}
```

`DoctorDashboard.tsx:268-271` reads:

| Tile | Component reads | In payload? |
|---|---|---|
| Active Episodes | `active_episodes` | ✅ |
| **Appointments Today** | `appointments_today` | ❌ — the field is **`todays_appointments`** |
| Pending Referrals | `pending_referrals` | ✅ |
| **Prescriptions** | `active_prescriptions` | ❌ — **no equivalent field exists at all** |

⚠️ **These two are not the same problem and must not be fixed the same way.**

- **Appointments Today** is a straight rename — `appointments_today` → `todays_appointments`. Safe.
- **Prescriptions** has **no corresponding field in the payload**. There is nothing to rename it to.
  Per the [[FLAG-222]] reasoning, do **not** point it at a plausible-looking neighbour: mapping it to
  `completed_episodes_this_week` or `admissions_under_care` would replace a visible gap with an
  invisible wrong number on a screen a clinician makes decisions from. It needs an `api-request` for
  a real prescriptions count, or the tile comes out.

**Three fields the backend sends and nothing renders:** `patients_in_queue`,
`admissions_under_care`, `completed_episodes_this_week`. Worth a design look — `admissions_under_care: 2`
is real clinical information currently thrown away.

**Why the unit suite is green:** `DoctorDashboard.test.tsx` fixtures assert our own `DoctorStats`
interface, so they agree with the component and never with the API. [[FLAG-221]], a fifth time.

**Fixed by #109.** `todays_appointments` is now wired to the Appointments Today tile, and the dead
"Prescriptions" tile (`active_prescriptions`, never sent) was replaced with "Admissions Under Care"
(`admissions_under_care`, genuinely returned) rather than being pointed at a plausible neighbour.
`knownStatBug: 'FLAG-227'` and the stale `tiles` entry have been removed from the doctor entry in
`e2e/design/roles.spec.ts`, so that test now runs for real instead of being inverted by `test.fail()`.

**Done when:**
- [x] `todays_appointments` wired to the Appointments Today tile.
- [ ] An `api-request` filed for a prescriptions count — or the tile removed rather than shown blank.
      *(Descoped: #109 removed the tile rather than filing the count. Left open as a product ask, not
      a defect.)*
- [x] `knownStatBug` deleted from the doctor entry in `e2e/design/roles.spec.ts`, and that test passes.
- [x] ~~The two remaining unverified dashboards — **Nurse and Patient** — rendered the same way.~~
      **Nurse: done 2026-09-04 and it is CLEAN** — the first dashboard whose stats interface matches
      the live payload exactly. All four tiles carry real values; `NurseStats`' eleven fields are
      eleven for eleven against `GET /nurse/dashboard/stats/`. **The streak was four of six, not
      five of six.** (The run did find [[FLAG-212]] worsening and raised [[FLAG-229]] — just not
      this bug class.)
- [ ] **Patient (DASH-6) is still unrendered — it is now the only one.** It is *reachable* since
      #100, but no `E2E_PATIENT_EMAIL` / `E2E_PATIENT_PASSWORD` exists, so it remains the one
      dashboard nobody has ever seen. It is wired into `roles.spec.ts` and skips cleanly; it renders
      the moment credentials land. **This is now the single cheapest unverified thing in the repo.**
---

### FLAG-233 — Under load the suite mints a false RED (5s timeout, ~24 tests) and, worse, a false GREEN (workers fail to start, files silently skipped)
**Severity:** ~~P2~~ **P1** (raised 2026-09-05 — it is the whole suite, not one test) · **Area:** Test reliability · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-09-05, while verifying an unrelated change and having to prove the failure was not mine

`src/app/dashboard-gate.test.tsx` → *"redirects when the cookie claims DOCTOR but the server says
NURSE"* fails with `Error: Test timed out in 5000ms` on a full-suite run, and **passes in isolation
in 2.3s**. Reproduced on **clean `develop`** (`109fbd0`): **210 passed / 1 failed**, same test, so it
is not caused by any open branch.

> 🔴 **Re-measured 2026-09-05 (later the same day) — this is NOT one flaky test. It is the suite's
> default timeout, and on a loaded machine it fails about two dozen.** Measured on the same checkout,
> minutes apart:
>
> ```
> npm test                          28 failed | 183 passed   (24 x "Test timed out in 5000ms")
> npx vitest run --testTimeout=30000   211 passed | 0 failed
> ```
>
> **Every failure was the timeout; none was an assertion.** So the suite is green and the 5s default
> is simply too tight for it on this hardware — dynamic `await import()` of Next route modules is the
> expensive part, and `dashboard-gate.test.tsx` is only the first to cross the line.
>
> 🪤 **This is the trap, not the flake.** A run that reports `28 failed` reads as a catastrophic
> regression, and the honest cost is real: it took a clean-`develop` run and a construction argument
> (the branch changes **no** `src/` file, and vitest only includes `src/**`) to be sure it was not
> mine. **Anyone who sees a big red number here should re-run with `--testTimeout=30000` before
> believing it.**
>
> That also raises the severity of the fix choice: a **global** `testTimeout` in `vitest.config.ts`
> now looks like the *right* answer rather than the weak one, because the problem is not one slow
> test. It should still be paired with hoisting the dynamic imports, so the number does not just get
> bigger next time.

**Why it is slow:** the test does `await import('./[slug]/doctor/page')` inside the case. That pulls
a Next server component and its whole import graph through the transform pipeline at assertion time,
against vitest's **5s default** `testTimeout`. Under parallel workers on a loaded machine it does not
finish.

🔴 **Why it matters more than an ordinary flake.** This is the RED-first test from #99 that proves a
**tampered `hc_user` cookie cannot escalate role** — the control for **FLAG-001 / A5**, the one item
the sprint plan marks *must close before PHI*. A guard that fails intermittently for reasons having
nothing to do with the property it guards is one people learn to re-run rather than read. That is the
same habit [[FLAG-228]] describes, on a more important test.

⚠️ **It also cost real time today.** A full-suite run on a feature branch showed this failing, and
because that branch touches `DoctorDashboard` — which is in this test's import graph — it looked like
a plausible regression. Ruling it out meant checking out `develop` and re-running the whole suite.

> 🔴 **Escalated 2026-09-08 (@Qeeyat) — under load it stops being a timeout and becomes a SILENT
> PARTIAL RUN, which is worse.** Measured today while running `npm run lint` and the suite at the same
> time on this machine:
>
> ```
> Test Files  17 passed (17)
>      Tests  248 passed (248)
>     Errors  7 errors        <- [vitest-pool]: Failed to start threads worker for <file>
> ```
>
> **There are 24 test files. Seven never ran.** Their workers timed out *starting*, so the files were
> never scheduled — and the `Test Files` line counts only what ran, so **a run that skipped 29% of the
> suite reports `17 passed (17)` and reads as complete.** The only sign is the `Errors` line, which is
> above the summary and easy to scroll past. Re-run alone, minutes later, same checkout: **24 files,
> 282 passed, exit 0.**
>
> 🪤 **This is the opposite trap from the one above and it is the dangerous direction.** The 5s timeout
> mints a **false red**, which is loud and gets investigated. This mints a **false green** — the exact
> shape this repo already has one of (a required-checks tick with no checks behind it, [[FLAG-230]]),
> and the shape [[FLAG-221]] is about.
>
> ⚠️ **Two things I did NOT measure, said plainly rather than assumed:** whether `vitest` itself exits
> non-zero in that state (my command piped to `tail`, so the exit code I saw was `tail`'s — a
> measurement artifact of mine, not a finding), and whether it reproduces on a CI runner, which is far
> less contended than this laptop. **Both are worth one deliberate check before anyone trusts a green
> local run**, and the first is cheap: run it unpiped and read `$?`.
>
> 📌 It also gets worse from today: `dashboard-gate.matrix.test.tsx` adds **58** more dynamic-import
> cases to the same file class this flag names as the expensive one.

**Done when** — one of:
- [ ] The dynamic `await import(...)` is hoisted out of the test body, so module resolution is not
      inside the timed region.
- [ ] An explicit per-test timeout, or a global `testTimeout` in `vitest.config.ts` sized for
      dynamic-import cases. **A global bump is the weaker fix** — it hides the next slow test too.
- [ ] Either way, **run the full suite three times and confirm it is green three times.** A single
      green run is exactly what this flag is about.

---

### FLAG-228 — A Google Fonts fetch inside `npm run build` can turn any CI run red
**Severity:** P3 · **Area:** CI / Build · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-09-03, reviewing why PR #120 showed a failing check

`next/font/google` fetches the font files **at build time**, so `npm run build` makes a live call to
`fonts.googleapis.com`. On PR #120 that call failed on the runner and the build died:

```
##[error]The build failed, but NOT on the A4 fail-loud guard.
NextFontError: Failed to fetch `Lato` from Google Fonts.
```

The job that failed is **"Build fails loud without a tier URL"** — the A4 guard, which exists to prove
the build *refuses* to run without `NEXT_PUBLIC_API_URL`. It is a network flake, nothing to do with
#120's diff, and the job's own error line says so. Re-running the workflow clears it.

**Why it is worth a flag rather than a shrug:**

1. **It is indistinguishable from a real failure at a glance.** A red X on a PR is the one signal a
   reviewer is meant to trust, and #116 has just made CI a gate. A check that fails randomly teaches
   people to merge past red — the exact habit FLAG-370's permanently-red check was called out for.
2. **It will hit the A4 guard specifically and repeatedly**, because that job is the one that runs a
   full build with no cached font.
3. **It is our only build-time dependency on a third-party host**, which is also an A2-shaped concern:
   the build reaches out to a domain we do not control.

**Done when:** the fonts are self-hosted (`next/font/local` with the `.woff2` committed, which is the
documented fix and removes the network call entirely), **or** the CI build step retries once on a
`NextFontError`. Self-hosting is the better answer — it also removes a render-blocking third-party
request from every page load.

> 📌 **Second sighting, 2026-09-04 — and this one was reproduced locally, which narrows the cause.**
> `npm run build` from a clean `.next` died with the identical `NextFontError`. Immediately after,
> the host was fine:
>
> ```
> curl https://fonts.googleapis.com/css2?family=Lato:wght@400   → 200 in 1.33s
> npm run build (retried, no other change)                      → green, middleware 35.8 kB
> ```
>
> **So it is not an outage and not a DNS failure** — the host was reachable a second either side of
> the failure. That leaves a transient refusal (rate limiting or a connection reset under load) as
> the likely cause, which matters for the fix: **a "check the host is up" retry guard would not have
> caught this**, because the host *was* up. Only removing the build-time network call does.
>
> It also confirms the flag is **not CI-specific** — it fails on a developer's machine, where it
> presents as "my build is broken" rather than "the runner flaked", and there is no job log naming
> the cause. That is the more expensive version of this bug.

---

### FLAG-229 — The T5 harness photographs only the landing state, so every write workflow is unrendered
**Severity:** P2 · **Area:** Test coverage / design verification · **Owner:** @Qeeyat · **Status:** OPEN
**Found:** 2026-09-04, rendering the Nurse dashboard (DASH-3) for the first time

`e2e/design/roles.spec.ts` clicks each sidebar nav item and screenshots what appears. Anything
behind a *second* interaction — a row action, a selection, a modal, a slide panel — is never
rendered, by anyone, at any point in our process.

**The Nurse dashboard is where this stops being theoretical.** Recording vitals is the one write
workflow a nurse has, and `RecordVitalsForm` only mounts after a patient is picked from the Vitals
picker. So the T5 baseline `nurse-vitals-desktop` is a screenshot of an **empty "Select a patient"
panel**, and the form itself — 8 numeric inputs with live backend validation bounds, a notes field,
a submit that `PATCH`es real clinical data — has still never been looked at. The dashboard reads as
verified because four pages are green.

This generalises to every role:

| Never rendered | Where |
|---|---|
| Record-vitals form (8 inputs + notes + submit) | Nurse → Vitals, after selecting a patient |
| Every `SlidePanel` / `Modal` | staff invite, episode create, access review, … |
| Every row action | "Record vitals", suspend/activate, assign doctor |
| Pagination beyond page 1 | seed data fits on one page everywhere |
| The `error` and `empty` states | `docs/DESIGN-VERIFICATION.md` §3 asks for all three; the harness captures one |

🔑 **Why this is P2 and not a nice-to-have.** The stat-tile check exists because a *live render* is
the only layer that can see a field the backend never sent ([[FLAG-222]], [[FLAG-227]],
[[FLAG-221]]). That argument does not stop at the landing state — a form binding a field the API
does not accept, or a panel reading a key off a serialiser that renamed it, is the **same bug class
in the half of the UI the harness cannot see.** We have been reasoning as though a green harness
covered a dashboard. It covers a dashboard's front page.

⚠️ **`docs/DESIGN-VERIFICATION.md` already warns not to read a green run as "the dashboards are
verified" — but only about the roles with no credentials.** The same sentence needs to say it about
the pages we *do* run.

**Not fixed here, deliberately.** Extending the harness into interaction states is real design work
(what to click, what to mask, how not to `PATCH` seed data from a screenshot test — a write workflow
test that actually submits would mutate `api-dev`, which is precisely what [[FLAG-216]] refused).
That is its own PR, not a rider on the one that first rendered Nurse.

**Done when:**
- [ ] A decision on read-only vs. mutating interaction coverage — a form can be *opened* and
      screenshotted without submitting, which gets most of the value with none of the writes.
- [ ] At minimum the Nurse record-vitals form and one `SlidePanel` rendered and baselined.
- [ ] The empty and error states captured deliberately rather than incidentally.
- [ ] `docs/DESIGN-VERIFICATION.md`'s "what is NOT covered" table says *landing states only*.

---

### FLAG-230 — Stacked PRs never run CI, and the repo's safe-merge pattern is exactly what stacks them
**Severity:** P2 · **Area:** CI / process · **Owner:** @Bastoh (repo settings + workflow) · **Status:** ✅ **RESOLVED with #212 (w3-b6; settings 2026-10-29, workflow 2026-11-16)**: the three jobs (`tsc + tests + build`, `Lint`, `Build fails loud without a tier URL`) are required status checks in ruleset 11328360, and `ci.yml` runs on every PR whatever its base, **including on a retarget** (`edited`), so a stacked child is re-tested against `develop` instead of keeping its parent-based green. `HANDOFF.md`'s stacking note is corrected in the same PR. ⚠️ Two limits: stacks opened before #212 merged still carry the old trigger until rebased onto `develop`; and since 2026-11-16 the ruleset has one PR-only bypass actor, for whom the required checks are discipline, not enforcement.
**Found:** 2026-09-04, opening #128 onto a stack parent and noticing it had no checks at all

`ci.yml` triggers on `pull_request: branches: [develop, staging, main]`. **A PR whose base is
another feature branch matches none of those, so none of the three jobs run** — not `verify`, not
`lint`, not `tier-guard`. `gh pr checks` reports "no checks reported", which is easy to read as
"nothing has run yet" rather than "nothing will ever run".

**Measured on merged PRs, 2026-09-04** — every stacked child in the repo's history:

| PR | Base now | CI jobs that ran |
|---|---|---|
| **#100** patient portal (stacked on #99, merged 3 Sep) | `develop` (retargeted) | **none** — Vercel only |
| **#117** B7 coverage (stacked on #116) | `develop` (retargeted) | **none** — Vercel only |
| **#119** session log (stacked on #113) | `develop` (retargeted) | **none** — Vercel only |
| **#124** session log (stacked on #122, still open) | a docs branch | **none** — Vercel only |

🔑 **Retargeting does not save it.** When the parent merges, GitHub moves the child's base to
`develop` — but a base change fires `pull_request` with action `edited`, and the default activity
types for that event are `opened`, `synchronize` and `reopened`. So the workflow does not run on the
retarget, and unless someone pushes another commit afterwards **the child merges into `develop`
having never been checked.** That is what the table above shows: all three are on `develop` now, and
none of them ever ran a job.

🔴 **Why this is worse than it sounds.** `HANDOFF.md` teaches stacking as *the* safe pattern —
"merge the parent as a merge commit, **without `--delete-branch`**", evidenced twice (#116→#117,
#99→#100) after `--delete-branch` closed a stacked child. That guidance is correct and should stay.
But it means **the repo's recommended workflow is also the one that skips CI**, and the two facts
have never been stated next to each other. #100 — the patient portal, merged two days before real
PHI — is a stacked PR that no CI job ever saw.

Compounding: ruleset 11328360 carries **no required status checks** (FLAG-006's remaining half), so
nothing notices the absence. A required check would at least have blocked on "Expected — waiting for
status to be reported".

**Done when** — one of:
- [x] `ci.yml` also triggers on `pull_request: branches: ['**']` (simplest; runs CI on every PR
      regardless of base), **or** adds `types: [opened, synchronize, reopened, edited]` so a
      retarget re-runs it. The first is the more honest fix — it checks the child *before* it is
      retargeted, not after.
- [x] Required status checks are added to the ruleset, so a PR with no checks cannot merge silently.
- [x] `HANDOFF.md`'s stacking guidance says out loud that a stacked child gets no CI until it is
      retargeted **and** pushed to.

---

### FLAG-231 — Two Patient stat tiles read fields `/patients/me/dashboard/` does not return
**Severity:** P1 · **Area:** Contract / Patient dashboard · **Owner:** @Qeeyat · **Status:** ✅ CLOSED — #109
**Found:** 2026-09-04, from the **newly published schema** — not from a render, because nobody can render this dashboard yet

The **fifth** dashboard with this bug, after Org Admin (#85), Nurse (NURSE-1), Superadmin
([[FLAG-222]]) and Doctor ([[FLAG-227]]). **The count is now five of six, not four of six** — and
DASH-6 is the one nobody has ever looked at.

🎯 **This was found without credentials, and that is the point.** Backend **#161** (merged 2026-09-03)
published response bodies for all seven dashboard/stats endpoints, closing the [[FLAG-225]] class.
`GET /api/v1/patients/me/dashboard/` now `$ref`s a complete `PatientDashboard` component:

```
required: active_episodes, active_instructions, active_prescriptions, completed_episodes,
          current_admission, last_visit_date, last_visit_organization, organizations_visited,
          total_episodes, unread_notifications
```

`PatientDashboard.tsx:70-73` reads:

| Tile | Component reads | Published? |
|---|---|---|
| **Upcoming Appts** | `upcoming_appointments` | ❌ **not in the component** |
| Active Episodes | `active_episodes` | ✅ |
| **Access Requests** | `pending_access_requests` | ❌ **not in the component** |
| Notifications | `unread_notifications` | ✅ |

**Nothing appointment-shaped or access-request-shaped is published on this endpoint at all** — the
two missing names have no near neighbour to be a rename of. Per the [[FLAG-222]] reasoning, do
**not** point them at a plausible-looking field: this is a screen a patient reads their own care
from, and an invisible wrong number is worse than a visible gap.

⚠️ **Two tiles will render `—`** the moment anyone signs in, because `StatCard` renders
`{value ?? '—'}`. `Notifications` is masked by `?? 0` in the component and would show `0` even if the
field vanished — worth noting as a second, quieter instance of the same class.

`src/types/dashboard.ts:72-77` declares the wrong interface:

```ts
export interface PatientDashboardData {
  upcoming_appointments: number;      // ❌ never sent
  active_episodes: number;            // ✅
  pending_access_requests: number;    // ❌ never sent
  unread_notifications?: number;      // ✅
}
```

**Seven published fields nothing renders:** `total_episodes`, `completed_episodes`,
`last_visit_date`, `last_visit_organization`, `current_admission`, `active_prescriptions`,
`organizations_visited`. 🎯 **`current_admission` and `active_prescriptions` are real clinical
information being thrown away** on the patient's own portal — and note `active_prescriptions` **does**
exist here, while [[FLAG-227]]'s doctor-side `active_prescriptions` does not. There is a
prescriptions concept; it is published on the patient endpoint and nowhere else.

⚠️ **Evidence standard — read this before acting.** This is **schema evidence, not a live capture**,
and `CLAUDE.md` is explicit that the schema is a lead and not a verdict. Three things make it strong
anyway: the component is newly generated from the view's own serializer, its `required` list is
complete rather than partial, and the two names are absent entirely rather than mistyped.
[[FLAG-554]] (backend) warns that six nested fields in this batch publish as `string` where the value
is an integer or object — **that is a wrong *type*, not a wrong *presence***, so it does not weaken
this finding. **Still: confirm against a live payload the first time a patient token exists.**

**Fixed by #109, mostly.** `PatientDashboardData` was re-typed to drop `upcoming_appointments` and
`pending_access_requests`. "Upcoming Appts" survives on a genuine value — `apptData.count` from the
scheduled-appointments fetch the page already makes, not the stats endpoint — so it needed no rename
inside `PatientDashboardData` at all. "Access Requests" was removed outright rather than repointed;
the tile row is now three, not four. `knownStatBug: 'FLAG-231'` and the stale `tiles` entries have
been removed from `e2e/design/roles.spec.ts`.
⚠️ **Follow-up, not a blocker to closure:** the fix has not yet been confirmed against a live patient
token (nobody could sign in as one when #109 shipped either) — it rests on the same schema evidence
this flag was raised from, not a live capture. Worth doing once patient credentials exist; not a
reason to reopen this entry.

**Done when:**
- [ ] A live capture as a real patient confirms (or refutes) the fix, once patient credentials exist.
      *(Follow-up only — see note above.)*
- [x] `PatientDashboardData` is re-typed from the published schema — **not from the fixture**, which is
      how this class survives a green unit suite ([[FLAG-221]]).
- [x] The two tiles are repointed at real fields (Upcoming Appts) or removed (Access Requests) rather
      than shown blank.
- [x] `knownStatBug` deleted from the patient entry in `e2e/design/roles.spec.ts`, and that test passes.

---

### FLAG-232 — The complete stat-contract audit: 9 phantom fields across 3 dashboards, and 23 published fields nothing renders
**Severity:** P1 · **Area:** Contract / all dashboards · **Owner:** @Qeeyat · **Status:** 🟡 MOSTLY CLOSED — #109 (merged 2026-09-07) fixed all 9 phantom-field reads; the unused-field design call and the CI-job item remain open
**Found:** 2026-09-05, first full audit of every stats interface against the published schema

This is the **parent measurement** for [[FLAG-222]], [[FLAG-227]] and [[FLAG-231]]. Until 2026-09-03
it could not be taken: the schema documented `200: No response body` for every stats endpoint
([[FLAG-225]]), so each dashboard had to be caught one at a time by rendering it, which needed
credentials per role. **Backend #161 published the response bodies, so the whole class can now be
measured in one pass, for free, with no credentials and no logins.**

Every `*Stats` / `*DashboardData` interface in `src/types/dashboard.ts` parsed from source and diffed
against the component its endpoint actually `$ref`s. Schema fetched 2026-09-05 10:14Z.

| Dashboard | Interface | Fields matching | Verdict |
|---|---|---|---|
| **DASH-1 Superadmin** | `SuperadminStats` | **1 / 6** | 🔴 **5 phantom** · 11 published-unused |
| DASH-2 Org Admin | `OrgAdminStats` | 6 / 6 | ✅ clean |
| DASH-3 Nurse | `NurseStats` | 11 / 11 | ✅ clean |
| DASH-4 Receptionist | `ReceptionistStats` | 13 / 13 | ✅ clean |
| **DASH-5 Doctor** | `DoctorStats` | 2 / 4 | 🔴 **2 phantom** · 4 published-unused |
| **DASH-6 Patient** | `PatientDashboardData` | 2 / 4 | 🔴 **2 phantom** · 8 published-unused |

**9 phantom fields. 3 dashboards. 23 published fields nothing renders.**

#### 🔴 Superadmin is far worse than [[FLAG-222]] recorded

FLAG-222 counted **3 of 4 stat tiles**. The *interface* is **5 of 6 fields phantom** — only
`total_users` survives:

```
we read      : total_organizations, active_organizations, total_patients,
               new_orgs_this_month, total_staff          ← none published
API publishes: total_orgs, active_records, monthly_revenue, total_users,
               users_trend, users_trend_up, orgs_trend, orgs_trend_up,
               revenue_trend, revenue_trend_up, records_trend, records_trend_up
```

🎯 **The eight `*_trend` / `*_trend_up` fields are a designed feature nobody knew existed.** They pair
a delta with a direction — exactly what `StatCard`'s `delta` prop renders. The backend has been
sending trend data for the superadmin dashboard the whole time and the UI has never read one.

#### The other two, confirmed from a second source

- **Doctor** — `appointments_today` ❌ (published as **`todays_appointments`**, a straight rename) and
  `active_prescriptions` ❌ with **no equivalent published**. Exactly [[FLAG-227]].
- **Patient** — `upcoming_appointments` ❌ and `pending_access_requests` ❌, nothing
  appointment- or access-shaped published. Exactly [[FLAG-231]].

⚠️ **`active_prescriptions` exists on `PatientDashboard` but not on `DoctorDashboardStats`.** So there
is a prescriptions concept; it is published on the patient endpoint only. That is a **backend scope
question, not a rename** — do not point the Doctor tile at the patient field.

#### 📌 Correcting a number I put into five files yesterday

I wrote *"five of seven"*. **There are six dashboards; seven is the number of stats endpoints**
(superadmin has two). Corrected everywhere. The accurate statement:

> **Five of the six dashboards have carried this bug at some point** — Org Admin (fixed in #85), Nurse
> (fixed in NURSE-1), Superadmin, Doctor, Patient. **Three still carry it today.** Receptionist is the
> only dashboard never affected.

**Done when:**
- [x] `SuperadminStats`, `DoctorStats` and `PatientDashboardData` are re-typed from these components,
      and each tile bound to a field that exists — or removed rather than shown blank. #109: Superadmin
      dropped the "Active Organisations" and "Total Patients" phantom tiles and now shows Total Users /
      Organisations / Active Records, all real; Doctor and Patient fixed per [[FLAG-227]]/[[FLAG-231]].
- [ ] A decision on the 23 unused fields. The superadmin `*_trend` set and the patient's
      `current_admission` / `active_prescriptions` / `active_instructions` are **real information
      currently discarded**; the rest may be genuinely unwanted. This is a **design call**, still open —
      #109 fixed presence, not the "should we show more" question.
- [x] An `api-request` for a doctor-side prescriptions count, or the Doctor tile comes out. #109 removed
      the tile rather than filing the request — same descope noted on [[FLAG-227]].
- [ ] ⚠️ **Confirm against live payloads before shipping the retype.** Per backend [[FLAG-554]] six
      nested fields in this batch publish with the wrong *type*. This audit checks **presence**, which
      is what the phantom-field bug is about — but a published type is not yet trustworthy. Still open:
      #109 fixed presence from the schema, not a live-payload type check.
- [ ] The audit re-runnable: it is ~60 lines and should live in the repo so this cannot silently
      regress. Candidate for a CI job once [[FLAG-230]] is fixed. Still open.

---

### FLAG-040 — A DOCTOR can POST an admission but cannot read a single bed, so a doctor-side admit UI cannot be built as designed
**Severity:** P3 · **Area:** Ward / Admissions · **Owner:** @Bastoh · **Status:** ✅ **UI HALF CLOSED 2026-09-15** — the read/discharge half; the admit-picker half stays open, see below
**Found:** 2026-09-11, building WARD-1 (the admissions write path)

> ✅ **2026-09-15 — the "no doctor-side bed/ward picker has been built" half is now half-answered.**
> `DoctorDashboard.tsx` gained an Admissions page (`GET /ward/admissions/?mine=true&status=ACTIVE`) so
> a doctor can READ their own admitted patients' bed/ward — the exact capability this flag's
> `CanManageWard` fix unblocked but nothing used until now. Backend #207 (the `?mine=true` filter /
> `admissions_for_doctor()` contract) merged to backend `develop` 2026-09-15 — see the withdrawn
> FLAG-043 below (renumbered from FLAG-241) for the process lesson from checking that too casually the
> first time. **Still genuinely open regardless:** admitting a NEW patient from the doctor side (a bed
> **picker** for `POST /ward/admissions/`) was explicitly out of scope for this build (see FLAG-042
> below, which this same PR closes) — `RequestAdmissionPanel` still posts to
> `/ward/admission-requests/`, not `/ward/admissions/` directly, and still omits `requested_ward`.
> Leave this flag open for that half.

> ✅ **2026-09-14 — re-verified against `apps/core/permissions.py` directly.** `CanManageWard.has_permission` now reads `request.user.role in ['NURSE', 'RECEPTIONIST', 'ORGANIZATION_ADMIN', 'DOCTOR']` for `SAFE_METHODS`, and the class docstring names this flag explicitly ("FLAG-040: … This grants DOCTOR the read half only"). `GET /ward/beds/` no longer 403s for a DOCTOR token. The blocker below is gone; **no doctor-side bed/ward picker has been built to use it** — that remains open as a UI gap, not a permission gap, and is out of scope for this branch. A doctor ordering an admission (`RequestAdmissionPanel`, `DoctorDashboard.tsx`) still omits `requested_ward` deliberately — that choice no longer needs to be structural, but changing it is new UI work, not a flag fix.

⚠️ **Numbered out of sequence on purpose.** At the time this was written, two other unmerged PRs
(#130, #137) had each independently minted `FLAG-027`, `FLAG-028`, `FLAG-029` for unrelated findings
— this repo has no per-dev number ranges enforced by tooling, only the table above. Rather than risk
a third collision, this one starts at 040, inside @Bastoh's 001–199 range but clear of everything in
flight. 027–039 remain free for whichever of #130/#137 merges first to keep its numbers; nothing was
skipped that needs backfilling.

`apps/core/permissions.py` defines two *different* permission classes for what reads as one
capability — "manage a ward admission":

```python
class CanManageWard(permissions.BasePermission):
    # VIEW (GET): NURSE, RECEPTIONIST, ORG_ADMIN, SUPERADMIN
    # DOCTOR, PATIENT: No access
    ...

class CanManageAdmissions(permissions.BasePermission):
    # VIEW (GET): DOCTOR, NURSE, ORG_ADMIN, SUPERADMIN
    # CREATE / discharge / transfer: DOCTOR, NURSE, SUPERADMIN
```

`BedViewSet` (`GET /ward/beds/`, the only endpoint that lists which beds are free) is gated by
`CanManageWard`, **not** `CanManageAdmissions`. So a DOCTOR is authorized to `POST /ward/admissions/`
— `patient`/`episode`/`bed`/`admission_reason` — but has no way to discover a valid `bed` id: `GET
/ward/beds/` 403s for a DOCTOR token, and no other endpoint publishes bed availability. The two
permission classes agree on NURSE, ORG_ADMIN and SUPERADMIN; DOCTOR is the one role each grants a
different half of the same workflow.

**Consequence for this PR:** the admit UI in `NurseDashboard.tsx` is the only one built. A doctor
picking a bed from a select populated by their own `GET /ward/beds/` call would 403 on page load, not
on submit — worth catching here rather than after building the screen. `DoctorDashboard.tsx`'s
"Admissions Under Care" stat tile is deliberately non-interactive for the same reason (see its inline
comment, dated 2026-08-29, which independently reached "no admissions page exists" without knowing
why one couldn't exist as designed).

**Done when:** a product/backend decision is made — either `BedViewSet`'s GET is opened to DOCTOR (the
smaller change, and consistent with `CanManageAdmissions` already trusting a DOCTOR to admit), or the
frontend is told DOCTOR admits are intentionally nurse-mediated and the tile stays inert. Cross-Lane
Ask filed in `HANDOFF.md` rather than guessed at here.

> ✅ **FLAG-041 dropped from this branch, 2026-09-14 — superseded by #145 (merged first).** This PR
> had independently minted its own FLAG-041 for the same finding (`attending_doctor` missing from
> `GET /nurse/my-patients/`), per the numbering note on the OTHER FLAG-041 entry earlier in this
> file. Per @Qeeyat's review of #142: *"If #145 merges first, drop this PR's FLAG-041 entry and its
> Cross-Lane row — the backend ask is no longer needed."* #145 solved it a different way than either
> FLAG-041 write-up proposed — not a new field, but `useAttendingDoctors()` fetching the SAME data
> off `GET /ward/admissions/`, which already carried it — so nothing here needs reconciling
> additively; the finding is simply closed. This entry also described `ReassignDoctorPanel` naming
> the new doctor in a toast as the ephemeral workaround; that panel has since been removed from the
> nurse dashboard entirely (see the FLAG-042 pointer below and #139's own fix), so there is nothing
> left here to reconcile either way.

### FLAG-042 — an against-medical-advice discharge cannot be completed from this frontend at all, by anyone
**Severity:** P2 · **Area:** Ward / Admissions · **Owner:** @Bastoh · **Status:** ✅ **CLOSED 2026-09-15**
**Found:** 2026-09-13, reconciling `fix/admissions-medical-answers-ui` (#142) against backend PR #190

> ✅ **2026-09-15 — the doctor admissions page closes this.** `DoctorDashboard.tsx` now has an
> Admissions page (`GET /ward/admissions/?mine=true&status=ACTIVE`) with its own `DischargePanel`,
> reachable from NAV and from the (now-clickable) "Admissions Under Care" stat tile. Unlike
> `NurseDashboard.tsx`'s copy, AGAINST_MEDICAL_ADVICE is **not** blocked here — the panel only ever
> renders for a signed-in DOCTOR, and `discharge_patient()` (apps/ward/services.py) role-gates that
> outcome to exactly that role, so the account submitting this form is always a valid signer. Verified
> live against backend source, not the schema: `AdmissionViewSet.discharge` (apps/ward/views.py) wraps
> every `ValueError` — including the wrong-signer-role case — as a flat `{'error': str(exc)}`, never a
> `details` dict, so the doctor-side panel reads the message directly rather than reusing
> `NurseDashboard`'s `details.field` reader, which would not match this shape. Tests: `WARD-DOC-
> ADMISSIONS` in `DoctorDashboard.test.tsx`, including a positive control that submits
> AGAINST_MEDICAL_ADVICE and asserts the outcome reaches the backend with no `witnessed_by`/`reason`
> key. **Reassigning the attending doctor (`/reassign-doctor/`) was left out of this build** — in
> scope for the flag this closes, but not asked for; the endpoint exists and is DOCTOR-permitted, so a
> follow-up can add a "Reassign" action to the same table without a backend change.

Backend PR #190 drops the `witnessed_by` column outright (`ward/migrations/0008_remove_witnessed_by_
medical_answers.py`) and does not replace it with a submittable field. Confirmed from the task's own
brief on `discharge_patient()`: the AMA signer is now **the acting user**, role-gated to DOCTOR for
`AGAINST_MEDICAL_ADVICE` only — the same "attest via the acting user" precedent as FLAG-272. There is
nothing left in the request body for a form to collect.

That is fine in principle, except: **`ADMISSION_DISCHARGE` (`POST /ward/admissions/{id}/discharge/`) is
only ever called from `NurseDashboard.tsx`** (grep-verified — no other component references it), and no
doctor-facing discharge screen exists anywhere in this repo. So today, an against-medical-advice
discharge cannot be completed by **anyone** through this frontend: a nurse is blocked client-side by
this PR's fix (see the banner in `DischargePanel`, `NurseDashboard.tsx`), and a doctor has no screen to
attempt it from in the first place.

**Not worked around here.** Building a doctor-side discharge panel is a real feature, out of scope for
what was a field-removal correction — the task explicitly scoped this out ("if it turns into something
large, stop and report instead of building it").

**Done when:** a doctor-facing admissions/discharge surface exists (tracked separately from this flag,
likely alongside whatever answers FLAG-040's doctor-side admit gap — the same missing "doctor manages
their admitted patients" screen would plausibly host both). Until then, an AMA discharge is a workflow
only a doctor can legally perform and only a nurse's screen can currently reach.

### FLAG-044 — a session never ends by itself, and "on duty" is a switch nobody turns off (build 5, frontend half)
**Severity:** P2 · **Area:** Auth / Session · **Owner:** @Bastoh · **Status:** 🔨 **IN FLIGHT** — this PR (#155)
**Raised:** 2026-09-16, owner's build-5 assignment. Backend counterparts: **FLAG-569** (duty) and **FLAG-579** (session) in `healthclouda-backend`.

**On the ward.** A doctor signs in on a shared ward computer on Monday morning and walks away without signing out. Today that session lasts the week, so on Wednesday whoever sits down *is* that doctor, with full access to patient records. Separately, "on duty" is a switch flipped by hand that nothing ever flips back, so referrals are routed to doctors who went home days ago. **Real patient data arrives 2026-10-01.**

**Owner's decisions (2026-09-16), which this half implements:**
- **15 idle minutes** ⇒ signed out **and** off the on-duty list, one mechanism for both.
- **Typing and clicking count as activity.** A clinician writing a 20-minute note must not be signed out when they press Save.
- **12 hours from sign-in** ⇒ signed out however active, so a session cannot carry into the next shift.
- **The duty switch stays, but only takes someone OFF.** On duty = active in the last 15 minutes **and** not manually switched off.

**The backend contract this half is built against** — pinned by the owner before either half started, so the two could be built in parallel. Backend branch `feat/duty-and-session-hardening-569-579`; its PR is linked in #155 once opened.

| | |
|---|---|
| `POST /api/v1/auth/me/heartbeat/` | authenticated, empty body, **204 No Content**; counts as activity; never revives an expired session |
| 401 `code: SESSION_IDLE_EXPIRED` | over 15 minutes idle — on any authenticated request **and** on `POST /auth/refresh/` |
| 401 `code: SESSION_MAX_AGE_EXPIRED` | over 12 hours since sign-in, same surfaces |
| `GET /auth/me/` | `is_on_duty` (same field, now derived) **+ new** `off_duty_override` |
| `POST /auth/me/toggle-duty/` | `{is_on_duty: false}` switches off; `true` clears the override and does **not** by itself put anyone on duty |

⚠️ **This PR must not merge before the backend's**, or the heartbeat 404s and the duty switch reads a field that does not exist.

**Two defects found in review (@Qeeyat, 2026-09-17) and fixed in the same PR — both worth keeping as lessons:**
1. 🟠 **An active clinician could be signed out as "idle" while typing.** The access cookie's `maxAge` equals the access token's hour (FLAG-026), so it lapses on a perfectly healthy session. The heartbeat treated that ordinary 401 as "not my problem — the next data call will refresh". But a clinician typing a long note **makes no data call for minutes**, so every heartbeat after the hour failed silently, the backend judged the session idle, and the first thing they saw was being signed out on Submit — **losing what they had typed, while active throughout.** Fixed by refreshing once through `client-api.ts`'s **single-flight** promise and retrying the heartbeat exactly once. ⚠️ Deliberately **not** refreshed server-side inside the heartbeat route: a second, independent refresh races the client's own, and the backend rotates and blacklists refresh tokens, so the loser of that race is signed out.
2. 🟠 **A crafted `?reason=` crashed the sign-in page.** The message lookup was a plain object indexed by an untrusted query param, so `/signin?reason=__proto__` passed `Object.prototype` to React — *"Objects are not valid as a React child"* — and `?reason=constructor` rendered an empty banner. Anyone could put either in a link to an org's sign-in URL. Fixed with `Object.hasOwn`, reproduced RED first (the test throws that exact React error on the pre-fix code).

🎯 **The load-bearing test is the one that proves a NEGATIVE:** with no interaction, **no heartbeat is sent**, however much time passes. A heartbeat on a timer — or on focus or visibility — would keep an abandoned ward computer signed in forever, recreating the very threat this build closes. `use-heartbeat.test.tsx` carries a deliberately-wrong `TimerBasedHeartbeatProbe` decoy and asserts the *decoy* fires, which is what proves the assertion is capable of failing.

**Done when:** the backend half merges, both halves are verified against each other on `api-dev`, and a clinician can complete a long note without being signed out mid-write.


### FLAG-043 — ❌ WITHDRAWN 2026-09-15: "the `?mine=true` contract was already merged" was a false finding — a working tree is not a branch

⚠️ **Renumbered from FLAG-241 to FLAG-043 on 2026-09-16 (Qeeyat's #150 review).** 241 sits in
@Qeeyat's 200–399 range; @Bastoh's is 001–199. 043 is the next free number in that range, confirmed
against `CODEBASE_FLAGS.md` on `origin/develop` and every open PR branch (#147–#153) as of this
renumbering — the highest number genuinely minted in 001–199 anywhere was FLAG-042.
**Severity:** P4 (process lesson, not a backend defect) · **Area:** Ward / Admissions · **Owner:** @Bastoh · **Status:** ❌ **WITHDRAWN — the underlying claim was wrong**
**Found:** 2026-09-15, building the doctor admissions page (closing FLAG-040/042). **Withdrawn:** same day, caught by the orchestrator.

**The original entry claimed the backend `?mine=true` contract — `admissions_for_doctor()`,
`AdmissionViewSet.get_queryset`'s `?mine=true`, and the `admissions_under_care` tile query — was
already merged on backend `develop`, and that the task's "being built in parallel, not merged" framing
was stale. That claim was false.** What I actually read was **another agent's uncommitted
work-in-progress sitting in the shared backend checkout's working tree** — real files on disk at
`C:\Users\USER\Desktop\healthclouda-backend`, but not committed and not on any branch:

```
git status --short   (that checkout, at the time)
 M apps/patients/doctor_views.py
 M apps/ward/models.py
 M apps/ward/views.py
?? apps/patients/tests/test_admissions_under_care_mine_rule.py
?? apps/ward/tests/test_admissions_mine_filter.py
```

Checked properly (read the branch tip, not the checkout) after the correction:

```
git show origin/develop:apps/ward/models.py | grep -c admissions_for_doctor   -> 0
git show origin/develop:apps/ward/views.py  | grep -c "name='mine'"           -> 0
git show origin/develop:apps/patients/doctor_views.py | grep -c admissions_for_doctor -> 0
```

None of it is on `develop`. The task's brief was correct; my check was wrong.

**The specific mistake, for reuse:** I ran `git log --oneline -- apps/ward/views.py` in that checkout,
took its most recent entry (`7c84fa0`) as "the commit that shipped this", and then ran
`git merge-base --is-ancestor 7c84fa0 HEAD` and read "true" as confirming `?mine=true` was merged.
**That ancestry check was sound and proved nothing about `?mine=true` — `7c84fa0` is PR #201, an
unrelated docstring fix (FLAG-583, "stop publishing internal narrative on the public schema").** It
was merged, so the check correctly said "true" — for the wrong commit. I anchored a real verification
technique to a commit I'd picked by proximity in a log, not by reading its diff, and the fact it
"passed" felt like confirmation instead of prompting a second look. Likewise the FLAG-587 identifier
I cited was the other agent's own **in-progress** flag number, not a shipped one — I copied it out of
an uncommitted docstring without checking whether it existed on any branch.

**The reusable lesson (kept, because it's worth more than the original claim was):** a shared checkout's
working tree can hold another agent's uncommitted change at any time. **`git status`/reading files
directly from a shared checkout is not "the backend" — it is "whatever is on disk in that checkout right
now."** To claim something is merged, check `git show <remote-branch>:<path>` (or `git log
<remote-branch> -- <path>`), never the working tree, and never anchor an ancestry check to a commit
picked by "most recent in the log" without reading what that commit's diff actually contains.

**Corrected status (2026-09-15):** the task's original framing stood at the time — `?mine=true` was
genuinely not merged on backend `develop`, and #150 was correctly held pending that backend PR. No
action was needed from the cross-repo tracker; there was nothing stale to correct.

**Update (2026-09-16):** backend #207 shipped the contract and merged to `develop` the same day this
entry was written (2026-09-15, 14:48) — #150's hold has been lifted and the false "NOT merged" notes
it carried (PR body, FLAG-040, and the in-code comments in `DoctorDashboard.tsx`/`config.ts`) have
been removed. This entry itself stays WITHDRAWN — the finding it records was always about *how* the
false claim was reached, not about the backend's actual state at any one moment.

### FLAG-045 — who may discharge, and discharge summaries people can actually read (build 4, frontend half)
**Severity:** P1 · **Area:** Ward / Discharge · **Owner:** @Bastoh · **Status:** 🔨 **IN FLIGHT** — branch `feat/discharge-outcome-review-and-summaries`
**Raised:** 2026-09-17, owner's build-4 assignment. Backend counterparts: **FLAG-592** (who may discharge) and **FLAG-574** (readable summaries) in `healthclouda-backend`.

**On the ward.** A nurse could send a patient home on her own authority for every outcome except
against-medical-advice — the backend enforced "doctor only" for that one outcome and left
ROUTINE/TRANSFERRED_OUT open to a nurse. Separately, the discharge form has always collected a
discharge summary and never shown it back to anyone, anywhere — not to the doctor, not on the case.

**Owner's decisions (2026-09-17):** ROUTINE / TRANSFERRED_OUT / AGAINST_MEDICAL_ADVICE are doctor-only;
a nurse may still record ABSCONDED and DECEASED on her own authority (both are things found, not
decided, usually at night with no doctor reachable), but both come back `needs_doctor_review` so a
doctor reviews them the next morning. Two kinds of summary, explicitly linked: each ward stay keeps its
own, and the whole case (episode) keeps one that shows its stays' summaries inside it.

**What this half builds** (frontend, against the fixed contract the backend build-4 PR implements):
1. `outcomesAllowedForRole()` in `DischargePanel.tsx` — the single source of which outcomes a role may
   pick, replacing the `canRecordAgainstMedicalAdvice` boolean that let this exact bug happen (a second
   gate living beside the outcome list, checked per-outcome instead of once).
2. A "Pending your review" section on the doctor's Admissions page —
   `GET /ward/admissions/?mine=true&needs_doctor_review=true` (deliberately **no** `status=ACTIVE` —
   these rows are DISCHARGED) — with a `POST .../doctor-review/` action labelled "Confirm death" or
   "Mark reviewed" by outcome.
3. An episode detail panel (new — nothing previously showed a discharge summary anywhere) rendering
   the whole-case `discharge_summary` and each entry in the new `admission_summaries` array.
4. `discharge_summary` now sent on `POST /doctor/episodes/{id}/complete/` — the backend already
   accepted it; nothing sent it before this.

**FLAG-050 (originally written here as "FLAG-046", a number the ward rota took), filed in the same pass — a genuine gap between the fixed contract and this feature's own
ask.** Section A of the contract (build 4) names exactly three fields gained by
`AdmissionListSerializer`/`AdmissionDetailSerializer`: `needs_doctor_review`,
`doctor_reviewed_by_name`, `doctor_reviewed_at`. It does not add `discharge_outcome` or a
discharged-by name to either — verified against `apps/ward/serializers.py` on backend `origin/develop`,
where `discharge_outcome` is write-only (`DischargeSerializer` only) and is not in either serializer's
`Meta.fields`. But the "label the review button by outcome" ask in the same build needs exactly that
field on the pending-reviews list. Built as an optional, tolerant read (`DoctorAdmission.discharge_outcome?`)
that falls back to a generic "Mark reviewed" label when absent, rather than guessing "Confirm death"
wrong — but if the backend build-4 PR does not also add `discharge_outcome` (and ideally a
discharged-by name) to the list/detail serializers, the button will never show "Confirm death" against
a real backend, only in tests that supply the field directly. **Cross-Lane ask:** worth confirming with
whoever is building the backend PR whether this was an intentional omission or a contract-writing gap.

**Done when:** the backend build-4 PR merges, both halves are verified against each other on `api-dev`,
and FLAG-050 is either resolved (the field lands) or explicitly decided against (the label stays generic).

### FLAG-046 — the ward rota: who is on which ward, and who is in charge (build 6, frontend half)
**Severity:** P1 · **Area:** Ward · **Owner:** @Bastoh · **Status:** 🔨 **IN FLIGHT** — branch `feat/ward-rota`
**Raised:** 2026-09-17, owner's build-6 assignment. Backend counterpart built in parallel (contract fixed
2026-09-17, `ward.Shift`; not on `develop` at time of writing).

**On the ward.** There is no nurse-to-ward assignment and no rota anywhere (grep-verified, backend
FLAG-567): nobody can see who is responsible for a ward on a given shift, then or months later, and
ward alerts go to every active nurse in the whole hospital rather than the nurses actually on that ward.

**Owner's decisions (2026-09-17):** the rota NAMES and ROUTES; it never BLOCKS care — any nurse can
still admit, discharge or accept a request, rostered or not. The org admin plans shifts; the nurse
currently in charge can hand over to another nurse on that ward. Shifts carry times and are kept as
HISTORY (ward, nurse, start, end, in-charge), never deleted by the passage of time. "Rostered" means
on the ward — alerts reach rostered nurses regardless of session idle state (build 5's 15-minute rule
governs sessions, not ward alerts).

**Built this half:**
- `WardRotaPanel` (org admin, `src/components/dashboard/org-admin/WardRotaPanel.tsx`) — a ward's full
  shift history (upcoming AND past) with add/edit/remove, wired from a "Manage rota" control on each
  ward card in `OrgAdminDashboard`'s Wards & Beds page.
- `WardOnDutyList` (nurse, `src/components/dashboard/shared/WardOnDutyList.tsx`) — "who's on this ward
  now", queried with `?ward_id=&current=true` (server-side, not a client-side scan of the whole rota),
  the in-charge nurse marked, and a "Hand over" control visible ONLY to the in-charge nurse herself.
- `localDateTimeToISOString` (`src/lib/utils.ts`) — the FLAG-242 lesson (a `datetime-local` input
  carries no timezone) extracted from `DischargePanel`'s `toDischargePayloadValue` into a reusable
  helper, so the rota's add/edit-shift form gets it without touching the discharge code.

**Positive control, per the brief's own warning that this is the likely failure mode:**
`NurseDashboard.test.tsx`'s "positive control" describe block puts a nurse rostered NOWHERE (the
`?current=true` response is empty for her, everywhere) and asserts Discharge, Accept and
Admit Patient/Emergency admission are all still present and enabled. Confirmed this control actually
catches a regression: temporarily gated the Discharge button on a fake condition, watched the control
fail, then reverted.

**Not yet wired:** ward alerts reaching only rostered nurses (that is a backend delivery-routing
change, not a frontend one — nothing in this build's contract exposes an alerts-recipient endpoint to
change), and a doctor-facing view of who is in charge (out of scope per the brief: "wherever a ward is
displayed and it fits naturally" — today that is the two ward-bearing screens, Org Admin and Nurse;
the Doctor dashboard has no ward-level screen at all to add this to).

### FLAG-051 — Three stat tiles removed under FLAG-222 were never put back after the backend added their fields
**Severity:** P3 · **Area:** Superadmin + Doctor dashboards · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — `fix/restore-stat-tiles` (2026-09-27)**
**Raised:** 2026-09-26, closing backend issue #158

FLAG-222 removed three tiles rather than show them blank, because their fields did not exist:
Superadmin *Active Orgs* and *Total Patients*, and Doctor *Prescriptions*. Backend issue #158 asked
for them. All three landed: `active_organizations` and `total_patients` on `/superadmin/dashboard/`,
and `active_prescriptions` on `/doctor/dashboard/stats/` (backend #197). The issue was closed on
26 Sep. The frontend still carried comments saying the fields did not exist, so the tiles never came
back.

**Fix:** the three fields are typed as required (verified in backend source on `develop`) and the
three tiles are back. *Total Patients* reads `total_patients`, never `active_records`, which counts
episodes. *Active Prescriptions* reads the stats payload and opens the Prescriptions page; the
overview still never fetches prescription records to count them. Both grids are now five columns at
`lg`, so no row ends in an empty cell. `e2e/design/roles.spec.ts` lists the Doctor tile.

**Tests:** two, both RED against the previous dashboards. The Superadmin tiles show their own field
values and Total Patients is not `active_records`. The Doctor tile shows the payload's count, makes
no `/doctor/prescriptions/` call from the overview, and navigates on click.

### FLAG-052 — Completing an emergency record without a name locked the nurse's description in as the name
**Severity:** P2 · **Area:** Reception / Patient identity · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — `claude/pr-161-review-7fp39h` (2026-09-27)**
**Raised:** 2026-09-27, @Qeeyat reviewing #164 (review 5332059212)

The completion section had one button, and it always sent `registration_incomplete: false`. After
that, reception cannot change the name (backend FLAG-612). The first-name hint said *"Leave blank
if not known yet"*, which suggested the opposite. There was also a structural problem: reception
could not record contact details or consent without completing the record. So a desk with the
family's phone number and consent, but not yet the name, had two choices: leave consent unrecorded,
or lock "man, ~40, brought in by police" in as the name.

**Fix (owner decision 2026-09-27, options c + a):**
- **"Save details"** sends what is known **without** `registration_incomplete`. The record stays
  incomplete and the name stays writable. The backend already allowed this, and backend #240
  (FLAG-615) pins it with tests.
- **"Complete record"** needs a real first **and** last name, plus a phone or email. The screen says
  which is missing.
- The misleading hint is gone. A name reception already saved is prefilled; the description never
  is. `emergency_admit()` always leaves `last_name` blank, so a non-blank last name marks a real one.

**Tests:** 3 new, all RED against the previous section. Six existing completion tests now fill in a
name before completing.

### FLAG-053 — Searching for a patient in the nurse's emergency panel reloaded the page
**Severity:** P1 · **Area:** Nurse / Emergency admission · **Owner:** @Bastoh · **Status:** ✅ **RESOLVED — `fix/emergency-search-reloads-page` (2026-09-27)**
**Found:** 2026-09-27, re-walking build 2 on `dev.healthclouda.com` after #161 merged.

`EmergencyPatientSearch` was a `<form onSubmit>` rendered **inside** the `<form id="emergency-admit">`.
Nested forms are invalid HTML. In Chromium on the dev tier, pressing Search (or Enter) submitted
natively and navigated to `/demo-clinic/nurse?`, a full reload: the panel closed and the nurse was
back on Overview. So admitting an **existing** patient in an emergency did not work in a real
browser. The walk-in path worked only because it never uses the search. Every unit test passed,
because jsdom does not perform native form submission.

**Fix:** the search is a `role="search"` group with a `type="button"` Search, and Enter is handled on
the input with `preventDefault`. A static scan of `src/components` found no other form nested inside
a form. **Tests:** two, both RED on `develop`: the panel contains no `form form`, and Enter searches
without submitting the admission.

