const test = require("node:test");
const assert = require("node:assert");
const JSZip = require("jszip");
const { findFields, fillHwpx, extractText } = require("../lib/hwpx");
const { makeSample } = require("./sample");

test("자리표시 {{ }} 찾기 — 여러 조각으로 나뉜 것도 찾는다", async () => {
  const buf = await makeSample(true);
  const fields = await findFields(buf);
  assert.deepStrictEqual(fields.map((f) => f.label), ["날짜", "반이름", "관찰내용"]);
});

test("자리표시 채우기 + 줄바꿈", async () => {
  const buf = await makeSample(true);
  const out = await fillHwpx(buf, { "ph:날짜": "2026. 12. 11.", "ph:반이름": "하늘반", "ph:관찰내용": "첫 줄\n둘째 줄" });
  const text = await extractText(out);
  assert.match(text, /날짜: 2026\. 12\. 11\. \/ 반: 하늘반/);
  assert.match(text, /첫 줄\n둘째 줄/);
  assert.doesNotMatch(text, /\{\{/);
  const zip = await JSZip.loadAsync(out);
  assert.strictEqual(Object.keys(zip.files)[0], "mimetype", "mimetype 이 맨 앞");
  const xml = await zip.file("Contents/section0.xml").async("string");
  assert.match(xml, /^<\?xml/);
  assert.match(xml, /<hp:lineBreak\/>/);
});

test("자리표시가 없으면 표의 제목 옆 빈칸을 찾는다", async () => {
  const buf = await makeSample(false);
  const fields = await findFields(buf);
  assert.deepStrictEqual(fields.map((f) => f.label), ["유아명", "관찰 내용", "교사 지원"]);
  const values = Object.fromEntries(fields.map((f) => [f.key, f.label + " 채움"]));
  const out = await fillHwpx(buf, values);
  const text = await extractText(out);
  for (const f of fields) assert.match(text, new RegExp(f.label + " 채움"));
});

test("HWPX 가 아닌 파일은 쉬운 말로 거절", async () => {
  await assert.rejects(() => findFields(Buffer.from("hello")), /HWPX/);
});
