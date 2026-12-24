import test from 'node:test';
import assert from 'node:assert/strict';
import { eseguiMerge } from '../merge.mjs';

const sha = 'a'.repeat(40), baseSha = 'b'.repeat(40), punta = 'c'.repeat(40), commit = 'd'.repeat(40);
const input = { repository: 'org/progetto', numero: 7, runId: 90, sha, controlli: ['CI', 'Sicurezza'], revisione: 'Revisione', modo: 'commento-revisore' };
const commento = `ESITO: OK\nSHA: ${sha}\nBase: ${baseSha}`;
const body = (status, data) => `HTTP/2.0 ${status}\r\n\r\n${data ? JSON.stringify(data) : ''}`;
const fields = args => Object.fromEntries(args.filter(x => /^\w+=/.test(x)).map(x => x.split('=')));

function scenario({ files = ['src/nuovo.ts'], changed = ['docs/guide.md'], red = false, tip = punta } = {}) {
  const calls = [];
  let mergeParent = baseSha;
  const gh = args => {
    calls.push(args);
    const ep = args[1];
    if (ep === 'repos/org/progetto/pulls/7') return JSON.stringify({ number: 7, title: 'Test', state: 'open', draft: false, labels: [], head: { sha, ref: 'feat/pr', repo: { full_name: 'org/progetto' } }, base: { ref: 'main', sha: baseSha, repo: { full_name: 'org/progetto', node_id: 'R' } } });
    if (ep === 'repos/org/progetto/actions/runs/90') return JSON.stringify({ event: 'pull_request', head_sha: sha, path: '.github/workflows/ci.yml' });
    if (ep?.includes('/contents/')) return JSON.stringify({ sha: 'blob' });
    if (ep?.endsWith('/jobs')) return JSON.stringify([{ jobs: ['CI', 'Sicurezza'].map(name => ({ name, head_sha: sha, status: 'completed', conclusion: 'success' })) }]);
    if (ep?.endsWith('/comments')) return JSON.stringify([[{ user: { login: 'doubledrag33' }, body: commento }]]);
    if (ep?.endsWith('/files')) return JSON.stringify(files.map(filename => ({ filename })));
    if (ep === 'repos/org/progetto/actions/workflows/demo.yml') return '{}';
    if (ep === 'repos/org/progetto/git/ref/heads/main') return JSON.stringify({ object: { sha: tip } });
    if (ep?.includes('/runs?branch=main')) return JSON.stringify({ workflow_runs: [{ status: 'in_progress', head_sha: tip }, { status: 'completed', conclusion: red ? 'failure' : 'success', head_sha: tip }] });
    if (ep?.startsWith('repos/org/progetto/compare/')) return JSON.stringify({ status: 'ahead', files: changed.map(filename => ({ filename })) });
    if (ep === 'repos/org/progetto/git/refs') return body(201, {});
    if (ep === 'repos/org/progetto/merges') { mergeParent = fields(args).base.endsWith(tip.slice(0, 8)) ? tip : baseSha; return body(201, { sha: commit, parents: [{ sha: mergeParent }, { sha }] }); }
    if (ep === 'repos/org/progetto/git/refs/heads/main') return mergeParent === tip ? body(200, {}) : body(422, { message: 'not fast forward' });
    if (ep === 'graphql') return JSON.stringify({ data: { updateRefs: {} } });
    if (args[0] === 'workflow') return '';
    throw new Error(`Chiamata inattesa: ${args.join(' ')}`);
  };
  return { calls, gh };
}

test('unione disgiunta: i casi promessi restano distinti', t => {
  const t1 = scenario();
  const r1 = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t1.gh);
  assert.equal(r1.unita, true, r1.motivo);
  assert.equal(t1.calls.some(c => c[1] === 'repos/org/progetto/compare/' + baseSha + '...' + punta), true);
  assert.equal(t1.calls.some(c => c[1] === 'repos/org/progetto/git/refs/heads/main' && c.includes('PATCH') && fields(c).force === 'false'), true);
  assert.equal(t1.calls.some(c => c[0] === 'workflow' && c[2] === 'ci-main.yml'), true);
  const t2 = scenario({ changed: ['SRC/NUOVO.ts'] });
  const r2 = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t2.gh);
  assert.equal(r2.unita, false);
  const t3 = scenario({ red: true });
  const r3 = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t3.gh);
  assert.equal(r3.unita, false);
  const t4 = scenario();
  assert.equal(eseguiMerge(input, t4.gh).unita, false);
  assert.equal(t4.calls.some(c => c[1]?.includes('compare/') || c[0] === 'workflow' && c[1] === 'run'), false);
  console.log([r1.unita ? 'file diversi unita senza riallineo' : '', !r2.unita ? 'file in comune ferma' : '', !r3.unita ? 'main rossa ferma' : '', !eseguiMerge(input, t4.gh).unita ? 'input spento identico a oggi' : ''].filter(Boolean).join('; '));
});
