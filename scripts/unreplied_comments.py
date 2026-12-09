"""List comments on recent posts that the account has not replied to yet.
Usage: python3 scripts/unreplied_comments.py [num_recent_posts=12]
Token is injected by the environment proxy."""
import json, sys, urllib.request
IG = "17841463433021161"; API = "https://graph.facebook.com/v21.0"; ME = "seogwipo_sky3364"
def get(path):
    with urllib.request.urlopen(API + path) as r:
        return json.load(r)
n = int(sys.argv[1]) if len(sys.argv) > 1 else 12
media = get(f"/{IG}/media?fields=id,caption,permalink,timestamp&limit={n}")["data"]
out = []
for m in media:
    cs = get(f"/{m['id']}/comments?fields=id,text,username,timestamp,replies%7Busername%7D&limit=100").get("data", [])
    for c in cs:
        if c.get("username") == ME:
            continue
        replied = any(r.get("username") == ME for r in c.get("replies", {}).get("data", []))
        if not replied:
            out.append({"comment_id": c["id"], "username": c.get("username"), "text": c.get("text"),
                        "timestamp": c.get("timestamp"), "post": m.get("permalink"),
                        "post_caption_head": (m.get("caption") or "").split("\n")[0][:60]})
print(json.dumps(out, ensure_ascii=False, indent=1))
