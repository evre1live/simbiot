#!/bin/bash
# Starts the static server for dist/, runs the given command, stops the server.
#   ./run.sh node play.cjs tests/t12.js
cd "$(dirname "$0")"
( cd dist && exec python3 -m http.server 8765 >/dev/null 2>&1 ) &
SRV=$!
sleep 0.7
"$@"
RC=$?
kill $SRV 2>/dev/null
exit $RC
