#!/bin/sh
# Lance l'expérience sur http://localhost:8000 (la caméra exige localhost ou HTTPS).
exec python3 "$(dirname "$0")/serve.py" "$@"
