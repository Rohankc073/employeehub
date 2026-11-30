const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const JSZip = require("jszip");
const env = require("../src/config/env");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");
const { rulesDetect } = require("../src/modules/offers/detect");
const { sanitizeLetterHtml, fillFields, placeFields } = require("../src/modules/offers/letterHtml");
const { renderPdf, closeBrowser } = require("../src/modules/offers/pdf");

let app, admin, hr, A, B, candidate, template, letter;

const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);

const LETTER_TEXT = [
  "19 October 2026",
  "Dear Mr. Rohan Mehta,",
  "We are pleased to offer you the position of Sales Executive at Acme Trading LLC.",
  "Your monthly salary will be AED 8,500 inclusive of all allowances.",
  "You will join us on 1 November 2026 and serve a probation period of six months.",
  "Yours sincerely, HR Department",
];

async function makeDocx(paragraphs) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  const body = paragraphs.map((p, i) => `<w:p><w:r>${i === 2 ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join("");
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme Trading LLC", code: "ACME", city: "Dubai" })).body.data;
  B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  hr = await signIn(app, "hema@test.local");
  const desig = (await post(hr, `/api/companies/${A.id}/designations`, { name: "Accountant" })).body.data;
  candidate = (
    await post(hr, `/api/companies/${A.id}/employees`, {
      first_name: "Priya",
      last_name: "Nair",
      designation_id: desig.id,
      expected_joining_date: "2026-12-01",
      monthly_salary: 12000,
      nationality: "IN",
    })
  ).body.data;
});

after(async () => {
  await closeBrowser();
  await app.locals.sessionStore.close();
  await pool.end();
});

const T = (path = "") => `/api/companies/${A.id}/offer-templates${path}`;
const L = (path = "") => `/api/companies/${A.id}/offer-letters${path}`;

test("rules find name, position, salary, dates and probation", () => {
  const fields = rulesDetect(LETTER_TEXT.map((t) => `<p>${t}</p>`).join(""));
  const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
  assert.deepEqual(byKey.candidate_name.examples, ["Rohan Mehta"]);
  assert.equal(byKey.designation.examples[0], "Sales Executive");
  assert.equal(byKey.monthly_salary.examples[0], "AED 8,500");
  assert.equal(byKey.monthly_salary.type, "money");
  assert.equal(byKey.joining_date.examples[0], "1 November 2026");
  assert.equal(byKey.letter_date.examples[0], "19 October 2026");
  assert.equal(byKey.probation_period.examples[0], "six months");
});

test("salary tables: monthly fields, yearly = monthly × 12, amount in words is calculated", () => {
  const html = `<p>To,</p><p>Vinod Kolaki</p><p>Aadhar No: 5319 3322 5911</p><p>Karnataka, India</p><p>E-mail: vinod@example.com</p>
    <p>Dear Vinod,</p><p>Your total monthly salary will be AED 2,000 (Two Thousand UAE Dirhams only).</p>
    <table><tr><td>Earnings</td><td>Monthly</td><td>Yearly</td></tr>
    <tr><td>Basic</td><td>AED 1,500</td><td>AED 18,000</td></tr>
    <tr><td>Other Allowances</td><td>AED 500</td><td>AED 6,000</td></tr>
    <tr><td>Gross Salary</td><td>AED 2,000</td><td>AED 24,000</td></tr></table>
    <table><tr><td>Designation</td><td>Account Executive</td></tr><tr><td>Date of Joining</td><td>On or Before 25 October 2026</td></tr></table>`;
  const byKey = Object.fromEntries(rulesDetect(html).map((f) => [f.key, f]));
  assert.equal(byKey.candidate_name.examples[0], "Vinod Kolaki");
  assert.equal(byKey.first_name.examples[0], "Vinod");
  assert.equal(byKey.national_id.examples[0], "5319 3322 5911");
  assert.equal(byKey.candidate_address.examples[0], "Karnataka, India");
  assert.equal(byKey.personal_email.source, "personal_email");
  assert.equal(byKey.designation.examples[0], "Account Executive");
  assert.equal(byKey.joining_date.examples[0], "25 October 2026");
  assert.equal(byKey.basic_salary.examples[0], "AED 1,500");
  assert.equal(byKey.basic_salary_yearly.formula, "basic_salary*12");
  assert.equal(byKey.monthly_salary_yearly.formula, "monthly_salary*12");
  assert.equal(byKey.monthly_salary_in_words.formula, "words(monthly_salary)");
});

test("calculated fields fill from the typed values", () => {
  const html = '<p><span data-field="b" class="field">B</span> / <span data-field="by" class="field">BY</span> / <span data-field="w" class="field">W</span></p>';
  const out = fillFields(html, [{ key: "b", type: "money" }, { key: "by", type: "money", formula: "b*12" }, { key: "w", formula: "words(b)" }], { b: "2500" });
  assert.equal(out, "<p>AED 2,500 / AED 30,000 / Two Thousand Five Hundred</p>");
});

test("sanitiser strips scripts, links, styles and remote images but keeps fields", () => {
  const dirty = `<p style="color:red;text-align:center" onclick="x()">Hi <span data-field="name" class="field">Name</span><script>alert(1)</script><a href="http://evil">x</a><img src="http://evil/a.png"><span data-field="BAD KEY">y</span></p>`;
  const clean = sanitizeLetterHtml(dirty);
  assert.ok(!/script|onclick|href|color|evil/.test(clean));
  assert.match(clean, /text-align:center/);
  assert.match(clean, /data-field="name"/);
  assert.ok(!clean.includes("BAD KEY"));
});

test("placing fields keeps surrounding formatting; filling escapes values", () => {
  const { html, missing } = placeFields("<p><strong>Dear Rohan Mehta,</strong> salary AED 8,500.</p>", [
    { key: "name", label: "Name", examples: ["Rohan Mehta"] },
    { key: "salary", label: "Salary", type: "money", examples: ["AED 8,500"] },
    { key: "ghost", label: "Ghost", examples: ["not in letter"] },
  ]);
  assert.match(html, /<strong>Dear <span data-field="name" class="field">Name<\/span>,<\/strong>/);
  assert.deepEqual(missing, ["ghost"]);
  const filled = fillFields(html, [{ key: "name" }, { key: "salary", type: "money" }], { name: "<b>Eve</b>", salary: 9000 });
  assert.match(filled, /Dear &lt;b&gt;Eve&lt;\/b&gt;/);
  assert.match(filled, /AED 9,000/);
});

test("importing a Word letter keeps formatting and creates fields", async () => {
  const docx = await makeDocx(LETTER_TEXT);
  const res = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).field("name", "Sales Executive offer").attach("file", docx, "offer.docx");
  assert.equal(res.status, 201, JSON.stringify(res.body));
  template = res.body.data;
  assert.equal(res.body.meta.detected_by, "rules");
  assert.match(template.body_html, /<strong>We are pleased/);
  const keys = template.fields.map((f) => f.key);
  for (const k of ["candidate_name", "designation", "monthly_salary", "joining_date"]) assert.ok(keys.includes(k), `missing ${k}`);
  assert.equal(template.fields.find((f) => f.key === "monthly_salary").source, "monthly_salary");
  assert.ok(!template.body_html.includes("Rohan Mehta"));
});

test("importing a PDF letter works without AI", async () => {
  const pdf = await renderPdf({ html: LETTER_TEXT.map((t) => `<p>${t}</p>`).join(""), header_height_mm: 30, footer_height_mm: 15 });
  const res = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).field("name", "From PDF").attach("file", pdf, "offer.pdf");
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.ok(res.body.data.fields.some((f) => f.key === "monthly_salary"));
  assert.match(res.body.data.body_html, /<p>/);
});

test("a multi-page PDF with a letterhead: the letterhead is cut out and reused, tables and bold are kept", async () => {
  // Two pages that share a coloured top band and an address footer, like a Word letter on letterhead.
  const band = '<div style="position:fixed;top:0;left:0;right:0;height:28mm;background:#0f6e66"></div><div style="position:fixed;bottom:6mm;right:18mm;font-size:9pt">Office 1204, Dubai</div>';
  const page = (body) => `<section style="padding:40mm 0 20mm;break-after:page">${body}</section>`;
  const html =
    band +
    page(`<p><strong>Date: 17 October 2026</strong></p><p>To,</p><p>Vinod Kolaki</p><p>Dear Vinod,</p><table style="border-collapse:collapse"><tr><td style="border:1px solid #000">Designation</td><td style="border:1px solid #000">Account Executive</td></tr></table>`) +
    page(`<p>Your total monthly salary will be AED 2,000.</p>`);
  const pdf = await renderPdf({ html, header_height_mm: 0, footer_height_mm: 0 });
  const res = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).field("name", "Letterhead PDF").attach("file", pdf, "letter.pdf");
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.meta.letterhead_from_file, true);
  assert.equal(res.body.data.has_header, true);
  assert.equal(res.body.data.has_footer, true);
  assert.ok(Number(res.body.data.header_height_mm) >= 20);
  assert.match(res.body.data.body_html, /<table style="width:\d+px"><colgroup>/);
  assert.match(res.body.data.body_html, /<strong>Date: /);
  assert.ok(!res.body.data.body_html.includes("Office 1204"));
  const keys = res.body.data.fields.map((f) => f.key);
  for (const k of ["letter_date", "candidate_name", "first_name", "designation", "monthly_salary"]) assert.ok(keys.includes(k), `missing ${k}`);
});

test("unsupported and disguised files are refused", async () => {
  const res = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).field("name", "x").attach("file", Buffer.from("hello"), "letter.docx");
  assert.equal(res.status, 415);
  const noName = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).attach("file", await makeDocx(["Hi"]), "a.docx");
  assert.equal(noName.status, 422);
});

test("AI path: Gemini's answer is turned into fields (mocked)", async () => {
  const realFetch = global.fetch;
  env.GEMINI_API_KEY = "test-key";
  global.fetch = async (url, opts) => {
    assert.match(String(url), /generativelanguage/);
    assert.equal(opts.headers["x-goog-api-key"], "test-key");
    const answer = { fields: [{ key: "Candidate Name", label: "Candidate name", type: "text", source: "full_name", examples: ["Rohan Mehta"] }, { key: "salary", label: "Salary", type: "money", source: "monthly_salary", examples: ["AED 8,500"] }] };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }) };
  };
  try {
    const res = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).field("name", "AI test").attach("file", await makeDocx(LETTER_TEXT), "o.docx");
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.meta.detected_by, "ai");
    assert.deepEqual(res.body.data.fields.map((f) => f.key).sort(), ["candidate_name", "salary"]);
  } finally {
    global.fetch = realFetch;
    env.GEMINI_API_KEY = "";
  }
});

test("AI errors fall back to rules instead of failing", async () => {
  const realFetch = global.fetch;
  env.GEMINI_API_KEY = "test-key";
  global.fetch = async () => ({ ok: false, status: 429, text: async () => "quota" });
  try {
    const res = await hr.agent.post(T("/import")).set("X-CSRF-Token", hr.csrf).field("name", "Fallback").attach("file", await makeDocx(LETTER_TEXT), "o.docx");
    assert.equal(res.status, 201);
    assert.equal(res.body.meta.detected_by, "rules");
    assert.match(res.body.meta.notice, /limit/);
  } finally {
    global.fetch = realFetch;
    env.GEMINI_API_KEY = "";
  }
});

test("editing a template: body is sanitised and fields follow the placeholders", async () => {
  const res = await patch(hr, T(`/${template.id}`), {
    body_html: `<p>Dear <span data-field="candidate_name" class="field">Candidate name</span>, notice <span data-field="notice_period" class="field">Notice</span><script>x</script></p>`,
    fields: [{ key: "candidate_name", label: "Full name", type: "text", source: "full_name" }],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(!res.body.data.body_html.includes("script"));
  assert.deepEqual(res.body.data.fields.map((f) => f.key), ["candidate_name", "notice_period"]);
  assert.equal(res.body.data.fields[0].label, "Full name");
  assert.equal(res.body.data.fields[1].source, "manual");

  const dup = await patch(hr, T(`/${template.id}`), { fields: [{ key: "a", label: "A" }, { key: "a", label: "B" }] });
  assert.equal(dup.status, 422);
});

test("letterhead images: only real images accepted", async () => {
  const fake = await hr.agent.post(T(`/${template.id}/letterhead`)).set("X-CSRF-Token", hr.csrf).attach("header", Buffer.from("<svg/>"), "logo.png");
  assert.equal(fake.status, 415);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const ok = await hr.agent.post(T(`/${template.id}/letterhead`)).set("X-CSRF-Token", hr.csrf).attach("header", png, "logo.png");
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.has_header, true);
  const img = await hr.agent.get(T(`/${template.id}/letterhead/header`));
  assert.equal(img.headers["content-type"], "image/png");
});

test("a letter is pre-filled from the person's record", async () => {
  await patch(hr, T(`/${template.id}`), {
    body_html: `<p><span data-field="letter_date" class="field">D</span></p><p>Dear <span data-field="candidate_name" class="field">N</span>, position <span data-field="designation" class="field">P</span>, AED salary <span data-field="monthly_salary" class="field">S</span> from <span data-field="joining_date" class="field">J</span>. <span data-field="notice_period" class="field">X</span></p>`,
    fields: [
      { key: "letter_date", label: "Date", type: "date", source: "today" },
      { key: "candidate_name", label: "Name", source: "full_name" },
      { key: "designation", label: "Position", source: "designation" },
      { key: "monthly_salary", label: "Salary", type: "money", source: "monthly_salary" },
      { key: "joining_date", label: "Joining", type: "date", source: "joining_date" },
      { key: "notice_period", label: "Notice", source: "manual" },
    ],
  });
  const res = await post(hr, L(), { employee_id: candidate.id, template_id: template.id });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  letter = res.body.data;
  assert.equal(letter.values.candidate_name, "Priya Nair");
  assert.equal(letter.values.designation, "Accountant");
  assert.equal(Number(letter.values.monthly_salary), 12000);
  assert.equal(letter.values.joining_date, "2026-12-01");
  assert.equal(letter.values.notice_period, "");
  assert.match(letter.final_html, /Dear Priya Nair/);
  assert.match(letter.final_html, /AED 12,000/);
  assert.match(letter.final_html, /1 December 2026/);
  assert.match(letter.final_html, /__________/);
});

test("template edits after a letter starts don't change the letter", async () => {
  await patch(hr, T(`/${template.id}`), { body_html: "<p>Totally different</p>" });
  const res = await hr.agent.get(L(`/${letter.id}`));
  assert.match(res.body.data.final_html, /Dear Priya Nair/);
});

test("values and full-letter edits on a draft", async () => {
  let res = await patch(hr, L(`/${letter.id}`), { values: { notice_period: "30 days", not_a_field: "x" } });
  assert.match(res.body.data.final_html, /30 days/);
  assert.equal(res.body.data.values.not_a_field, undefined);

  res = await patch(hr, L(`/${letter.id}`), { custom_html: "<p>Special terms for Priya<script>bad()</script></p>" });
  assert.equal(res.body.data.final_html, "<p>Special terms for Priya</p>");
  res = await patch(hr, L(`/${letter.id}`), { custom_html: null });
  assert.match(res.body.data.final_html, /30 days/);
});

test("preview PDF renders", async () => {
  const res = await hr.agent.get(L(`/${letter.id}/preview.pdf`)).buffer(true).parse((r, cb) => {
    const c = [];
    r.on("data", (d) => c.push(d));
    r.on("end", () => cb(null, Buffer.concat(c)));
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "application/pdf");
  assert.equal(res.body.subarray(0, 5).toString(), "%PDF-");
});

test("issuing saves the PDF to the person's documents and locks the letter", async () => {
  const res = await post(hr, L(`/${letter.id}/issue`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "issued");
  const docs = await hr.agent.get(`/api/companies/${A.id}/employees/${candidate.id}/documents`);
  const doc = docs.body.data.find((d) => d.id === res.body.data.document_id);
  assert.equal(doc.category, "offer_letter");
  assert.equal(doc.mime_type, "application/pdf");

  await patch(hr, L(`/${letter.id}`), { values: { notice_period: "x" } }).expect(409);
  await post(hr, L(`/${letter.id}/issue`)).expect(409);
  await hr.agent.delete(L(`/${letter.id}`)).set("X-CSRF-Token", hr.csrf).expect(409);
});

test("letters list and per-person filter", async () => {
  const res = await hr.agent.get(L(`?employeeId=${candidate.id}`));
  assert.equal(res.body.meta.total, 1);
  assert.equal(res.body.data[0].status, "issued");
});

test("HR cannot use another company's templates or letters", async () => {
  await hr.agent.get(`/api/companies/${B.id}/offer-templates`).expect(403);
  const bTemplate = (await post(admin, `/api/companies/${B.id}/offer-templates`, { name: "B" })).body.data;
  const res = await post(hr, L(), { employee_id: candidate.id, template_id: bTemplate.id });
  assert.equal(res.status, 400);
  await hr.agent.get(T(`/${bTemplate.id}`)).expect(404);
});

test("offer letter actions are audit-logged", async () => {
  const [rows] = await pool.query("SELECT DISTINCT action, entity_type FROM audit_logs WHERE entity_type IN ('offer_template','offer_letter')");
  const set = new Set(rows.map((r) => `${r.entity_type}:${r.action}`));
  for (const a of ["offer_template:import", "offer_template:update", "offer_letter:create", "offer_letter:issue"]) assert.ok(set.has(a), `missing ${a}`);
});
