# EmployeeHub

Multi-company HR system. One owner (Super Admin) runs many companies; HR accounts manage the companies they are linked to.

```
client/   React 19 + Vite + Tailwind 4 + TanStack Query
server/   Express 5 + MySQL 8 (mysql2), session auth
```

## Run locally

```bash
# 1. API
cd server
cp .env.example .env          # then fill in DB credentials and SESSION_SECRET
npm install
npm run migrate               # creates / updates tables
npm run create-superadmin     # uses SEED_SUPERADMIN_* from .env
npm run dev                   # http://localhost:4000

# 2. Web app (second terminal)
cd client
npm install
npm run dev                   # http://localhost:5173 (proxies /api to :4000)
```

Tests: `cd server && npm test` (uses the `hrms_test` database and wipes it on each run).

## What's built

| Step | Status |
|---|---|
| 1. Setup, login, security foundation | Done |
| 2. Companies and HR accounts (Super Admin) | Done |
| 3. Candidates, employees, documents by nationality, passport expiry alerts, weekly off, monthly salary (AED) | Done |
| 4. Assets given to employees (laptops, phones, SIMs, ID cards): give, one-click "Given back" (with undo), history | Done |
| 5. Offer letters: templates from Word/PDF, AI or rule-based fields, fill per person, PDF on letterhead | Done |
| 6. Exit flow: last day + one checklist to tick (assets given back, work handed over, final settlement), complete / not leaving / rejoin | Done |
| 7. Ask HRMS: chat search across your companies (Gemini, with plain-search fallback) | Done |

## Security and reliability

- **Passwords**: bcrypt (cost 12), strength rules, constant-time login so unknown emails can't be detected.
- **Account lockout**: 5 wrong passwords lock the account for 15 minutes.
- **Sessions**: HTTP-only cookie, stored in MySQL (works across multiple API instances), new session ID on every login, 8-hour idle timeout.
  Disabling an account, archiving a company, or changing/resetting a password takes effect on the very next request.
- **CSRF**: synchronizer token on every state-changing request; login only accepts JSON.
- **Tenant isolation**: every company route checks the user is linked to that company; HR users never see another company's data. Covered by tests.
- **Rate limiting**: 300 requests/min per user, 20 login attempts per 15 min per IP, 10 AI requests/min per user.
  For several API instances, plug a shared store (e.g. Redis) into `server/src/middleware/rateLimit.js`.
- **Encryption at rest**: home-country national ID numbers (Aadhaar, citizenship no., CNIC…) are AES-256-GCM encrypted (`ENCRYPTION_KEY`), shown masked, and every full-number view is audit-logged. Back up the key with the database.
- **File uploads**: type is checked from the file's own bytes (PDF, DOCX, JPG, PNG, WebP only), 10 MB cap, random storage names, downloads checked against company and employee. Storage sits behind `server/src/lib/storage.js` so it can move to S3 later.
- **Input validation**: every body and query is validated with zod; unknown sort columns are impossible; search terms escape SQL wildcards; all SQL is parameterized.
- **Pagination** on every list (max 100 per page), with indexes for the common filters.
- **Headers**: helmet (strict CSP for the API, no framing), CORS allowlist, `Cache-Control: no-store` on API responses.
- **Audit log**: who changed what, when, from which IP, with before/after values.
- **Observability**: structured JSON logs (pino) with a request ID on every response; `/api/health/live` and `/api/health/ready` for load balancers.
- **Graceful shutdown**: finishes in-flight requests and closes DB connections on SIGTERM.

## Offer letters

1. **Offer letters → Templates → Upload a letter**: a real letter, ideally the PDF you already send. From a PDF the letterhead (logo/bars at the top, address at the bottom) is cut out automatically because it's identical on every page; paragraphs, bold, lists, bordered tables (incl. merged cells), the stamp/signature image and section page breaks are rebuilt as editable text. Word files work too (add the letterhead as an image).
2. The parts that change per person become fields. With `GEMINI_API_KEY` set, Gemini finds them; without it, built-in rules find names, positions, AED amounts (basic / housing / transport / total), dates and probation.
3. In the editor: select text → **Make field**; set each field's "Fill from" (e.g. Monthly salary) so letters fill themselves. Calculated fields (`basic_salary*12`, `a+b`, `words(monthly_salary)`) keep yearly columns and amounts in words in step with the monthly figures.
4. From a profile → **Offer letter** → pick template → adjust values or **Edit full letter** → **Issue PDF**. The PDF is saved to the person's Documents and the letter is locked.

Try it with `samples/Sample offer letter - Sales Executive.docx` and `samples/Sample letterhead.png`.

AI: get a free key at https://aistudio.google.com/app/apikey and put it in `server/.env` as `GEMINI_API_KEY=...`, then restart the API.
On Google's free tier, what you send may be used to improve Google's products, so the uploaded letter's text (including any sample name or salary in it) goes to Google.

PDFs are rendered with headless Chrome (JavaScript off, network blocked). On a Linux server install Chromium and set `CHROME_PATH`.

## Ask HRMS (AI search)

Open with **Ask HRMS** in the sidebar, ⌘K / Ctrl+K, or type a question in the top search and press Enter.
Answers come with cards for every matching person (company, designation, salary, joining date, contact, assets) or asset (holder, IMEI/serial).

- With `GEMINI_API_KEY` set, Gemini understands the question and calls a small set of **read-only search functions** (`server/src/modules/assistant/tools.js`). It never sees the database or writes queries, and every function is limited to the companies the signed-in user can access.
- Without a key, or when the free quota is hit, it falls back to plain name / ID / phone / asset search.
- Every question is written to the audit log; AI calls are limited to 10 per minute per user.
- Note: with AI on, the matching records (names, salaries, contact details) are sent to Google to write the answer.

## Production checklist

- `NODE_ENV=production`, long random `SESSION_SECRET`, HTTPS in front (cookies become `Secure`).
- Serve `client/dist` from nginx (or a CDN) on the same domain as `/api`.
- Run the API under a process manager (pm2 / systemd / container) with 2+ instances behind the load balancer.
- Nightly MySQL backups (`mysqldump` or managed backups) and a tested restore.
