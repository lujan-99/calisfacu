#!/usr/bin/env bash
# Comprueba, antes de JMeter, que la base tiene los datos de `seed:perf` (etapa Rendimiento del Jenkinsfile).
# perf/boletin.jmx pide al azar los boletines de los estudiantes 1 a 60: con el seed normal solo existen 30 y la mitad
# de las peticiones responde 404, que JMeter cuenta como errores de M04 (auditoría AUD-CALISFACU-2026-001, NC-04).
# Uso: scripts/verificar-datos-perf.sh <url-de-la-api> [estudiantes]   (por ejemplo http://localhost:3000/api 60)
set -euo pipefail
API="${1:?Falta la URL de la API}"
ESTUDIANTES="${2:-60}"
EMAIL="${PERF_EMAIL:-profesor@calisfacu.test}"
CONTRASENA="${PERF_CONTRASENA:-Calis2026!}"

cuerpo=$(printf '{"email":"%s","contrasena":"%s"}' "$EMAIL" "$CONTRASENA")
token=$(curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "$cuerpo" "$API/auth/login" |
  node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>console.log(JSON.parse(s).token??""))')
if [[ -z "$token" ]]; then
  echo "No se pudo iniciar sesión con $EMAIL: ¿se ejecutó npm run -w api seed:perf?" >&2
  exit 1
fi

codigo=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 30 -H "Authorization: Bearer $token" \
  "$API/boletines/estudiantes/$ESTUDIANTES/pdf")
if [[ "$codigo" != 200 ]]; then
  echo "El boletín del estudiante $ESTUDIANTES respondió $codigo: la base no tiene los datos de seed:perf." >&2
  echo "Prepárela con: npm run -w api db:migrate && npm run -w api seed:perf (NODE_ENV=perf)." >&2
  exit 1
fi
echo "Datos de rendimiento listos: existen los $ESTUDIANTES estudiantes que pide perf/boletin.jmx"
