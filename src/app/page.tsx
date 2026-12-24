'use client'
import {useState,useEffect,useRef} from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {ArrowUp,ChevronDown,Settings,Folder,Plus,Search,SquarePen,PanelLeft,Ellipsis,Copy,Square,Sun,Moon,X,Orbit,Trash2,RotateCcw,MessageSquare} from 'lucide-react'
import type {Project,Chat,Workspace,Turn} from '../contracts'
import Markdown from '../ui/Markdown'
import {useUI,warn,request} from '../ui/client'

type Connection={connected:boolean;models:string[];error?:string}
const empty:Workspace={projects:[],chats:[],turns:[]}
function Logo(){return <svg width="26" height="26" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="16" cy="16" r="14"/><ellipse cx="16" cy="16" rx="7" ry="14" transform="rotate(32 16 16)"/><path d="M4 9q8 12 24 14M2 16q7 9 21 12M10 4q5 9 20 12"/></svg>}
function lineage(turns:Turn[],head?:string|null){
 const map=new Map(turns.map(t=>[t.id,t])),out:Turn[]=[]
 while(head){const t=map.get(head);if(!t)break;out.push(t);head=t.parent}
 return out.reverse()
}
export default function Home(){
 const [w,setW]=useState(empty),[pid,setPid]=useState('personal'),[cid,setCid]=useState('')
 const [connection,setConnection]=useState<Connection>({connected:false,models:[]}),[model,setModel]=useState('')
 const [modal,open]=useState(''),[query,setQuery]=useState(''),[draft,setDraft]=useState(''),[mock,setMock]=useState(false)
 const [dark,setDark]=useState(false),[side,setSide]=useState(true),[sending,setSending]=useState(false)
 const [edit,setEdit]=useState<Project|null>(null),[rename,setRename]=useState<Chat|null>(null)
 const {notice,notify}=useUI()
 const project=w.projects.find(p=>p.id===pid&&!p.archived)??w.projects.find(p=>!p.archived)
 const chat=w.chats.find(c=>c.id===cid&&c.projectId===project?.id)
 const turns=lineage(w.turns,chat?.head)
 const running=turns.at(-1)?.status==='streaming'?turns.at(-1)?.id:undefined
 const box=useRef<HTMLTextAreaElement>(null),feed=useRef<HTMLDivElement>(null)
 function choose(p:string,c=''){setPid(p);setCid(c);setDraft('');open('');localStorage.setItem('last',JSON.stringify([p,c]));if(innerWidth<760)setSide(false)}
 function newProject(){setEdit({id:crypto.randomUUID(),name:'',instructions:'',archived:false});open('Project')}
 async function update(action:string,data:object){const next=await request(action,data);setW(next);open('')}
 useEffect(()=>{
 function init(){
 const [p,c]=JSON.parse(localStorage.getItem('last')||'["personal",""]')
 setPid(p);setCid(c);setSide(innerWidth>=760);setDark(localStorage.theme==='dark')
 request().then(setW).catch(warn)
 request<Connection>(undefined,{},'/api/auth').then(a=>{setConnection(a);setModel(a.models[0]||'')}).catch(warn)
 }
 init()
 function keys(e:KeyboardEvent){if(e.metaKey||e.ctrlKey){if(e.key==='k'){e.preventDefault();open('Search')}if(e.key.toLowerCase()==='o'&&e.shiftKey){e.preventDefault();setCid('');setDraft('');open('')}}}
 window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys)
 },[])
 useEffect(()=>{
 if(!running)return
 const es=new EventSource('/api?stream='+running)
 let text=''
 es.onmessage=e=>{
 const row=JSON.parse(e.data)
 if(row.error)notify(row.error)
 if(row.delta){text+=row.delta;const value=text;setW(prev=>({...prev,turns:prev.turns.map(t=>t.id===running?{...t,text:value}:t)}))}
 }
 es.addEventListener('end',()=>{es.close();request().then(setW).catch(warn)})
 return()=>es.close()
 },[running,notify])
 useEffect(()=>{const el=feed.current;if(el)el.scrollTop=el.scrollHeight},[cid,turns.length])
 useEffect(()=>{const el=feed.current;if(el&&el.scrollHeight-el.scrollTop-el.clientHeight<160)el.scrollTop=el.scrollHeight},[w])
 async function send(text=draft){
 if(!project){newProject();return}
 if(!text.trim()||running||sending)return
 if(!mock&&(!connection.connected||!model)){open('Settings');return}
 setSending(true)
 try{
 const result=await request<{chat:Chat;id:string}>('send',{key:crypto.randomUUID(),selection:{text,chatId:chat?.id??null,head:chat?.head??null,projectId:project.id},model:mock?'Local mock':model,route:mock?'mock':'chatgpt'})
 choose(project.id,result.chat.id);setW(await request())
 }catch(e){warn(e)}finally{setSending(false)}
 }
 const menu=<button title="Toggle sidebar" onClick={()=>setSide(!side)}><PanelLeft/></button>
 const composer=<div className="compose">
 <div className="box"><textarea ref={box} placeholder="Ask anything…" aria-label="Message" rows={1} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send()}}}/>
 <div className="row">
 <button onClick={()=>open('Settings')}><Orbit/>{mock?'Local mock':connection.connected?'ChatGPT':'Connect ChatGPT'}<ChevronDown size={14}/></button>
 {!mock&&connection.connected&&<select aria-label="OpenAI model" value={model} onChange={e=>setModel(e.target.value)}>{connection.models.map(m=><option key={m}>{m}</option>)}</select>}
 <span className="grow"/>
 {running?<button className="send" title="Stop generation" onClick={()=>request('stop',{id:running}).catch(warn)}><Square fill="currentColor"/></button>:<button className="send" title="Send" disabled={!draft.trim()||sending} onClick={()=>send()}><ArrowUp/></button>}
 </div></div>
 <small>{mock?'Offline simulation · No data leaves this device':connection.connected?'Sends context to OpenAI · ChatGPT plan limits and enabled credits apply':'Connect your ChatGPT plan to start · No API key required'}</small>
 </div>
 return <div className="shell" data-theme={dark?'dark':'light'}>
 {side&&<aside><header><Logo/><b>Atlas</b><span className="grow"/>{menu}</header>
 <button onClick={()=>{choose(project?.id||'');box.current?.focus()}}><SquarePen/>New chat<kbd>⇧ ⌘ O</kbd></button>
 <button onClick={()=>open('Search')}><Search/>Search<kbd>⌘ K</kbd></button>
 <div className="label">Projects<button title="New project" onClick={newProject}><Plus/></button></div>
 {w.projects.filter(p=>!p.archived).map(p=><div className={'item '+(p===project?'chosen':'')} key={p.id}><button onClick={()=>choose(p.id)}><Folder/><span>{p.name}</span></button><button title="Edit project" onClick={()=>{setEdit(p);open('Project')}}><Ellipsis/></button></div>)}
 <div className="label">Recent chats</div>
 <div className="grow scroll">{w.chats.filter(c=>c.projectId===project?.id).map(c=><div className={'item '+(c===chat?'chosen':'')} key={c.id}><button onClick={()=>choose(c.projectId,c.id)}><span>{c.title}</span></button><button title="Edit chat" onClick={()=>{setRename(c);open('Conversation')}}><Ellipsis/></button></div>)}{!w.chats.some(c=>c.projectId===project?.id)&&<p className="hint">Your chats will appear here.</p>}</div>
 <button onClick={()=>open('Settings')}><Settings/>Settings</button></aside>}
 <main><header>{!side&&menu}<Folder/><strong>{project?.name||'Atlas'}</strong><span className="dim">/</span><span className="truncate">{chat?.title||'New chat'}</span><span className="grow"/><button title="Change theme" onClick={()=>{localStorage.theme=dark?'light':'dark';setDark(!dark)}}>{dark?<Sun/>:<Moon/>}</button></header>
 {!chat?<section className="welcome"><Logo/><h1>What are you working on?</h1>{composer}</section>:<>
 <div className="feed" ref={feed}><section>{turns.map(t=><article key={t.id} id={t.id} className={t.role}>
 {t.role==='assistant'?<><div className="by"><Logo/>{t.route==='mock'?'Local mock':'ChatGPT'}</div><Markdown text={t.text|| (t.status==='streaming'?'Thinking…':'')}/></>:<div className="bubble">{t.text}</div>}
 <div className="actions">{t.status!=='completed'&&t.status}<button title="Copy" onClick={()=>navigator.clipboard.writeText(t.text).then(()=>notify('Copied')).catch(warn)}><Copy/></button>
 {t.role==='assistant'&&!running&&<button title="Retry" onClick={()=>setDraft(turns.find(m=>m.id===t.parent)?.text||'')}><RotateCcw/></button>}</div>
 </article>)}</section></div><section>{composer}</section></>}
 </main>
 <Dialog.Root open={!!modal} onOpenChange={v=>{if(!v)open('')}}><Dialog.Overlay className="overlay"/><Dialog.Content aria-describedby={undefined} className="dialog"><div className="row"><Dialog.Title>{modal}</Dialog.Title><span className="grow"/><Dialog.Close title="Close"><X/></Dialog.Close></div>
 {modal==='Settings'&&<>
 <h3>ChatGPT subscription</h3><p>Use your ChatGPT plan in Atlas. Sending shares your message, selected history and project instructions with OpenAI. Plan limits and any credits you enabled apply. Atlas never uses a paid API key.</p>
 {connection.error&&<p>{connection.error}</p>}
 <button className="primary" onClick={async()=>{try{if(connection.connected){await fetch('/api/auth',{method:'DELETE'});setConnection({connected:false,models:[]});setModel('')}else{const a=await request<{url:string}>('login',{},'/api/auth');location.assign(a.url)}}catch(e){warn(e)}}}>{connection.connected?'Disconnect ChatGPT':'Continue with ChatGPT'}</button>
 <p>Sign-in lasts for this server session. Manage access and credits in ChatGPT settings.</p>
 <details><summary>Developer tools</summary><label><input type="checkbox" checked={mock} onChange={e=>setMock(e.target.checked)}/> Use offline mock for testing</label></details>
 {w.projects.filter(p=>p.archived).map(p=><button key={p.id} onClick={()=>update('project',{project:{...p,archived:false}}).catch(warn)}>Restore {p.name}</button>)}</>}
 {modal==='Search'&&<><input autoFocus placeholder="Search conversations" value={query} onChange={e=>setQuery(e.target.value)}/>{w.chats.filter(c=>w.projects.some(p=>p.id===c.projectId&&!p.archived)&&[c.title,...w.turns.filter(t=>t.chatId===c.id).map(t=>t.text)].some(s=>s.toLowerCase().includes(query.toLowerCase()))).map(c=><button key={c.id} onClick={()=>choose(c.projectId,c.id)}><MessageSquare/>{c.title}</button>)}</>}
 {modal==='Project'&&edit&&<form onSubmit={e=>{e.preventDefault();update('project',{project:edit}).then(()=>choose(edit.id)).catch(warn)}}><label>Name<input required value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/></label><label>Instructions<textarea rows={5} value={edit.instructions} onChange={e=>setEdit({...edit,instructions:e.target.value})}/></label><div className="row">
 {w.projects.some(p=>p.id===edit.id)&&<><button type="button" onClick={()=>{if(confirm('Delete project and all conversations?'))update('deleteProject',{id:edit.id}).catch(warn)}}><Trash2/>Delete</button><button type="button" onClick={()=>update('project',{project:{...edit,archived:true}}).catch(warn)}>Archive</button></>}<span className="grow"/><button className="primary">Save project</button></div></form>}
 {modal==='Conversation'&&rename&&<form onSubmit={e=>{e.preventDefault();update('chat',{chat:rename}).then(()=>choose(rename.projectId,rename.id)).catch(warn)}}><label>Title<input required value={rename.title} onChange={e=>setRename({...rename,title:e.target.value})}/></label><label>Project<select value={rename.projectId} onChange={e=>setRename({...rename,projectId:e.target.value})}>{w.projects.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><div className="row"><button type="button" onClick={()=>{if(confirm('Delete conversation?'))update('deleteChat',{id:rename.id}).catch(warn)}}><Trash2/>Delete</button><span className="grow"/><button className="primary">Save</button></div></form>}
 </Dialog.Content></Dialog.Root>
 {notice&&<button role="alert" className="notice" onClick={()=>notify('')}>{notice}<X/></button>}
 </div>
}
