'use strict';
const {readFile,stat}=require('node:fs/promises');
const path=require('node:path');
const {createDatabase}=require('./pg-adapter.cjs');
const {portal}=require('./portal.cjs');
const {encodeStatic}=require('./trial-static.cjs');
const {PORTAL_HTML}=require('./portal-html.cjs');
const allowed=new Set(require('./allowed-sql.json'));
const mime={'.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.wasm':'application/wasm','.md':'text/markdown; charset=utf-8','.woff2':'font/woff2','.png':'image/png'};
const base={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
const csp="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";
function createHandler({origin,execute,assetsDirectory=path.join(__dirname,'public')}) {
 if(new URL(origin).protocol!=='https:'&&!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin))throw Error('HTTPS origin required');
 const db=createDatabase(execute,allowed);
 return async function handle(event) {
  try {
   if(!event||typeof event.httpMethod!=='string'||typeof event.path!=='string')return {statusCode:400,headers:base,body:'HTTP request required'};
   const method=event.httpMethod.toUpperCase(),url=new URL(origin+event.path);
   for(const [key,value]of Object.entries(event.queryStringParameters||{}))if(value!==undefined&&value!==null)url.searchParams.set(key,String(value));
   if(url.origin!==origin)return {statusCode:400,headers:base,body:'Invalid origin'};
   if(url.pathname==='/healthz')return {statusCode:200,headers:{...base,'Content-Type':'application/json'},body:'{"ok":true,"version":"2026-11-12.3"}'};
   if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/')) {
    const body=event.body?Buffer.from(typeof event.body==='string'?event.body:JSON.stringify(event.body),event.isBase64Encoded?'base64':'utf8'):undefined;
    if(body?.length>48*1024)return {statusCode:413,headers:base,body:'Request too large'};
    const headers=new Headers();
    for(const [key,value]of Object.entries(event.headers||{}))if(value!==null&&value!==undefined)headers.set(key,String(value));
    const request=new Request(url,{method,headers,...(!['GET','HEAD'].includes(method)&&body?{body}: {})});
    const response=await portal(request,db);
    return {statusCode:response.status,headers:{...base,...Object.fromEntries(response.headers)},body:await response.text()};
   }
   if(!['GET','HEAD'].includes(method))return {statusCode:405,headers:base,body:'Method not allowed'};
   const pathname=decodeURIComponent(url.pathname);
   const file=path.resolve(assetsDirectory,'.'+pathname);
   const relative=path.relative(assetsDirectory,file);
   if(relative.startsWith('..')||path.isAbsolute(relative))return {statusCode:404,headers:base,body:'Not found'};
   const type=mime[path.extname(file)];
   if(type) {
    try {
     if(!(await stat(file)).isFile())throw Error('Not a file');
     const input=await readFile(file);
     const accept=Object.entries(event.headers||{}).find(([key])=>key.toLowerCase()==='accept-encoding')?.[1]||'';
     const encoded=await encodeStatic(input,String(accept)); const bytes=encoded.bytes;
     return {statusCode:200,headers:{...base,'Content-Type':type,'Vary':'Accept-Encoding',...(encoded.encoding?{'Content-Encoding':encoded.encoding}:{}),'Cache-Control':pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache'},body:method==='HEAD'?'':bytes.toString('base64'),isBase64Encoded:true};
    }catch(error){if(error.code!=='ENOENT')throw error;}
   }
   if(pathname.startsWith('/assets/'))return {statusCode:404,headers:base,body:'Asset not found'};
   return {statusCode:200,headers:{...base,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':csp},body:method==='HEAD'?'':PORTAL_HTML};
  }catch(error){console.error('trial_request_failed',error?.code||error?.name||'Error');return {statusCode:503,headers:{...base,'Content-Type':'application/json'},body:JSON.stringify({error:{code:'TRIAL_UNAVAILABLE',message:'测试服务暂时不可用，请稍后重试。'}})};}
 };
}
module.exports={createHandler};
