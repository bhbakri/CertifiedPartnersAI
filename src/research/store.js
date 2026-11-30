import {prospectStatus,classifyResearch} from './prospects.js';
import {mkdirSync,readFileSync,readdirSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
export class ResearchStore {
 constructor(directory=process.env.RESEARCH_DATA_DIR||resolve('.runtime/research')){this.directory=directory;this.batchDir=join(directory,'batches');mkdirSync(this.batchDir,{recursive:true});}
 path(id,batch=false){if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Record not found.');return join(batch?this.batchDir:this.directory,id+'.json');}
 write(value,batch=false){const path=this.path(value.id,batch);writeFileSync(path+'.tmp',JSON.stringify(value),{mode:0o600});renameSync(path+'.tmp',path);return value;}
 read(id,batch=false){try{return JSON.parse(readFileSync(this.path(id,batch),'utf8'));}catch{throw new Error('Record not found.');}}
 has(id){return existsSync(this.path(id));}
 all(batch=false){return readdirSync(batch?this.batchDir:this.directory).filter(f=>/^[a-f0-9-]{36}\.json$/.test(f)).map(f=>this.read(f.slice(0,-5),batch)).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));}
}
export function deduplicateInputs(inputs){
 const map=new Map();
 for(const raw of inputs){const input={...raw,company:raw.company.trim()};const key=input.company.toLowerCase().replace(/\s+/g,' ')+'|'+(input.website||'').trim().toLowerCase().replace(/\/$/,'');
 if(!map.has(key)){map.set(key,{...input,imported:[...(input.imported||[])]});continue;}
 const existing=map.get(key);existing.imported.push(...(input.imported||[]));if(input.email&&input.email!==existing.email)existing.imported.push({company:input.company,email:input.email});
 }
 return [...map.values()];
}
export class BatchRunner {
 constructor({store,research,prepare,concurrency=2}){Object.assign(this,{store,research,prepare,concurrency});this.active=0;this.closed=false;this.waiters=[];this.timer=null;
  // A stopped process never silently restarts paid work. Recover completed writes, then require Resume.
  for(const batch of store.all(true)){let changed=false;for(const job of batch.jobs){if(job.status==='running'){job.status=store.has(job.id)?'succeeded':'pending';job.error=job.status==='pending'?'Interrupted; review and resume to retry.':null;changed=true;}}
   if(batch.status==='running'){batch.status='paused';changed=true;}
   if(changed)store.write(batch,true);
  }
 }
 create(inputs,profile,name){const batch={id:randomUUID(),name:name||'Company research',created_at:new Date().toISOString(),status:'running',profile,jobs:deduplicateInputs(inputs).map(input=>({id:randomUUID(),input,status:'pending',attempts:0,error:null}))};this.store.write(batch,true);this.kick();return batch;}
 control(id,action){const b=this.store.read(id,true);if(action==='pause'){b.status='paused';}else if(action==='resume'){if(b.status==='cancelled')throw new Error('Cancelled batches cannot resume.');b.status='running';}else if(action==='retry'){if(b.status==='cancelled')throw new Error('Cancelled batches cannot retry.');b.jobs.forEach(j=>{if(j.status==='failed'){j.status='pending';j.error=null;}});b.status='running';}else if(action==='cancel'){b.status='cancelled';b.jobs.forEach(j=>{if(j.status==='pending')j.status='cancelled';});}else throw new Error('Invalid batch action.');this.store.write(b,true);this.kick();return b;}
 kick(){if(this.closed||this.timer)return;this.timer=setTimeout(()=>{this.timer=null;this.pump();},0);}
 pump(){if(this.closed)return;while(this.active<this.concurrency){const batch=this.store.all(true).reverse().find(b=>b.status==='running'&&b.jobs.some(j=>j.status==='pending'));if(!batch)break;const job=batch.jobs.find(j=>j.status==='pending');job.status='running';job.attempts++;job.started_at=new Date().toISOString();this.store.write(batch,true);this.active++;void this.execute(batch.id,job.id);}
  for(const b of this.store.all(true)){if(b.status==='running'&&!b.jobs.some(j=>['pending','running'].includes(j.status))){b.status='completed';b.completed_at=new Date().toISOString();this.store.write(b,true);}}
  if(!this.active)this.waiters.splice(0).forEach(r=>r());
 }
 async execute(batchId,jobId){try{const b=this.store.read(batchId,true),job=b.jobs.find(j=>j.id===jobId);
  if(!this.store.has(jobId)){const record=await this.research(job.input);record.id=jobId;record.batch_id=batchId;record.prepared=this.prepare(record,b.profile);record.workflow={stage:'review',updated_at:new Date().toISOString()};this.store.write(record);}
  const latest=this.store.read(batchId,true),j=latest.jobs.find(j=>j.id===jobId);j.status='succeeded';j.error=null;j.finished_at=new Date().toISOString();this.store.write(latest,true);
 }catch(e){const latest=this.store.read(batchId,true),j=latest.jobs.find(j=>j.id===jobId);j.status='failed';j.error=/^(Configure|Search service|No web|Research AI|OpenRouter)/.test(e.message)?e.message:'Research interrupted or could not be saved. Retry this item.';this.store.write(latest,true);
 }finally{this.active--;this.kick();}}
 async idle(){if(this.timer||this.active||this.store.all(true).some(b=>b.status==='running'&&b.jobs.some(j=>j.status==='pending')))await new Promise(r=>this.waiters.push(r));}
 close(){this.closed=true;if(this.timer)clearTimeout(this.timer);this.timer=null;}
}
export function csvExport(records){const quote=value=>'"'+String(value??'').replace(/^(?:\s*[=+@\-]|[\t\r\n])/,"'$&").replaceAll('"','""')+'"';const rows=[['Company','Status','Identity','Profile','Fit score','Template','Email','Contact','Industry','Location','Employees','Phones','Sources','Research ID','Draft subject','Draft body','Prospect status','Fit group','Prospect notes','Follow-up date']];for(const r of records){const values=f=>r.facts.filter(x=>x.field===f).map(x=>x.value).join('; ');rows.push([r.input.company,r.workflow?.stage||'review',r.identity,r.prepared.profile.name,r.prepared.fit_score.total,r.prepared.template.id,r.workflow?.review?.email||values('email')||r.input.email,r.workflow?.review?.contact_name||values('contact_name'),values('industry'),values('location'),values('employees'),values('phone'),r.sources.map(s=>s.url).filter(Boolean).join('; '),r.id,r.workflow?.draft?.subject||'',r.workflow?.draft?.body||'',prospectStatus(r),classifyResearch(r).group,r.workflow?.prospect_notes||'',r.workflow?.follow_up||'']);}return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n');}
