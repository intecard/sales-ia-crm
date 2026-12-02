import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newConversation, rememberReply, rememberUser } from './whatsapp-conversation.ts';
import {
  rememberSalesPreferences,
  internationalCatalog,
  internationalPriceReply,
  usesInternationalUsd,
  offerEnrollmentNextStep,
  salesFollowUpConsentReply,
  USD_OFFER,
} from './sales-policy.ts';
import {
  followupEligibility,
  followupText,
  chooseStrategy,
  SalesFollowupAgent,
  type SalesAutomationSettings,
} from './sales-followup.ts';
import type { SalesStore, SalesOpportunity } from './sales-agent.ts';
const now = Date.parse('2026-11-18T19:00:00Z');
const sale = (change: Partial<SalesOpportunity> = {}): SalesOpportunity => ({
  contact_key: 'test',
  profile: { phone: '18090000000' },
  stage: 'payment_pending',
  control: 'auto',
  objection: '',
  expected_amount: 2500,
  paid_amount: null,
  next_action: '',
  follow_up_at: new Date(now - 1000).toISOString(),
  last_inbound_at: new Date(now - 20 * 3600000).toISOString(),
  updated_at: new Date(now).toISOString(),
  ...change,
});
test('USD is explicit, persists, and does not infer residency from phone', () => {
  const c = newConversation();
  rememberSalesPreferences(c, 'Quiero pagar en dólares');
  assert.equal(usesInternationalUsd(c), false);
  assert.match(internationalPriceReply(c, 'pagar en dólares')!.reply, /Resides fuera/);
  rememberSalesPreferences(c, 'Vivo en Estados Unidos');
  assert.equal(usesInternationalUsd(c), true);
  assert.match(internationalPriceReply(c, 'vivo fuera')!.reply, /US\$60.*5 pagos de US\$30/);
  rememberSalesPreferences(c, 'Prefiero pagar en pesos');
  assert.equal(usesInternationalUsd(c), false);
  rememberSalesPreferences(c, 'No vivo fuera, vivo en RD');
  assert.equal(c.facts.residesAbroad, false);
});
test('USD quote replaces academic price without mutating shared catalog', () => {
  const c = newConversation();
  c.facts = { residesAbroad: true, paymentCurrency: 'USD' };
  const source = {
    text: 'Inversión: inscripción RD$2,500.',
    courses: [{ investment: 'RD$2500', text: 'Inversión: inscripción RD$2,500.' }],
  };
  const result = internationalCatalog(source, c);
  assert.equal(result.courses[0].investment, USD_OFFER);
  assert.doesNotMatch(result.courses[0].text, /RD\$/);
  assert.match(source.text, /RD\$/);
});
test('no collections for reviewed, paid, opted-out or human-controlled cases', () => {
  for (const stage of ['won', 'payment_review'] as const)
    assert.equal(followupEligibility(sale({ stage }), now), 'NO_COLLECTION');
  for (const control of ['human', 'opted_out'] as const)
    assert.equal(followupEligibility(sale({ control }), now), 'CONTACT_PAUSED');
  assert.equal(
    followupEligibility(sale({ profile: { phone: '18090000000', followUpConsent: 'no' } }), now),
    'CONTACT_PAUSED',
  );
});
test('old contacts require explicit consent and a template; window fails closed', () => {
  assert.equal(followupEligibility(sale(), now), 'text');
  const old = sale({ last_inbound_at: new Date(now - 24 * 3600000).toISOString() });
  assert.equal(followupEligibility(old, now), 'CONSENT_REQUIRED');
  old.profile.followUpConsent = 'yes';
  assert.equal(followupEligibility(old, now), 'template');
  old.last_inbound_at = 'invalid';
  assert.equal(followupEligibility(old, now), 'INVALID_WINDOW');
});
test('contact consent is explicit and refusal wins', () => {
  const c = newConversation();
  rememberSalesPreferences(c, 'Puedes escribirme mañana');
  assert.equal(c.facts.followUpConsent, 'yes');
  rememberSalesPreferences(c, 'No quiero más mensajes');
  assert.equal(c.facts.followUpConsent, 'no');
});
test('a deferred prospect must explicitly authorize the reminder after a delivered question', () => {
  const c = newConversation();
  rememberSalesPreferences(c, 'Sí');
  assert.equal(c.facts.followUpConsent, undefined);
  const question = salesFollowUpConsentReply(c, 'Pagaré mañana', sale());
  assert.match(question!.reply, /¿Autorizas/);
  rememberReply(c, question!.reply, question!.awaiting);
  rememberSalesPreferences(c, 'Sí puedo revisar el precio');
  assert.equal(c.facts.followUpConsent, undefined);
  rememberSalesPreferences(c, 'Sí, por favor.');
  assert.equal(c.facts.followUpConsent, 'yes');
  assert.match(salesFollowUpConsentReply(c, 'Sí, por favor.', sale())!.reply, /autorizar/);
  const afterWindow = sale({ profile: { ...sale().profile, ...c.facts }, last_inbound_at: new Date(now - 25 * 3600000).toISOString() });
  assert.equal(followupEligibility(afterWindow, now), 'template');
  rememberSalesPreferences(c, 'No, gracias.');
  assert.equal(c.facts.followUpConsent, 'no');
  assert.equal(followupEligibility({ ...afterWindow, profile: { ...afterWindow.profile, ...c.facts } }, now), 'CONTACT_PAUSED');
});
test('no consent solicitation during payment review, human handoff or a factual question', () => {
  const c = newConversation();
  for (const state of [sale({ stage: 'payment_review' }), sale({ stage: 'won' }), sale({ control: 'human' }), sale({ control: 'opted_out' })]) {
    assert.equal(salesFollowUpConsentReply(c, 'Te aviso', state), null);
  }
  assert.equal(salesFollowUpConsentReply(c, 'Te aviso, ¿cuál es el precio?', sale()), null);
});
test('a price inquiry does not masquerade as enrollment and gets a clear next step once', () => {
  const c = newConversation();
  rememberUser(c, '¿Cuánto cuesta la inscripción?', '1');
  assert.equal(c.facts.wantsEnrollment, undefined);
  const factual = { reply: 'Inversión: Inscripción RD$2,500.', awaiting: '' as const };
  const next = offerEnrollmentNextStep(factual, c, c.turns[0].text, sale({ stage: 'interested' }));
  assert.match(next.reply, /Quiero inscribirme/);
  rememberReply(c, next.reply, next.awaiting);
  assert.equal(offerEnrollmentNextStep(factual, c, '¿Cuánto cuesta?', sale({ stage: 'interested' })), factual);
  rememberUser(c, 'Quiero inscribirme', '2');
  assert.equal(c.facts.wantsEnrollment, true);
});
test('follow-up pricing is international and never calls a receipt paid', () => {
  const msg = followupText(
    sale({ profile: { residesAbroad: true, paymentCurrency: 'USD' } }),
    'clarify',
  );
  assert.match(msg, /US\$210/);
  assert.match(msg, /no repitas la transferencia/);
  assert.match(msg, /BAJA/);
});
test('strategies use sufficient observations and do not change offers', () => {
  assert.equal(
    chooseStrategy('b', [
      { strategy: 'assist', sent: 50, paid: 1 },
      { strategy: 'clarify', sent: 50, paid: 30 },
    ]),
    'clarify',
  );
  assert.ok(
    ['assist', 'clarify'].includes(
      chooseStrategy('b', [{ strategy: 'clarify', sent: 1, paid: 1 }]),
    ),
  );
});
test('missing approved template is blocked before provider send', async () => {
  const updates: any[] = [];
  const settings = {
    enabled: true,
    owner_phone: '18097065502',
    owner_last_inbound_at: null,
    owner_template: '',
    followup_template: '',
    template_language: 'es',
  } as SalesAutomationSettings;
  const store = {
    settings: async () => ({ enabled: true }),
    request: async (resource: string, method?: string, body?: unknown) => {
      if (method === 'PATCH') {
        updates.push(body);
        return [];
      }
      return [settings];
    },
  } as unknown as SalesStore;
  const agent = new SalesFollowupAgent(store, {
    WHATSAPP_ACCESS_TOKEN: 'test',
    WHATSAPP_PHONE_NUMBER_ID: 'test',
  });
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw Error('Should not send');
  };
  try {
    await (agent as any).deliver(
      { id: 'test', kind: 'owner', payload: { text: 'Test' } },
      settings,
    );
    assert.equal(calls, 0);
    assert.equal(updates[0].state, 'blocked');
    assert.equal(updates[0].last_error, 'APPROVED_TEMPLATE_REQUIRED');
  } finally {
    globalThis.fetch = original;
  }
});
test('ambiguous network outcome is held for reconciliation, never auto retry', async () => {
  const updates: any[] = [];
  const settings = {
    enabled: true,
    owner_phone: '18097065502',
    owner_last_inbound_at: new Date().toISOString(),
  } as SalesAutomationSettings;
  const store = {
    settings: async () => ({ enabled: true }),
    request: async (_r: string, m?: string, b?: unknown) => {
      if (m === 'PATCH') {
        updates.push(b);
        return [];
      }
      return [settings];
    },
  } as unknown as SalesStore;
  const agent = new SalesFollowupAgent(store, {
    WHATSAPP_ACCESS_TOKEN: 'test',
    WHATSAPP_PHONE_NUMBER_ID: 'test',
  });
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('timeout after acceptance');
  };
  try {
    await (agent as any).deliver(
      { id: 'test', kind: 'owner', payload: { text: 'Test' } },
      settings,
    );
    assert.equal(updates[0].state, 'unknown');
  } finally {
    globalThis.fetch = original;
  }
});

test('payment alerts include the customer number and separate reported from validated',async()=>{
 const jobs:any[]=[];
 const agent=new SalesFollowupAgent({request:async(_r:string,_m:string,body:unknown)=>{jobs.push(body);}} as unknown as SalesStore);
 await agent.notify(sale({stage:'payment_review'}));await agent.notify(sale({stage:'won',control:'human'}));
 assert.equal(jobs.length,2);
 assert.match(jobs[0].p_text,/Pago reportado; pendiente de revisión bancaria/);
 assert.match(jobs[1].p_text,/Pago validado/);
 assert.notEqual(jobs[0].p_dedupe,jobs[1].p_dedupe);
 assert.ok(jobs.every(j=>j.p_strategy==='owner_payment'&&j.p_kind==='owner'&&j.p_text.includes('+18090000000')));
});
