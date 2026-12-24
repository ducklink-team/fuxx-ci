import test from 'node:test';
import assert from 'node:assert/strict';
import { eseguiMerge } from '../merge.mjs';

const sha = 'a'.repeat(40), base = 'b'.repeat(40), input = { repository: 'org/progetto', numero: 7, runId: 90, sha, controlli: ['CI'], revisione: 'Revisione', modo: 'commento-revisore', ciSuMain: 'ci-main.yml' };
const http = (n, d = {}) => `HTTP/2.0 ${n}\r\n\r\n${JSON.stringify(d)}`;
const fields = a => Object.fromEntries(a.filter(x => /^\w+=/.test(x)).map(x => x.split('=')));
const comment = esito => ({ user: { login: 'doubledrag33' }, body: `ESITO: ${esito}\nSHA: ${sha}\nBase: ${base}` });
function scenario({ advances = [], changed = ['src/b.js'], blocca = false, ritardo = 0, mai = false, prCambiata = false, prenota = false, attesaBlocca = false, puntaIniziale = base, ciInCorso = false, statoCi } = {}) {
  const calls = [], refs = new Set(), commitPerPunta = new Map(); let tip = puntaIniziale, patch = 0, lettureCommenti = 0, lettureCi = 0, letturePr = 0, lettureEvento = 0, bloccaOra = false, commit = null, tempo = 0;
  const gh = a => {
    calls.push(a); const ep = a[1];
    if (ep === 'repos/org/progetto/pulls/7') return JSON.stringify({ number: 7, title: 'Corsa', state: prCambiata && ++letturePr > 3 ? 'closed' : 'open', draft: false, labels: prenota ? [{ name: 'in-lavorazione' }] : [], head: { sha, ref: 'feat/pr', repo: { full_name: 'org/progetto' } }, base: { ref: 'main', sha: base, repo: { full_name: 'org/progetto', node_id: 'R' } } });
    if (ep === 'repos/org/progetto/issues/7/events') return JSON.stringify([[{ event: 'labeled', label: { name: 'in-lavorazione' }, created_at: new Date(Date.now() - (prenota && ++lettureEvento > 3 ? 0 : 3 * 60 * 60 * 1000)).toISOString() }]]);
    if (ep === 'repos/org/progetto/actions/runs/90') return JSON.stringify({ event: 'pull_request', head_sha: sha, path: '.github/workflows/ci.yml' });
    if (ep?.includes('/contents/')) return JSON.stringify({ sha: 'blob' });
    if (ep?.endsWith('/jobs')) return JSON.stringify([{ jobs: ['CI', 'Revisione'].map(name => ({ name, head_sha: sha, status: 'completed', conclusion: 'success' })) }]);
    if (ep?.endsWith('/comments')) return JSON.stringify([[comment(blocca && lettureCommenti++ >= 2 || bloccaOra ? 'BLOCCA' : 'OK')]]);
    if (ep?.endsWith('/files')) return JSON.stringify([[{ filename: 'src/a.js' }]]);
    if (ep === 'repos/org/progetto/actions/workflows/demo.yml') return '{}';
    if (ep === 'repos/org/progetto/git/ref/heads/main') return JSON.stringify({ object: { sha: tip } });
    if (ep?.includes('/runs?branch=main')) { lettureCi++; const stato = statoCi?.(tip, tempo, lettureCi) ?? (ciInCorso ? 'in_progress' : mai ? 'queued' : lettureCi > ritardo ? 'completed' : 'queued'); const conclusion = stato === 'completed' ? (mai ? 'failure' : 'success') : null; return JSON.stringify({ workflow_runs: [{ status: stato, conclusion, head_sha: tip }, { status: 'completed', conclusion: 'success', head_sha: base }] }); }
    if (ep?.startsWith('repos/org/progetto/compare/')) return JSON.stringify({ status: 'ahead', files: changed.map(filename => ({ filename })) });
    if (ep === 'repos/org/progetto/git/refs') { refs.add(fields(a).ref); return http(201); }
    if (ep === 'repos/org/progetto/merges') { commit = String(refs.size).padStart(40, 'c'); commitPerPunta.set(tip, commit); return http(201, { sha: commit, parents: [{ sha: tip }, { sha }] }); }
    if (ep === 'repos/org/progetto/git/refs/heads/main' && a.includes('PATCH')) { assert.equal(fields(a).sha, commitPerPunta.get(tip), 'PATCH deve usare il merge creato sulla punta corrente'); const next = advances[patch++]; if (next) { tip = next; return http(422); } return http(200); }
    if (ep?.startsWith('repos/org/progetto/git/refs/heads/fuxx-merge/') && a.includes('DELETE')) { refs.delete(ep.slice('repos/org/progetto/git/'.length)); return http(204); }
    if (ep === 'graphql') return JSON.stringify({ data: { updateRefs: {} } });
    if (a[0] === 'workflow') return '';
    throw new Error(`Chiamata inattesa: ${a.join(' ')}`);
  };
  return { calls, gh, refs, attendi: ms => { tempo += ms; if (attesaBlocca) bloccaOra = true; }, get tempo() { return tempo; } };
}
const tip = n => String(n).repeat(40), patches = s => s.calls.filter(a => a[1] === 'repos/org/progetto/git/refs/heads/main' && a.includes('PATCH')).length;
const creates = s => s.calls.filter(a => a[1] === 'repos/org/progetto/git/refs' && a.includes('POST')).length;

test('corsa da base riprova e pulisce', () => { const s = scenario({ advances: [tip('d')] }), r = eseguiMerge(input, s.gh); assert.equal(r.unita, true); assert.equal(patches(s), 2); assert.equal(creates(s), 2); assert.equal(s.refs.size, 0);
  console.log(`corsa da punta === base: ${patches(s)} tentativi, unita; ref temporanei rimossi`); });
test('tre retry riusciti, quarto 422 senza quinto ref temporaneo', () => { const s = scenario({ advances: [tip('d'), tip('e'), tip('f'), tip('1')] }), r = eseguiMerge(input, s.gh); assert.equal(r.unita, false); assert.equal(patches(s), 4); assert.equal(creates(s), 4); assert.equal(s.refs.size, 0);
  console.log(`tre retry: ${patches(s)} tentativi, bloccato; ${creates(s)} ref creati e rimossi`); });
test('sovrapposizione e commento BLOCCA fermano al primo 422', () => { for (const s of [scenario({ advances: [tip('d')], changed: ['src/a.js'] }), scenario({ advances: [tip('d')], blocca: true })]) { assert.equal(eseguiMerge(input, s.gh).unita, false); assert.equal(patches(s), 1); assert.equal(s.refs.size, 0); }
  console.log('sovrapposizione e commento BLOCCA: 1 tentativo, fermato; pulizia completa'); });
test('PR cambiata e prenotazione attiva fermano prima di creare il retry', () => { for (const s of [scenario({ advances: [tip('d')], prCambiata: true }), scenario({ advances: [tip('d')], prenota: true })]) { assert.equal(eseguiMerge(input, s.gh).unita, false); assert.equal(creates(s), 1); assert.equal(s.refs.size, 0); }
  console.log('PR cambiata e prenotazione attiva: 1 tentativo, fermato prima del ref di retry'); });
test('rilegge le protezioni dopo la CI ritardata prima di ref o PATCH', () => { for (const opzioni of [{ puntaIniziale: tip('c') }, { advances: [tip('d')] }]) { const s = scenario({ ...opzioni, ritardo: 1, attesaBlocca: true }); assert.equal(eseguiMerge(input, s.gh, { attendi: s.attendi }).unita, false); assert.equal(patches(s), opzioni.advances ? 1 : 0); assert.equal(s.refs.size, 0); }
  console.log('BLOCCA durante attendi: protezioni rilette, merge fermato e ref ripuliti'); });
test('CI di main verde dopo attesa iniettata o ferma se mai avviata', () => { const s = scenario({ advances: [tip('d')], ritardo: 1 }); let attese = 0; assert.equal(eseguiMerge(input, s.gh, { attendi: () => { attese++; } }).unita, true); assert.equal(attese, 1); const mai = scenario({ advances: [tip('d')], mai: true }); assert.equal(eseguiMerge(input, mai.gh, { attendi: () => {} }).unita, false); assert.equal(mai.refs.size, 0);
  console.log(`CI ritardata: ${attese} attesa, unita; CI assente: bloccata`); });
test('CI latest ancora in corso non vale il successo di una punta precedente', () => { const s = scenario({ advances: [tip('d')], ciInCorso: true }); assert.equal(eseguiMerge(input, s.gh, { attendi: s.attendi }).unita, false); assert.equal(s.tempo, 30000); assert.equal(s.refs.size, 0);
  console.log(`CI della nuova punta ancora in corso: ${s.tempo}ms, fermata; ref rimossi`); });

test('CI assente poi in corso e verde a 22s: retry unisce entro 30s', () => {
  const s = scenario({ advances: [tip('d')], statoCi: (_tip, tempo) => tempo < 5000 ? 'queued' : tempo < 22000 ? 'in_progress' : 'completed' });
  assert.equal(eseguiMerge(input, s.gh, { attendi: s.attendi }).unita, true); assert.equal(s.tempo, 24000); assert.ok(s.tempo <= 30000); assert.equal(patches(s), 2);
  console.log(`CI verde a 22000ms: 2 PATCH, unita; attesa ${s.tempo}ms`);
});
test('CI sempre in corso ferma al tetto totale condiviso di 120s', () => {
  const sempre = scenario({ puntaIniziale: tip('c'), statoCi: () => 'in_progress' });
  assert.equal(eseguiMerge(input, sempre.gh, { attendi: sempre.attendi }).unita, false); assert.equal(sempre.tempo, 30000);
  const prima = new Map();
  const s = scenario({ puntaIniziale: tip('c'), advances: [tip('d'), tip('e'), tip('f')], statoCi: (sha, _tempo, lettura) => { if (!prima.has(sha)) prima.set(sha, lettura); return lettura - prima.get(sha) >= 10 ? 'completed' : 'in_progress'; } });
  assert.equal(eseguiMerge(input, s.gh, { attendi: s.attendi }).unita, true); assert.ok(s.tempo <= 120000); assert.equal(patches(s), 4);
  console.log(`CI sempre in corso: ${sempre.tempo}ms per punta; 4 punte: attesa condivisa ${s.tempo}ms su massimo 120000ms`);
});
test('CI rossa o file sovrapposti fermano senza attendere', () => {
  const rossa = scenario({ puntaIniziale: tip('c'), statoCi: () => 'completed', mai: true });
  const sovrapposti = scenario({ puntaIniziale: tip('c'), changed: ['src/a.js'] });
  for (const s of [rossa, sovrapposti]) { assert.equal(eseguiMerge(input, s.gh, { attendi: s.attendi }).unita, false); assert.equal(s.tempo, 0); assert.equal(s.refs.size, 0); }
  console.log('CI rossa o file sovrapposti: non unita, 0ms di attesa');
});
