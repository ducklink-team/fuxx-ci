import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const modulo = fileURLToPath(new URL('../header.mjs', import.meta.url));
const tuttiHeader = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'",
};

function esegui(status, headers, script = modulo) {
  const sostituto = `globalThis.fetch = async () => ({
    url: 'https://demo.example.test/', status: ${status}, ok: ${status >= 200 && status < 300},
    headers: new Headers(${JSON.stringify(headers)}), body: { cancel: async () => {} },
  });`;
  const env = {
    ...process.env,
    DEMO_URL: 'https://demo.example.test/',
    GITHUB_STEP_SUMMARY: '',
  };
  return spawnSync(process.execPath, [
    `--import=data:text/javascript,${encodeURIComponent(sostituto)}`, script,
  ], { encoding: 'utf8', env });
}

test('CLI accetta la risposta con tutti gli header richiesti', () => {
  const r = esegui(200, tuttiHeader);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /OK: HSTS/);
  assert.match(r.stdout, /OK: CSP/);
});

test('CLI fallisce e segnala gli header mancanti o invalidi', () => {
  const r = esegui(200, { ...tuttiHeader, 'strict-transport-security': 'max-age=0' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /MANCANTE\/INVALIDO: HSTS/);
  assert.match(r.stdout, /OK: nosniff/);
});

test('CLI rifiuta una risposta HTTP non valida', () => {
  const r = esegui(503, tuttiHeader);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Controllo header fallito/);
  assert.doesNotMatch(r.stdout, /OK: HSTS/);
});

test('la verifica degli header rileva una regressione alla regola HSTS', () => {
  const directory = mkdtempSync(join(tmpdir(), 'header-test-'));
  try {
    const sorgente = readFileSync(modulo, 'utf8');
    const mutato = sorgente.replace(/max-age\\s\*=\\s\*\[1-9\]\\d\*/i, 'max-age\\s*=\\s*0');
    assert.notEqual(mutato, sorgente, 'la mutazione deve cambiare la regola HSTS');
    const copia = join(directory, 'header.mjs');
    writeFileSync(copia, mutato);
    const r = esegui(200, tuttiHeader, copia);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /MANCANTE\/INVALIDO: HSTS/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
