#!/usr/bin/env node
// Etapa Dependencias del Jenkinsfile (M08): npm audit --audit-level=high con excepciones documentadas y con vencimiento.
//  1. Producción (--omit=dev): ninguna alerta alta o crítica, sin excepciones posibles.
//  2. Todo el árbol: cada alerta alta o crítica debe estar en scripts/excepciones-audit.json y sin vencer.
// Uso: node scripts/auditar-dependencias.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const GRAVES = new Set(['high', 'critical']);

function auditar(args) {
  let salida;
  try {
    salida = execFileSync('npm', ['audit', '--json', ...args], {
      encoding: 'utf8',
      maxBuffer: 64 << 20,
    });
  } catch (e) {
    salida = e.stdout; // npm audit termina con 1 si encuentra alertas: igual entrega el JSON
  }
  const { vulnerabilities = {} } = JSON.parse(salida);
  // Las alertas de origen son los objetos de `via`; los textos solo indican que se heredan de otro paquete.
  const alertas = new Map();
  for (const v of Object.values(vulnerabilities)) {
    for (const via of v.via) {
      if (typeof via === 'object' && GRAVES.has(via.severity)) {
        const id = via.url?.split('/').pop() ?? String(via.source);
        alertas.set(id, { id, paquete: via.name, titulo: via.title, gravedad: via.severity });
      }
    }
  }
  return [...alertas.values()];
}

const hoy = new Date().toISOString().slice(0, 10);
const { excepciones } = JSON.parse(
  readFileSync(new URL('./excepciones-audit.json', import.meta.url), 'utf8'),
);
const vigentes = new Map(excepciones.filter((x) => x.vence >= hoy).map((x) => [x.id, x]));
let falla = false;

const produccion = auditar(['--omit=dev']);
for (const a of produccion) {
  console.error(`✗ Producción: ${a.gravedad} ${a.id} en ${a.paquete}: ${a.titulo}`);
  falla = true;
}

for (const a of auditar([])) {
  const x = vigentes.get(a.id);
  if (x) {
    console.log(
      `! Aceptada hasta ${x.vence}: ${a.gravedad} ${a.id} en ${a.paquete} (${x.motivo.split('.')[0]})`,
    );
  } else {
    const vencida = excepciones.find((e) => e.id === a.id);
    console.error(
      `✗ ${a.gravedad} ${a.id} en ${a.paquete}: ${a.titulo}` +
        (vencida ? ` (la excepción venció el ${vencida.vence})` : ''),
    );
    falla = true;
  }
}

if (falla) {
  console.error(
    'M08: hay alertas altas o críticas sin excepción vigente (scripts/excepciones-audit.json).',
  );
  process.exit(1);
}
console.log(`M08: sin alertas altas o críticas pendientes (${produccion.length} en producción).`);
