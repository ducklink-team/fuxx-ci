import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scegliRunner } from '../scegli-runner.mjs';

const selfHosted = '["self-hosted","fuxx-pc"]';
const orgFallback = '["self-hosted","fuxx-org"]';

test('una PR da fork si ferma con messaggio chiaro', () => {
  assert.throws(() => scegliRunner({
    fork: true,
    token: 'token-da-non-stampare',
    runners: [{ name: 'pc-progetto', status: 'online', busy: false }],
    fallback: selfHosted,
    nomeRepo: 'progetto',
  }), /fork.*self-hosted/i);
});

test('senza token conserva il fallback e usa ubuntu se il fallback è vuoto', () => {
  assert.equal(scegliRunner({ token: '', fallback: selfHosted, nomeRepo: 'progetto' }), orgFallback);
  assert.equal(scegliRunner({ token: undefined, fallback: '', nomeRepo: 'progetto' }), orgFallback);
});

test('un runner del repository online e libero seleziona il runner self-hosted', () => {
  assert.equal(scegliRunner({
    token: 'segreto',
    runners: [{ name: 'pc-progetto-01', status: 'online', busy: false }],
    fallback: orgFallback,
    nomeRepo: 'progetto',
  }), selfHosted);
});

test('runner occupato, offline o con nome diverso usa il fallback org', () => {
  for (const runner of [
    { name: 'pc-progetto', status: 'online', busy: true },
    { name: 'pc-progetto', status: 'offline', busy: false },
    { name: 'pc-altro', status: 'online', busy: false },
  ]) {
    assert.equal(scegliRunner({ token: 'segreto', runners: [runner], fallback: selfHosted, nomeRepo: 'progetto' }), orgFallback);
  }
});

test('risposta API assente o illeggibile usa fallback org', () => {
  assert.equal(scegliRunner({ token: 'segreto', runners: null, fallback: selfHosted, nomeRepo: 'progetto' }), orgFallback);
  assert.equal(scegliRunner({ token: 'segreto', runners: {}, fallback: selfHosted, nomeRepo: 'progetto' }), orgFallback);
});

test('nessun ramo restituisce ubuntu-latest', () => {
  for (const input of [{}, { token: '' }, { token: 'x', runners: null }, { token: 'x', runners: [] }]) {
    assert.notEqual(scegliRunner(input), '"ubuntu-latest"');
  }
});

test('la CLI ripiega su fuxx-org e blocca il fork', () => {
  const script = fileURLToPath(new URL('../scegli-runner.mjs', import.meta.url));
  const run = (fork) => spawnSync(process.execPath, [script], {
    encoding: 'utf8', env: { ...process.env, FORK: String(fork), GITHUB_API_URL: '' },
  });
  assert.equal(run(false).stdout.trim(), orgFallback);
  const fork = run(true);
  assert.notEqual(fork.status, 0);
  assert.match(fork.stderr, /PR da fork.*self-hosted/i);
  assert.equal(fork.stdout.trim(), '');
});

test('l output della scelta non contiene mai il token', () => {
  const token = 'segreto-da-non-visualizzare';
  const output = scegliRunner({
    token,
    runners: [{ name: 'pc-progetto', status: 'online', busy: false }],
    fallback: orgFallback,
    nomeRepo: 'progetto',
  });
  assert.equal(output.includes(token), false);
});
