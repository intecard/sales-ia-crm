import type { SalesOpportunity } from './sales-agent.ts';
import { catalogReply, findCourses, type Catalog } from './whatsapp-catalog.ts';
import type { AwaitingField, Conversation } from './whatsapp-conversation.ts';
import { usesInternationalUsd } from './sales-policy.ts';

export const TAM_TITLE = 'Técnico en Oficial de Autorizaciones Médicas';
export const TAM_PROMO_INTENT = 'Hola, ¿cuáles son las próximas fechas y turnos del ' + TAM_TITLE + '?';
const TAM_TITLE_ALIASES = new Set([
  'tecnico en oficial de autorizaciones medicas',
  'tecnico u oficial de autorizaciones medicas',
  'tecnico/oficial de autorizaciones medicas',
  'tecnico en autorizaciones medicas',
]);
export const TAM_PROMO_URL = 'https://wa.me/18096435502?text=' + encodeURIComponent(TAM_PROMO_INTENT);
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const isTamTitle = (s: string) => TAM_TITLE_ALIASES.has(normalize(s).trim().replace(/\s+/g, ' '));

export const TAM_COMMERCIAL_GUIDE = [
  'GESTIÓN COMERCIAL DEL TÉCNICO EN AUTORIZACIONES MÉDICAS (NO MÁSTER)',
  'Promoción: abre con un caso práctico de cobertura o un expediente devuelto por datos faltantes. Invita a iniciar la inscripción por el WhatsApp institucional. Usa duración, inversión y horarios vigentes. No prometas empleo, aval específico, cupos ni fechas sin confirmar.',
  'Venta: responde primero a la pregunta. Usa un beneficio que encaje con su objetivo (ARS, clínica, admisiones o atención al afiliado). Si duda por tiempo, ofrece opciones publicadas; si duda por precio, separa inscripción de mensualidad. Termina con un paso y conserva los datos confirmados.',
  'Cierre: si quiere inscribirse, confirma el programa y recoge cada dato pendiente antes de ofrecer los medios de pago oficiales. Un comprobante no cuenta como venta. Si reporta un pago, no solicites otro; pasa a revisión bancaria. Si quiere esperar, pregunta si autoriza el seguimiento.',
].join('\n');

export function tamPromotion(catalog: Catalog | null) {
  const course = catalog?.courses.find((item) => isTamTitle(item.title));
  if (!course?.duration?.trim() || !course.investment?.trim()) return null;
  return {
    url: TAM_PROMO_URL,
    text: [
      '¿Cómo sabes si un servicio necesita autorización de la ARS? En INTECA aprendes a consultar el PDSS, comprobar coberturas y preparar expedientes de autorización.',
      [course.title, 'Duración: ' + course.duration, 'Inversión: ' + course.investment].join('\n'),
      'Consulta las próximas fechas y los turnos por WhatsApp: ' + TAM_PROMO_URL,
    ].join('\n\n'),
  };
}

export function tamEnrollmentGuide(
  catalog: Catalog | null, conversation: Conversation, text: string,
  state?: Pick<SalesOpportunity, 'stage' | 'control'>,
): { reply: string; awaiting: AwaitingField } | null {
  if (!catalog || state?.control !== 'auto' || !['interested', 'enrollment', 'payment_pending'].includes(state.stage)) return null;
  const facts = conversation.facts;
  const selected = findCourses(catalog, facts.course || '');
  if (!facts.wantsEnrollment || selected.length !== 1 || !isTamTitle(selected[0].title)) return null;
  const explicit = /\b(?:como me (?:inscribo|matriculo)|(?:quiero|quisiera|deseo|voy a|ayudame a)\b.{0,25}\b(?:inscribirme|matricularme|inscripcion|matricula))\b|^(?:inscripcion|matricula|inscribirme)[.!]*$/;
  const value = normalize(text).trim();
  if (/\b(?:no (?:quiero|deseo|puedo)|master|maestria|por ahora no)\b/.test(value)) return null;
  const awaiting = conversation.awaiting;
  const supplied = (awaiting === 'fullName' && Boolean(facts.fullName)) ||
    (awaiting === 'email' && Boolean(facts.email) && text.includes(facts.email!)) ||
    (awaiting === 'schedule' && Boolean(facts.schedule) && /\b(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|manana|tarde|noche)\b/.test(value));
  if (!explicit.test(value) && (!supplied || /[?¿]/.test(text))) return null;
  const course = selected[0];
  if (!facts.fullName) return {
    reply: 'Te ayudo a iniciar la inscripción al ' + course.title + '. ¿Cuál es tu nombre completo?\n\nSi solo necesitas saber cómo pagar, escribe «Instrucciones de pago».',
    awaiting: 'fullName',
  };
  if (!facts.schedule) {
    const schedule = catalogReply(catalog, conversation, 'Horario de ' + course.title);
    return {
      reply: (schedule?.reply || 'La disponibilidad del grupo debe confirmarse.') + '\n\n¿Qué día y turno te convienen?',
      awaiting: 'schedule',
    };
  }
  if (!facts.email) return { reply: 'Ya tengo tu nombre y tu preferencia de horario. ¿Qué correo usaremos para tu inscripción?', awaiting: 'email' };
  if (facts.residesAbroad && !facts.paymentCurrency) return { reply: 'Ya tengo los datos de inscripción. ¿Pagarás en dólares o en pesos dominicanos?', awaiting: '' };
  if (facts.paymentCurrency === 'USD' && !usesInternationalUsd(conversation)) return facts.residesAbroad === false
    ? { reply: 'La tarifa en dólares aplica a residentes fuera de República Dominicana. ¿Te envío las instrucciones de pago en pesos dominicanos?', awaiting: 'payment' }
    : { reply: 'Ya tengo los datos de inscripción. Para confirmar la tarifa en dólares, ¿resides fuera de República Dominicana?', awaiting: '' };
  if (state.stage === 'payment_pending' && facts.paymentRequested) {
    return { reply: 'Ya tengo los datos que faltaban. Si ya transferiste, envía el comprobante aquí para revisión bancaria. Si aún no pagaste y necesitas las cuentas, escribe «Instrucciones de pago».', awaiting: '' };
  }
  return {
    reply: 'Ya tengo tu nombre, correo y preferencia de horario para ' + course.title + '. La disponibilidad del grupo se confirma con INTECA. ¿Te envío las instrucciones oficiales para pagar la inscripción?',
    awaiting: 'payment',
  };
}
