import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import net from 'node:net';import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function launchDashboard(dir){
 dir=fs.realpathSync(dir);if(!fs.existsSync(path.join(dir,'index.json')))throw Error('Math folder must contain index.json');
 for(let port=4777;port<=4797;port++){
  const url=`http://127.0.0.1:${port}`;
  try{const r=await fetch(url+'/api/versions',{signal:AbortSignal.timeout(350)});const data=await r.json();const v=data.versions?.find(v=>path.resolve(v.dir).toLowerCase()===dir.toLowerCase());if(v)return {url:url+'/#v='+encodeURIComponent(v.name),reused:true,dir};}catch{}
  const free=await new Promise(resolve=>{const s=net.createServer();s.once('error',()=>resolve(false));s.listen(port,'127.0.0.1',()=>s.close(()=>resolve(true)))});if(!free)continue;
  const log=path.join(os.tmpdir(),`stake-math-dashboard-${port}.log`),fd=fs.openSync(log,'a');
  const child=spawn(process.execPath,[path.join(root,'bin/math-dashboard.mjs'),dir,'--no-open','--lock','--port',String(port)],{cwd:root,detached:true,windowsHide:true,stdio:['ignore',fd,fd]});fs.closeSync(fd);let failure;child.on('error',e=>failure=e);child.unref();
  for(let i=0;i<40;i++){if(failure)throw failure;await new Promise(r=>setTimeout(r,150));try{const r=await fetch(url+'/api/versions',{signal:AbortSignal.timeout(350)});const d=await r.json();const v=d.versions?.find(v=>path.resolve(v.dir).toLowerCase()===dir.toLowerCase());if(v)return {url:url+'/#v='+encodeURIComponent(v.name),reused:false,pid:child.pid,dir,log};}catch{}}
  throw Error('Dashboard did not become ready; inspect '+log);
 }
 throw Error('No available dashboard port from 4777 to 4797');
}
