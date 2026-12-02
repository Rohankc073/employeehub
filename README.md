<p align="center">
  <img src="docs/screenshots/banner.png" alt="EmployeeHub: HR, attendance and payroll for every company you run" width="100%">
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white">
  <img alt="Node 20+" src="https://img.shields.io/badge/Node-20%2B-3c873a?logo=node.js&logoColor=white">
  <img alt="Express 5" src="https://img.shields.io/badge/Express-5-222?logo=express&logoColor=white">
  <img alt="MySQL 8" src="https://img.shields.io/badge/MySQL-8-00758f?logo=mysql&logoColor=white">
  <img alt="Tailwind CSS 4" src="https://img.shields.io/badge/Tailwind-4-38bdf8?logo=tailwindcss&logoColor=white">
  <img alt="150+ tests" src="https://img.shields.io/badge/tests-150%2B%20passing-2ea44f">
</p>

<p align="center">
  <b>EmployeeHub</b> is an HR system for an owner who runs several companies, in different countries, with different currencies and calendars.<br>
  HR marks attendance in the morning, and at the end of the month payroll, payslips and a signed-off PDF are ready.
</p>

<p align="center">
  <a href="#-a-quick-tour">Tour</a> ·
  <a href="#-payroll-in-detail">Payroll</a> ·
  <a href="#-features">Features</a> ·
  <a href="#-run-it-locally">Run it</a> ·
  <a href="#-deploying">Deploy</a> ·
  <a href="#-security">Security</a>
</p>

---

## ✨ Why it's different

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>🏢 Many companies, one login</h4>
      The owner runs every company. HR staff see only the companies they are linked to, and the app checks this on every request.
    </td>
    <td width="33%" valign="top">
      <h4>🌏 Built for UAE and Nepal offices</h4>
      Each person is paid in their own currency (AED, NPR, INR, USD…). Nepal companies run on the <b>Nepali calendar</b> (Bikram Sambat) and show amounts in lakhs: NPR 6,11,433.33.
    </td>
    <td width="33%" valign="top">
      <h4>🧾 Payroll from attendance</h4>
      No formulas to maintain. Mark who came in, and the month's pay, payslips, Excel and a print-ready PDF follow from that.
    </td>
  </tr>
</table>

---

## 👀 A quick tour

### Home
A morning view of the company: who is on leave, how much of today's attendance is marked, open payroll and upcoming holidays.

![Home](docs/screenshots/dashboard.png)

### Attendance
Tap **Present / Absent / Half day / Leave** for each person, or mark everyone present at once.

![Attendance, day view](docs/screenshots/attendance-day.png)

The month grid shows the whole team at a glance. Weekly offs, holidays and leave are filled in for you.

![Attendance, month view](docs/screenshots/attendance-month.png)

### Payroll
Salary earned, unpaid days, bonuses and deductions for everyone. Finalise to lock the month.

![Payroll](docs/screenshots/payroll.png)

### Payslips
One per person per month, in the company's colours, with the net pay written in words.

<p align="center"><img src="docs/screenshots/payslip.png" alt="Payslip" width="720"></p>

### People
<table>
  <tr>
    <td><img src="docs/screenshots/employees.png" alt="Employees"></td>
    <td><img src="docs/screenshots/employee-profile.png" alt="Employee profile"></td>
  </tr>
  <tr>
    <td align="center"><sub>Employees: search, filter, sort</sub></td>
    <td align="center"><sub>A profile: personal details, passport, documents, assets</sub></td>
  </tr>
</table>

### Assets and exits
<table>
  <tr>
    <td><img src="docs/screenshots/assets.png" alt="Assets"></td>
    <td><img src="docs/screenshots/exits.png" alt="Exits"></td>
  </tr>
  <tr>
    <td align="center"><sub>Who has which laptop, phone or SIM</sub></td>
    <td align="center"><sub>People leaving, with one checklist each</sub></td>
  </tr>
</table>

### On a phone…
<p align="center">
  <img src="docs/screenshots/mobile-attendance.png" alt="Attendance on a phone" width="280">
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/mobile-payroll.png" alt="Payroll on a phone" width="280">
</p>

### …and on a 34" ultrawide
The layout grows with the screen, from a phone up to large and curved monitors (tested at 2560, 3440 and 5120 px wide).

![Payroll on an ultrawide monitor](docs/screenshots/ultrawide-payroll.png)

---

## 💰 Payroll in detail

### How a month's pay is worked out

```mermaid
flowchart LR
  A[Monthly salary] --> D[Day rate]
  B[Days in the month] --> D
  C[Attendance:<br/>absent, half days,<br/>unpaid leave] --> E[Unpaid days]
  D --> F[Salary earned]
  E --> F
  F --> G[Net pay]
  H[Extra pay:<br/>bonus, overtime] --> G
  I[Deductions:<br/>advance, loan] --> G
  G --> J[Payslips]
  G --> K[Excel]
  G --> L[PDF]
```

Here is Anjali from the screenshots, for **Kartik 2083**, a 30-day Nepali month:

| | |
|---|---:|
| Monthly salary | NPR 58,000.00 |
| Day rate (58,000 ÷ 30) | NPR 1,933.33 |
| Unpaid days: 2 absences | − NPR 3,866.67 |
| **Salary earned** | **NPR 54,133.33** |
| Sales bonus | + NPR 7,500.00 |
| **Net pay** | **NPR 61,633.33** |

- Paid leave, sick leave, weekly offs and holidays are paid. Absences and unpaid leave are not, and a half day counts as half.
- People who join or leave mid-month are paid only for the days they were employed.
- Days nobody marked count as present, and HR sees a warning so nothing is missed.
- UAE companies use a fixed 30-day month. Nepal companies use the real length of the Nepali month.
- **Finalise** locks the month. Its attendance and figures can't change until someone re-opens it.

### 📄 Payroll PDF

A4 landscape, ready to print and sign. It shows the company name and colour, a *Finalised* or *Draft* stamp, summary cards, a total for each currency, and lines for *Prepared by*, *Checked by* and *Approved by*. Long payrolls run onto more pages, and the table heading repeats on each one.

![Payroll PDF](docs/screenshots/payroll-pdf.png)

### 📊 Payroll Excel

The company name and month at the top, the currency before every amount, a filter on *Monthly salary*, and live `SUMIF` totals for each currency, so the totals stay right if you edit or sort the sheet.

![Payroll Excel](docs/screenshots/payroll-excel.png)

---

## 🧩 Features

| | |
|---|---|
| **Companies** | Country, currency, brand colour, address, weekly off days. The super admin adds companies and HR accounts. |
| **People** | Candidates and employees, with job details, monthly salary, contacts, emergency contact, bank details and home-country ID numbers (encrypted). |
| **Documents** | Upload passports, visas, IDs and contracts. The documents a person needs depend on their nationality. Passports close to expiry are flagged. |
| **Attendance** | A day view and a month grid, "mark everyone present", and a way to fill in days that were missed. |
| **Leave** | Paid, sick and unpaid leave over a date range. |
| **Holidays** | Holidays for each company, single days or ranges. |
| **Payroll** | Pay worked out from attendance, plus extra pay and deductions. Finalise or re-open a month. Export to Excel and PDF. |
| **Payslips** | A payslip for each person, with the net pay in words. Print it or download it as a PDF. |
| **Assets** | Laptops, phones, SIMs and ID cards: hand them out, take them back in one click (with undo), and see the full history. |
| **Exits** | Notice date, last day, and a checklist: assets returned, work handed over, final settlement. |
| **Notifications** | Attendance not marked (today or on earlier days) and payroll due. |
| **Audit log** | Who changed what and when, with the values before and after. |

<p align="center"><img src="docs/screenshots/admin-companies.png" alt="Super admin: companies" width="85%"><br><sub>The super admin's company list</sub></p>

---

## 🛠 Tech stack

```
client/   React 19 · Vite · Tailwind CSS 4 · TanStack Query · React Router
server/   Node 20+ · Express 5 · MySQL 8 (mysql2) · zod · express-session
          ExcelJS for Excel · headless Chrome (puppeteer-core) for PDFs
deploy/   Ship and update scripts for a Linux server (pm2 + MySQL in Docker)
```

## 🚀 Run it locally

You need **Node 20+**, **MySQL 8**, and **Google Chrome** or Chromium (used to make the PDFs).

```bash
# 1. API
cd server
cp .env.example .env          # fill in DB details, SESSION_SECRET and ENCRYPTION_KEY
npm install
npm run migrate               # creates or updates the tables
npm run create-superadmin     # uses SEED_SUPERADMIN_* from .env
npm run dev                   # http://localhost:4000
```

```bash
# 2. Web app (in a second terminal)
cd client
npm install
npm run dev                   # http://localhost:5173 (sends /api to :4000)
```

Sign in as the super admin, add a company, then create an HR account and link it to the company. On Linux, set `CHROME_PATH` in `server/.env` to your Chromium.

## ✅ Tests

```bash
cd server && npm test
```

There are 150+ end-to-end API tests covering sign-in, company isolation, attendance, leave, the payroll maths, the Excel and PDF exports, the Nepali calendar, uploads, assets and exits.

> [!WARNING]
> The tests use the `hrms_test` database and **wipe it on every run**. Never point them at real data.

## 📦 Deploying

The Node app serves both the API and the web pages on one port, so no nginx is needed. Full steps are in **[deploy/README.md](deploy/README.md)**.

```bash
bash deploy/ship.sh                       # first time: build, upload and set up the server
```

```bash
bash ~/employeehub/deploy/update.sh       # later updates, run on the server
```

`deploy/backup.sh` takes nightly backups of the database and uploaded files.

## 🔒 Security

<details>
<summary><b>What's in place</b> (click to open)</summary>
<br>

- **Passwords:** bcrypt (cost 12) with strength rules. Sign-in takes the same time whether or not the email exists, so it doesn't reveal which accounts exist.
- **Lockout:** 5 wrong passwords lock an account for 15 minutes. Each IP is limited to 50 failed sign-ins per 15 minutes.
- **Sessions:** an HTTP-only cookie, stored in MySQL, with a new session ID on every sign-in and an 8-hour idle timeout. Disabling an account or changing a password takes effect on the next request.
- **CSRF:** a token is required on every request that changes data.
- **Company isolation:** every company route checks that the user is linked to that company, and the tests cover this.
- **Encryption at rest:** home-country ID numbers and bank details are encrypted with AES-256-GCM and shown masked. Every full view is audit-logged.
- **Uploads:** the file type is checked from the file's own bytes (PDF, DOCX, JPG, PNG, WebP), with a 10 MB cap and random storage names. Every download is permission-checked.
- **Validation:** every request body and query goes through zod, and all SQL is parameterised.
- **Rate limits:** 300 requests per minute for each user.
- **Headers:** helmet with a strict CSP, a CORS allowlist, and `no-store` caching on the API.
- **PDFs:** headless Chrome runs with JavaScript off and the network blocked.
- **Operations:** JSON logs with request IDs, `/api/health/live` and `/api/health/ready`, and a clean shutdown on SIGTERM.

</details>

> [!IMPORTANT]
> Put HTTPS in front of it in production. Over plain HTTP, passwords and session cookies travel unencrypted. Back up `ENCRYPTION_KEY` together with the database, because encrypted fields can't be read without it.

---

<p align="center"><sub>All companies, people and amounts in the screenshots are sample data.</sub></p>
