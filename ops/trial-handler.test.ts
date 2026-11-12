import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
const stage=process.env.TRIAL_FUNCTION_STAGE;
test('prepared event handler serves compressed assets, HEAD and missing files safely',{skip:!stage||!existsSync(path.join(stage,'handler.cjs'))},async()=>{
  const {createHandler}=createRequire(path.resolve(stage!,'handler.cjs'))('./handler.cjs');
  const handler=createHandler({origin:'https://trial.example',execute:async()=>{throw Error('Static requests must not query a database')}});
  const event=(url:string,encoding:string,method='GET')=>({httpMethod:method,path:url,headers:{'Accept-Encoding':encoding}});
  const html=await handler(event('/testing/feedback','identity'));
  assert.equal(html.statusCode,200);
  const asset=html.body.match(/type="module"[^>]*src="([^"]+)"/)![1];
  let decoded:Buffer|undefined;
  for(const [accept,name,decode] of [['br, gzip','br',brotliDecompressSync],['gzip','gzip',gunzipSync]] as const){
    const r=await handler(event(asset,accept));assert.equal(r.statusCode,200);assert.equal(r.headers.Vary,'Accept-Encoding');assert.equal(r.headers['Content-Encoding'],name);assert.equal(r.isBase64Encoded,true);
    const bytes=decode(Buffer.from(r.body,'base64')); if(decoded)assert.deepEqual(bytes,decoded);decoded=bytes;
    const head=await handler(event(asset,accept,'HEAD'));assert.equal(head.statusCode,200);assert.equal(head.body,'');assert.equal(head.headers['Content-Encoding'],name);
  }
  const plain=await handler(event(asset,'br;q=0,gzip;q=0'));assert.equal(plain.headers['Content-Encoding'],undefined);assert.deepEqual(Buffer.from(plain.body,'base64'),decoded);
  assert.equal((await handler(event('/assets/not-found.js','gzip'))).statusCode,404);
  assert.equal((await handler(event('/healthz','gzip'))).statusCode,200);
});
