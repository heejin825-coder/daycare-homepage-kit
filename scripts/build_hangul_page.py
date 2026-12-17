"""한글칠판 앱을 암호로 잠근 페이지(index.html)로 만든다.
쓰는 법: python3 build_hangul_page.py <원본 앱.html> <암호> <출력 index.html>
앱은 AES-GCM으로 암호화돼 페이지 소스에도 보이지 않는다. 암호를 바꾸려면 다시 실행해 올린다."""
import base64, hashlib, json, os, sys, unicodedata
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

src, pw, out = sys.argv[1], sys.argv[2], sys.argv[3]
pw = unicodedata.normalize("NFC", pw.strip())
ITER = 200_000
salt, iv = os.urandom(16), os.urandom(12)
key = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ITER, 32)
ct = AESGCM(key).encrypt(iv, open(src, "rb").read(), None)
b = lambda x: base64.b64encode(x).decode()
meta = json.dumps({"salt": b(salt), "iv": b(iv), "iter": ITER})

page = r"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<title>한글칠판 · 서귀포하늘어린이집</title>
<style>
:root{--bg:#fff8e7;--card:#fff;--ink:#3a3226;--sub:#7a6e5d;--key:#2f9e6e;--err:#c4453c;--line:#eadfc8}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);
 font-family:"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif;padding:16px}
.card{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:22px;
 padding:32px 26px;box-shadow:0 10px 30px rgba(120,90,30,.08);text-align:center}
.logo{font-size:46px;line-height:1}
h1{font-size:24px;margin:12px 0 4px}
.who{color:var(--sub);font-size:14px;margin:0 0 22px}
label{display:block;text-align:left;font-size:15px;font-weight:600;margin-bottom:8px}
input{width:100%;font-size:20px;padding:14px 16px;border:2px solid var(--line);border-radius:14px;outline:none}
input:focus{border-color:var(--key)}
button{width:100%;font-size:18px;font-weight:700;padding:15px;margin-top:12px;border:0;border-radius:14px;
 background:var(--key);color:#fff;cursor:pointer}
button.sub{background:#fff;color:var(--key);border:2px solid var(--key)}
button:disabled{opacity:.6}
.msg{min-height:22px;margin:10px 0 0;font-size:14px;color:var(--err)}
.help{margin-top:20px;padding-top:16px;border-top:1px dashed var(--line);color:var(--sub);font-size:13px;line-height:1.6}
#done{display:none}
#done p{margin:0 0 6px;font-size:15px}
</style>
</head>
<body>
<main class="card">
 <div class="logo">🎁</div>
 <h1>한글칠판</h1>
 <p class="who">서귀포하늘어린이집 · 전자칠판 한글놀이</p>
 <form id="f">
  <label for="pw">DM으로 받은 암호</label>
  <input id="pw" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="암호를 넣어 주세요">
  <button id="go" type="submit">열기</button>
  <p class="msg" id="msg"></p>
 </form>
 <div id="done">
  <p>✅ 암호가 맞아요!</p>
  <button id="open" type="button">한글칠판 바로 열기</button>
  <button id="dl" class="sub" type="button">파일로 내려받기 (USB용)</button>
 </div>
 <p class="help">암호는 인스타 @seogwipo_sky3364 의 한글칠판 릴스에 '한글' 댓글을 남기면 DM으로 보내 드려요.<br>비상업적 용도로 자유롭게 써 주세요.</p>
</main>
<script>
const META=__META__;
const DATA="__DATA__";
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
let html=null;
async function unlock(pw){
 pw=pw.trim().normalize("NFC");
 const base=await crypto.subtle.importKey("raw",new TextEncoder().encode(pw),"PBKDF2",false,["deriveKey"]);
 const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt:b64(META.salt),iterations:META.iter,hash:"SHA-256"},
   base,{name:"AES-GCM",length:256},false,["decrypt"]);
 const pt=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64(META.iv)},key,b64(DATA));
 return new TextDecoder().decode(pt);
}
function save(pw){try{localStorage.setItem("hangul_pw",pw)}catch(e){}}
function ready(){document.getElementById("f").style.display="none";document.getElementById("done").style.display="block"}
async function tryPw(pw,quiet){
 const go=document.getElementById("go"),msg=document.getElementById("msg");
 go.disabled=true;go.textContent="여는 중…";msg.textContent="";
 try{html=await unlock(pw);save(pw);ready()}
 catch(e){if(!quiet)msg.textContent="암호가 맞지 않아요. 띄어쓰기 없이 다시 넣어 주세요.";try{localStorage.removeItem("hangul_pw")}catch(_){}}
 go.disabled=false;go.textContent="열기";
}
document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();tryPw(document.getElementById("pw").value)});
document.getElementById("open").addEventListener("click",()=>{document.open();document.write(html);document.close()});
document.getElementById("dl").addEventListener("click",()=>{
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([html],{type:"text/html"}));
 a.download="hangul-board.html";document.body.appendChild(a);a.click();setTimeout(()=>a.remove(),1000);
});
try{const s=localStorage.getItem("hangul_pw");if(s)tryPw(s,true)}catch(e){}
</script>
</body>
</html>
"""
page = page.replace("__META__", meta).replace("__DATA__", b(ct))
os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
open(out, "w", encoding="utf-8").write(page)
print(out, len(page))
