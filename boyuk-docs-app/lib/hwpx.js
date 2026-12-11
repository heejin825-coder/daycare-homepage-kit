/* =====================================================================
   HWPX(한글 문서) 읽기·채우기

   HWPX 는 ZIP 압축 파일이고, 안의 Contents/section0.xml ... 에 본문이 들어 있다.
   이 모듈은 두 가지 방법으로 "채울 칸"을 찾는다.

   1) 자리표시(권장) : 문서에 {{관찰내용}} 처럼 써 둔 곳
   2) 빈칸 자동 찾기 : 표에서 "관찰내용" 같은 제목 칸 바로 오른쪽(또는 아래) 칸이
                       비어 있으면 그 빈칸을 "관찰내용" 칸으로 본다.

   찾은 칸에 글을 넣고 다시 HWPX 로 묶어 돌려준다. 원래 서식(글꼴·표·결재란)은 그대로 둔다.
   ===================================================================== */
const JSZip = require("jszip");
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom");

const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;
const SECTION_RE = /^Contents\/section\d+\.xml$/i;

/* ---------- 작은 도우미 ---------- */
const kids = (el, name) =>
  Array.from(el.childNodes || []).filter((n) => n.nodeType === 1 && n.localName === name);

function descendants(el, name, out = []) {
  for (const n of Array.from(el.childNodes || [])) {
    if (n.nodeType !== 1) continue;
    if (n.localName === name) out.push(n);
    descendants(n, name, out);
  }
  return out;
}

/** 이 문단(p)에 직접 속한 <t> 들 (표 안의 다른 문단 것은 빼고) */
function ownTexts(p) {
  const out = [];
  (function walk(el) {
    for (const n of Array.from(el.childNodes || [])) {
      if (n.nodeType !== 1) continue;
      if (n.localName === "t") out.push(n);
      else if (n.localName !== "p" && n.localName !== "subList" && n.localName !== "tbl") walk(n);
    }
  })(p);
  return out;
}

function tText(t) {
  let s = "";
  for (const n of Array.from(t.childNodes || [])) {
    if (n.nodeType === 3 || n.nodeType === 4) s += n.nodeValue;
    else if (n.nodeType === 1 && n.localName === "lineBreak") s += "\n";
    else if (n.nodeType === 1 && n.localName === "tab") s += "\t";
  }
  return s;
}

function pText(p) {
  return ownTexts(p).map(tText).join("");
}

/** <t> 안의 글을 바꾼다. 줄바꿈은 <hp:lineBreak/> 로 넣는다. */
function setTText(t, text) {
  const doc = t.ownerDocument;
  while (t.firstChild) t.removeChild(t.firstChild);
  const ns = t.namespaceURI;
  const prefix = t.prefix ? t.prefix + ":" : "";
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((line, i) => {
    if (i > 0) t.appendChild(doc.createElementNS(ns, prefix + "lineBreak"));
    if (line) t.appendChild(doc.createTextNode(line));
  });
}

/** 글을 바꾼 문단의 줄 배치 정보는 지워 둔다 → 한글이 열 때 새로 계산한다. */
function dropLineSegs(p) {
  for (const ls of kids(p, "linesegarray")) p.removeChild(ls);
}

function cellParagraphs(tc) {
  const sub = kids(tc, "subList")[0];
  return sub ? kids(sub, "p") : [];
}

function cellText(tc) {
  return cellParagraphs(tc).map(pText).join("\n");
}

function cellAddr(tc) {
  const a = kids(tc, "cellAddr")[0];
  const s = kids(tc, "cellSpan")[0];
  return {
    col: a ? Number(a.getAttribute("colAddr")) : NaN,
    row: a ? Number(a.getAttribute("rowAddr")) : NaN,
    colSpan: s ? Number(s.getAttribute("colSpan")) || 1 : 1,
    rowSpan: s ? Number(s.getAttribute("rowSpan")) || 1 : 1,
  };
}

/** 칸이 비었는지: 글자가 없고, 그림·표 같은 다른 개체도 없어야 한다. */
function cellIsEmpty(tc) {
  if (cellText(tc).trim() !== "") return false;
  const sub = kids(tc, "subList")[0];
  if (!sub) return false;
  for (const p of kids(sub, "p")) {
    for (const run of kids(p, "run")) {
      for (const c of Array.from(run.childNodes)) {
        if (c.nodeType === 1 && c.localName !== "t" && c.localName !== "secPr" && c.localName !== "ctrl") return false;
      }
    }
  }
  return true;
}

/** 빈칸에 글 넣기: 첫 문단의 첫 run 에 <t> 를 만들어 넣는다. */
function writeIntoCell(tc, text) {
  const p = cellParagraphs(tc)[0];
  if (!p) return false;
  const doc = p.ownerDocument;
  const ns = p.namespaceURI;
  const prefix = p.prefix ? p.prefix + ":" : "";
  let run = kids(p, "run")[0];
  if (!run) {
    run = doc.createElementNS(ns, prefix + "run");
    run.setAttribute("charPrIDRef", "0");
    const ls = kids(p, "linesegarray")[0];
    ls ? p.insertBefore(run, ls) : p.appendChild(run);
  }
  let t = kids(run, "t")[0];
  if (!t) {
    t = doc.createElementNS(ns, prefix + "t");
    run.appendChild(t);
  }
  setTText(t, text);
  dropLineSegs(p);
  return true;
}

/* ---------- 문서 열기 ---------- */
async function openHwpx(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error("HWPX 파일을 열 수 없어요. 한글에서 [다른 이름으로 저장] → 파일 형식 'HWPX'로 저장한 파일인지 확인해 주세요. (HWP 파일은 안 돼요)");
  }
  const names = Object.keys(zip.files).filter((n) => SECTION_RE.test(n)).sort((a, b) => {
    const na = Number(a.match(/(\d+)\.xml$/i)[1]);
    const nb = Number(b.match(/(\d+)\.xml$/i)[1]);
    return na - nb;
  });
  if (!names.length) throw new Error("문서 본문(Contents/section0.xml)을 찾지 못했어요. 한글에서 HWPX 형식으로 다시 저장해 주세요.");
  const sections = [];
  for (const name of names) {
    const xml = await zip.file(name).async("string");
    const doc = new DOMParser({ onError: () => {} }).parseFromString(xml, "text/xml");
    sections.push({ name, doc });
  }
  return { zip, sections };
}

/* ---------- 칸 찾기 ---------- */
const MAX_LABEL_LEN = 20;

/**
 * 양식에서 채울 칸을 모두 찾는다.
 * 돌려주는 값: [{ key, label, kind: "placeholder" | "cell", where }]
 */
async function findFields(buffer) {
  const { sections } = await openHwpx(buffer);
  const fields = [];
  const seen = new Set();

  // 1) {{자리표시}}
  for (const { doc } of sections) {
    for (const p of descendants(doc.documentElement, "p")) {
      const text = pText(p);
      for (const m of text.matchAll(PLACEHOLDER)) {
        const label = m[1].trim();
        const key = "ph:" + label;
        if (seen.has(key)) continue;
        seen.add(key);
        fields.push({ key, label, kind: "placeholder" });
      }
    }
  }

  // 2) 표의 제목 칸 옆(또는 아래) 빈칸 — 자리표시를 하나도 안 쓴 양식일 때만
  if (!fields.length) {
    const labelCount = {};
    sections.forEach(({ doc }, si) => {
      descendants(doc.documentElement, "tc").forEach((tc, ci) => {
        if (!cellIsEmpty(tc)) return;
        const label = labelFor(tc);
        if (!label) return;
        labelCount[label] = (labelCount[label] || 0) + 1;
        const n = labelCount[label];
        const shown = n > 1 ? `${label} (${n})` : label;
        fields.push({ key: `cell:${si}:${ci}`, label: shown, kind: "cell", where: { section: si, cell: ci } });
      });
    });
  }
  return fields;
}

/** 빈칸 tc 의 제목: 같은 줄 왼쪽 칸, 없으면 바로 위 칸의 짧은 글 */
function labelFor(tc) {
  const tr = tc.parentNode;
  const tbl = tr && tr.parentNode;
  if (!tbl) return null;
  const me = cellAddr(tc);
  const all = descendantsShallowCells(tbl);
  const clean = (s) => s.replace(/\s+/g, " ").trim();
  const ok = (s) => s && s.length <= MAX_LABEL_LEN && !/^[\d\s.:/~-]+$/.test(s);

  if (!Number.isNaN(me.col)) {
    // 왼쪽 칸
    const left = all.find((c) => {
      const a = cellAddr(c);
      return a.row <= me.row && me.row < a.row + a.rowSpan && a.col + a.colSpan === me.col;
    });
    if (left) {
      const s = clean(cellText(left));
      if (ok(s)) return s;
    }
    // 위 칸
    const up = all.find((c) => {
      const a = cellAddr(c);
      return a.col <= me.col && me.col < a.col + a.colSpan && a.row + a.rowSpan === me.row;
    });
    if (up) {
      const s = clean(cellText(up));
      if (ok(s)) return s;
    }
    return null;
  }
  // cellAddr 가 없는 문서: 같은 줄 바로 앞 칸
  const prev = kids(tr, "tc")[kids(tr, "tc").indexOf(tc) - 1];
  if (prev) {
    const s = clean(cellText(prev));
    if (ok(s)) return s;
  }
  return null;
}

/** 이 표에 직접 속한 칸들(안쪽 표의 칸은 빼고) */
function descendantsShallowCells(tbl) {
  const out = [];
  for (const tr of kids(tbl, "tr")) out.push(...kids(tr, "tc"));
  return out;
}

/* ---------- 채우기 ---------- */
/**
 * values: { [key]: "넣을 글" }  (key 는 findFields 가 준 것)
 * 돌려주는 값: 채워진 HWPX Buffer
 */
async function fillHwpx(buffer, values) {
  const { zip, sections } = await openHwpx(buffer);
  const byLabel = {};
  for (const [k, v] of Object.entries(values)) {
    if (k.startsWith("ph:")) byLabel[k.slice(3)] = v ?? "";
  }

  sections.forEach(({ doc }, si) => {
    // 1) 자리표시 바꾸기
    for (const p of descendants(doc.documentElement, "p")) {
      const ts = ownTexts(p);
      if (!ts.length) continue;
      const full = ts.map(tText).join("");
      if (!PLACEHOLDER.test(full)) continue;
      PLACEHOLDER.lastIndex = 0;
      const replace = (s) => s.replace(PLACEHOLDER, (all, name) => (name.trim() in byLabel ? byLabel[name.trim()] : all));

      // 자리표시가 한 <t> 안에 온전히 있으면 그 <t> 만 바꾼다 (글꼴 유지)
      let handled = true;
      for (const t of ts) {
        const s = tText(t);
        const open = (s.match(/\{\{/g) || []).length;
        const close = (s.match(/\}\}/g) || []).length;
        if (open !== close) handled = false;
      }
      if (handled) {
        for (const t of ts) {
          const s = tText(t);
          if (PLACEHOLDER.test(s)) {
            PLACEHOLDER.lastIndex = 0;
            setTText(t, replace(s));
          }
          PLACEHOLDER.lastIndex = 0;
        }
      } else {
        // 자리표시가 여러 조각으로 나뉘어 있으면 첫 조각에 모은다
        setTText(ts[0], replace(full));
        ts.slice(1).forEach((t) => setTText(t, ""));
      }
      dropLineSegs(p);
    }

    // 2) 빈칸 채우기
    const cells = descendants(doc.documentElement, "tc");
    for (const [k, v] of Object.entries(values)) {
      const m = /^cell:(\d+):(\d+)$/.exec(k);
      if (!m || Number(m[1]) !== si || !v) continue;
      const tc = cells[Number(m[2])];
      if (tc) writeIntoCell(tc, v);
    }
  });

  // 다시 묶기: mimetype 은 맨 앞, 압축 없이 (HWPX 규칙)
  const ser = new XMLSerializer();
  const out = new JSZip();
  const mimetype = zip.file("mimetype");
  if (mimetype) out.file("mimetype", await mimetype.async("uint8array"), { compression: "STORE" });
  const changed = Object.fromEntries(sections.map((s) => [s.name, ser.serializeToString(s.doc)]));
  for (const name of Object.keys(zip.files)) {
    const f = zip.files[name];
    if (name === "mimetype") continue;
    if (f.dir) { out.folder(name); continue; }
    if (name in changed) out.file(name, changed[name]);
    else if (/^Preview\/PrvText\.txt$/i.test(name)) out.file(name, ""); // 미리보기 글은 비워 둔다(옛 자리표시가 보이지 않게)
    else out.file(name, await f.async("uint8array"));
  }
  return out.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

/** 확인용: 문서 전체 글 뽑기 */
async function extractText(buffer) {
  const { sections } = await openHwpx(buffer);
  return sections
    .map(({ doc }) => descendants(doc.documentElement, "p").map(pText).filter(Boolean).join("\n"))
    .join("\n");
}

module.exports = { findFields, fillHwpx, extractText };
