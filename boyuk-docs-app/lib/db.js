/* =====================================================================
   아주 단순한 저장소 (data/db.json 파일 하나)
   - 구독자 수십~수백 명까지는 이걸로 충분하다.
   - 더 커지면 같은 함수 이름을 유지한 채 PostgreSQL(Supabase 등)로 바꾸면 된다.
   ===================================================================== */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const TEMPLATE_DIR = path.join(DATA_DIR, "templates");
fs.mkdirSync(TEMPLATE_DIR, { recursive: true });

const empty = () => ({ users: [], templates: [], usage: [], payments: [] });
let db = fs.existsSync(DB_FILE) ? { ...empty(), ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) } : empty();

function save() {
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE); // 쓰다가 꺼져도 파일이 깨지지 않게
}

const id = () => crypto.randomUUID();
const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

module.exports = {
  get db() { return db; },
  save,
  id,
  monthKey,
  TEMPLATE_DIR,
  templatePath: (tid) => path.join(TEMPLATE_DIR, tid + ".hwpx"),

  userByEmail: (email) => db.users.find((u) => u.email === String(email).trim().toLowerCase()),
  userById: (uid) => db.users.find((u) => u.id === uid),

  usedThisMonth(uid) {
    const m = monthKey();
    return db.usage.filter((x) => x.userId === uid && x.month === m).length;
  },
  addUsage(uid, info) {
    db.usage.push({ userId: uid, month: monthKey(), at: new Date().toISOString(), ...info });
    save();
  },
};
