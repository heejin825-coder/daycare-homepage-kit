/* 시험용 아주 작은 HWPX 만들기 (자동 시험에만 씀. 실제 한글 양식은 사용자가 올린다) */
const JSZip = require("jszip");

const NS = 'xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"';
const seg = '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0"/></hp:linesegarray>';
const para = (inner) => `<hp:p paraPrIDRef="0" styleIDRef="0">${inner}${seg}</hp:p>`;
const run = (t) => `<hp:run charPrIDRef="0">${t === null ? "" : `<hp:t>${t}</hp:t>`}</hp:run>`;
const cell = (col, row, inner) =>
  `<hp:tc><hp:subList>${para(inner)}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>`;

function sectionXml(withPlaceholders) {
  const top = withPlaceholders
    ? para(run("날짜: {{날") + run("짜}}") + run(" / 반: {{반이름}}")) + para(run("{{관찰내용}}"))
    : para(run("관찰일지"));
  const table =
    `<hp:p paraPrIDRef="0"><hp:run charPrIDRef="0"><hp:tbl rowCnt="3" colCnt="2">` +
    `<hp:tr>${cell(0, 0, run("유아명"))}${cell(1, 0, run(null))}</hp:tr>` +
    `<hp:tr>${cell(0, 1, run("관찰 내용"))}${cell(1, 1, run(null))}</hp:tr>` +
    `<hp:tr>${cell(0, 2, run("교사 지원"))}${cell(1, 2, "")}</hp:tr>` +
    `</hp:tbl></hp:run></hp:p>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec ${NS}>${top}${table}</hs:sec>`;
}

async function makeSample(withPlaceholders) {
  const zip = new JSZip();
  zip.file("mimetype", "application/hwp+zip", { compression: "STORE" });
  zip.file("META-INF/container.xml", "<container/>");
  zip.file("Contents/content.hpf", "<opf/>");
  zip.file("Contents/section0.xml", sectionXml(withPlaceholders));
  zip.file("Preview/PrvText.txt", "미리보기");
  return zip.generateAsync({ type: "nodebuffer" });
}

module.exports = { makeSample };
