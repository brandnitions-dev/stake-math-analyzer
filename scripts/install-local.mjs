import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),home=os.homedir(),stamp=Date.now();
const entry={command:process.execPath,args:[path.join(root,'mcp/server.mjs')]};
for(const file of [path.join(home,'.cursor/mcp.json'),path.join(home,'.gemini/config/mcp_config.json')]){
 fs.mkdirSync(path.dirname(file),{recursive:true});const old=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';const data=old.trim()?JSON.parse(old):{};
 if(old)fs.copyFileSync(file,file+'.backup-'+stamp);data.mcpServers??={};data.mcpServers['stake-math-analyzer']=entry;fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');console.log('Configured',file);
}
for(const parent of ['.agents/skills','.cursor/skills','.gemini/config/skills']){
 const target=path.join(home,parent,'stake-math-analyzer');fs.mkdirSync(target,{recursive:true});fs.cpSync(path.join(root,'skills/stake-math-analyzer'),target,{recursive:true});fs.writeFileSync(path.join(target,'scripts/plugin-root.json'),JSON.stringify({root}));console.log('Installed skill',target);
}
