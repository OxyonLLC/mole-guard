import test from 'node:test';
import assert from 'node:assert/strict';
import { pickCanonicalRemote } from '../../src/scripts/lib/canonicalRemote.mjs';

const v = (...lines) => lines.map(([n, u]) => `${n}\t${u} (fetch)\n${n}\t${u} (push)`).join('\n');

test('origin is canonical', () => {
  assert.deepEqual(pickCanonicalRemote(v(['origin', 'https://github.com/OxyonLLC/mole-guard.git'])), { name: 'origin', originIsCanonical: true });
});
test('the WinLEW PC today: origin = archive, oxyon = canonical', () => {
  assert.deepEqual(pickCanonicalRemote(v(['origin', 'https://github.com/LewSales/mole-gaurd.git'], ['oxyon', 'https://github.com/OxyonLLC/mole-guard.git'])),
    { name: 'oxyon', originIsCanonical: false });
});
test('ssh and scp-style URLs', () => {
  assert.equal(pickCanonicalRemote(v(['up', 'git@github.com:OxyonLLC/mole-guard.git'])).name, 'up');
});
test('no canonical remote at all', () => {
  assert.equal(pickCanonicalRemote(v(['origin', 'https://github.com/LewSales/mole-gaurd.git'])), null);
});
test('a similarly named repo is not canonical', () => {
  assert.equal(pickCanonicalRemote(v(['x', 'https://github.com/OxyonLLC/mole-guard-archive.git'])), null);
});
