/* =====================================================================
   보육서류 도우미 — 서버
   실행: npm install → npm start → 브라우저에서 http://localhost:3000
   ===================================================================== */
// .env 파일이 있으면 읽는다 (비밀 키는 여기에)
try { process.loadEnvFile(require("path").join(__dirname, ".env")); } catch {}
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");

const store = require("./lib/db");
const { findFields, fillHwpx } = require("./lib/hwpx");
const { writeFields, MOCK, MODEL } = require("./lib/ai");
const { DOC_TYPES, guessMode } = require("./lib/doctypes");
const { PLANS, accessOf } = require("./lib/plans");
const billing = require("./lib/billing");

const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
if (!process.env.SESSION_SECRET) console.warn("⚠️  SESSION_SECRET 이 없어 임시 값을 씁니다. 서버를 다시 켜면 모두 로그아웃돼요.");
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "same-origin");
  next();
});
app.use(express.static(path.join(__dirname, "public")));

/* ---------- 로그인 (비밀번호는 scrypt 로 섞어서 저장) ---------- */
const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString("hex");
const sign = (v) => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");

function setSession(res, uid) {
  const exp = Date.now() + 30 * 24 * 3600 * 1000;
  const v = `${uid}.${exp}`;
  res.cookie("sid", `${v}.${sign(v)}`, {
    httpOnly: true, sameSite: "lax", secure: BASE_URL.startsWith("https"), maxAge: 30 * 24 * 3600 * 1000,
  });
}

function readSession(req) {
  const raw = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith("sid="));
  if (!raw) return null;
  const [uid, exp, sig] = decodeURIComponent(raw.slice(4)).split(".");
  if (!uid || !exp || !sig) return null;
  const good = sign(`${uid}.${exp}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  if (Date.now() > Number(exp)) return null;
  return store.userById(uid) || null;
}

function needLogin(req, res, next) {
  const u = readSession(req);
  if (!u) return res.status(401).json({ error: "로그인이 필요해요." });
  req.user = u;
  next();
}

const fail = (res, code, msg) => res.status(code).json({ error: msg });

// 로그인 시도 제한 (같은 IP 10분에 10번)
const tries = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (tries.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  tries.set(ip, list);
  return list.length > 10;
}

function publicUser(u) {
  const used = usedFor(u);
  return {
    email: u.email, name: u.name, center: u.center, status: u.status, plan: u.plan,
    planName: u.status === "trial" ? PLANS.trial.name : PLANS[u.plan]?.name,
    trialEnds: u.trialEnds, periodEnd: u.periodEnd, cardInfo: u.cardInfo || "",
    styleSample: u.styleSample || "", used, access: accessOf(u, used),
    isAdmin: ADMIN_EMAILS.includes(u.email),
  };
}
const usedFor = (u) => (u.status === "trial" ? store.db.usage.filter((x) => x.userId === u.id).length : store.usedThisMonth(u.id));

app.post("/api/signup", (req, res) => {
  const { email, password, name, center, agree } = req.body || {};
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return fail(res, 400, "이메일을 바르게 적어 주세요.");
  if (String(password || "").length < 8) return fail(res, 400, "비밀번호는 8자 이상으로 해 주세요.");
  if (!agree) return fail(res, 400, "이용약관과 개인정보 처리방침에 동의해 주세요.");
  if (store.userByEmail(e)) return fail(res, 400, "이미 가입된 이메일이에요. 로그인해 주세요.");
  const salt = crypto.randomBytes(16).toString("hex");
  const u = {
    id: store.id(), email: e, name: String(name || "").slice(0, 40), center: String(center || "").slice(0, 60),
    salt, pass: hash(password, salt), createdAt: new Date().toISOString(),
    status: "trial", plan: null, trialEnds: new Date(Date.now() + PLANS.trial.days * 86400000).toISOString(),
    customerKey: "cus_" + crypto.randomBytes(12).toString("hex"),
  };
  store.db.users.push(u);
  store.save();
  setSession(res, u.id);
  res.json(publicUser(u));
});

app.post("/api/login", (req, res) => {
  if (tooMany(req.ip)) return fail(res, 429, "너무 많이 시도했어요. 10분 뒤 다시 해 주세요.");
  const { email, password } = req.body || {};
  const u = store.userByEmail(email || "");
  if (!u || hash(password || "", u.salt) !== u.pass) return fail(res, 400, "이메일 또는 비밀번호가 맞지 않아요.");
  setSession(res, u.id);
  res.json(publicUser(u));
});

app.post("/api/logout", (req, res) => {
  res.clearCookie("sid");
  res.json({ ok: true });
});

app.get("/api/me", needLogin, (req, res) => res.json(publicUser(req.user)));

app.put("/api/settings", needLogin, (req, res) => {
  const { name, center, styleSample } = req.body || {};
  if (name !== undefined) req.user.name = String(name).slice(0, 40);
  if (center !== undefined) req.user.center = String(center).slice(0, 60);
  if (styleSample !== undefined) req.user.styleSample = String(styleSample).slice(0, 3000);
  store.save();
  res.json(publicUser(req.user));
});

app.get("/api/info", (req, res) =>
  res.json({
    docTypes: Object.fromEntries(Object.entries(DOC_TYPES).map(([k, v]) => [k, v.name])),
    plans: PLANS,
    aiMock: MOCK,
    billing: { enabled: billing.ENABLED, clientKey: billing.TOSS_CLIENT_KEY },
  })
);

/* ---------- 내 양식 ---------- */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const myTemplate = (req) => store.db.templates.find((t) => t.id === req.params.id && t.userId === req.user.id);

app.get("/api/templates", needLogin, (req, res) => {
  res.json(store.db.templates.filter((t) => t.userId === req.user.id).map(({ userId, ...t }) => t));
});

app.post("/api/templates", needLogin, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return fail(res, 400, "파일을 골라 주세요.");
    if (!/\.hwpx$/i.test(req.file.originalname)) return fail(res, 400, "HWPX 파일만 올릴 수 있어요. 한글에서 [파일]→[다른 이름으로 저장]→형식 'HWPX'로 저장해 주세요.");
    if (store.db.templates.filter((t) => t.userId === req.user.id).length >= 50) return fail(res, 400, "양식은 50개까지 올릴 수 있어요.");
    const found = await findFields(req.file.buffer);
    if (!found.length) return fail(res, 400, "채울 칸을 찾지 못했어요. 양식의 빈칸에 {{관찰내용}} 처럼 자리표시를 넣어 저장한 뒤 다시 올려 주세요.");
    const docType = DOC_TYPES[req.body.docType] ? req.body.docType : "other";
    const t = {
      id: store.id(),
      userId: req.user.id,
      name: String(req.body.name || req.file.originalname.replace(/\.hwpx$/i, "")).slice(0, 60),
      docType,
      filename: Buffer.from(req.file.originalname, "latin1").toString("utf8"),
      fields: found.map((f) => ({ ...f, mode: guessMode(f.label), hint: "" })),
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(store.templatePath(t.id), req.file.buffer);
    store.db.templates.push(t);
    store.save();
    const { userId, ...out } = t;
    res.json(out);
  } catch (e) {
    fail(res, 400, e.message);
  }
});

app.patch("/api/templates/:id", needLogin, (req, res) => {
  const t = myTemplate(req);
  if (!t) return fail(res, 404, "양식을 찾지 못했어요.");
  const { name, docType, fields } = req.body || {};
  if (name) t.name = String(name).slice(0, 60);
  if (docType && DOC_TYPES[docType]) t.docType = docType;
  if (Array.isArray(fields)) {
    for (const f of t.fields) {
      const g = fields.find((x) => x.key === f.key);
      if (!g) continue;
      if (["ai", "direct", "skip"].includes(g.mode)) f.mode = g.mode;
      if (g.hint !== undefined) f.hint = String(g.hint).slice(0, 100);
    }
  }
  store.save();
  const { userId, ...out } = t;
  res.json(out);
});

app.delete("/api/templates/:id", needLogin, (req, res) => {
  const t = myTemplate(req);
  if (!t) return fail(res, 404, "양식을 찾지 못했어요.");
  store.db.templates = store.db.templates.filter((x) => x !== t);
  fs.rmSync(store.templatePath(t.id), { force: true });
  store.save();
  res.json({ ok: true });
});

/* ---------- 서류 만들기 ---------- */
// 1단계: AI 글쓰기 (미리보기로 돌려줌. 선생님이 고친 뒤 2단계에서 파일로)
// 아이 정보가 들어 있는 키워드·결과 글은 서버에 저장하지 않는다(건수·토큰 수만 기록).
app.post("/api/generate", needLogin, async (req, res) => {
  const t = store.db.templates.find((x) => x.id === req.body?.templateId && x.userId === req.user.id);
  if (!t) return fail(res, 404, "양식을 찾지 못했어요.");
  const access = accessOf(req.user, usedFor(req.user));
  if (!access.ok) return fail(res, 402, access.reason);

  const direct = req.body.direct || {};
  const keywords = String(req.body.keywords || "").slice(0, 3000);
  const ageGroup = String(req.body.ageGroup || "").slice(0, 40);
  const aiFields = t.fields.filter((f) => f.mode === "ai");
  const known = {};
  for (const f of t.fields) if (f.mode === "direct" && direct[f.key]) known[f.label] = String(direct[f.key]).slice(0, 500);

  try {
    const out = await writeFields({ docType: t.docType, aiFields, known, keywords, ageGroup, styleSample: req.user.styleSample });
    const values = {};
    aiFields.forEach((f, i) => (values[f.key] = out.texts[i]));
    store.addUsage(req.user.id, {
      templateId: t.id, docType: t.docType, mock: !!out.mock, model: out.mock ? null : MODEL,
      inputTokens: out.usage?.input_tokens || 0, outputTokens: out.usage?.output_tokens || 0,
    });
    res.json({ values, mock: !!out.mock, me: publicUser(req.user) });
  } catch (e) {
    console.error("[AI]", e);
    fail(res, 502, e.message?.startsWith("AI") || e.message?.startsWith("글이") ? e.message : "AI 글쓰기에 실패했어요. 잠시 뒤 다시 해 주세요.");
  }
});

// 2단계: 내 양식에 채운 HWPX 내려받기
app.post("/api/fill", needLogin, async (req, res) => {
  const t = store.db.templates.find((x) => x.id === req.body?.templateId && x.userId === req.user.id);
  if (!t) return fail(res, 404, "양식을 찾지 못했어요.");
  const values = {};
  for (const f of t.fields) {
    const v = req.body.values?.[f.key];
    values[f.key] = f.mode !== "skip" && typeof v === "string" ? v.slice(0, 5000) : ""; // 비운 자리표시는 지워진다
  }
  try {
    const buf = await fillHwpx(fs.readFileSync(store.templatePath(t.id)), values);
    const name = `${t.name}_${new Date().toISOString().slice(0, 10)}.hwpx`;
    res.set("Content-Type", "application/hwp+zip");
    res.set("Content-Disposition", `attachment; filename="document.hwpx"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(buf);
  } catch (e) {
    fail(res, 500, "파일을 만들지 못했어요: " + e.message);
  }
});

app.get("/api/templates/:id/original", needLogin, (req, res) => {
  const t = myTemplate(req);
  if (!t) return fail(res, 404, "양식을 찾지 못했어요.");
  res.set("Content-Disposition", `attachment; filename="template.hwpx"; filename*=UTF-8''${encodeURIComponent(t.filename)}`);
  res.sendFile(store.templatePath(t.id));
});

/* ---------- 구독·결제 ---------- */
app.post("/api/billing/demo", needLogin, (req, res) => {
  try {
    billing.demoSubscribe(req.user, req.body?.plan);
    res.json(publicUser(req.user));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

app.get("/api/billing/customer", needLogin, (req, res) =>
  res.json({ customerKey: req.user.customerKey, email: req.user.email, name: req.user.name || req.user.email })
);

// 토스 카드 등록 창이 끝나면 여기로 돌아온다
app.get("/billing/success", async (req, res) => {
  const user = readSession(req);
  const back = (msg) => res.redirect("/#billing?msg=" + encodeURIComponent(msg));
  if (!user) return back("로그인이 풀렸어요. 다시 로그인 후 결제해 주세요.");
  if (req.query.customerKey !== user.customerKey) return back("결제 정보가 맞지 않아요.");
  try {
    await billing.startSubscription(user, String(req.query.plan), String(req.query.authKey));
    back("결제가 끝났어요. 고맙습니다!");
  } catch (e) {
    back("결제에 실패했어요: " + e.message);
  }
});
app.get("/billing/fail", (req, res) => res.redirect("/#billing?msg=" + encodeURIComponent("카드 등록이 취소되었어요. " + (req.query.message || ""))));

app.post("/api/billing/cancel", needLogin, (req, res) => {
  billing.cancel(req.user);
  res.json(publicUser(req.user));
});

app.get("/api/billing/history", needLogin, (req, res) => {
  res.json(store.db.payments.filter((p) => p.userId === req.user.id).map(({ userId, paymentKey, ...p }) => p).reverse());
});

app.delete("/api/account", needLogin, (req, res) => {
  const u = req.user;
  if (hash(req.body?.password || "", u.salt) !== u.pass) return fail(res, 400, "비밀번호가 맞지 않아요.");
  for (const t of store.db.templates.filter((t) => t.userId === u.id)) fs.rmSync(store.templatePath(t.id), { force: true });
  store.db.templates = store.db.templates.filter((t) => t.userId !== u.id);
  store.db.usage = store.db.usage.filter((x) => x.userId !== u.id);
  store.db.users = store.db.users.filter((x) => x.id !== u.id);
  // 결제 기록은 전자상거래법상 5년 보관 — 이메일만 남기고 나머지 개인정보는 지움
  store.db.payments.filter((p) => p.userId === u.id).forEach((p) => (p.deletedUserEmail = u.email));
  store.save();
  res.clearCookie("sid");
  res.json({ ok: true });
});

/* ---------- 운영자용 숫자 (ADMIN_EMAILS 에 적은 사람만) ---------- */
app.get("/api/admin/stats", needLogin, (req, res) => {
  if (!ADMIN_EMAILS.includes(req.user.email)) return fail(res, 403, "운영자만 볼 수 있어요.");
  const m = store.monthKey();
  const month = store.db.usage.filter((u) => u.month === m && !u.mock);
  const inTok = month.reduce((s, u) => s + (u.inputTokens || 0), 0);
  const outTok = month.reduce((s, u) => s + (u.outputTokens || 0), 0);
  const revenue = store.db.payments.filter((p) => p.at.startsWith(m) && !p.demo).reduce((s, p) => s + p.amount, 0);
  res.json({
    month: m,
    users: store.db.users.length,
    byStatus: store.db.users.reduce((o, u) => ((o[u.status] = (o[u.status] || 0) + 1), o), {}),
    documentsThisMonth: month.length,
    tokens: { input: inTok, output: outTok },
    revenueThisMonth: revenue,
  });
});

/* ---------- 매일 자동결제 ---------- */
setInterval(() => billing.renewDue().catch((e) => console.error(e)), 60 * 60 * 1000); // 1시간마다 확인(하루 1번만 결제 시도)
setTimeout(() => billing.renewDue().catch((e) => console.error(e)), 10 * 1000);

app.listen(PORT, () => {
  console.log(`✅ 보육서류 도우미가 켜졌어요: ${BASE_URL}`);
  console.log(`   AI: ${MOCK ? "연습 모드 (ANTHROPIC_API_KEY 없음)" : MODEL} · 결제: ${billing.ENABLED ? "토스페이먼츠" : "연습 결제"}`);
});
