const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = readFileSync(path.join(__dirname, '../.github/workflows/merge.yml'), 'utf8');

test('il merge osserva la CI propria, il job test e il runner configurato', () => {
  assert.match(workflow, /workflow_run:\s*\n\s+workflows:\s*\[CI propria\]\s*\n\s+types:\s*\[completed\]/);
  assert.match(workflow, /controlli:\s*'\["test"\]'/);
  assert.match(workflow, /runner:\s*\$\{\{ vars\.CI_RUNNER \}\}/);
});
