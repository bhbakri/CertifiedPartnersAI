import express from 'express';
import {z} from 'zod';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,readdirSync,renameSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {importCSV} from './import.js';
import {research,prepareResearch,researchBrief} from './engine.js';
const inputSchema=z.object({company:z.string().trim().min(1).max(200),email:z.union([z.string().email().max(320),z.literal('')]).optional(),website:z.string().max(500).optional(),imported:z.array(z.record(z.string().max(2000))).max(500).optional(),profile_id:z.string().min(1).max(100)});
export function researchRouter({getProfile,demoKey=process.env.EMAIL_DEMO_KEY,directory=process.env.RESEARCH_DATA_DIR||resolve('.runtime/research'),researchImpl=research}={}){
 const router=express.Router();let active=0,requests=[];
 function read(id){if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Unknown research record.');try{return JSON.parse(readFileSync(join(directory,id+'.json'),'utf8'));}catch{throw new Error('Research record not found. Run the research again.');}}
 router.brief=(id,sender,review)=>researchBrief(read(id),sender,review);
 router.use((req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!demoKey)return res.status(503).json({error:'Set EMAIL_DEMO_KEY in Render to protect research records.'});
  const a=Buffer.from(req.get('X-Demo-Key')||''),b=Buffer.from(demoKey);
  if(a.length!==b.length||!timingSafeEqual(a,b))return res.status(401).json({error:'Enter the correct demo password.'});next();
 });
 router.get('/history',(_req,res)=>{try{mkdirSync(directory,{recursive:true});const files=readdirSync(directory).filter(f=>/^[a-f0-9-]{36}\.json$/.test(f));const records=files.map(f=>{const r=read(f.slice(0,-5));return {id:r.id,company:r.input.company,created_at:r.created_at,identity:r.identity,profile:r.prepared.profile.name};}).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,100);res.json({records});}catch{res.status(500).json({error:'Could not load research history.'});}});
 router.get('/records/:id',(req,res)=>{try{res.json(read(req.params.id));}catch(e){res.status(404).json({error:e.message});}});
 router.post('/import',(req,res)=>{try{const body=z.object({csv:z.string().max(800000),mapping:z.record(z.string().max(200)).optional()}).parse(req.body);res.json(importCSV(body.csv,body.mapping));}catch(e){res.status(400).json({error:e instanceof z.ZodError?'Invalid CSV request.':e.message});}});
 router.post('/run',async(req,res)=>{
  const parsed=inputSchema.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Provide a company name, valid optional email, and scoring profile.'});
  requests=requests.filter(t=>Date.now()-t<60000);if(active>=2||requests.length>=10)return res.status(429).json({error:'Research limit reached. Retry in one minute.'});
  active++;requests.push(Date.now());
  try{
   const profile=await getProfile(parsed.data.profile_id); // Snapshot at start, even if active profile changes later.
   const record=await researchImpl(parsed.data);record.id=randomUUID();record.prepared=prepareResearch(record,profile);
   mkdirSync(directory,{recursive:true});const path=join(directory,record.id+'.json');writeFileSync(path+'.tmp',JSON.stringify(record),{mode:0o600});renameSync(path+'.tmp',path);res.json(record);
  }catch(e){const known=/^(Configure|Unsupported|Search service|No web|Research AI|Profile:)/.test(e.message);res.status(502).json({error:known?e.message:'Research could not finish or be saved. Check provider settings and retry.'});}finally{active--;}
 });
 return router;
}
