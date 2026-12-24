import test from 'node:test';
import assert from 'node:assert/strict';
import { eseguiMerge } from '../merge.mjs';

const sha = 'a'.repeat(40), baseSha = 'b'.repeat(40), punta = 'c'.repeat(40), commit = 'd'.repeat(40);
const input = { repository: 'org/progetto', numero: 7, runId: 90, sha, controlli: ['CI', 'Sicurezza'], revisione: 'Revisione', modo: 'commento-revisore' };
const commento = `ESITO: OK\nSHA: ${sha}\nBase: ${baseSha}`;
const body = (status, data) => `HTTP/2.0 ${status}\r\n\r\n${data ? JSON.stringify(data) : ''}`;
const fields = args => Object.fromEntries(args.filter(x => /^\w+=/.test(x)).map(x => x.split('=')));

function scenario({ files = ['src/nuovo.ts'], changed = ['docs/guide.md'], red = false, tip = punta, retry = false, retryRed = false, noRuns = false, retryMergeStatus = 201, retryMergeError = false, runs } = {}) {
  const calls = [];
  let mergeParent = baseSha;
  let currentTip = tip, patches = 0;
  const gh = args => {
    calls.push(args);
    const ep = args[1];
    if (ep === 'repos/org/progetto/pulls/7') return JSON.stringify({ number: 7, title: 'Test', state: 'open', draft: false, labels: [], head: { sha, ref: 'feat/pr', repo: { full_name: 'org/progetto' } }, base: { ref: 'main', sha: baseSha, repo: { full_name: 'org/progetto', node_id: 'R' } } });
    if (ep === 'repos/org/progetto/actions/runs/90') return JSON.stringify({ event: 'pull_request', head_sha: sha, path: '.github/workflows/ci.yml' });
    if (ep?.includes('/contents/')) return JSON.stringify({ sha: 'blob' });
    if (ep?.endsWith('/jobs')) return JSON.stringify([{ jobs: ['CI', 'Sicurezza'].map(name => ({ name, head_sha: sha, status: 'completed', conclusion: 'success' })) }]);
    if (ep?.endsWith('/comments')) return JSON.stringify([[{ user: { login: 'doubledrag33' }, body: commento }]]);
    if (ep?.endsWith('/files')) {
      const elenco = files.map(filename => ({ filename }));
      return JSON.stringify(args.includes('--paginate') ? [elenco.slice(0, 30), elenco.slice(30)] : elenco.slice(0, 30));
    }
    if (ep === 'repos/org/progetto/actions/workflows/demo.yml') return '{}';
    if (ep === 'repos/org/progetto/git/ref/heads/main') return JSON.stringify({ object: { sha: currentTip } });
    if (ep?.includes('/runs?branch=main')) return JSON.stringify({ workflow_runs: noRuns ? [] : runs ?? [{ status: 'in_progress', head_sha: currentTip }, { status: 'completed', conclusion: red || retryRed && currentTip !== tip ? 'failure' : 'success', head_sha: currentTip }] });
    if (ep?.startsWith('repos/org/progetto/compare/')) return JSON.stringify({ status: 'ahead', files: changed.map(filename => ({ filename })) });
    if (ep === 'repos/org/progetto/git/refs') return body(201, {});
    if (ep === 'repos/org/progetto/merges') {
      if (retry && currentTip !== tip && retryMergeError) throw new Error('API temporaneamente non disponibile');
      if (retry && currentTip !== tip && retryMergeStatus !== 201) return body(retryMergeStatus, { message: 'conflict' });
      mergeParent = currentTip;
      return body(201, { sha: commit, parents: [{ sha: mergeParent }, { sha }] });
    }
    if (ep === 'repos/org/progetto/git/refs/heads/main') {
      if (retry && patches++ === 0) { currentTip = 'e'.repeat(40); return body(422, { message: 'not fast forward' }); }
      return mergeParent === currentTip ? body(200, {}) : body(422, { message: 'not fast forward' });
    }
    if (ep?.startsWith('repos/org/progetto/git/refs/heads/fuxx-merge/') && args.includes('DELETE')) return body(204, {});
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
  assert.equal(t2.calls.some(c => c[1]?.includes('/files') && c.includes('--paginate')), true);
  const t3 = scenario({ red: true });
  const r3 = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t3.gh);
  assert.equal(r3.unita, false);
  const manyFiles = Array.from({ length: 31 }, (_, i) => `docs/${i}.md`);
  manyFiles[30] = 'SRC/NUOVO.ts';
  const t5 = scenario({ files: manyFiles, changed: ['src/nuovo.ts'] });
  assert.equal(eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t5.gh).unita, false);
  const t6 = scenario({ retry: true });
  assert.equal(eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t6.gh).unita, true);
  assert.equal(t6.calls.filter(c => c.includes('POST') && c[1] === 'repos/org/progetto/git/refs').length, 2);
  assert.equal(t6.calls.filter(c => c.includes('DELETE')).length, 2);
  const t7 = scenario({ retry: true, retryRed: true });
  assert.equal(eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t7.gh).unita, false);
  const t8 = scenario({ retry: true, noRuns: true });
  assert.equal(eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t8.gh).unita, false);
  const t9 = scenario({ retry: true, retryMergeStatus: 409 });
  assert.equal(eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t9.gh).unita, false);
  const t10 = scenario({ retry: true, retryMergeError: true });
  assert.equal(eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, t10.gh).unita, false);
  const t4 = scenario();
  assert.equal(eseguiMerge(input, t4.gh).unita, false);
  assert.equal(t4.calls.some(c => c[1]?.includes('compare/') || c[0] === 'workflow' && c[1] === 'run'), false);
  console.log([r1.unita ? 'file diversi unita senza riallineo' : '', !r2.unita ? 'file in comune ferma' : '', !r3.unita ? 'main rossa ferma' : '', !eseguiMerge(input, t4.gh).unita ? 'input spento identico a oggi' : ''].filter(Boolean).join('; '));
});

test('punta disgiunta salta le corse annullate, ma non quelle fallite', () => {
  const sequenza = [
    { status: 'in_progress', head_sha: punta },
    { status: 'completed', conclusion: 'cancelled', head_sha: baseSha },
    { status: 'completed', conclusion: 'success', head_sha: baseSha },
  ];
  const annullata = scenario({ runs: sequenza });
  const esitoAnnullata = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, annullata.gh).unita;
  const fallita = scenario({ runs: [sequenza[0], { ...sequenza[1], conclusion: 'failure' }, sequenza[2]] });
  const esitoFallita = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, fallita.gh).unita;
  const soloAnnullate = scenario({ runs: [sequenza[0], sequenza[1], { ...sequenza[2], conclusion: 'cancelled' }] });
  const esitoSoloAnnullate = eseguiMerge({ ...input, ciSuMain: 'ci-main.yml' }, soloAnnullate.gh).unita;
  console.log(`Dato: punta in corso, poi una annullata, poi una riuscita. Allora osservato: Ritorna vero=${esitoAnnullata}; con una corsa fallita al posto dell'annullata ritorna falso=${!esitoFallita}; con sole corse annullate ritorna falso=${!esitoSoloAnnullate}.`);
  assert.equal(esitoAnnullata, true);
  assert.equal(esitoFallita, false);
  assert.equal(esitoSoloAnnullate, false);
});
