import {createInterface} from 'node:readline';
import {writeFile} from 'node:fs/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
let endpoint;
async function respond({method,params}){
  if(method==='initialize')return {protocolVersion:1,agentCapabilities:{mcpCapabilities:{http:true}}};
  if(method==='session/new'){endpoint=params.mcpServers[0];return {sessionId:'translator'};}
  if(method!=='session/prompt')return {};
  const text=params.prompt[0].text;
  if(text.includes('hold until cancelled')){
    await writeFile('translator-ready','ready');
    await new Promise(()=>{});
  }
  if(!text.includes('Request heading')||text.includes('Not for intake'))throw Error('Unexpected processor selection');
  const client=new Client({name:'fixture',version:'1'});
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint.url),{requestInit:{headers:Object.fromEntries(endpoint.headers.map(h=>[h.name,h.value]))}}));
  try{
    const submit=documents=>client.callTool({name:'submit',arguments:{documents}});
    const first={processor:'Intake',filename:'First.md',markdown:'# Request heading\n\nFirst.\n'};
    for(const invalid of [{processor:'Later'},{filename:'../Outside.md'},{filename:'NUL.md'},{filename:'Invalid.md',markdown:'# Wrong'}]){
      const reply=await submit([first,{...first,...invalid}]);if(!reply.isError)throw Error('Expected rejection');
    }
    const result=await submit([first,{...first,filename:'Second.md'}]);if(result.isError)throw Error(JSON.stringify(result.content));
  }finally{await client.close();}
  return {stopReason:'end_turn'};
}
createInterface({input:process.stdin}).on('line',async line=>{const msg=JSON.parse(line);if(msg.id===undefined)return;
  try{process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,result:await respond(msg)})+'\n');}
  catch(e){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,error:{code:-32603,message:e.message}})+'\n');}
});
