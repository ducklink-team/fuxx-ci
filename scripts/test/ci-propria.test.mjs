import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const percorso = fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url));

test('ci propria controlla le PR con npm test e senza segreti', () => {
  assert.equal(fs.existsSync(percorso), true, 'deve esistere .github/workflows/ci.yml');
  const workflow = fs.readFileSync(percorso, 'utf8');

  assert.match(workflow, /on:\s*\n\s+pull_request\b/);
  assert.match(workflow, /permissions:\s*\n\s+contents:\s+read\b/);
  assert.doesNotMatch(workflow, /secrets\./);
  assert.match(workflow, /run:\s*npm test\b/);
});
test('ci propria usa un runner self-hosted e actionlint senza Docker', () => {
  const workflow = fs.readFileSync(percorso, 'utf8');
  assert.match(workflow, /fallback:\s*\$\{\{\s*vars\.CI_RUNNER\s*\|\|\s*'\["self-hosted","fuxx-org"\]'\s*\}\}[\s\S]*?uses:\s*actions\/setup-go@[a-f0-9]{40}\s+# v\d+\b[\s\S]*?go-version:\s*['"]1\.24\.0['"][\s\S]*?cache:\s*false\b/);
  assert.ok(/run:\s*go install github\.com\/rhysd\/actionlint\/cmd\/actionlint@v1\.7\.7\b[\s\S]*?run:\s*actionlint\b/.test(workflow) && !/uses:\s*rhysd\/actionlint@/.test(workflow));
});
