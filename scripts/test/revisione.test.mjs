import test from 'node:test';
import assert from 'node:assert/strict';
import { eseguiRevisione } from '../revisione.mjs';

const chiave = 'chiave-sintetica';
const sha = 'a'.repeat(40);
function avvio(risultato) {
  return (_eseguibile, _args, opzioni) => {
    assert.equal(opzioni.env.OPENROUTER_API_KEY, chiave);
    assert.equal(opzioni.env.REVISIONE_FACOLTATIVA, '0');
    assert.equal('FUXX_OPENROUTER_FINTO' in opzioni.env, false);
    return risultato;
  };
}

test('esegui revisione restituisce OK sullo SHA richiesto', () => {
  const ambiente = { OPENROUTER_API_KEY: chiave, FUXX_OPENROUTER_FINTO: '1', REVISIONE_FACOLTATIVA: '1' };
  assert.deepEqual(eseguiRevisione('script.mjs', sha, ambiente, avvio({ status: 0, stdout: '', stderr: '' })), { verdetto: 'OK', sha });
});

test('esito non zero o BLOCK nell output restituisce BLOCK', () => {
  for (const risultato of [
    { status: 1, stdout: '', stderr: '' },
    { status: 0, stdout: 'BLOCK src/a:1', stderr: '' },
    { status: 0, stdout: '', stderr: 'BLOCK src/a:1' },
  ]) assert.equal(eseguiRevisione('script.mjs', sha, { OPENROUTER_API_KEY: chiave }, avvio(risultato)).verdetto, 'BLOCK');
});

test('la revisione richiede la chiave e un processo eseguito correttamente', () => {
  assert.throws(() => eseguiRevisione('script.mjs', sha, {}, avvio({ status: 0 })), /Manca chiave/);
  for (const risultato of [{ status: 2 }, { status: 0, signal: 'SIGTERM' }, { status: 0, error: new Error('errore') }]) {
    assert.throws(() => eseguiRevisione('script.mjs', sha, { OPENROUTER_API_KEY: chiave }, avvio(risultato)), /non eseguita correttamente/);
  }
});
