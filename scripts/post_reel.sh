#!/usr/bin/env bash
# Usage: post_reel.sh <video_url> <caption_file> [HH:MM KST, default 21:00]
# Token is injected by the environment proxy (network secret for graph.facebook.com).
# 조회수용 기본 설정: 피드에도 공유, 커버는 후킹 문구가 보이는 1.5초 장면, 오리지널 오디오 이름 지정.
# 바꾸려면 THUMB_MS=2000 AUDIO_NAME="..." 처럼 환경변수로 넘기세요.
set -euo pipefail
IG=17841463433021161; API=https://graph.facebook.com/v21.0
VIDEO="$1"; CAP="$2"; AT="${3:-21:00}"
CID=$(curl -sS -X POST "$API/$IG/media" --form-string media_type=REELS --form-string share_to_feed=true \
  --form-string "thumb_offset=${THUMB_MS:-1500}" --form-string "audio_name=${AUDIO_NAME:-서귀포하늘어린이집 원장 이희진}" \
  --form-string "video_url=$VIDEO" -F "caption=<$CAP" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
echo "container: $CID"
for i in $(seq 1 60); do
  S=$(curl -sS "$API/$CID?fields=status_code" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("status_code"))')
  echo "status: $S"; [ "$S" = FINISHED ] && break; [ "$S" = ERROR ] && exit 1; sleep 10
done
# 정각 게시: 컨테이너 준비가 끝나도 예약 시각(KST, 12:30 또는 21:00) 전이면 그때까지 기다렸다가 게시
NOW=$(TZ=Asia/Seoul date +%s); T9=$(TZ=Asia/Seoul date -d "today $AT:00" +%s); W=$((T9-NOW))
if [ "$W" -gt 0 ] && [ "$W" -le 900 ]; then echo "$AT KST까지 ${W}초 대기"; sleep "$W"; fi
MID=$(curl -sS -X POST "$API/$IG/media_publish" --form-string "creation_id=$CID" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d)')
echo "media: $MID"
curl -sS "$API/$MID?fields=permalink"; echo
