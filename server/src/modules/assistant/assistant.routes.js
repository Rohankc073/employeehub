// "Ask HRMS": questions in plain English, answered from the user's own companies.
// With Gemini: the model chooses read-only tools (see tools.js), we run them, it writes
// the answer. Without it (or if it's busy): a simple keyword search. Either way the
// response carries structured cards so people/assets show up as clickable results.
const express = require("express");
const { z } = require("zod");
const { validate } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { generateTurn, isConfigured, AiUnavailable } = require("../../lib/gemini");
const { aiLimiter } = require("../../middleware/rateLimit");
const logger = require("../../lib/logger");
const { scopeFor, runTool, findPeople, findAssets, DECLARATIONS } = require("./tools");

const router = express.Router();

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(1000) }))
    .min(1)
    .max(20)
    .refine((m) => m[m.length - 1].role === "user", "The last message must be a question."),
});

const MAX_STEPS = 5;

function systemPrompt(user, scope) {
  return `You are the HR assistant inside an HRMS used in the UAE. Today is ${new Date().toISOString().slice(0, 10)}.
You're helping ${user.name} (${user.role === "super_admin" ? "super admin" : "HR"}), who can see these companies: ${scope.map((c) => `${c.name} (${c.code})`).join(", ") || "none"}.
Rules:
- Answer only from tool results. Never guess names, numbers, salaries or dates. If nothing matches, say so plainly and suggest what to try.
- Salaries are monthly, in AED. Write amounts like "AED 3,500".
- When several people match (e.g. three called Rohan), say how many and give the one detail that tells them apart (company or designation).
- The matching people and assets are shown to the user as cards under your answer, so keep the text short: one to four sentences, no tables, no markdown headings.
- Don't mention tools, functions, databases or IDs.`;
}

/** Keep what the model needs; the cards carry the full rows. */
function forModel(name, result) {
  if (result?.error) return result;
  if (name === "find_people") {
    return {
      total: result.total,
      people: result.people.map((p) => ({
        employee_id: p.id,
        name: p.full_name,
        company: p.company_name,
        status: p.status,
        designation: p.designation,
        department: p.department,
        monthly_salary_aed: p.monthly_salary === null ? null : Number(p.monthly_salary),
        joining_date: p.joining_date ?? p.expected_joining_date,
        nationality: p.nationality,
        phone: p.phone,
        email: p.work_email || p.personal_email,
        assets_held: Number(p.assets_held),
        last_working_day: p.last_working_day,
      })),
    };
  }
  if (name === "person_details" && result.found) {
    const { person, ...rest } = result;
    return { ...rest, person: forModel("find_people", { total: 1, people: [person] }).people[0] };
  }
  return result;
}

function collectCards(cards, name, result) {
  if (!result || result.error) return;
  const addPeople = (list) => {
    for (const p of list) if (!cards.people.some((x) => x.id === p.id)) cards.people.push(p);
  };
  if (name === "find_people") addPeople(result.people);
  if (name === "person_details" && result.found) addPeople([{ ...result.person, assets: result.assets }]);
  if (name === "find_assets") for (const a of result.assets) if (!cards.assets.some((x) => x.id === a.id)) cards.assets.push(a);
  if (name === "company_overview") cards.companies = result.companies;
}

async function askAi(user, scope, messages) {
  const contents = messages.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text }] }));
  const cards = { people: [], assets: [], companies: [] };
  for (let step = 0; step < MAX_STEPS; step++) {
    const parts = await generateTurn({ system: systemPrompt(user, scope), contents, tools: DECLARATIONS });
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const answer = parts.map((p) => p.text ?? "").join("").trim();
      return { answer: answer || "I couldn't find an answer to that.", cards };
    }
    contents.push({ role: "model", parts });
    const responses = [];
    for (const { functionCall } of calls.slice(0, 4)) {
      const result = await runTool(scope, functionCall.name, functionCall.args);
      collectCards(cards, functionCall.name, result);
      responses.push({ functionResponse: { name: functionCall.name, response: { result: forModel(functionCall.name, result) } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { answer: "That needed more steps than I can take. Try asking something more specific.", cards };
}

// ----- keyword fallback ---------------------------------------------------------------------

const STOP = new Set(
  "what whats is are was were the of for show me tell give get find list all any about details detail info information salary salaries pay paid phone number numbers email mail contact mobile joining date joined join when where which who whom whose how many much does do did in at on a an and or to employee employees person people staff working current who's has have having with his her their them its there this that please can you i want know see look up".split(
    " "
  )
);
const ASSET_WORDS = { laptop: "laptop", laptops: "laptop", phone: "phone", phones: "phone", iphone: "phone", sim: "sim", sims: "sim", "id": "id_card", card: "id_card", asset: null, assets: null, imei: null, serial: null };

async function askSearch(scope, question) {
  const words = question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s@.+-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const cards = { people: [], assets: [], companies: [] };
  const assetWord = words.find((w) => w in ASSET_WORDS);
  const terms = words.filter((w) => !STOP.has(w) && !(w in ASSET_WORDS) && w.length > 1);

  if (assetWord) {
    const result = await findAssets(scope, { query: terms.join(" ") || undefined, type: ASSET_WORDS[assetWord] ?? undefined, status: "all", limit: 15 });
    cards.assets = result.assets;
    return { answer: result.total ? `Found ${result.total} asset${result.total === 1 ? "" : "s"}${terms.length ? ` matching “${terms.join(" ")}”` : ""}.` : "No assets match that.", cards };
  }
  if (words.some((w) => ["overview", "summary", "headcount", "dashboard"].includes(w))) {
    const result = await runTool(scope, "company_overview", {});
    cards.companies = result.companies;
    return { answer: `Here's an overview of ${result.companies.length === 1 ? result.companies[0].name : `your ${result.companies.length} companies`}.`, cards };
  }
  if (!terms.length) return { answer: "In search mode I look up names, employee IDs, phone numbers and assets. Add a Gemini key for questions like “who joined this month?”.", cards };
  const result = await findPeople(scope, { name: terms.join(" "), status: "all", limit: 15 });
  cards.people = result.people;
  return {
    answer: result.total
      ? `Found ${result.total} ${result.total === 1 ? "person" : "people"} matching “${terms.join(" ")}”.${result.total > result.people.length ? ` Showing the first ${result.people.length}.` : ""}`
      : `No one matches “${terms.join(" ")}”.`,
    cards,
  };
}

// Only the AI path is expensive; plain search isn't rate-limited beyond the API ceiling.
const limitAi = (req, res, next) => (isConfigured() ? aiLimiter(req, res, next) : next());

router.get("/status", (_req, res) => res.json({ data: { ai_enabled: isConfigured() } }));

router.post("/", limitAi, validate(bodySchema), async (req, res) => {
  const { messages } = req.valid.body;
  const question = messages[messages.length - 1].text;
  const scope = await scopeFor(req.user);

  let result;
  let mode = "search";
  let notice = null;
  if (isConfigured()) {
    try {
      result = await askAi(req.user, scope, messages);
      mode = "ai";
    } catch (err) {
      if (!(err instanceof AiUnavailable)) throw err;
      logger.warn({ err: err.message }, "assistant falling back to search");
      notice = `${err.message} Showing plain search results instead.`;
    }
  }
  if (!result) result = await askSearch(scope, question);

  await audit(req, { action: "ask", entityType: "assistant", summary: question.slice(0, 250), changes: { mode, people: result.cards.people.length, assets: result.cards.assets.length } });
  res.json({ data: { answer: result.answer, cards: result.cards, mode, notice } });
});

module.exports = router;
