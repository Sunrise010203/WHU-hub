import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeUpload } from '../src/web-upload-data';

for (const type of ['video/vnd.dlna.mpeg-tts', 'video/mp2t']) {
  test(`TypeScript UTF-8 text survives the ambiguous Windows MIME ${type}`, async () => {
    const file = await decodeUpload(new File(['export const value = 1;\n'], 'index.ts', { type }), 'folder/src/index.ts');
    assert.equal(file.path, 'folder/src/index.ts');
    assert.equal(file.content, 'export const value = 1;\n');
  });
}
test('MIME exception does not admit actual media, invalid UTF-8 or NUL content', async () => {
  for (const file of [
    new File(['text'], 'movie.mp4', { type: 'video/mp2t' }),
    new File(['text'], 'index.ts', { type: 'video/mp4' }),
    new File(['text'], 'image.svg', { type: 'image/svg+xml' }),
    new File([new Uint8Array([0xff, 0x47])], 'index.ts', { type: 'video/mp2t' }),
    new File(['a\0b'], 'index.ts', { type: 'video/vnd.dlna.mpeg-tts' }),
  ]) await assert.rejects(decodeUpload(file));
});
