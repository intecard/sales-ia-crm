import { createHash } from 'node:crypto';
import { buildWhatsAppTextPayload, resolveWhatsAppRecipient, type WhatsAppRecipient } from './whatsapp-routing.ts';

type Store = { request: (path: string, method?: string, body?: unknown) => Promise<any> };
type Env = Record<string,string | undefined>;
type Group = { code:string; subject:string; topic:string; state:string; meta_group_id:string|null; invite_link:string|null;
  owner_joined:boolean; owner_invite_claimed:boolean; owner_requested_at:string; owner_presence_at:string|null;
  last_message_at:string|null };
type Notice = { code:string; group_code:string; body:string; scheduled_at:string; expires_at:string; state:string; delivery:string|null };
const GROUPS='crm_whatsapp_groups', CONSENTS='crm_whatsapp_group_consents', NOTICES='crm_whatsapp_group_notices';
const id=/^[A-Za-z0-9_+=.-]{1,256}$/;
const link=/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{6,100}$/;
const allowedOba=new Set(['APPROVED','NOT_STARTED','PENDING','UNDER_REVIEW','REJECTED','EXPIRED','CANCELLED']);
const hour=3_600_000;
const filt=(v:string)=>encodeURIComponent(v);
const code=(messageId:string)=>createHash('sha256').update(messageId).digest('hex').slice(0,8);
const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const deliveryLabels:Record<string,string>={accepted:'aceptado por Meta',sent:'enviado',delivered:'entregado a algún miembro',read:'leído por algún miembro',failed:'fallo informado por Meta'};
const noticeLabels:Record<string,string>={queued:'pendiente',sending:'en curso o pendiente de conciliación',accepted:'aceptado por Meta',failed:'no enviado',expired:'vencido sin envío',cancelled:'cancelado'};

export function groupEvents(event:any, phoneId:string) {
  if(!phoneId||event?.object!=='whatsapp_business_account'||!Array.isArray(event.entry))return [];
  return event.entry.flatMap((entry:any)=>Array.isArray(entry.changes)?entry.changes.filter((change:any)=>
    change?.value?.metadata?.phone_number_id===phoneId &&
    ['messages','group_lifecycle_update','group_participants_update'].includes(change.field)):[]);
}

function timeForSchedule(s:string){
  if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s))return NaN;
  const clock=s.replace(' ','T')+':00.000Z';
  const parsed=Date.parse(clock);
  return Number.isFinite(parsed)&&new Date(parsed).toISOString()===clock?parsed+4*hour:NaN;
}
function isoStamp(seconds:unknown, now:number) {
  if(!/^\d{9,11}$/.test(String(seconds??'')))return null;
  const ms=1000*Number(seconds);
  return ms<=now+5*60_000 ? new Date(Math.min(ms,now)).toISOString():null;
}

class MetaGroupError extends Error {
  constructor(readonly rejected:boolean){super('WA_GROUP_META_ERROR');}
}

export class WhatsAppGroups {
  private running=false;
  constructor(private store:Store, private owner:string, private env:Env=process.env, private fetcher=fetch, private now=Date.now){}
  private phone(){return this.env.WHATSAPP_PHONE_NUMBER_ID||'';}
  enabled(){return this.env.WHATSAPP_GROUPS_ENABLED==='true' && this.env.WHATSAPP_AUTO_REPLY_ENABLED!=='false' &&
    Boolean(this.env.WHATSAPP_APP_SECRET && this.env.WHATSAPP_ACCESS_TOKEN && /^\d+$/.test(this.phone()));}
  private async meta(path:string,body?:any){
    const token=this.env.WHATSAPP_ACCESS_TOKEN, version=this.env.WHATSAPP_GROUP_GRAPH_VERSION||'v27.0';
    if(!token||!/^\d+$/.test(this.phone())||!/^v\d{2}\.0$/.test(version))throw new MetaGroupError(true);
    const response=await this.fetcher('https://graph.facebook.com/'+version+'/'+path,{
      method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(6_000),redirect:'error',
    });
    if(!response.ok)throw new MetaGroupError(response.status>=400&&response.status<500);
    return await response.json();
  }
  async readiness(){
    let oba='UNKNOWN';
    try{
      const result=await this.meta(this.phone()+'?fields=official_business_account');
      const status=result?.official_business_account?.oba_status;
      if(allowedOba.has(status))oba=status;
    }catch{/* Never disclose credentials or provider internals. */}
    return {enabled:this.enabled(),oba,eligible:oba==='APPROVED',marketingTemplate:Boolean(this.template())};
  }
  private template(){
    const name=this.env.WHATSAPP_GROUP_NOTICE_TEMPLATE_NAME, language=this.env.WHATSAPP_GROUP_NOTICE_TEMPLATE_LANGUAGE||'es';
    return name&&/^[a-z][a-z0-9_]{1,127}$/.test(name)&&/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)?{name,language}:null;
  }
  private async groupByCode(key:string):Promise<Group|undefined>{
    return (await this.store.request(GROUPS+'?code=eq.'+key+'&limit=1'))[0];
  }
  private async groupByProvider(key:string):Promise<Group|undefined>{
    return (await this.store.request(GROUPS+'?meta_group_id=eq.'+filt(key)+'&state=eq.ready&limit=1'))[0];
  }
  private async create(topic:string,messageId:string){
    if(topic.length<3 || Array.from(topic).length>100 || /[\r\n\t<>]/.test(topic))return 'Usa: crear grupo NOMBRE DEL CURSO O TALLER (máximo 100 caracteres).';
    const key=code('group:'+messageId), prev=await this.groupByCode(key);
    if(prev)return 'Grupo '+key.toUpperCase()+': '+this.groupStatus(prev)+'. Escribe «grupos» para revisar.';
    const status=await this.readiness();
    if(!status.eligible)return 'Meta todavía no confirmó que el número de INTECA sea una Cuenta Comercial Oficial (OBA). Escribe «estado grupos».';
    const subject='INTECA · '+topic+' ['+key.toUpperCase()+']';
    try{
      await this.store.request(GROUPS,'POST',{code:key,subject,topic,owner_requested_at:new Date(this.now()).toISOString()});
    }catch(error){
      if(await this.groupByCode(key))return 'La solicitud del grupo '+key.toUpperCase()+' ya está registrada.';
      throw error;
    }
    try{
      await this.meta(this.phone()+'/groups',{messaging_product:'whatsapp',subject,
        description:'Grupo de INTECA para avisos de este curso o taller. Únete solo si deseas recibirlos. Tu número podría ser visible a otros miembros. Puedes salir cuando quieras.',
        join_approval_mode:'approval_required'});
    }catch(error){
      const state=error instanceof MetaGroupError && error.rejected?'failed':'uncertain';
      await this.store.request(GROUPS+'?code=eq.'+key+'&state=eq.creating','PATCH',{state}).catch(()=>{});
      return state==='failed'?'Meta rechazó la creación. Consulta «estado grupos» y la configuración de Meta.':
        'No pude confirmar si Meta recibió la solicitud del grupo '+key.toUpperCase()+'. Espera el resultado y revisa «grupos» antes de repetirla.';
    }
    return 'Solicité el grupo '+key.toUpperCase()+' a Meta. Cuando lo confirme, te enviaré la invitación por este chat. Debes tocar el enlace y pedir unirte.';
  }
  private groupStatus(row:Group){
    if(row.state==='ready')return row.owner_joined?'listo':'listo, esperando que te unas';
    return ({creating:'esperando a Meta',uncertain:'pendiente de confirmación',failed:'Meta rechazó la creación',deleted:'cerrado'} as Record<string,string>)[row.state]||row.state;
  }
  async ownerCommand(messageId:string,text:string):Promise<string|undefined>{
    const raw=text.trim(), cmd=normalized(raw);
    if(cmd==='estado grupos'){
      const s=await this.readiness();
      const status:Record<string,string>={APPROVED:'aprobada',NOT_STARTED:'sin solicitud',PENDING:'pendiente',UNDER_REVIEW:'en revisión',REJECTED:'rechazada',EXPIRED:'vencida',CANCELLED:'cancelada'};
      return 'Grupos INTECA · Cuenta Comercial Oficial: '+(status[s.oba]||'no pude verificarla con Meta')+'. Módulo: '+(s.enabled?'habilitado':'sin activar')+
        '. Plantilla grupal para avisos cuando el grupo está inactivo: '+(s.marketingTemplate?'configurada':'sin configurar')+'.';
    }
    if(!/^(grupos|crear grupo(?:\s|$)|enlace grupo(?:\s|$)|avisos grupo(?:\s|$)|publicar aviso(?:\s|$)|programar aviso(?:\s|$)|cancelar aviso(?:\s|$))/.test(cmd))return;
    if(!this.enabled()&&cmd!=='grupos')return 'Los grupos de WhatsApp todavía no están activos. Escribe «estado grupos» para revisar la habilitación.';
    if(cmd==='grupos'){
      const help='Comandos: crear grupo NOMBRE · enlace grupo CÓDIGO · publicar aviso CÓDIGO | MENSAJE · programar aviso CÓDIGO | AAAA-MM-DD HH:mm | MENSAJE · avisos grupo CÓDIGO · cancelar aviso CÓDIGO DE AVISO.';
      if(!this.enabled())return help+' Escribe «estado grupos» para revisar la habilitación.';
      const rows:Group[]=await this.store.request(GROUPS+'?order=owner_requested_at.desc&limit=8');
      return (rows.map(r=>r.code.toUpperCase()+' — '+r.topic+' ('+this.groupStatus(r)+')').join('\n')||'Aún no hay grupos de INTECA.')+'\n'+help;
    }
    if(cmd.startsWith('crear grupo '))return this.create(raw.slice('crear grupo '.length).trim(),messageId);
    const view=/^(enlace grupo|avisos grupo|cancelar aviso) ([0-9a-f]{8})$/.exec(cmd);
    if(view?.[1]==='cancelar aviso'){
      const rows=await this.store.request(NOTICES+'?code=eq.'+view[2]+'&state=eq.queued','PATCH',{state:'cancelled'});
      return rows.length?'Aviso cancelado.':'No hay un aviso pendiente con ese código.';
    }
    if(view){
      const row=await this.groupByCode(view[2]);
      if(!row)return 'No existe un grupo de INTECA con ese código.';
      if(view[1]==='enlace grupo')return row.state==='ready'&&row.invite_link
        ? 'Tu invitación para '+row.topic+': '+row.invite_link+'\nPara invitar interesados, pídeles que escriban al WhatsApp de INTECA «Quiero unirme al grupo '+row.code.toUpperCase()+'».'
        : 'El enlace todavía no está disponible: '+this.groupStatus(row)+'.';
      const jobs:Notice[]=await this.store.request(NOTICES+'?group_code=eq.'+row.code+'&order=scheduled_at.desc&limit=8');
      return jobs.map(j=>j.code.toUpperCase()+' — '+(j.delivery?deliveryLabels[j.delivery]:noticeLabels[j.state])).join('\n')||'No hay avisos para ese grupo.';
    }
    const job=/^(publicar|programar) aviso ([0-9a-f]{8})\s*\|\s*/.exec(cmd);
    if(!job)return 'Escribe «grupos» para consultar cómo crear y publicar en tus grupos.';
    const row=await this.groupByCode(job[2]);
    if(!row||row.state!=='ready')return 'El grupo todavía no está listo o el código no existe.';
    const remainder=raw.slice(job[0].length);
    let body=remainder.trim(), due=this.now();
    if(job[1]==='programar'){
      const time=/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*\|\s*/.exec(remainder);
      if(!time)return 'Usa: programar aviso CÓDIGO | AAAA-MM-DD HH:mm | MENSAJE. La hora es de República Dominicana.';
      due=timeForSchedule(time[1]); body=remainder.slice(time[0].length).trim();
      if(!Number.isFinite(due)||due<=this.now()||due>this.now()+30*24*hour)return 'Selecciona una fecha real y futura, dentro de los próximos 30 días.';
    }
    if(body.length<5||body.length>700)return 'Escribe un aviso de 5 a 700 caracteres. Envía únicamente información del curso o taller.';
    const key=code('notice:'+messageId);
    try{
      await this.store.request(NOTICES,'POST',{code:key,group_code:row.code,body,scheduled_at:new Date(due).toISOString(),expires_at:new Date(due+24*hour).toISOString()});
    }catch(error){
      const [prior]=await this.store.request(NOTICES+'?code=eq.'+key+'&limit=1');
      if(!prior)throw error;
    }
    return 'Aviso '+key.toUpperCase()+' programado para '+row.topic+'. Se enviará cuando estés en el grupo y Meta permita el envío. Para comprobar: «avisos grupo '+row.code.toUpperCase()+'».';
  }
  async privateRequest(recipient:WhatsAppRecipient, text:string){
    const cmd=normalized(text.trim());
    if(cmd==='grupos inteca'&&this.enabled()){
      const rows:Group[]=await this.store.request(GROUPS+'?select=code,topic&state=eq.ready&owner_joined=eq.true&order=owner_requested_at.desc&limit=8');
      return rows.length?'Grupos disponibles:\n'+rows.map(r=>r.code.toUpperCase()+' — '+r.topic).join('\n')+
        '\nSi deseas recibir avisos de uno, escribe «Quiero unirme al grupo CÓDIGO».':'Por ahora no hay grupos de cursos o talleres abiertos.';
    }
    const match=/^quiero unirme al grupo ([0-9a-f]{8})[.!]?$/.exec(cmd);
    if(!match||!this.enabled())return;
    const row=await this.groupByCode(match[1]);
    if(!row||row.state!=='ready'||!row.invite_link)return 'Ese grupo aún no está disponible. Confirma el código con INTECA.';
    if(!row.owner_joined)return 'Este grupo todavía está esperando al director. Vuelve a solicitar el enlace más adelante.';
    const path=CONSENTS+'?group_code=eq.'+row.code+'&recipient=eq.'+filt(recipient.id);
    const [prior]=await this.store.request(path+'&limit=1');
    if(!prior){
      try{await this.store.request(CONSENTS,'POST',{group_code:row.code,recipient:recipient.id});}
      catch(error){if(!(await this.store.request(path+'&limit=1')).length)throw error;}
    }else if(prior.state==='left'){
      await this.store.request(path+'&state=eq.left','PATCH',{state:'invited',requested_at:new Date(this.now()).toISOString()});
    }
    return 'Solicitaste entrar a «'+row.topic+'» para recibir avisos de ese curso o taller. Tu número podría ser visible para otros miembros. Si estás de acuerdo, toca el enlace y solicita unirte. Puedes salir cuando quieras.\n'+row.invite_link;
  }
  async observe(event:any){
    if(!this.enabled())return;
    for(const change of groupEvents(event,this.phone())){
      const v=change.value;
      if(change.field==='messages'){
        for(const m of Array.isArray(v.messages)?v.messages:[]){
          const when=isoStamp(m?.timestamp,this.now());
          const g=m?.group_id;
          if(!when||typeof g!=='string'||!id.test(g)||!resolveWhatsAppRecipient(m))continue;
          await this.store.request(GROUPS+'?meta_group_id=eq.'+filt(g)+'&state=eq.ready&or=(last_message_at.is.null,last_message_at.lt.'+filt(when)+')','PATCH',{last_message_at:when});
        }
        for(const s of Array.isArray(v.statuses)?v.statuses:[]){
          if(s?.recipient_type!=='group'||typeof s.id!=='string'||!id.test(s.id)||!['sent','delivered','read','failed'].includes(s.status))continue;
          const prev = s.status==='read'?'accepted,sent,delivered,failed':s.status==='delivered'?'accepted,sent,failed':s.status==='sent'?'accepted':'accepted,sent';
          await this.store.request(NOTICES+'?meta_message_id=eq.'+filt(s.id)+'&delivery=in.('+prev+')','PATCH',{delivery:s.status});
        }
        continue;
      }
      for(const g of Array.isArray(v.groups)?v.groups:[]){
        const gid=g?.group_id;
        if(g?.type==='group_create'&&change.field==='group_lifecycle_update'){
          const key=/\[([0-9A-F]{8})\]$/.exec(String(g.subject||''))?.[1].toLowerCase();
          if(!key)continue;
          const row=await this.groupByCode(key);
          if(row?.subject!==g.subject)continue;
          const path=GROUPS+'?code=eq.'+key+'&state=in.(creating,uncertain)';
          if(g.errors?.length){await this.store.request(path,'PATCH',{state:'failed'});continue;}
          if(typeof gid!=='string'||!id.test(gid)||typeof g.invite_link!=='string'||!link.test(g.invite_link))continue;
          await this.store.request(path,'PATCH',{state:'ready',meta_group_id:gid,invite_link:g.invite_link});
          continue;
        }
        if(typeof gid!=='string'||!id.test(gid))continue;
        const row=await this.groupByProvider(gid);
        if(!row)continue;
        if(change.field==='group_lifecycle_update'&&g.type==='group_delete'&&!g.errors?.length){
          await this.store.request(GROUPS+'?code=eq.'+row.code,'PATCH',{state:'deleted',invite_link:null,owner_joined:false});continue;
        }
        if(change.field!=='group_participants_update')continue;
        if(g.type==='group_join_request_created'&&typeof g.join_request_id==='string'&&id.test(g.join_request_id)){
          const who=resolveWhatsAppRecipient({from:g.wa_id,from_user_id:g.user_id,from_parent_user_id:g.parent_user_id});
          if(!who)continue;
          const path=CONSENTS+'?group_code=eq.'+row.code+'&recipient=eq.'+filt(who.id);
          const isOwner=who.kind==='phone'&&who.id===this.owner;
          if(!isOwner){
            if(!row.owner_joined)continue;
            const claim=await this.store.request(path+'&state=eq.invited','PATCH',{state:'approving'});
            if(!claim.length)continue;
          }
          try{
            const result=await this.meta(filt(gid)+'/join_requests',{messaging_product:'whatsapp',join_requests:[g.join_request_id]});
            if(!Array.isArray(result.approved_join_requests)||!result.approved_join_requests.includes(g.join_request_id)){
              if(!isOwner)await this.store.request(path+'&state=eq.approving','PATCH',{state:'invited'});
            }
          }catch(error){
            if(!isOwner)await this.store.request(path+'&state=eq.approving','PATCH',{state:'invited'}).catch(()=>{});
            throw error;
          }
        }
        const joined=g.type==='group_participants_add', left=g.type==='group_participants_remove';
        if(!joined&&!left)continue;
        const when=isoStamp(g.timestamp,this.now());
        for(const p of (joined?g.added_participants:g.removed_participants)||[]){
          const who=resolveWhatsAppRecipient({from:p.wa_id||p.input,from_user_id:p.user_id||p.input,from_parent_user_id:p.parent_user_id});
          if(!who)continue;
          if(who.kind==='phone'&&who.id===this.owner&&when){
            await this.store.request(GROUPS+'?code=eq.'+row.code+'&or=(owner_presence_at.is.null,owner_presence_at.lt.'+filt(when)+')','PATCH',{owner_joined:joined,owner_presence_at:when});
          }else if(who.id!==this.owner){
            await this.store.request(CONSENTS+'?group_code=eq.'+row.code+'&recipient=eq.'+filt(who.id)+(joined?'&state=in.(invited,approving)':''),'PATCH',{state:joined?'joined':'left'});
          }
        }
      }
    }
  }
  async tick(){
    if(!this.enabled()||this.running)return;
    this.running=true;
    try{
      const now=this.now(), timestamp=new Date(now).toISOString();
      // Send the director's invitation only while the conversation from the create command is open.
      const groups:Group[]=await this.store.request(GROUPS+'?state=eq.ready&owner_joined=eq.false&owner_invite_claimed=eq.false&owner_requested_at=gt.'+filt(new Date(now-23*hour).toISOString())+'&limit=5');
      for(const g of groups){
        if(!g.invite_link||!link.test(g.invite_link))continue;
        const claimed=await this.store.request(GROUPS+'?code=eq.'+g.code+'&owner_invite_claimed=eq.false','PATCH',{owner_invite_claimed:true});
        if(!claimed.length)continue;
        // Don't retry a send if its result is ambiguous. The director can retrieve the link privately.
        await this.meta(this.phone()+'/messages',buildWhatsAppTextPayload({kind:'phone',id:this.owner},
          'Tu invitación para el grupo '+g.topic+' ('+g.code.toUpperCase()+'): '+g.invite_link+'\nSolicita unirte. Para que los interesados reciban su invitación, pídeles escribir a INTECA «Quiero unirme al grupo '+g.code.toUpperCase()+'».')).catch(()=>{});
      }
      await this.store.request(NOTICES+'?state=eq.queued&expires_at=lte.'+filt(timestamp),'PATCH',{state:'expired'});
      const template=this.template();
      const windowCondition=template?'':'&destination.last_message_at=gt.'+filt(new Date(now-23.5*hour).toISOString());
      const jobs:(Notice & {destination:Group})[]=await this.store.request(NOTICES+'?select=*,destination:'+GROUPS+'!inner(*)&destination.state=eq.ready&destination.owner_joined=eq.true&state=eq.queued&scheduled_at=lte.'+filt(timestamp)+windowCondition+'&order=scheduled_at&limit=10');
      for(const j of jobs){
        const g=j.destination; if(!g?.meta_group_id||!id.test(g.meta_group_id)||Date.parse(j.expires_at)<=now)continue;
        const open=Boolean(g.last_message_at && now-Date.parse(g.last_message_at)<23.5*hour);
        if(!open&&!template)continue;
        const path=NOTICES+'?code=eq.'+j.code;
        const claimed=await this.store.request(path+'&state=eq.queued','PATCH',{state:'sending'});
        if(!claimed.length)continue;
        try{
          const body={messaging_product:'whatsapp',recipient_type:'group',to:g.meta_group_id};
          const result=await this.meta(this.phone()+'/messages',open?
            {...body,type:'text',text:{body:j.body,preview_url:false}}:
            {...body,type:'template',template:{name:template!.name,language:{code:template!.language},components:[{type:'body',parameters:[
              {type:'text',text:g.topic},{type:'text',text:j.body.replace(/\s+/g,' ')},
            ]}]}});
          const mid=result?.messages?.[0]?.id;
          if(typeof mid!=='string'||!id.test(mid))continue;
          await this.store.request(path+'&state=eq.sending','PATCH',{state:'accepted',delivery:'accepted',meta_message_id:mid});
        }catch(error){
          // A timeout or lost connection may already have delivered it. Leave on review rather than double-send.
          if(error instanceof MetaGroupError && error.rejected)await this.store.request(path+'&state=eq.sending','PATCH',{state:'failed'});
        }
      }
    }finally{this.running=false;}
  }
}
