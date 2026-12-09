"""List comments (and follow-up replies in threads) on recent posts that still need an answer
from the account, oldest first.
A thread needs an answer when its newest message is not from the account.
Usage: python3 scripts/unreplied_comments.py [num_recent_posts=12]
Reply to the TOP-LEVEL comment id (Instagram only allows replies on top-level comments);
start the reply with @username when answering a follow-up.
Token is injected by the environment proxy."""
import json, sys, urllib.request
IG = "17841463433021161"; API = "https://graph.facebook.com/v21.0"; ME = "seogwipo_sky3364"
def get(path):
    with urllib.request.urlopen(API + path) as r:
        return json.load(r)
n = int(sys.argv[1]) if len(sys.argv) > 1 else 12
media = get(f"/{IG}/media?fields=id,caption,permalink&limit={n}")["data"]
out = []
for m in media:
    cs = get(f"/{m['id']}/comments?fields=id,text,username,timestamp,replies%7Bid,text,username,timestamp%7D&limit=100").get("data", [])
    for c in cs:
        if c.get("username") == ME:
            continue
        thread = [c] + sorted(c.get("replies", {}).get("data", []), key=lambda x: x["timestamp"])
        last = thread[-1]
        if last.get("username") == ME:
            continue
        # messages after our last reply (or the whole thread if we never replied)
        idx = max([i for i, x in enumerate(thread) if x.get("username") == ME], default=-1)
        pending = thread[idx + 1:]
        out.append({"reply_to_comment_id": c["id"], "is_followup": idx >= 0,
                    "pending": [{"username": x.get("username"), "text": x.get("text"), "timestamp": x["timestamp"]} for x in pending],
                    "earlier_thread": [{"username": x.get("username"), "text": x.get("text")} for x in thread[:idx + 1]],
                    "post": m.get("permalink"), "post_caption_head": (m.get("caption") or "").split("\n")[0][:60],
                    "sort_ts": pending[0]["timestamp"]})
out.sort(key=lambda x: x["sort_ts"])
print(json.dumps(out, ensure_ascii=False, indent=1))
