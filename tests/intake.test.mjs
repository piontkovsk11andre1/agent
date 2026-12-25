import test from 'node:test';
import assert from 'node:assert/strict';
import {Writable,Readable} from 'node:stream';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdtemp,mkdir,rm,writeFile,readdir,readFile,realpath} from 'node:fs/promises';
import {loadModule} from '@p10i/rundown';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {ClientSideConnection,ndJsonStream,PROTOCOL_VERSION} from '@agentclientprotocol/sdk';

test('installed ACP agent previews, cancels and admits only valid documents', {timeout:120000},async t=>{
  const root=await mkdtemp(join(tmpdir(),'agent-'));
  let stopAgent;
  t.after(async()=>{
    // Windows holds the working directory open until the ACP process exits.
    try { await stopAgent?.(); }
    finally { await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}); }
  });
  const npm=(args,options)=>promisify(execFile)(process.execPath,[process.env.npm_execpath,...args],options);
  const packed=await npm(['pack','--json','--pack-destination',root]);
  const [{filename}]=JSON.parse(packed.stdout);
  await writeFile(join(root,'package.json'),'{"private":true,"type":"module"}');
  await npm(['install','--ignore-scripts','--no-audit','--prefer-offline','./'+filename],{cwd:root});
  await mkdir(join(root,'Inbox'));
  await writeFile(join(root,'AGENTS.md'),'# Intake\n\n## Processors\n\n| Name | Processor | Destination |\n| --- | --- | --- |\n| Intake | [Processor](Input.md) | Inbox |\n');
  await writeFile(join(root,'Later.md'),'Not for intake');
  await writeFile(join(root,'Input.md'),['# Input','## Parameters','| Name | Type | Required | Description |\n| --- | --- | --- | --- |','## Pattern','```do-md\n{% doc.query(m=>m.literal("# Request heading"));doc.rawRest(); %}\n```','## Actions','| Name | Type | Description |\n| --- | --- | --- |\n| [unused](#unused) | js | Never execute |','### unused','```js\nthrow Error("Must not run");\n```'].join('\n\n'));
  const file=f=>fileURLToPath(new URL(f,import.meta.url));
  const env={...process.env,CONTRACTOR_ACP_CONNECTION:JSON.stringify({command:process.execPath,args:[file('./fixtures/translator.mjs')]})};
  const cli=join(root,'node_modules','@p10i','rundown','bin','rundown.mjs');
  const catalog='npm:@p10i/agent/commands';
  const preview=await promisify(execFile)(process.execPath,[cli,'--commands',catalog,'interpret','Preview two inputs.','--preview'],{cwd:root,env});
  const report=JSON.parse(preview.stdout);
  assert.equal(report.status,'preview');assert.equal(report.documents.length,2);
  assert.match(report.documents[0].markdown,/Request heading/);
  assert.deepEqual(await readdir(join(root,'Inbox')),[]);
  const installed=join(root,'node_modules','@p10i','agent');
  const manifest=JSON.parse(await readFile(join(installed,'package.json'),'utf8'));
  const child=spawn(process.execPath,[join(installed,manifest.bin['p10i-agent']),root],{cwd:root,stdio:['pipe','pipe','inherit'],env});
  const closed=once(child,'close');
  stopAgent=async()=>{
    child.stdin.end();
    const timer=setTimeout(()=>child.kill(),3000);
    try { await closed; } finally { clearTimeout(timer); }
  };
  const messages=[];
  const client=new ClientSideConnection(()=>({sessionUpdate:e=>messages.push(e.update.content.text),requestPermission:async()=>({outcome:{outcome:'cancelled'}})}),ndJsonStream(Writable.toWeb(child.stdin),Readable.toWeb(child.stdout)));
  const init=await client.initialize({protocolVersion:PROTOCOL_VERSION,clientCapabilities:{}});
  assert.equal(init.agentInfo.version,manifest.version);
  await assert.rejects(client.newSession({cwd:join(root,'Inbox'),mcpServers:[]}));
  const {sessionId}=await client.newSession({cwd:root,mcpServers:[]});
  const pending=client.prompt({sessionId,prompt:[{type:'text',text:'hold until cancelled'}]});
  for(let i=0;i<200&&!(await readdir(root)).includes('translator-ready');i++)await delay(25);
  assert.ok((await readdir(root)).includes('translator-ready'));
  await assert.rejects(client.prompt({sessionId,prompt:[{type:'text',text:'Busy session'}]}));
  await client.cancel({sessionId});
  assert.equal((await pending).stopReason,'cancelled');
  assert.deepEqual(await readdir(join(root,'Inbox')),[]);
  const result=await client.prompt({sessionId,prompt:[{type:'text',text:'Create two inputs.'}]});
  assert.equal(result.stopReason,'end_turn');assert.equal(JSON.parse(messages[0]).documents.length,2);
  assert.deepEqual((await readdir(join(root,'Inbox'))).sort(),['First.md','Second.md']);
});

test('a preview writes nothing, cancellation stops publication, and collisions preserve the other writer',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'agent-publish-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const batch=await loadModule(new URL('../sources/batch.md',import.meta.url));
  const items=new Map(['a.md','b.md','c.md'].map(path=>[join(root,path),{path,processor:'entry',markdown:'# Proposed'}]));
  const preview=await batch.report(items,true);
  assert.equal(preview.status,'preview');assert.equal(preview.documents[0].markdown,'# Proposed');
  await assert.rejects(()=>batch.publish(items,root,AbortSignal.abort()));
  assert.deepEqual(await readdir(root),[]);
  await writeFile(join(root,'b.md'),'preserve');
  const result=await batch.publish(items,root,new AbortController().signal);
  assert.equal(result.status,'partial');assert.equal(result.failedPath,'b.md');
  assert.deepEqual(result.documents,[{path:'a.md',processor:'entry'}]);
  assert.equal(await readFile(join(root,'b.md'),'utf8'),'preserve');
  assert.deepEqual((await readdir(root)).sort(),['a.md','b.md']);
});

test('changed instructions and changed processor revisions invalidate intake',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'agent-policy-')));t.after(()=>rm(root,{recursive:true,force:true}));
  const policy=await loadModule(new URL('../sources/policy.md',import.meta.url));
  const file=join(root,'AGENTS.md'),definition=join(root,'Input.md');
  const entry={definition,link:'Input.md',source:'original',destination:'Inbox',directory:join(root,'Inbox')};
  const project={root,file,instructions:'original',entries:new Map([['entry',entry]])};
  await writeFile(file,'edited');await assert.rejects(()=>policy.confirm(project),/AGENTS.md changed/);
  await writeFile(file,'original');await writeFile(definition,'edited');
  await assert.rejects(()=>policy.confirm(project),/Processor changed/);
  await writeFile(definition,'original');await mkdir(entry.directory);await policy.confirm(project);
  entry.directory=root;
  await assert.rejects(()=>policy.confirm(project),/Destination changed/);
});
