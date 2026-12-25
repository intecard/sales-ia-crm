import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WhatsAppGroups} from './whatsapp-groups.ts';
import {extractWhatsAppMessages} from './whatsapp-routing.ts';
const owner='18097065502', phone='131313', gid='Y2FwaV9ncm91cDp0ZXN0', visitor='18095550001';
const now=Date.parse('2026-12-25T21:10:00Z'), when=String(now/1000);
const env={WHATSAPP_ACCESS_TOKEN:'test-token',WHATSAPP_PHONE_NUMBER_ID:phone,WHATSAPP_APP_SECRET:'test-signature',WHATSAPP_GROUPS_ENABLED:'true'};
const stamp=new Date(now).toISOString();
const hook=(field:string,value:unknown, sender=phone)=>({object:'whatsapp_business_account',entry:[{changes:[{field,value:{metadata:{phone_number_id:sender},...(value as object)}}]}]});

test('a group post does not enter the normal lead or director message pipeline',()=>{
 const event=hook('messages',{messages:[{from:owner,group_id:gid,id:'in-group'},{from:owner,id:'private-command'}]});
 assert.deepEqual(extractWhatsAppMessages(event,phone).map(m=>m.id),['private-command']);
});

test('owner group request, invitation, consent, publication and delivery are separate steps',async()=>{
 let group:any, job:any;
 const invited=new Map<string,any>(), provider:any[]=[];
 const store={request:async(path:string,method?:string,data?:any):Promise<any>=>{
   const p=path.split('?')[0];
   if(p==='crm_whatsapp_groups'){
     if(method==='POST'){group={...data,state:'creating',owner_joined:false,owner_invite_claimed:false};return [group];}
     if(method==='PATCH'){Object.assign(group,data);return [group];}
     if(path.includes('owner_invite_claimed=eq.false')&&(group?.owner_joined||group?.owner_invite_claimed))return [];
     return group?[group]:[];
   }
   if(p==='crm_whatsapp_group_consents'){
     if(method==='POST'){invited.set(data.recipient,{...data,state:'invited'});return [data];}
     const key=/recipient=eq\.([^&]+)/.exec(path)?.[1]||'', v=invited.get(key);
     if(!v)return [];
     if(method==='PATCH')Object.assign(v,data);
     return [v];
   }
   if(p==='crm_whatsapp_group_notices'){
     if(method==='POST'){job={...data,state:'queued'};return [job];}
     if(path.includes('expires_at=lte.'))return [];
     if(method==='PATCH'){Object.assign(job,data);return [job];}
     if(path.includes('destination:'))return job&&group.owner_joined&&job.state==='queued'?[{...job,destination:group}]:[];
     return job?[job]:[];
   }
   throw new Error(path);
 }};
 const fetcher:typeof fetch=async(raw,options)=>{
   const url=new URL(String(raw)), body=options?.body?JSON.parse(String(options.body)):undefined;
   provider.push({path:url.pathname,body});
   if(url.searchParams.get('fields')==='official_business_account')return Response.json({official_business_account:{oba_status:'APPROVED'}});
   if(url.pathname.endsWith('/groups'))return Response.json({request_id:'r1'});
   if(url.pathname.endsWith('/join_requests'))return Response.json({approved_join_requests:body.join_requests});
   if(url.pathname.endsWith('/messages'))return Response.json({messages:[{id:'wamid.example'}]});
   throw Error(url.pathname);
 };
 const service=new WhatsAppGroups(store,owner,env,fetcher,()=>now);
 assert.match((await service.ownerCommand('one','crear grupo Autorizaciones Médicas'))!,/Solicité el grupo/);
 await service.ownerCommand('one','crear grupo Autorizaciones Médicas');
 assert.equal(provider.filter(p=>p.path.endsWith('/groups')).length,1);
 assert.equal(provider.at(-1).body.join_approval_mode,'approval_required');
 const created={groups:[{type:'group_create',subject:group.subject,group_id:gid,invite_link:'https://chat.whatsapp.com/foobar123'}]};
 await service.observe(hook('group_lifecycle_update',created,'999'));
 assert.equal(group.state,'creating');
 await service.observe(hook('group_lifecycle_update',created));
 await service.tick();
 await service.tick();
 assert.equal(provider.filter(p=>p.body?.to===owner).length,1);
 assert.equal(provider.at(-1).body.recipient_type,'individual');
 const request=(from:string)=>hook('group_participants_update',{groups:[{type:'group_join_request_created',group_id:gid,wa_id:from,join_request_id:'rj1'}]});
 await service.observe(request(visitor));
 assert.equal(provider.filter(p=>p.path.endsWith('/join_requests')).length,0);
 await service.observe(request(owner));
 await service.observe(hook('group_participants_update',{groups:[{type:'group_participants_add',group_id:gid,timestamp:when,added_participants:[{wa_id:owner}]}]}));
 assert.equal(group.owner_joined,true);
 const target={kind:'phone' as const,id:visitor};
 assert.equal(await service.privateRequest(target,'Estoy interesado en el curso'),undefined);
 assert.match((await service.privateRequest(target,'Quiero unirme al grupo '+group.code))!,/chat\.whatsapp\.com/);
 await service.observe(request(visitor));
 assert.equal(provider.filter(p=>p.path.endsWith('/join_requests')).length,2);
 assert.equal(invited.get(visitor).state,'approving');
 assert.match((await service.ownerCommand('two','publicar aviso '+group.code+' | Inscripciones abiertas para Autorizaciones Médicas.'))!,/programado/);
 await service.tick();
 assert.equal(provider.filter(p=>p.body?.recipient_type==='group').length,0);
 await service.observe(hook('messages',{messages:[{type:'text',from:owner,group_id:gid,timestamp:when}]}));
 await service.tick();
 await service.tick();
 const sent=provider.filter(p=>p.body?.recipient_type==='group');
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0].body,{messaging_product:'whatsapp',recipient_type:'group',to:gid,type:'text',text:{body:'Inscripciones abiertas para Autorizaciones Médicas.',preview_url:false}});
 await service.observe(hook('messages',{statuses:[{recipient_type:'group',id:'wamid.example',status:'delivered'}]}));
 assert.match((await service.ownerCommand('three','avisos grupo '+group.code))!,/entregado a algún miembro/);
});

test('no group is created unless Meta returns approved OBA',async()=>{
 let calls=0;
 const service=new WhatsAppGroups({request:async(_path,method)=>{assert.equal(method,undefined);return [];}},owner,env,
   async (target)=>{assert.equal(new URL(String(target)).searchParams.get('fields'),'official_business_account');calls++;return Response.json({official_business_account:{oba_status:'NOT_STARTED'}});});
 assert.match((await service.ownerCommand('one','crear grupo PDSS'))!,/Meta todavía no confirmó/);
 assert.equal(calls,1);
});
