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
 }
 assert.deepEqual(ownerTeamIntent('Bruno: estado'),{kind:'ambiguous',agents:['Bruno Ferrer','Bruno Montes']});
 assert.equal(ownerTeamIntent('Lisa: publica').kind,'select');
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
