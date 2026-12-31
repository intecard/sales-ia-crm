import {canEnroll,campaignCohortText,campaignIsOpen,sameCampaignCourse,type CourseCampaign} from './course-campaign.ts';
import {catalogReply,findCourses,type Catalog} from './whatsapp-catalog.ts';
import {newConversation,type Conversation} from './whatsapp-conversation.ts';

const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const intro=(c:CourseCampaign)=>'*'+c.course_title+'*\n'+campaignCohortText(c);
export function campaignSalesRules(c:CourseCampaign){
 return campaignIsOpen(c)
  ? 'Convocatoria exclusiva de INTECA: '+c.course_title+'. '+campaignCohortText(c)+
    ' Respeta estas fechas por encima del historial. En materiales comerciales y conversaciones de venta, ofrece únicamente esta convocatoria y los turnos del catálogo; no ofrezcas otro curso ni otro inicio. '+
    (canEnroll(c)?'Las inscripciones están abiertas; verifica turno y cupo.':'Aún no se pueden aceptar nuevos pagos. Informa las fechas sin enviar datos para pagar.')
  : 'La campaña de curso único '+c.course_title+' no está en su periodo de promoción. No promociones cursos ni aceptes nuevos pagos. Conserva la atención de matrículas y pagos previos.';
}
export function campaignAvailability(c:CourseCampaign,day?:string){
 if(!campaignIsOpen(c,day))return 'En este momento no hay una convocatoria disponible para nuevas inscripciones. Los pagos y matrículas anteriores siguen en atención por INTECA.';
 if(!canEnroll(c,day))return intro(c)+'\nLas inscripciones no están abiertas en este momento. Te orientamos sobre los turnos sin solicitar pagos.';
 return null;
}
export function campaignWhatsAppReply(c:CourseCampaign, catalog:Catalog|null, conversation:Conversation, text:string, currentOrderOutside:boolean, day?:string){
 const unavailable=campaignAvailability(c,day);
 const asked=normalized(text);
 const paymentOrEnroll=/paga[r]?|pagos?|transfer|deposit|cuenta bancaria|inscri[bp]|matricul/.test(asked);
 const asksOther=catalog&&findCourses(catalog,text).some(course=>!sameCampaignCourse(c,course.title));
 if(!campaignIsOpen(c,day))return {reply:unavailable!,awaiting:'' as const};
 const schedule=/horario|turno|que dia|sabado|domingo|dia de la semana/.test(asked);
 const facts=/cuando|inicio|inicia|empieza|comienza|fecha|duracion|cuanto|precio|mensualidad|modalidad|informacion|horario|turno/.test(asked);
 const dateQuestion=/\b(?:fecha|inicio|inicia|empieza|comienza|cuando (?:empieza|inicia|comienza|abren|cierran))\b/.test(asked);
 const welcome=/^[\s¡¿]*(?:hola|buenas|buenos dias|buenas tardes|buenas noches)[!.\s]*$/.test(asked);
 if(asksOther)return {reply:'La convocatoria que estamos ofreciendo ahora es:\n\n'+intro(c)+
  '\nPuedes consultar sus turnos. Si ya tienes una matrícula o un pago de otro curso, indica que necesitas asistencia con ese caso.',awaiting:'' as const};
 if(currentOrderOutside)return {reply:'Tu expediente anterior necesita revisión por INTECA antes de generar otro cobro. La convocatoria vigente es '+c.course_title+'. '+campaignCohortText(c),awaiting:'' as const};
 if (unavailable&&paymentOrEnroll&&!facts)return {reply:unavailable,awaiting:'' as const};
 if(welcome||dateQuestion||(schedule&&!paymentOrEnroll)||/^(?:cursos|programas|que cursos (?:hay|tienen)|cuales son los cursos)[?! .]*$/.test(asked)){
  const option=catalog?.courses.find(course=>sameCampaignCourse(c,course.title));
  const selected=newConversation();selected.facts.course=option?.title||conversation.facts.course;
  const hours=option&&catalog?catalogReply(catalog,selected,'¿Cuál es el horario de '+option.title+'?')?.reply.split('\n\n').slice(1).join('\n\n'):null;
  return {reply:intro(c)+(hours?'\n\n'+hours:'')+
    (unavailable?'\nLas inscripciones no están abiertas en este momento.':welcome?'\n\n¿Qué día y turno te convienen?':''),
    awaiting:'' as const};
 }
 if(unavailable&&paymentOrEnroll)return {reply:unavailable,awaiting:'' as const};
 return null;
}
