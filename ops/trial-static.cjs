'use strict';
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { gzip, brotliCompress, constants } = require('node:zlib');
const compress = { gzip: promisify(gzip), br: bytes => promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }) };
const cache = new Map();
const MAX_BYTES = 8 * 1024 * 1024;
let cachedBytes = 0;
function encodingFor(header = '') {
  const values = new Map(header.toLowerCase().split(',').map(value => {
    const [name, ...parameters] = value.trim().split(';');
    const parameter = parameters.find(p => p.trim().startsWith('q='));
    const q = parameter ? Number(parameter.trim().slice(2)) : 1;
    return [name, Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0];
  }));
  return ['br', 'gzip'].map(name => ({ name, q: values.get(name) ?? values.get('*') ?? 0 }))
    .filter(value => value.q > 0).sort((a, b) => b.q - a.q)[0]?.name;
}
async function encodeStatic(bytes, acceptEncoding) {
  const encoding = bytes.length >= 1024 ? encodingFor(acceptEncoding) : undefined;
  if (!encoding) return { bytes };
  const key = encoding + ':' + createHash('sha256').update(bytes).digest('hex');
  if (cache.has(key)) return { bytes: cache.get(key), encoding };
  const encoded = await compress[encoding](bytes);
  if (encoded.length >= bytes.length) return { bytes };
  if (encoded.length <= MAX_BYTES) {
    while (cachedBytes + encoded.length > MAX_BYTES && cache.size) {
      const oldest = cache.keys().next().value;
      cachedBytes -= cache.get(oldest).length; cache.delete(oldest);
    }
    cache.set(key, encoded); cachedBytes += encoded.length;
  }
  return { bytes: encoded, encoding };
}
module.exports = { encodeStatic, encodingFor };
