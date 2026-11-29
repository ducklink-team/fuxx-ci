import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const script = fileURLToPath(new URL('../osv-kev.mjs', import.meta.url));
const esegui = (osv, kev, kevPath = true) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osv-kev-'));
  const osvPath = path.join(dir, 'osv.json');
  const feedPath = path.join(dir, 'kev.json');
  const summary = path.join(dir, 'summary.md');
  fs.writeFileSync(osvPath, JSON.stringify(osv));
  if (kevPath) fs.writeFileSync(feedPath, JSON.stringify(kev));
  const r = spawnSync(process.execPath, [script, osvPath, feedPath], {
    encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
  });
  const result = { ...r, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '' };
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
};
const osv = (id, alias = 'CVE-2021-44228') => ({ results: [{ packages: [{
  package: { name: 'log4j-core', version: '2.14.1' }, vulnerabilities: [{ id, aliases: [alias] }],
}] }] });

test('CVE alias presente nel KEV blocca', () => {
  const r = esegui(osv('GHSA-jfh8-c2jp-5v3q'), { vulnerabilities: [{ cveID: 'CVE-2021-44228' }] });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /KEV: CVE-2021-44228 log4j-core@2\.14\.1/);
  assert.match(r.summary, /KEV: CVE-2021-44228/);
});
test('OSV non presente nel KEV avvisa soltanto', () => {
  const r = esegui(osv('GHSA-example', 'CVE-2099-1234'), { vulnerabilities: [{ cveID: 'CVE-2021-9999' }] });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /::warning::OSV: GHSA-example log4j-core@2\.14\.1/);
});
test('OSV vuoto non produce righe', () => {
  const r = esegui({ results: [] }, { vulnerabilities: [{ cveID: 'CVE-2021-44228' }] });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.summary, '');
});
test('KEV assente è fail-open con avviso', () => {
  const r = esegui(osv('GHSA-example'), {}, false);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /::warning::KEV:/);
});
