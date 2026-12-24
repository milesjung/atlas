import {create} from 'zustand'
import type {Workspace} from '../contracts'
export async function request<T=Workspace>(action?:string,data:object={},path='/api'):Promise<T>{
 const r=await fetch(path,action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data})}:{headers:{'x-atlas':'open'},cache:'no-store'})
 const value=await r.json().catch(()=>null)
 if(!r.ok)throw Error(value?.error||'Request failed. Reload Atlas and try again.')
 return value
}
export const useUI=create<{notice:string;notify:(s:string)=>void}>(set=>({notice:'',notify:s=>set({notice:s})}))
export function warn(e:unknown){useUI.getState().notify(e instanceof Error?e.message:'Unable to complete request')}
