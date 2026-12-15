#!/usr/bin/env bash
# Starts Paco's page on http://localhost:8000 and opens it in your browser.
# Hermes has to be running too ("hermes gateway").
cd "$(dirname "$0")"
( sleep 1; (command -v open >/dev/null && open http://localhost:8000) || xdg-open http://localhost:8000 ) >/dev/null 2>&1 &
python3 -m http.server 8000
