/* =====================================================================
   AI 글쓰기 (Claude API)
   - 키: 서버 환경변수 ANTHROPIC_API_KEY  (절대 화면 쪽 코드에 넣지 않는다)
   - 키가 없으면 "연습 모드": 진짜 AI 대신 예시 글을 넣어 흐름만 시험한다.
   ===================================================================== */
const Anthropic = require("@anthropic-ai/sdk");
const { DOC_TYPES, COMMON } = require("./doctypes");

const MODEL = process.env.AI_MODEL || "claude-opus-5-5";
const EFFORT = process.env.AI_EFFORT || "low"; // 서류 글쓰기는 low 로 충분, 품질이 아쉬우면 medium
const MOCK = !process.env.ANTHROPIC_API_KEY || process.env.AI_MODE === "mock";

const client = MOCK ? null : new Anthropic();

/**
 * @param {object} p
 * @param {string} p.docType       서류 종류 키 (observation, daily ...)
 * @param {{label:string, hint?:string}[]} p.aiFields  AI 가 쓸 칸들
 * @param {Record<string,string>} p.known  선생님이 직접 넣은 칸 (참고용)
 * @param {string} p.keywords      키워드 / 메모
 * @param {string} p.ageGroup      예: "만 4세"
 * @param {string} p.styleSample   우리 원 문체 예시 (선택)
 * @returns {Promise<{texts:string[], usage?:object, mock?:boolean}>}  aiFields 와 같은 순서의 글
 */
async function writeFields({ docType, aiFields, known, keywords, ageGroup, styleSample }) {
  if (!aiFields.length) return { texts: [] };
  const type = DOC_TYPES[docType] || DOC_TYPES.other;

  if (MOCK) {
    return {
      mock: true,
      texts: aiFields.map((f) => `[연습 모드 예시] ${f.label}: ${keywords || "키워드"}을(를) 바탕으로 AI가 이 칸에 알맞은 글을 씁니다.`),
    };
  }

  const system = [
    `너는 대한민국 어린이집 교사의 서류 작성을 돕는 보조 교사다. 지금 쓰는 서류: ${type.name}.`,
    type.guide,
    COMMON,
    `- 각 칸은 서식의 칸 크기를 생각해 알맞은 길이로 쓴다(제목·짧은 칸은 한 줄, 내용 칸은 3~8문장). 칸에 길이 안내가 있으면 따른다.`,
    `- 글머리 기호나 마크다운(**, #)을 쓰지 않는다. 줄을 나눌 때만 줄바꿈을 쓴다.`,
    styleSample ? `\n<우리 원 문체 예시 — 문장 끝맺음과 길이를 이와 비슷하게>\n${styleSample.slice(0, 3000)}\n</우리 원 문체 예시>` : "",
  ].join("\n");

  const knownText = Object.entries(known || {})
    .filter(([, v]) => v)
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");

  const user = [
    ageGroup ? `연령/반: ${ageGroup}` : "",
    knownText ? `선생님이 이미 적은 칸:\n${knownText}` : "",
    `키워드·메모:\n${keywords || "(없음)"}`,
    `아래 칸을 채워 줘. 답의 f0, f1 ... 은 아래 번호와 같다.`,
    aiFields.map((f, i) => `f${i}: ${f.label}${f.hint ? ` (${f.hint})` : ""}`).join("\n"),
  ].filter(Boolean).join("\n\n");

  const properties = {};
  aiFields.forEach((f, i) => (properties[`f${i}`] = { type: "string", description: f.label }));

  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: {
      effort: EFFORT,
      format: {
        type: "json_schema",
        schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
      },
    },
    system,
    messages: [{ role: "user", content: user }],
  });

  if (response.stop_reason === "refusal") throw new Error("AI가 이 요청은 쓰지 않겠다고 했어요. 키워드를 바꿔 다시 해 주세요.");
  if (response.stop_reason === "max_tokens") throw new Error("글이 너무 길어 중간에 끊겼어요. 칸 수를 줄여 다시 해 주세요.");
  const textBlock = response.content.find((b) => b.type === "text");
  let data;
  try {
    data = JSON.parse(textBlock ? textBlock.text : "");
  } catch {
    throw new Error("AI 답을 읽지 못했어요. 잠시 뒤 다시 해 주세요.");
  }
  return { texts: aiFields.map((_, i) => String(data[`f${i}`] ?? "")), usage: response.usage };
}

module.exports = { writeFields, MOCK, MODEL };
