const express = require("express");
const { z } = require("zod");
const { validate } = require("../../lib/validate");
const { passwordSchema } = require("../../lib/password");
const { audit } = require("../../lib/audit");
const { requireAuth, loadUser } = require("../../middleware/auth");
const { loginLimiter } = require("../../middleware/rateLimit");
const { issueCsrfToken } = require("../../middleware/csrf");
const service = require("./auth.service");

const router = express.Router();

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password.").max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password."),
  newPassword: passwordSchema,
});

async function sessionPayload(req) {
  return {
    user: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role },
    companies: await service.companiesFor(req.user),
    csrfToken: req.session.csrfToken,
  };
}

function regenerate(session) {
  return new Promise((resolve, reject) => session.regenerate((err) => (err ? reject(err) : resolve())));
}

router.post("/login", loginLimiter, validate(loginSchema), async (req, res) => {
  const { email, password } = req.valid.body;
  let userId;
  try {
    userId = await service.authenticate(email, password);
  } catch (err) {
    await audit(req, { action: "login_failed", entityType: "user", summary: email });
    throw err;
  }

  // New session id on login prevents session fixation.
  await regenerate(req.session);
  req.session.userId = userId;
  req.session.authAt = Date.now();
  issueCsrfToken(req.session);

  await new Promise((resolve) => loadUser(req, res, resolve));
  await audit(req, { action: "login", entityType: "user", entityId: userId });
  res.json(await sessionPayload(req));
});

router.get("/session", requireAuth, async (req, res) => {
  if (!req.session.csrfToken) issueCsrfToken(req.session);
  res.json(await sessionPayload(req));
});

router.get("/profile", requireAuth, async (req, res) => {
  res.json({ data: await service.profileFor(req.user) });
});

router.post("/logout", (req, res) => {
  if (!req.session) return res.status(204).end();
  req.session.destroy(() => {
    res.clearCookie("hrms.sid");
    res.status(204).end();
  });
});

router.post("/change-password", requireAuth, validate(changePasswordSchema), async (req, res) => {
  const { currentPassword, newPassword } = req.valid.body;
  await service.changePassword(req.user.id, currentPassword, newPassword);
  await audit(req, { action: "password_changed", entityType: "user", entityId: req.user.id });

  // Keep this session alive (it re-authenticated just now); all others are invalidated.
  req.session.authAt = Date.now() + 1000;
  res.json({ ok: true });
});

module.exports = router;
