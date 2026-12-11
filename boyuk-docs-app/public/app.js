/* 보육서류 도우미 — 화면 */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const won = (n) => n.toLocaleString("ko-KR") + "원";
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("ko-KR") : "");

let me = null, info = null, templates = [], lastValues = null;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {},
    body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body,
  });
  if (res.status === 401) { me = null; route(); throw new Error("로그인이 필요해요."); }
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json() : await res.blob();
  if (!res.ok) throw new Error(data.error || "문제가 생겼어요.");
  return data;
}

/* ---------- 화면 전환 ---------- */
function route() {
  const [page, query] = (location.hash.slice(1) || "make").split("?");
  document.querySelectorAll("main > section").forEach((s) => (s.hidden = true));
  $("#nav").hidden = !me;
  if (!me) { $("#auth").hidden = false; return; }
  const sec = document.getElementById(page) || $("#make");
  sec.hidden = false;
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + sec.id));
  const msg = new URLSearchParams(query || "").get("msg");
  if (msg) { alert(msg); history.replaceState(null, "", "#" + sec.id); refreshMe(); }
  ({ make: drawMake, templates: drawTemplates, billing: drawBilling, settings: drawSettings })[sec.id]?.();
}
window.addEventListener("hashchange", route);

function drawBanner() {
  const b = $("#banner");
  const notes = [];
  if (info?.aiMock) notes.push("지금은 연습 모드예요: AI 대신 예시 글이 들어가요.");
  if (me && !me.access.ok) notes.push(me.access.reason);
  else if (me?.status === "trial") notes.push(`무료 체험 중 (${day(me.trialEnds)}까지, 남은 ${me.access.left}건)`);
  b.hidden = !notes.length;
  b.textContent = notes.join("  ·  ");
}

async function refreshMe() {
  try { me = await api("/api/me"); } catch { me = null; }
  drawBanner();
}

/* ---------- 로그인 / 가입 ---------- */
let authMode = "login";
document.querySelectorAll("[data-auth]").forEach((b) =>
  b.addEventListener("click", () => {
    authMode = b.dataset.auth;
    document.querySelectorAll("[data-auth]").forEach((x) => x.classList.toggle("on", x === b));
    $(".signup-only").hidden = authMode !== "signup";
    $("#authForm button").textContent = authMode === "signup" ? "가입하고 14일 무료로 쓰기" : "로그인";
  })
);
$("#authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    me = await api(authMode === "signup" ? "/api/signup" : "/api/login", {
      method: "POST",
      body: { email: f.get("email"), password: f.get("password"), name: f.get("name"), center: f.get("center"), agree: !!f.get("agree") },
    });
    $("#authMsg").textContent = "";
    drawBanner();
    location.hash = authMode === "signup" ? "#templates" : "#make";
    route();
  } catch (err) { $("#authMsg").textContent = err.message; }
});
$("#logout").addEventListener("click", async () => { await api("/api/logout", { method: "POST" }); me = null; drawBanner(); route(); });

/* ---------- 서류 만들기 ---------- */
async function drawMake() {
  templates = await api("/api/templates");
  $("#noTemplate").hidden = templates.length > 0;
  $("#makeBody").hidden = templates.length === 0;
  if (!templates.length) return;
  const sel = $("#tplSelect");
  const prev = sel.value;
  sel.innerHTML = templates.map((t) => `<option value="${t.id}">${esc(t.name)} (${esc(info.docTypes[t.docType])})</option>`).join("");
  if (templates.some((t) => t.id === prev)) sel.value = prev;
  drawDirect();
  $("#quota").textContent = me.access.ok ? `이번 ${me.status === "trial" ? "체험" : "달"} 남은 건수: ${me.access.left}건` : me.access.reason;
}
$("#tplSelect").addEventListener("change", () => { $("#result").hidden = true; drawDirect(); });

const currentTpl = () => templates.find((t) => t.id === $("#tplSelect").value);

function drawDirect() {
  const t = currentTpl();
  const direct = t.fields.filter((f) => f.mode === "direct");
  $("#directBox").innerHTML = direct.length
    ? `<p class="muted">직접 적는 칸 (비워 두면 빈칸으로 남아요)</p>` +
      direct.map((f) => `<label>${esc(f.label)} <input data-key="${esc(f.key)}" /></label>`).join("")
    : "";
  const today = new Date().toLocaleDateString("ko-KR");
  $("#directBox").querySelectorAll("input").forEach((i) => {
    const label = t.fields.find((f) => f.key === i.dataset.key).label;
    if (/날짜|일자|일시/.test(label)) i.value = today;
    if (/반/.test(label) && me.center) i.placeholder = "예: 하늘반";
    if (/교사|담임|작성자/.test(label) && me.name) i.value = me.name;
  });
}

async function generate() {
  const t = currentTpl();
  const direct = {};
  $("#directBox").querySelectorAll("input").forEach((i) => (direct[i.dataset.key] = i.value));
  const btn = $("#genBtn");
  btn.disabled = true; btn.textContent = "✨ 쓰는 중… (10~40초)";
  try {
    const out = await api("/api/generate", {
      method: "POST",
      body: { templateId: t.id, direct, keywords: $("#keywords").value, ageGroup: $("#ageGroup").value },
    });
    me = out.me; drawBanner();
    lastValues = { ...direct, ...out.values };
    drawResult(t);
    $("#quota").textContent = `남은 건수: ${me.access.left ?? 0}건`;
  } catch (err) { alert(err.message); }
  btn.disabled = false; btn.textContent = "✨ AI로 채우기";
}
$("#genBtn").addEventListener("click", generate);
$("#regenBtn").addEventListener("click", generate);

function drawResult(t) {
  $("#result").hidden = false;
  $("#resultFields").innerHTML = t.fields
    .filter((f) => f.mode !== "skip")
    .map((f) => {
      const v = lastValues[f.key] || "";
      const rows = Math.min(12, Math.max(2, Math.ceil(v.length / 45) + (v.match(/\n/g) || []).length));
      return `<label>${esc(f.label)}${f.mode === "ai" ? '<span class="badge">AI</span>' : ""}
        <textarea data-key="${esc(f.key)}" rows="${rows}">${esc(v)}</textarea></label>`;
    })
    .join("");
  $("#result").scrollIntoView({ behavior: "smooth" });
}

$("#downloadBtn").addEventListener("click", async () => {
  const t = currentTpl();
  const values = {};
  $("#resultFields").querySelectorAll("textarea").forEach((x) => (values[x.dataset.key] = x.value));
  try {
    const blob = await api("/api/fill", { method: "POST", body: { templateId: t.id, values } });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${t.name}_${new Date().toISOString().slice(0, 10)}.hwpx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) { alert(err.message); }
});

/* ---------- 내 양식 ---------- */
async function drawTemplates() {
  $("#docTypeSelect").innerHTML = Object.entries(info.docTypes).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  templates = await api("/api/templates");
  $("#tplList").innerHTML = templates.length
    ? `<div class="card"><h3>올린 양식 ${templates.length}개</h3>${templates.map(tplCard).join("")}</div>`
    : "";
}

function tplCard(t) {
  const opts = (m) => [["ai", "AI가 쓰기"], ["direct", "직접 적기"], ["skip", "비워 두기"]]
    .map(([v, n]) => `<option value="${v}" ${m === v ? "selected" : ""}>${n}</option>`).join("");
  return `<div class="tpl" data-id="${t.id}">
    <div class="row"><b>${esc(t.name)}</b><span class="badge">${esc(info.docTypes[t.docType])}</span>
      <span class="muted">${esc(t.filename)} · 칸 ${t.fields.length}개${t.fields[0]?.kind === "cell" ? " (빈칸 자동 찾기)" : ""}</span></div>
    <details><summary class="muted">칸 설정 보기 / 고치기</summary>
      <p class="muted">각 칸을 AI가 쓸지, 선생님이 직접 적을지 고를 수 있어요. ‘길이 안내’에 “2줄”, “5문장”처럼 적으면 그 길이에 맞춰 써요.</p>
      ${t.fields.map((f) => `<div class="field-row" data-key="${esc(f.key)}">
        <span>${esc(f.label)}</span>
        <select>${opts(f.mode)}</select>
        <input placeholder="길이 안내 (선택)" value="${esc(f.hint)}" />
      </div>`).join("")}
      <div class="row" style="margin-top:10px">
        <button class="primary" data-act="save">칸 설정 저장</button>
        <a class="ghost" href="/api/templates/${t.id}/original">원본 받기</a>
        <button class="ghost danger" data-act="del">양식 지우기</button>
      </div>
    </details>
  </div>`;
}

$("#tplList").addEventListener("click", async (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  const box = e.target.closest(".tpl");
  const id = box.dataset.id;
  try {
    if (act === "del") {
      if (!confirm("이 양식을 지울까요?")) return;
      await api(`/api/templates/${id}`, { method: "DELETE" });
    } else {
      const fields = [...box.querySelectorAll(".field-row")].map((r) => ({ key: r.dataset.key, mode: $("select", r).value, hint: $("input", r).value }));
      await api(`/api/templates/${id}`, { method: "PATCH", body: { fields } });
      alert("저장했어요.");
    }
    drawTemplates();
  } catch (err) { alert(err.message); }
});

$("#uploadForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("button", e.target);
  btn.disabled = true;
  try {
    const t = await api("/api/templates", { method: "POST", body: new FormData(e.target) });
    $("#uploadMsg").textContent = "";
    e.target.reset();
    alert(`올렸어요! 채울 칸 ${t.fields.length}개를 찾았어요: ${t.fields.map((f) => f.label).join(", ")}`);
    drawTemplates();
  } catch (err) { $("#uploadMsg").textContent = err.message; }
  btn.disabled = false;
});

/* ---------- 구독·결제 ---------- */
async function drawBilling() {
  const s = me;
  let status;
  if (s.status === "trial") status = `무료 체험 중 — ${day(s.trialEnds)}까지`;
  else if (s.status === "active") status = `${esc(s.planName)} 이용 중 — 다음 결제일 ${day(s.periodEnd)} ${s.cardInfo ? `(${esc(s.cardInfo)})` : ""}`;
  else if (s.status === "canceled") status = `해지됨 — ${day(s.periodEnd)}까지 쓸 수 있어요`;
  else status = `결제가 되지 않았어요. 카드를 다시 등록해 주세요.`;
  $("#subStatus").innerHTML = `<h3>지금 상태</h3><p>${status}</p>
    <p class="muted">이번 ${s.status === "trial" ? "체험" : "달"} 사용: ${s.used}건</p>
    ${s.status === "active" ? `<button class="ghost danger" id="cancelBtn">구독 해지</button>` : ""}`;
  $("#cancelBtn")?.addEventListener("click", async () => {
    if (!confirm("구독을 해지할까요? 이미 결제한 기간까지는 계속 쓸 수 있어요.")) return;
    me = await api("/api/billing/cancel", { method: "POST" });
    drawBilling();
  });

  $("#planCards").innerHTML = Object.entries(info.plans)
    .filter(([, p]) => p.price)
    .map(([k, p]) => `<div class="card plan ${s.status === "active" && s.plan === k ? "current" : ""}">
      <h3>${esc(p.name)}</h3><div class="price">${won(p.price)}<span class="muted"> / 월</span></div>
      <p class="muted">${esc(p.note)}</p>
      <button class="primary" data-plan="${k}">${s.status === "active" && s.plan === k ? "이용 중" : info.billing.enabled ? "카드 등록하고 시작" : "연습 결제로 시작"}</button>
    </div>`).join("");
  $("#planCards").querySelectorAll("[data-plan]").forEach((b) => b.addEventListener("click", () => subscribe(b.dataset.plan)));

  const hist = await api("/api/billing/history");
  $("#history").innerHTML = hist.length
    ? hist.map((h) => `<div>${day(h.at)} · ${esc(info.plans[h.plan]?.name || h.plan)} · ${h.demo ? "연습 결제" : won(h.amount)}
        ${h.receiptUrl ? ` · <a href="${esc(h.receiptUrl)}" target="_blank" rel="noopener">영수증</a>` : ""}</div>`).join("")
    : "없음";
}

async function subscribe(plan) {
  try {
    if (!info.billing.enabled) {
      me = await api("/api/billing/demo", { method: "POST", body: { plan } });
      alert("연습 결제로 구독되었어요. (실제 돈은 나가지 않아요)");
      drawBanner(); drawBilling();
      return;
    }
    await loadScript("https://js.tosspayments.com/v2/standard");
    const c = await api("/api/billing/customer");
    const toss = TossPayments(info.billing.clientKey);
    await toss.payment({ customerKey: c.customerKey }).requestBillingAuth({
      method: "CARD",
      successUrl: `${location.origin}/billing/success?plan=${plan}`,
      failUrl: `${location.origin}/billing/fail`,
      customerEmail: c.email,
      customerName: c.name,
    });
  } catch (err) { if (err.code !== "USER_CANCEL") alert(err.message); }
}

function loadScript(src) {
  return new Promise((ok, no) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => no(new Error("결제창을 불러오지 못했어요."));
    document.head.appendChild(s);
  });
}

/* ---------- 설정 ---------- */
function drawSettings() {
  const f = $("#settingsForm").elements;
  f.name.value = me.name || "";
  f.center.value = me.center || "";
  f.styleSample.value = me.styleSample || "";
}
$("#settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  me = await api("/api/settings", { method: "PUT", body: { name: f.name.value, center: f.center.value, styleSample: f.styleSample.value } });
  $("#settingsMsg").textContent = "저장했어요.";
  setTimeout(() => ($("#settingsMsg").textContent = ""), 2000);
});

$("#deleteAccount").addEventListener("click", async () => {
  const pw = prompt("탈퇴하면 올린 양식과 계정이 모두 지워지고 자동결제도 멈춰요.\n확인을 위해 비밀번호를 적어 주세요.");
  if (!pw) return;
  try {
    await api("/api/account", { method: "DELETE", body: { password: pw } });
    alert("탈퇴되었어요. 그동안 고맙습니다.");
    me = null; drawBanner(); location.hash = ""; route();
  } catch (err) { alert(err.message); }
});

/* ---------- 시작 ---------- */
(async () => {
  info = await api("/api/info");
  await refreshMe();
  route();
})();
