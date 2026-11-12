import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
const { encodeStatic, encodingFor } = createRequire(import.meta.url)('./trial-static.cjs');
test('trial static encoding honors q=0 and weights without changing contents', async () => {
  const input = Buffer.from('const message = "珞珈代码";\n'.repeat(1000));
  for (const [accept, encoding, decode] of [['br, gzip', 'br', brotliDecompressSync], ['br;q=0, gzip', 'gzip', gunzipSync]] as const) {
    const value = await encodeStatic(input, accept);
    assert.equal(value.encoding, encoding); assert.ok(value.bytes.length < input.length / 2);
    assert.deepEqual(decode(value.bytes), input);
    assert.deepEqual(await encodeStatic(input, accept), value);
  }
  assert.equal(encodingFor('br;q=0,gzip;q=0,*;q=0'), undefined);
  assert.equal(encodingFor('br;q=.1,gzip;q=.9'), 'gzip');
  assert.equal((await encodeStatic(input, 'identity')).encoding, undefined);
  assert.equal((await encodeStatic(Buffer.from('small'), 'br')).encoding, undefined);
});
