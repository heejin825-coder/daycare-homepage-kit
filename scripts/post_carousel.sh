#!/usr/bin/env bash
# Usage: post_carousel.sh <caption_file> <image_url1> <image_url2> ... (2-10 images)
set -euo pipefail
IG=17841463433021161; API=https://graph.facebook.com/v21.0
CAP="$1"; shift; KIDS=()
for u in "$@"; do
  K=$(curl -sS -X POST "$API/$IG/media" --form-string "image_url=$u" --form-string is_carousel_item=true | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
  echo "child: $K"; KIDS+=("$K")
done
CH=$(IFS=,; echo "${KIDS[*]}")
CID=$(curl -sS -X POST "$API/$IG/media" --form-string media_type=CAROUSEL --form-string "children=$CH" -F "caption=<$CAP" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
echo "container: $CID"
for i in $(seq 1 30); do
  S=$(curl -sS "$API/$CID?fields=status_code" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("status_code"))')
  echo "status: $S"; [ "$S" = FINISHED ] && break; [ "$S" = ERROR ] && exit 1; sleep 5
done
MID=$(curl -sS -X POST "$API/$IG/media_publish" --form-string "creation_id=$CID" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
echo "media: $MID"; curl -sS "$API/$MID?fields=permalink"; echo
