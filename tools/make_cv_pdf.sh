#!/bin/sh
# Print the CV page to PDF, so the PDF and the web page share one record
# (data/cv.yaml plus content/research/) and one design (assets/css/print.css).
#
#   sh tools/make_cv_pdf.sh
#
# Needs Hugo and Google Chrome. Writes static/pdf/cv/renato-vassallo-cv.pdf,
# the file params.cvURL points to. Run it after editing the CV data, then commit.
set -e
cd "$(dirname "$0")/.."
PORT="${PORT:-4199}"
OUT="static/pdf/cv/renato-vassallo-cv.pdf"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

# keep the production baseURL so printed addresses are the real ones
hugo server --port "$PORT" --baseURL "https://renatovassallo.github.io/" --appendPort=false \
  --disableFastRender --disableLiveReload >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
i=0
until curl -s -o /dev/null "http://localhost:$PORT/cv/"; do
  i=$((i + 1)); [ "$i" -gt 50 ] && { echo "hugo server did not start" >&2; exit 1; }
  sleep 0.2
done

"$CHROME" --headless=new --disable-gpu --no-pdf-header-footer \
  --virtual-time-budget=8000 --print-to-pdf="$OUT" "http://localhost:$PORT/cv/" >/dev/null 2>&1
echo "wrote $OUT"
