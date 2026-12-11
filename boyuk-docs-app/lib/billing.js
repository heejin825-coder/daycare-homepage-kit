/* =====================================================================
   정기결제 (토스페이먼츠 자동결제 · 빌링)

   흐름
   1) 화면에서 카드 등록 창을 띄운다 (토스 결제창, 카드번호는 우리 서버에 오지 않음)
   2) 등록이 끝나면 /billing/success 로 돌아오며 authKey 를 받는다
   3) 서버가 authKey → billingKey(카드 대신 쓰는 열쇠)로 바꾸고 첫 달을 결제한다
   4) 매일 한 번 "오늘 결제일인 구독자"를 찾아 billingKey 로 다음 달을 결제한다

   키가 없으면(TOSS_SECRET_KEY 비어 있음) "연습 결제" 버튼으로 바로 구독 상태가 된다.
   ===================================================================== */
const crypto = require("crypto");
const store = require("./db");
const { PLANS } = require("./plans");

const TOSS_CLIENT_KEY = process.env.TOSS_CLIENT_KEY || "";
const TOSS_SECRET_KEY = process.env.TOSS_SECRET_KEY || "";
const ENABLED = Boolean(TOSS_CLIENT_KEY && TOSS_SECRET_KEY);
const API = "https://api.tosspayments.com/v1";

const auth = () => "Basic " + Buffer.from(TOSS_SECRET_KEY + ":").toString("base64");

async function toss(pathname, body) {
  const res = await fetch(API + pathname, {
    method: "POST",
    headers: { Authorization: auth(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `결제 서버 오류 (${res.status})`);
  return data;
}

function addMonth(from) {
  const d = new Date(from);
  d.setMonth(d.getMonth() + 1);
  return d.toISOString();
}

/** 카드 등록 후: billingKey 발급 + 첫 결제 */
async function startSubscription(user, planKey, authKey) {
  const plan = PLANS[planKey];
  if (!plan || !plan.price) throw new Error("요금제를 다시 골라 주세요.");
  const issued = await toss("/billing/authorizations/issue", { authKey, customerKey: user.customerKey });
  user.billingKey = issued.billingKey;
  user.cardInfo = issued.card ? `${issued.cardCompany || ""} ${issued.card.number || ""}`.trim() : "";
  await charge(user, planKey);
}

/** billingKey 로 한 달 결제 */
async function charge(user, planKey) {
  const plan = PLANS[planKey];
  const orderId = "sub_" + crypto.randomBytes(10).toString("hex");
  const paid = await toss(`/billing/${encodeURIComponent(user.billingKey)}`, {
    customerKey: user.customerKey,
    amount: plan.price,
    orderId,
    orderName: `보육서류 도우미 ${plan.name} 1개월`,
    customerEmail: user.email,
    customerName: user.name || user.email,
  });
  const base = user.periodEnd && new Date(user.periodEnd) > new Date() ? user.periodEnd : new Date().toISOString();
  user.plan = planKey;
  user.status = "active";
  user.periodEnd = addMonth(base);
  user.failCount = 0;
  store.db.payments.push({
    userId: user.id, orderId, amount: plan.price, plan: planKey,
    paymentKey: paid.paymentKey, receiptUrl: paid.receipt && paid.receipt.url, at: new Date().toISOString(),
  });
  store.save();
}

/** 연습 결제 (키가 없을 때만) */
function demoSubscribe(user, planKey) {
  if (ENABLED) throw new Error("실제 결제가 켜져 있어 연습 결제는 쓸 수 없어요.");
  if (!PLANS[planKey] || !PLANS[planKey].price) throw new Error("요금제를 다시 골라 주세요.");
  user.plan = planKey;
  user.status = "active";
  user.periodEnd = addMonth(new Date());
  store.db.payments.push({ userId: user.id, orderId: "demo", amount: 0, plan: planKey, at: new Date().toISOString(), demo: true });
  store.save();
}

/** 매일 돌리는 자동 결제. 실패하면 3일간 하루 한 번 다시 시도하고 멈춘다. */
async function renewDue() {
  if (!ENABLED) return;
  const now = new Date();
  for (const u of store.db.users) {
    if (!u.billingKey || u.status === "canceled" || !u.plan || !u.periodEnd) continue;
    if (new Date(u.periodEnd) > now) continue;
    if (u.lastTry && now - new Date(u.lastTry) < 20 * 3600 * 1000) continue; // 하루 한 번만
    u.lastTry = now.toISOString();
    try {
      await charge(u, u.plan);
      console.log(`[자동결제] ${u.email} 성공`);
    } catch (e) {
      u.failCount = (u.failCount || 0) + 1;
      u.status = "past_due";
      if (u.failCount >= 3) u.billingKey = null; // 3번 실패하면 자동결제 멈춤
      console.warn(`[자동결제] ${u.email} 실패(${u.failCount}): ${e.message}`);
    }
    store.save();
  }
}

function cancel(user) {
  user.status = "canceled"; // 이미 낸 기간(periodEnd)까지는 계속 쓸 수 있다
  user.billingKey = null;
  store.save();
}

module.exports = { ENABLED, TOSS_CLIENT_KEY, startSubscription, demoSubscribe, renewDue, cancel };
