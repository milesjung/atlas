import {allowed,sessionHeaders} from '../../server/guard'
import {saveChat,saveProject,workspace,deleteChat,deleteProject} from '../../server/store'
import {active,journal,start} from '../../server/runs'
export const dynamic='force-dynamic'
const json=Response.json.bind(Response)
export function GET(r:Request){
 if(!allowed(r))return new Response(null,{status:403})
 const url=new URL(r.url)
 const id=url.searchParams.get('stream')
 if(!id)return json(workspace(),{headers:sessionHeaders()})
 const d=journal()
 let seq=Number(r.headers.get('last-event-id')||0),closed=false
 return new Response(new ReadableStream({
 async start(out){
 const enc=new TextEncoder()
 while(!closed&&!r.signal.aborted){
 const rows=d.prepare('SELECT seq,data FROM events WHERE id=? AND seq>? ORDER BY seq LIMIT 256').all(id,seq)
 for(const row of rows){
 seq=Number(row.seq)
 out.enqueue(enc.encode('id: '+seq+'\ndata: '+row.data+'\n\n'))
 }
 if(!active.has(id)&&rows.length<256){out.enqueue(enc.encode('event: end\ndata: {}\n\n'));out.close();break}
 await new Promise(resolve=>setTimeout(resolve,60))
 }
 },cancel(){closed=true}
 }),{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform'}})
}
export async function POST(r:Request){
 if(!allowed(r))return new Response(null,{status:403})
 try{
 const b=await r.json()
 switch(b.action){
 case 'project': saveProject(b.project);break
 case 'chat':saveChat(b.chat);break
 case 'deleteChat':deleteChat(b.id);break
 case 'deleteProject':deleteProject(b.id);break
 case 'send':return json(await start(b.selection,b.key,b.route,b.model))
 case 'stop':active.get(b.id)?.abort();break
 default:throw Error('Invalid action')
 }
 return json(workspace())
 }catch(e){return json({error:e instanceof Error?e.message:'Request failed'},{status:400})}
}
