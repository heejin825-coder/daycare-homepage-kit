#!/usr/bin/env bash
# Usage: post_reel.sh <video_url> <caption_file>
# Token is injected by the environment proxy (network secret for graph.facebook.com).
set -euo pipefail
IG=17841463433021161; API=https://graph.facebook.com/v21.0
VIDEO="$1"; CAP="$2"
CID=$(curl -sS -X POST "$API/$IG/media" --form-string media_type=REELS --form-string share_to_feed=true \
  --form-string "video_url=$VIDEO" -F "caption=<$CAP" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
echo "container: $CID"
for i in $(seq 1 60); do
  S=$(curl -sS "$API/$CID?fields=status_code" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("status_code"))')
  echo "status: $S"; [ "$S" = FINISHED ] && break; [ "$S" = ERROR ] && exit 1; sleep 10
done
MID=$(curl -sS -X POST "$API/$IG/media_publish" --form-string "creation_id=$CID" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
echo "media: $MID"
curl -sS "$API/$MID?fields=permalink"; echo
