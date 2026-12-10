import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const percorso = fileURLToPath(new URL('../../.github/workflows/merge.yml', import.meta.url));

test('merge osserva CI propria, il job test e il runner configurato', () => {
  assert.equal(fs.existsSync(percorso), true, 'deve esistere .github/workflows/merge.yml');
  const workflow = fs.readFileSync(percorso, 'utf8');

  assert.match(workflow, /workflow_run:\s*\n\s+workflows:\s*\[CI propria\]\s*\n\s+types:\s*\[completed\]/);
  assert.match(workflow, /event == 'pull_request'.*conclusion == 'success'/);
  assert.match(workflow, /controlli:\s*'\["test"\]'/);
  assert.match(workflow, /runner:\s*\$\{\{ vars\.CI_RUNNER \}\}/);
});
