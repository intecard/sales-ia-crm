import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OwnerWhatsAppTeam,ownerTeamIntent} from './owner-whatsapp-team.ts';
import {newConversation,type Conversation} from './whatsapp-conversation.ts';
import {TEAM_AGENTS} from './team/agents.ts';
test('every existing agent resolves by full name, and ambiguous first names cannot route a request',()=>{
 for(const a of TEAM_AGENTS){
  const selected=ownerTeamIntent(a.name+': consulta');
  assert.equal(selected.kind,'select',a.name);
  if(selected.kind==='select')assert.equal(selected.agent.id,a.id);
  const greeting=ownerTeamIntent('Hola '+a.name);
  assert.equal(greeting.kind,'select',a.name);
  if(greeting.kind==='select')assert.equal(greeting.agent.id,a.id);
 }
 assert.deepEqual(ownerTeamIntent('Bruno: estado'),{kind:'ambiguous',agents:['Bruno Ferrer','Bruno Montes']});
 assert.equal(ownerTeamIntent('Lisa: publica').kind,'select');
});
test('natural addressing selects by name without stealing ordinary mentions',()=>{
 for(const [input,name,query] of [
  ['Hola lisa','Lisa Parkerd',''],
  ['Hola mateo','Mateo Rivera',''],
  ['Hola, Lisa, ¿Qué se publicó hoy?','Lisa Parkerd','¿Qué se publicó hoy?'],
  ['Buenos días Bruno Ferrer ¿Cómo va contabilidad?','Bruno Ferrer','¿Cómo va contabilidad?'],
  ['¡Pásame con Mateo!','Mateo Rivera',''],
  ['Quiero hablar con la contabilidad','Bruno Ferrer',''],
  ['Mateo, informe de hoy','Mateo Rivera','informe de hoy'],
 ]){
  const found=ownerTeamIntent(input);
  assert.equal(found.kind,'select',input);
  if(found.kind==='select'){assert.equal(found.agent.name,name);assert.equal(found.question,query);}
 }
 assert.equal(ownerTeamIntent('Hola Bruno').kind,'ambiguous');
 assert.equal(ownerTeamIntent('¿Qué hizo Lisa hoy?').kind,'plain');
 assert.equal(ownerTeamIntent('Ventas de hoy').kind,'plain');
 assert.equal(ownerTeamIntent('Dame un informe de todas las operaciones de INTECA').kind,'report');
});
test('director switches agents without exposing another agent’s chat and can register a task once',async()=>{
 const diary=new Map<string,Conversation>(), tasks=new Map<string,any>(), prompts:string[]=[];
 const store={request:async(path:string,method?:string,body?:any)=>{
  if(path.startsWith('crm_team_tasks?id=eq.')){const id=/id=eq\.([^&]+)/.exec(path)![1];return tasks.has(id)?[tasks.get(id)]:[];}
  if(path==='crm_team_tasks'&&method==='POST'){tasks.set(body.id,body);return [body];}
  if(path.startsWith('crm_fiscal_companies'))return [];
  if(path.startsWith('crm_community_jobs'))return [{channel:'facebook',state:'published'}];
  return [];
 }};
 const memory={get:async(k:string)=>structuredClone(diary.get(k)||newConversation()),
  save:async(k:string,state:Conversation)=>{diary.set(k,structuredClone(state));}};
 const owner='18097065502';
 const bot=new OwnerWhatsAppTeam(store,memory,async p=>{prompts.push(p);return 'Respuesta';},async()=>'',()=> '4321',()=>{});
 assert.match((await bot.respond(owner,'1','Lisa: campaña controlada alfa',true))!,/Lisa Parkerd/);
 assert.match((await bot.respond(owner,'2','estado',true))!,/facebook: 1 publicado/);
 assert.equal(await bot.respond(owner,'3','pendientes',false),undefined);
 await bot.respond(owner,'4','Bruno Ferrer: revisar conciliación',true);
 assert.equal(prompts.length,2);
 assert.doesNotMatch(prompts[1],/campaña controlada alfa/);
 const a=await bot.respond(owner,'5','tarea: Revisar el cierre mensual',true);
 assert.match(a!,/pendiente/);
 assert.equal(await bot.respond(owner,'5','tarea: Revisar el cierre mensual',true),a);
 assert.equal(tasks.size,1);
 assert.equal([...tasks.values()][0].agent_id,'agent_accounting');
 await bot.respond(owner,'6','dirección',true);
 assert.equal(await bot.respond(owner,'7','algo más',true),undefined);
});
test('CEO guidelines survive a new agent instance, do not cross personas and are revocable',async()=>{
 const diary=new Map<string,Conversation>(), rules:any[]=[],prompts:string[]=[];
 const store={request:async(path:string,method?:string,body?:any)=>{
  if(path==='crm_owner_agent_guidelines'&&method==='POST'){const saved={...body,active:true};rules.push(saved);return [saved];}
  if(path.startsWith('crm_owner_agent_guidelines?')){
   const query=new URLSearchParams(path.split('?')[1]);
   const matching=rules.filter(row=>query.get('agent_id')==='eq.'+row.agent_id&&
    (!query.has('short_id')||query.get('short_id')==='eq.'+row.id.slice(0,8))&&
    (!query.has('id')||query.get('id')==='eq.'+row.id)&&(!query.has('active')||row.active));
   if(method==='PATCH')for(const row of matching)row.active=body.active;
   return matching;
  }
  if(path.startsWith('rpc/'))return {paid_today:0,payment_pending:6,payment_review:3,human:2};
  return [];
 }};
 const memory={get:async(k:string)=>structuredClone(diary.get(k)||newConversation()),
  save:async(k:string,state:Conversation)=>{diary.set(k,structuredClone(state));}};
 const bot=()=>new OwnerWhatsAppTeam(store,memory,async p=>{prompts.push(p);return 'Respuesta';},async()=>'',()=> '4321',()=>{},
  ()=>new Date('2026-12-28T02:00:00Z'));
 const ask=(id:string,text:string)=>bot().respond('18097065502',id,text,true);
 assert.match((await ask('a','Hola Lisa'))!,/Soy Lisa Parkerd/);
 assert.match((await ask('b','A partir de ahora, usa viñetas cortas'))!,/guardado/);
 assert.match((await ask('c','Hola Mateo'))!,/Soy Mateo Rivera/);
 await ask('d','¿Cómo podemos hacer seguimiento a los interesados?');
 assert.doesNotMatch(prompts.at(-1)!,/viñetas cortas/);
 await ask('e','Lisa, ¿qué nos recomiendas para cubrir el taller?');
 assert.match(prompts.at(-1)!,/"lineamientos":\["usa viñetas cortas"\]/);
 assert.match((await ask('f','mis lineamientos'))!,/usa viñetas cortas/);
 assert.match((await ask('g','quita lineamiento '+rules[0].id.slice(0,8)))!,/desactivado/);
 await ask('h','¿Qué nos recomiendas para promover los talleres?');
 assert.match(prompts.at(-1)!,/"lineamientos":\[\]/);
 const executive=(await ask('i','dame un informe de operaciones'))!;
 assert.match(executive,/Dirección · Informe general/);
 assert.match(executive,/2026-12-27/);
 assert.match(executive,/Pagos validados hoy: 0 · Pendientes: 6 · En revisión: 3/);
 assert.match(executive,/Sin fuente de compras e inventario/);
 assert.match((await ask('j','dame un informe'))!,/^\*Lisa Parkerd/);
});
