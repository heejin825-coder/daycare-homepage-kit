"""Send the 한글칠판 Drive link by Instagram private reply (DM) to anyone who comments the keyword.
Top-level comments and thread replies containing the keyword, from other users, within the last 7 days
(Instagram's private-reply window), one DM per comment and one per username.
Sent comment ids/usernames are kept in dm_sent.json (commit it after a run).
Usage: python3 scripts/dm_keyword.py [--send] [num_recent_posts=12]
Without --send it only lists who would get a DM.
Needs the instagram_manage_messages permission on the injected token."""
import datetime as dt, json, os, re, sys, urllib.request

IG = "17841463433021161"; API = "https://graph.facebook.com/v21.0"; ME = "seogwipo_sky3364"
KEYWORD = "한글"
LINK = "https://drive.google.com/file/d/12xx6a2l_uH6BbGq0NB1M9hXYhdzo0jxs/view"
MESSAGE = (
    "안녕하세요, 서귀포하늘어린이집 원장 이희진입니다 😊\n"
    "댓글 남겨 주셔서 고마워요! 클로드로 만든 '한글 칠판' 앱이에요.\n\n"
    f"📎 {LINK}\n\n"
    "📥 내려받는 방법 (PC 또는 전자칠판)\n"
    "1) 링크를 열고 오른쪽 위 ⬇️ '다운로드'를 눌러요\n"
    "2) '바이러스 검사를 할 수 없는 파일' 안내가 나오면 '무시하고 다운로드'를 눌러요 (녹음 목소리가 들어 있어 4MB라 나오는 안내예요)\n"
    "3) 내려받은 '서귀포하늘어린이집_한글칠판.html' 파일을 더블클릭하면 크롬에서 바로 열려요\n"
    "   (크롬이 아닌 다른 프로그램으로 열리면: 파일 오른쪽 클릭 → 연결 프로그램 → Chrome)\n"
    "4) 전자칠판 PC에 인터넷이 없으면 USB에 파일을 담아 옮긴 뒤 같은 방법으로 열어요\n"
    "※ 드라이브 미리보기 화면에서는 코드만 보이고 실행되지 않아요. 꼭 내려받아 주세요.\n"
    "※ 휴대폰보다 PC·전자칠판·태블릿에서 쓰기 좋아요.\n"
    "🔊 녹음된 목소리가 들어 있어 인터넷 없이도 소리가 나요. 다른 목소리는 '목소리 고르기'에서 바꿀 수 있어요.\n\n"
    "비상업적 용도로 자유롭게 써 주세요. 반 아이들 이름은 각 기기에만 저장돼요.\n"
    "다음에도 우리 원에서 만든 놀이 앱을 나눌게요. 놓치지 않으려면 팔로우해 주세요 🙂"
)
STATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dm_sent.json")


APP_POSTS = ("한글칠판", "한글놀이 앱", "한글 칠판")
NOT_APP = re.compile(r"한글\s*(파일|문서|프로그램|hwp|양식)", re.I)


def wants_app(text):
    """'한글' as the request keyword, not '한글파일' etc."""
    t = re.sub(r"@\S+", " ", text)
    return KEYWORD in t and not NOT_APP.search(t)


def get(path):
    with urllib.request.urlopen(API + path) as r:
        return json.load(r)


def private_reply(comment_id):
    body = json.dumps({"recipient": {"comment_id": comment_id}, "message": {"text": MESSAGE}}).encode()
    req = urllib.request.Request(f"{API}/{IG}/messages", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)


def main():
    args = [a for a in sys.argv[1:] if a != "--send"]
    send = "--send" in sys.argv
    n = int(args[0]) if args else 12
    state = json.load(open(STATE)) if os.path.exists(STATE) else {"comments": [], "users": []}
    cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=7)
    todo = []
    for m in get(f"/{IG}/media?fields=id,permalink,timestamp,caption&limit={n}")["data"]:
        # only the 한글칠판 posts (12/17: a '한글파일' reply on the 당직표 reel got a DM by mistake)
        if not any(k in (m.get("caption") or "") for k in APP_POSTS):
            continue
        top = get(f"/{m['id']}/comments?fields=id,text,username,timestamp,"
                  f"replies%7Bid,text,username,timestamp%7D&limit=100").get("data", [])
        # top-level comments and replies in threads (e.g. '한글' written after we asked for it)
        for c in [x for t in top for x in [t] + t.get("replies", {}).get("data", [])]:
            ts = dt.datetime.strptime(c["timestamp"], "%Y-%m-%dT%H:%M:%S%z")
            if (c.get("username") == ME or not wants_app(c.get("text") or "") or ts < cutoff
                    or c["id"] in state["comments"] or c.get("username") in state["users"]
                    or any(t["username"] == c.get("username") for t in todo)):
                continue
            todo.append({"comment_id": c["id"], "username": c.get("username"), "text": c.get("text"),
                         "post": m.get("permalink")})
    results = []
    for t in todo:
        if send:
            try:
                private_reply(t["comment_id"])
                t["sent"] = True
                state["comments"].append(t["comment_id"])
                if t["username"]:
                    state["users"].append(t["username"])
            except urllib.error.HTTPError as e:
                t["sent"] = False
                t["error"] = e.read().decode()[:300]
        results.append(t)
    if send:
        json.dump(state, open(STATE, "w"), ensure_ascii=False, indent=1)
    print(json.dumps({"mode": "send" if send else "dry-run", "results": results}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
