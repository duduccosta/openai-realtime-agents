import assert from 'node:assert/strict';
import test from 'node:test';
import { buildQualitySupportInternalQuestion } from '@/app/lib/qualitySupportQuery';

test('canonicalizes public product name for internal Backend Agent search', () => {
  const question = 'Como funciona o dashboard do Quality Gestão?';
  const internal = buildQualitySupportInternalQuestion(question);
  for (const term of ['GestaoWeb', 'GestãoWeb', 'AppSocio', 'DOCs/GestaoWeb'])
    assert.match(internal, new RegExp(term.replace('/', '\\/')));
  assert.match(internal, /Pergunta original do cliente: Como funciona/);
  assert.match(internal, /código-fonte/);
});
