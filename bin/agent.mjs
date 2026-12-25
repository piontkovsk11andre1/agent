#!/usr/bin/env node
import {Readable,Writable} from 'node:stream';
import {realpath} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {AgentSideConnection,ndJsonStream,PROTOCOL_VERSION} from '@agentclientprotocol/sdk';
import {Runtime,loadCommands} from '@p10i/rundown';
import manifest from '../package.json' with {type:'json'};

// Only the protocol transport may write to stdout, including during pattern evaluation.
console.log=console.info=console.debug=(...args)=>console.error(...args);
const root=await realpath(process.argv[2]??process.cwd());
const runtime=new Runtime(await loadCommands(new URL('../sources/commands.md',import.meta.url)),{cwd:root});
const sessions=new Map();
const stream=ndJsonStream(Writable.toWeb(process.stdout),Readable.toWeb(process.stdin));
const connection=new AgentSideConnection(client=>({
  initialize:async()=>({protocolVersion:PROTOCOL_VERSION,agentCapabilities:{},agentInfo:{name:manifest.name,version:manifest.version}}),
  async newSession({cwd,mcpServers=[],additionalDirectories=[]}){
    if(await realpath(cwd)!==root||mcpServers.length||additionalDirectories.length)throw Error('Expected the configured project without extra directories or MCP servers');
    const sessionId=randomUUID();sessions.set(sessionId,null);return {sessionId};
  },
  async prompt({sessionId,prompt}){
    if(sessions.get(sessionId)!==null)throw Error('Unknown or busy session');
    if(prompt.some(p=>p.type!=='text'))throw Error('Text prompts only');
    const controller=new AbortController();sessions.set(sessionId,controller);
    try{
      const result=await runtime.invoke('interpret',{prompt:prompt.map(p=>p.text).join('\n')},{signal:controller.signal});
      await client.sessionUpdate({sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:JSON.stringify(result)}}});
      return {stopReason:'end_turn'};
    }catch(e){if(controller.signal.aborted)return {stopReason:'cancelled'};throw e;}
    finally{sessions.set(sessionId,null);}
  },
  async cancel({sessionId}){sessions.get(sessionId)?.abort();},
}),stream);
try { await connection.closed; } finally { await runtime.close(); }
