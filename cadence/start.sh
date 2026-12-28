#!/bin/sh
# Lance Cadence sur http://localhost:8001
exec python3 "$(dirname "$0")/serve.py" "$@"
