import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import readline from 'node:readline';import {launchDashboard} from '../server/launch.mjs';
const root=path.resolve(import.meta.dirname,'..');
test('stdio initializes and serves tools without stdout noise',async()=>{
 const child=spawn(process.execPath,[path.join(root,'mcp/server.mjs')],{stdio:['pipe','pipe','pipe'],windowsHide:true});const pending=new Map;const rl=readline.createInterface({input:child.stdout});rl.on('line',line=>{const message=JSON.parse(line);pending.get(message.id)?.(message)});
 const call=(id,method,params)=>new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('MCP timeout')),5000);pending.set(id,v=>{clearTimeout(t);resolve(v)});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')});
 try{assert((await call(1,'initialize',{protocolVersion:'2025-06-18'})).result.capabilities.tools);const list=await call(2,'tools/list');assert(list.result.tools.some(t=>t.name==='launch_dashboard'));const bad=await call(3,'tools/call',{name:'analyze_math',arguments:{dir:path.join(os.tmpdir(),'missing-math-'+Date.now())}});assert(bad.result.isError);}finally{child.kill();rl.close()}
});
test('dashboard starts, responds, and reuses only the matching folder',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'math-analyzer-test-'));let launched;
 try{fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({modes:[{name:'base',cost:1,events:'books.jsonl',weights:'lookup.csv'}]}));fs.writeFileSync(path.join(dir,'lookup.csv'),'0,1,0\n1,1,193\n');fs.writeFileSync(path.join(dir,'books.jsonl'),'{}\n{}\n');
 launched=await launchDashboard(dir);assert(!launched.reused);const data=await(await fetch(new URL('/api/analysis',launched.url))).json();assert.equal(data.modes[0].rtp,.965);const reused=await launchDashboard(dir);assert(reused.reused);assert.equal(reused.url,launched.url);
 }finally{if(launched?.pid)process.kill(launched.pid);fs.rmSync(dir,{recursive:true,force:true})}
});
