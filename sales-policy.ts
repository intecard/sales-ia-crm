import type { AwaitingField, Conversation } from './whatsapp-conversation.ts';
import type { SalesOpportunity } from './sales-agent.ts';

export const USD_OFFER =
  'Para residentes fuera de República Dominicana que pagan en dólares: inscripción US$60 y 5 pagos de US$30. Total del plan: US$210. Las comisiones y la conversión bancaria se confirman antes de transferir.';
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function rememberSalesPreferences(conversation: Conversation, text: string) {
  const value = normalize(text);
  const facts = conversation.facts;
  if (/\b(?:no vivo fuera|vivo en (?:rd|republica dominicana|santo domingo))\b/.test(value))
    facts.residesAbroad = false;
  else if (
    /\b(?:vivo|resido|estoy|soy residente)\b.{0,35}\b(?:fuera|extranjero|estados unidos|usa|ee\.?uu|espana|puerto rico|canada|europa|new york|nueva york|miami|colombia|mexico|chile|argentina|venezuela|peru|ecuador|panama|costa rica|alemania|italia|francia|suiza|reino unido)\b/.test(
      value,
    )
  )
    facts.residesAbroad = true;
  if (
    /\b(?:pagar|pago|pagare|prefiero)\b.{0,20}(?:pesos|dop)|no (?:pago|pagare|quiero pagar) en dolares/.test(
      value,
    )
  )
    facts.paymentCurrency = 'DOP';
  else if (
    /\b(?:pagar|pago|pagare|prefiero|precio|cuesta|costo)\b.{0,25}(?:dolares|usd)|(?:dolares|usd).{0,20}(?:pagar|pago)/.test(
      value,
    )
  )
    facts.paymentCurrency = 'USD';
  if (
    /no (?:me )?(?:escribas|contactes|envies)|no quiero (?:mas )?(?:mensajes|seguimiento|recordatorios)/.test(
      value,
    )
  )
    facts.followUpConsent = 'no';
  else if (
    /puedes? (?:escribirme|contactarme|recordarme)|escribeme (?:luego|manana|despues)|autorizo.{0,30}(?:seguimiento|mensajes)|si.{0,15}(?:envienme|enviame).{0,20}recordatorio/.test(
      value,
    )
  )
    facts.followUpConsent = 'yes';
  else {
    const decision = followUpConsentDecision(conversation, text);
    if (decision) facts.followUpConsent = decision;
  }
}

function followUpConsentDecision(conversation: Conversation, text: string) {
  if (conversation.awaiting !== 'followUpConsent') return null;
  const value = normalize(text).trim();
  if (/^(?:si(?:,? (?:gracias|por favor|autorizo|esta bien))?|claro(?: que si)?|de acuerdo|esta bien)[.!]*$/.test(value))
    return 'yes';
  if (/^(?:no(?:,? gracias|,? por ahora)?|prefiero que no|mejor no)[.!]*$/.test(value))
    return 'no';
  return null;
}

export function salesFollowUpConsentReply(
  conversation: Conversation,
  text: string,
  state?: Pick<SalesOpportunity, 'stage' | 'control'>,
) {
  if (!state || state.control !== 'auto' || ['won', 'payment_review'].includes(state.stage)) return null;
  const decision = followUpConsentDecision(conversation, text);
  if (decision) return {
    reply: decision === 'yes'
      ? 'Gracias por autorizar el seguimiento de INTECA por WhatsApp. Si cambias de opinión, puedes responder BAJA.'
      : 'Entendido. No te enviaremos recordatorios. Puedes escribirnos cuando quieras retomar la inscripción.',
    awaiting: '' as const,
  };
  if (conversation.facts.followUpConsent || conversation.awaiting === 'followUpConsent' || /[?¿]/.test(text)) return null;
  const value = normalize(text);
  if (/\bno (?:voy a esperar|te aviso|les aviso|lo voy a pensar)\b/.test(value)) return null;
  const postpones = /\b(?:te aviso|les aviso|yo les escribo|yo te escribo|cuando cobre|voy a esperar|lo dejo para despues|lo hare mas adelante)\b/.test(value)
    || ((state.stage === 'payment_pending' || conversation.facts.wantsEnrollment)
      && /\b(?:lo (?:voy a )?pensar(?:e)?|lo pienso|pagare (?:manana|luego|despues|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)))\b/.test(value));
  if (!postpones || (state.stage === 'new' && !conversation.facts.course && !conversation.facts.wantsEnrollment)) return null;
  return {
    reply: 'Claro, puedes retomarlo cuando puedas. ¿Autorizas que INTECA te envíe recordatorios por este WhatsApp sobre este curso? Responde Sí o No.',
    awaiting: 'followUpConsent' as const,
  };
}

const enrollPhrase = 'Si deseas iniciar la inscripción, escribe «Quiero inscribirme».';
export function offerEnrollmentNextStep(
  answer: { reply: string; awaiting: AwaitingField },
  conversation: Conversation,
  text: string,
  state?: Pick<SalesOpportunity, 'stage' | 'control'>,
) {
  if (
    !state || state.control !== 'auto' || !['new', 'interested'].includes(state.stage)
    || answer.awaiting || !/\bInversión:/i.test(answer.reply)
    || conversation.facts.wantsEnrollment || conversation.facts.followUpConsent === 'no'
    || /\b(?:no (?:me interesa|quiero inscribirme|deseo inscribirme)|solo (?:consulto|informacion|quiero saber))\b/.test(normalize(text))
    || conversation.turns.some((turn) => turn.role === 'assistant' && turn.text.includes(enrollPhrase))
  ) return answer;
  return { ...answer, reply: answer.reply + '\n\n' + enrollPhrase };
}

export const usesInternationalUsd = (conversation: Conversation) =>
  conversation.facts.residesAbroad === true && conversation.facts.paymentCurrency === 'USD';
export function internationalCatalog<
  T extends { text: string; courses: Array<{ investment: string; text: string }> },
>(catalog: T, conversation: Conversation): T {
  if (!usesInternationalUsd(conversation)) return catalog;
  return {
    ...catalog,
    text: catalog.text.replace(/^Inversión:.*$/gm, `Inversión: ${USD_OFFER}`),
    courses: catalog.courses.map((course) => ({
      ...course,
      investment: USD_OFFER,
      text: course.text.replace(/^Inversión:.*$/gm, `Inversión: ${USD_OFFER}`),
    })),
  };
}

export function internationalPriceReply(conversation: Conversation, text: string) {
  const value = normalize(text);
  const relevant = /dolar|usd|extranj|fuera|vivo|resido|residente/.test(value);
  if (!relevant) return null;
  if (usesInternationalUsd(conversation)) return { reply: USD_OFFER, awaiting: '' as const };
  if (conversation.facts.residesAbroad && !conversation.facts.paymentCurrency)
    return {
      reply: `${USD_OFFER}\n\n¿Pagarás en dólares o en pesos dominicanos?`,
      awaiting: '' as const,
    };
  if (
    conversation.facts.paymentCurrency === 'USD' &&
    conversation.facts.residesAbroad === undefined
  )
    return {
      reply: `${USD_OFFER}\n\n¿Resides fuera de República Dominicana?`,
      awaiting: '' as const,
    };
  return null;
}
