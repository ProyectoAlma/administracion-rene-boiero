// Prueba local: Postgres en memoria + función real + páginas. No se publica.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {execSync} from 'node:child_process';
import {build} from 'esbuild';import {NetlifyDB} from '@netlify/database-dev';
const db=new NetlifyDB();process.env.NETLIFY_DB_URL=await db.start();await db.applyMigrations('./netlify/database/migrations');
process.env.ADMIN_EMAILS='jefa@prueba.test';process.env.PREAUTORIZADOS='previa@prueba.test';globalThis.Netlify={env:{get:k=>process.env[k]}};
execSync('node build.mjs',{env:{...process.env,IDENTIDAD_PRUEBA:path.resolve('prueba/identidad.js')},stdio:'inherit'});
await build({entryPoints:['netlify/functions/api.mts'],bundle:true,platform:'node',format:'esm',outfile:'prueba/tmp/api.mjs',external:['@netlify/database'],alias:{'@netlify/blobs':path.resolve('prueba/blobs.js'),'@netlify/identity':path.resolve('prueba/identidad-servidor.js')}});
const api=(await import(path.resolve('prueba/tmp/api.mjs'))).default;
http.createServer(async(q,s)=>{if(q.url.startsWith('/api/')){const P=[];for await(const c of q)P.push(c);const b=Buffer.concat(P);globalThis.__cookie=q.headers.cookie||'';const r=await api(new Request('http://localhost:8899'+q.url,{method:q.method,headers:q.headers,body:['GET','HEAD'].includes(q.method)?undefined:b}));s.writeHead(r.status,Object.fromEntries(r.headers));return s.end(Buffer.from(await r.arrayBuffer()))}
const f='dist/'+(q.url.split(/[?#]/)[0].slice(1)||'index.html');if(!fs.existsSync(f)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':f.endsWith('js')?'text/javascript':'text/html'});s.end(fs.readFileSync(f))}).listen(8899,()=>console.log('listo'));
