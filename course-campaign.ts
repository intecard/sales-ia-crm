import {createHash} from 'node:crypto';
import {z} from 'zod';
import {findCourses, type Catalog, type CatalogStore} from './whatsapp-catalog.ts';

const org='org_inteca_main';
const normal=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export const campaignDay=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santo_Domingo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const previousDay=(s:string)=>new Date(Date.parse(s+'T12:00:00Z')-86400000).toISOString().slice(0,10);
export const campaignDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const formatCampaignDate=(s:string,short=false)=>new Intl.DateTimeFormat('es-DO',{day:'numeric',month:short?'short':'long',year:'numeric',timeZone:'UTC'}).format(new Date(s+'T12:00:00Z'));
const date=z.string().refine(campaignDate);
export const campaignSchema=z.object({course:z.string().trim().min(3).max(220),classes_start:date,promote_from:date.optional(),promote_until:date.optional(),enroll_from:date.optional(),enroll_until:date.optional()}).strict();
export type CampaignInput=z.infer<typeof campaignSchema>;
export type CourseCampaign={id:string;course_title:string;classes_start:string;promote_from:string;promote_until:string;enroll_from:string;enroll_until:string};
export const campaignIsOpen=(c:CourseCampaign,day=campaignDay())=>c.promote_from<=day&&day<=c.promote_until;
export const canEnroll=(c:CourseCampaign,day=campaignDay())=>campaignIsOpen(c,day)&&c.enroll_from<=day&&day<=c.enroll_until;
export function sameCampaignCourse(c:CourseCampaign,course:string|undefined){
  if(!course)return false;
  const a=normal(c.course_title),b=normal(course);
  return a===b||(/^tecnico.*oficial.*autorizaciones medicas$/.test(a)&&/^tecnico.*oficial.*autorizaciones medicas$/.test(b));
}
export function allowsCampaignPiece(c:CourseCampaign|null,p:{courseTitle:string;courseCampaign?:CourseCampaign},day=campaignDay()){
  return c?campaignIsOpen(c,day)&&p.courseCampaign?.id===c.id&&sameCampaignCourse(c,p.courseTitle)&&
    p.courseCampaign.classes_start===c.classes_start&&p.courseCampaign.enroll_from===c.enroll_from&&p.courseCampaign.enroll_until===c.enroll_until:!p.courseCampaign;
}
export const campaignCohortText=(c:CourseCampaign)=>'Inicio de clases: '+formatCampaignDate(c.classes_start)+
  '. Inscripciones del '+formatCampaignDate(c.enroll_from)+' al '+formatCampaignDate(c.enroll_until)+', sujetas a cupo.';
export const CAMPAIGN_HELP='Ejemplo: «Promociona Autorizaciones Médicas; inicio 01/02/2027; inscripciones desde 04/01/2027 hasta 29/01/2027; promoción hasta 31/01/2027». Puedes indicar también «promoción desde». Escribe «campaña actual» para consultar.';
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const datePart='(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4}|\\d{1,2} de (?:'+months.join('|')+')(?: (?:de )?\\d{4})?)';
function readDate(value:string|undefined,today:string){
  if(!value)return undefined;
  if(campaignDate(value))return value;
  const numeric=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const prose=/^(\d{1,2}) de ([a-z]+)(?: (?:de )?(\d{4}))?$/.exec(value);
  if(!numeric&&!prose)throw Error('CAMPAIGN_DATE');
  const day=+(numeric?.[1]||prose![1]), month=numeric?+numeric[2]:months.indexOf(prose![2])+1;
  const year=numeric?.[3]||prose?.[3];
  const tail='-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  let yyyy=year||today.slice(0,4);
  if(!year&&yyyy+tail<today)yyyy=String(+yyyy+1);
  if(!campaignDate(yyyy+tail))throw Error('CAMPAIGN_DATE');
  return yyyy+tail;
}
export function parseCampaignCommand(text:string,today=campaignDay()){
  const msg=normal(text).replace(/^\s*(?:(?:hola[,!]?\s+)?lisa(?: parker?d)?\s*[:,]\s*|lisa\s+)/,'');
  if(/^(?:campana actual|ver campana|curso en promocion|estado de (?:la )?campana)[.?!]*$/.test(msg))return {kind:'status' as const};
  const prefix=/^(?:quiero que (?:el crm |lisa )?)?(?:promociona(?:r)?(?: y vende)?|promocione(?: y venda)?|cambia (?:la campana|el curso) a|(?:programa|configura|activa) (?:la )?campana(?: (?:para|de))?|campana:)\s+/.exec(msg);
  if(!prefix)return null;
  const remainder=msg.slice(prefix[0].length).replace(/^(?:el |este )?curso\s+/,'');
  const startPattern=new RegExp('(?:^|[;,\\s])(?:para )?(?:iniciar(?: las clases)?|inicio(?: de clases)?|empieza|clases desde|comienza)(?:\\s+el)?\\s*:?\\s*('+datePart+')');
  const start=startPattern.exec(remainder);
  if(!start)return {kind:'help' as const};
  const course=remainder.slice(0,start.index).trim().replace(/[;,\s]+$/g,'');
  const other=remainder.slice(start.index+start[0].length);
  const named=(labels:string)=>new RegExp('(?:^|[;,\\s])(?:'+labels+')\\s*(?:el\\s+)?('+datePart+')').exec(other)?.[1];
  const enrollRange=new RegExp('inscripciones? desde\\s+('+datePart+')(?:\\s+hasta\\s+('+datePart+'))?').exec(other);
  const promoRange=new RegExp('promocion desde\\s+('+datePart+')(?:\\s+hasta\\s+('+datePart+'))?').exec(other);
  if(!course)return {kind:'help' as const};
  try{return {kind:'save' as const,input:campaignSchema.parse({course,classes_start:readDate(start[1],today),
    enroll_from:readDate(enrollRange?.[1]||named('inscripciones? (?:desde|el dia)|fecha de inscripcion|abre inscripciones?'),today),
    enroll_until:readDate(enrollRange?.[2]||named('inscripciones? hasta|cierre(?: de inscripcion(?:es)?)?|cierra inscripciones?'),today),
    promote_from:readDate(promoRange?.[1]||named('promocion desde|publica desde'),today),
    promote_until:readDate(promoRange?.[2]||named('promocion hasta|publica hasta|promociona hasta'),today)})};}
  catch{return {kind:'help' as const};}
}
type Store={request:(r:string,m?:string,b?:unknown)=>Promise<any>};
export class CampaignService {
 constructor(private store:Store,private catalog:Pick<CatalogStore,'get'>,private clock=()=>new Date()){}
 async current():Promise<CourseCampaign|null>{
   const rows=await this.store.request('crm_inteca_course_campaigns?organization_id=eq.'+org+'&is_current=eq.true&select=id,course_title,classes_start,promote_from,promote_until,enroll_from,enroll_until&limit=1');
   return rows[0]||null;
 }
 async save(input:CampaignInput,source:'whatsapp'|'crm',operation:string){
  const today=campaignDay(this.clock()),catalog=await this.catalog.get();
  if(!catalog)throw Error('CAMPAIGN_CATALOG');
  const name=normal(input.course);
  const exact=catalog.courses.find(c=>normal(c.title)===name);
  const matches=exact?[exact]:findCourses(catalog,input.course);
  if(matches.length!==1)throw Error('CAMPAIGN_COURSE');
  const promoteFrom=input.promote_from||today;
  const enrollFrom=input.enroll_from||promoteFrom;
  const enrollUntil=input.enroll_until||input.promote_until||previousDay(input.classes_start);
  const promoteUntil=input.promote_until||enrollUntil;
  if(promoteUntil<today||promoteFrom>enrollFrom||enrollFrom>enrollUntil||enrollUntil>promoteUntil||promoteUntil>input.classes_start)
    throw Error('CAMPAIGN_DATES');
  const id=createHash('sha256').update('inteca-course-campaign:'+source+':'+operation).digest('hex').slice(0,32);
  return await this.store.request('rpc/crm_set_inteca_course_campaign','POST',{
   p_id:id,p_course:matches[0].title,p_classes:input.classes_start,p_promote_from:promoteFrom,p_promote_until:promoteUntil,
   p_enroll_from:enrollFrom,p_enroll_until:enrollUntil,p_source:source,
  }) as CourseCampaign;
 }
 async command(text:string,operation:string,onChange:()=>void){
  const cmd=parseCampaignCommand(text,campaignDay(this.clock()));
  if(!cmd)return undefined;
  if(cmd.kind==='help')return CAMPAIGN_HELP;
  try{
   const c=cmd.kind==='status'?await this.current():await this.save(cmd.input,'whatsapp',operation);
   if(!c)return 'Todavía no hay una campaña de curso único. '+CAMPAIGN_HELP;
   if(cmd.kind==='save')onChange();
   return describeCampaign(c,campaignDay(this.clock()));
  }catch(error){return campaignError(error)+' '+CAMPAIGN_HELP;}
 }
}
export function describeCampaign(c:CourseCampaign,day=campaignDay()){
 const status=day<c.promote_from?'Programada':day>c.promote_until?'Finalizada; publicaciones y nuevas ventas en pausa':'Activa';
 return 'Campaña de curso único: '+status+'\n'+c.course_title+'\n'+campaignCohortText(c)+
  '\nPromoción del '+formatCampaignDate(c.promote_from)+' al '+formatCampaignDate(c.promote_until)+
  '. Solo se promociona este curso para esta convocatoria. Consulta los turnos del catálogo y confirma el cupo.';
}
export function campaignError(error:unknown){
 const code=error instanceof Error?error.message:'';
 return code==='CAMPAIGN_COURSE'?'No encontré un curso único en el catálogo. Escribe su nombre completo.':
  code==='CAMPAIGN_DATES'?'Revisa las fechas: las inscripciones deben quedar dentro de la promoción y esta no puede terminar después del inicio de clases.':
  'No se pudo guardar o consultar la campaña. Inténtalo de nuevo.';
}

export function publicCampaignCatalog(catalog:Catalog,c:CourseCampaign):Catalog{
 const courses=catalog.courses.filter(course=>sameCampaignCourse(c,course.title));
 const {generalSchedule,payments}=catalog;
 return {...catalog,courses,specialSchedules:catalog.specialSchedules.filter(line=>courses.some(course=>line.startsWith(course.title+':'))),
  text:[campaignCohortText(c),generalSchedule,...courses.map(course=>course.title+'\n'+course.text),payments].join('\n\n')};
}
