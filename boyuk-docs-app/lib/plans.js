/* =====================================================================
   요금제 — 값만 바꾸면 화면·결제 금액이 같이 바뀐다.
   (금액은 부가세 포함, 원 단위)
   ===================================================================== */
const PLANS = {
  trial:  { name: "무료 체험",  price: 0,     monthlyLimit: 30,  days: 14, note: "가입 후 14일, 30건까지" },
  teacher:{ name: "교사 플랜",  price: 9900,  monthlyLimit: 100, note: "선생님 한 분 · 한 달 100건" },
  center: { name: "원 플랜",    price: 39000, monthlyLimit: 600, note: "원 계정 하나를 여러 선생님이 함께 · 한 달 600건" },
};

/** 지금 서류를 만들 수 있는지와, 이번 달 남은 건수 */
function accessOf(user, usedThisMonth) {
  const now = Date.now();
  if (user.status === "trial") {
    if (now > new Date(user.trialEnds).getTime()) return { ok: false, reason: "무료 체험 기간이 끝났어요. [구독·결제]에서 요금제를 골라 주세요." };
    const limit = PLANS.trial.monthlyLimit;
    // 체험은 기간 전체 30건
    return usedThisMonth >= limit ? { ok: false, reason: "체험 30건을 모두 썼어요." } : { ok: true, left: limit - usedThisMonth, limit };
  }
  const plan = PLANS[user.plan];
  const paidUntil = user.periodEnd ? new Date(user.periodEnd).getTime() : 0;
  if (!plan || now > paidUntil) return { ok: false, reason: "구독 기간이 끝났거나 결제가 되지 않았어요. [구독·결제]를 확인해 주세요." };
  if (usedThisMonth >= plan.monthlyLimit) return { ok: false, reason: `이번 달 ${plan.monthlyLimit}건을 모두 썼어요. 다음 달 1일에 다시 채워져요.` };
  return { ok: true, left: plan.monthlyLimit - usedThisMonth, limit: plan.monthlyLimit };
}

module.exports = { PLANS, accessOf };
