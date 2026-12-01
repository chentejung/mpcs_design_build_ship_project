# Security pass: Audit Workbench v2

December 1, 2026. Covers the whole repository at `main` (`9b0606f`) plus the fixes below, and the
live Supabase project (Audit Workbench).

Audit Workbench holds clients' trial balances, ledgers and statements, so the main risks are one
team or firm seeing another's data, someone changing evidence after a run, and the AI endpoint
running up cost or leaking data.

## What I checked

### The four checks from the brief

| Check | What I looked at | Result |
| --- | --- | --- |
| Each API route that reads or changes data checks who's signed in | `api/files`, `api/runs/…/workpapers`, `api/suggestions`, `api/invitations`; every server action in `admin/actions.ts`, `engagements/[id]/actions.ts`, `prep-actions.ts` | The server actions and invitations checked. The two download routes and suggestions relied only on row-level security, which returned nothing to a signed-out caller. **Fixed:** all three now check and return 401. |
| Each Supabase table has a grant and row-level security | All 14 tables in `public`, the storage bucket, and every `security definer` function, on the live database | Row-level security was on for all 14 tables, with policies. But no table had its own grant: `anon` and `authenticated` still had Supabase's default ALL, including TRUNCATE, which row-level security doesn't cover. **Fixed:** migration `0011` grants each role only what its policies allow. |
| Keys out of the repository, and a deny rule that keeps agents out of `.env` files | `git grep` and `git log -S` over all history for Anthropic and Supabase secret keys, JWTs and passwords; `.gitignore` | No secrets in the repository or its history. `.env*` is ignored except `.env.example`. **Added:** `.claude/settings.json` denies reading or editing `.env`, `.env.local`, `.env.*.local`, `.env.development`, `.env.production` and `.env.test` (`.env.example` stays readable). |
| If the app calls a model, a rate limit and a token cap | `lib/suggest/claude.ts`, `lib/suggest/handleSuggest.ts`, `api/suggestions/route.ts` | There was a token cap (`max_tokens: 16000`) and at most 200 items per request, but no rate limit and no limit on input size. **Fixed:** 30 model calls per auditor per hour, enforced in the database, plus limits on input size. |

### A fresh review of the whole project

I asked a fresh agent session: *"Review my whole project for security problems. List what you
find, most serious first, and how you'd check each fix."* It read all 10 migrations, every route
and server action, the two places that use the service-role key, the sign-in and email-link flow,
and the local CLI's status server. It also ran `npm audit --omit=dev` (0 vulnerabilities) and the
Supabase security advisor on the live project.

## What I found, most serious first

1. **The AI endpoint had no rate limit or input limits (medium).** Any preparer, or anyone with a
   stolen preparer login, could send roughly 4 MB prompts over and over and spend the Anthropic
   credit. Uploaded client text also reaches the model, so a crafted file could try to steer
   suggestions. That's limited: answers must come from the allowed list, and an auditor confirms
   each one.
2. **The browser could fake where an answer came from (medium for an audit tool).** Preparers
   could write the suggestions cache directly, so they could plant "AI answers" that teammates
   would see as the model's. Mapping rows record where each answer came from (the rules, the AI or
   a person), and that label is sent by the browser. Who confirmed and when were always stamped by
   the database.
3. **No table grants (medium, defence in depth).** See the checks table above.
4. **No security headers (low–medium).** Another site could load the app invisibly in a frame and
   trick a signed-in manager into clicking buttons such as "complete engagement".
5. **The local status server could be read by a malicious website (low–medium, CLI only).**
   `scripts/serve-status.mjs` listens only on 127.0.0.1 but didn't check the Host header. A web page
   that points its own domain at 127.0.0.1 (DNS rebinding) could read the engagement folder while
   the server runs.
6. **Uploads straight to Storage skipped the size and type checks (low).** The 4 MB limit and the
   .xlsx/.docx/.pdf rule only ran in the server action, and the bucket itself had no limits.
7. **Password settings (low).** Leaked-password protection is off on the live project, and a
   password can be changed without signing in again.
8. **Signed-out API calls (low).** See the checks table above.

**Checked and fine:**
- **Public sign-up is off on the live project.** `GET /auth/v1/settings` returns
  `disable_signup: true`, so accounts are invitation-only.
- **The advisor's 5 warnings are intentional.** It flags functions that any signed-in user can call
  (`can_prepare`, `complete_engagement`, `open_engagement`, `prior_year_position`,
  `store_file_version`). Each one checks the caller's role before doing anything.
- **Access rules hold.** Nobody can change their own firm or admin flag, runs are written only by
  the server and can't be changed afterwards, and email-link redirects (`safeNext`) stay on this
  site.
- **Exports and downloads are safe.** Client text is written to the Excel export as plain text, not
  formulas, and the download routes send `attachment` with a cleaned-up filename.

## What I fixed

| # | Fix | Where | How I checked it |
| --- | --- | --- | --- |
| 1 | **Rate limit:** `claim_suggestion_call()` lets each auditor make 30 model calls per hour, counted in `private.suggestion_calls`. Answers served from the cache don't count. A refused call gets a 429 and a message to map by hand. **Input limits:** item text up to 1,000 characters, at most 300 targets of up to 200 characters, and still at most 200 items. **Token cap:** unchanged at 16,000 output tokens. | `0011`, `handleSuggest.ts`, `api/suggestions/route.ts` | Unit tests: an oversized item or too many targets gets a 400 without calling the model; once the allowance is used, the next new question gets a 429 while cached answers still return. Database test: the 31st call in an hour is refused, and a different auditor is still allowed. |
| 2 | The suggestions cache can only be written by the server, after its own permission check. The policy that let preparers insert is dropped. | `0011`, `api/suggestions/route.ts` | Database test: a preparer's direct insert is refused with `42501`; an answer the server stored is readable by the team and not by other teams. |
| 3 | Explicit grants on all 14 tables. Tables created later get no access until their migration grants it. | `0011` | Database tests: a signed-out client gets `42501` on every table, and even the firm admin can't rename the firm or delete clients. |
| 4 | Headers: `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. | `next.config.ts` | `next build && next start`, then `curl -sI /login` shows all four headers. |
| 5 | The status server refuses any Host other than `localhost` or `127.0.0.1`. | `scripts/serve-status.mjs` | `curl -H 'Host: evil.example' …` returns 403; the normal request returns 200; `../../etc/passwd` returns 404. |
| 6 | The bucket rejects objects over 4 MB (`0011`) and accepts only the three file types (`0012`). Uploads are now stored with their real content type. | `0011`, `0012`, `workspace.ts` | Tests updated to upload with the spreadsheet content type. To check: upload a 5 MB file, or an `.html` file, straight to Storage as a preparer and confirm it's refused. |
| 7 | Leaked-password protection needs Supabase Pro, and this project is on the Free plan, so it stays off. Instead, passwords must now contain lowercase and uppercase letters, digits and symbols, and changing a password requires signing in again. | Supabase dashboard (Authentication → Providers → Email) | Existing passwords still work: Supabase applies the new rules only when a password is set, and a successful sign-in just carries a weak-password warning that the login page ignores (checked in `@supabase/auth-js`). New passwords set on `/update-password` must meet the new rules. |
| 8 | The download and suggestion routes check sign-in and return 401. | the three `route.ts` files | Running app, signed out: `/api/files/…`, `/api/runs/…/workpapers` and `POST /api/suggestions` all return 401. |
| — | Deny rule for `.env` files. | `.claude/settings.json` | Claude Code refused to read a test `.env` and refused to write one through Bash. `.env.example` is still readable. |

After the changes: `tsc` and `eslint` pass, 210 unit tests pass, and `next build` succeeds. The
database tests (`npm run test:db`) need the local Supabase stack, which needs Docker; I updated and
added them, but haven't run them on this machine yet.

### Applying the fixes to the live project (order matters)

1. ✅ **Done December 1.** Applied migration `0011` to the live database **before** deploying the
   code. The new code calls `claim_suggestion_call()`, and until it exists every AI request would
   get a 429; the old code keeps working once `0011` is applied.
   - **Rehearsal first:** I ran it on the live database in a transaction that rolls itself back,
     acting as a real engagement manager. All 14 tables were still readable, and saving settings,
     the auditor's name and mappings, and the rate-limit call all worked. Planting a suggestion,
     deleting clients, renaming the firm, TRUNCATE and signed-out reads were all refused.
   - **After applying:** `anon` has no SELECT on `engagements`, `authenticated` has no TRUNCATE on
     `runs`, and the bucket limit is 4 MB. A signed-out call to
     `/rest/v1/engagements` with the publishable key now returns `401` with "permission denied for
     table engagements".
2. ✅ **Done December 1.** Merged PR #17 and deployed it. Vercel's production build of the merge
   commit `e4ececb` succeeded.
3. ✅ **Done December 1.** Applied migration `0012` after the deploy, because the old code stored
   every upload as `application/octet-stream`, which `0012` rejects. The bucket now accepts only
   .xlsx, .docx and .pdf.
4. Checked it worked:
   - ✅ The Supabase security advisor shows only the expected warnings: six functions that any
     signed-in user can call (the original five plus `claim_suggestion_call`), each of which checks
     the caller's role, and leaked-password protection (finding 7).
   - ✅ Both privileges come back false:
     `select has_table_privilege('anon','public.engagements','SELECT'), has_table_privilege('authenticated','public.runs','TRUNCATE');`
   - To do on the live site: run `curl -sI <live-url>/login` and look for the headers, then sign
     in, ask for AI suggestions and upload a file, to confirm nothing broke.

## Still open

- **Where each answer came from (finding 2, second half).** The rules/AI/person label on a mapping
  still comes from the browser. The real fix is for the server to work it out: a rule match only
  if the rules produce that answer, and AI only if it matches the cached suggestion. I left it for
  now because who confirmed and when are already stamped by the database, the label is advisory,
  and only an engagement's own preparers can save mappings.
- **Leaked-password protection (finding 7).** This needs Supabase's Pro plan, which this project
  isn't on. I accepted the gap for now, with the stronger password rules and the sign-in-again rule
  for password changes in its place. If the app moves to Pro, turn it on under Authentication →
  Password security.
- **Client data sent to Anthropic.** Account names, column headers and sheet names go to the model
  for suggestions. Amounts aren't sent for mapping. A firm using this would need to cover that in
  its engagement terms and confidentiality policy.
- **Minor.** A slot name such as `constructor` gets past the upload's slot check; the worst it does
  is create a junk file version. Some raw database errors are shown to users.
