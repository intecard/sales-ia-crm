import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TAM_PROMO_INTENT, TAM_TITLE, tamEnrollmentGuide, tamPromotion } from './tam-commercial.ts';
import { newConversation, rememberReply, rememberUser } from './whatsapp-conversation.ts';
import { catalogReply, parseCatalog, rememberCatalogCourse } from './whatsapp-catalog.ts';
const catalog = parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt', 'utf8'));

const ENROLLMENT_INTENT = 'Quiero inscribirme en el ' + TAM_TITLE + '.';

test('published promotion uses the technical course from the catalog and opens a date and schedule inquiry', () => {
  const promo = tamPromotion(catalog)!;
  const url = new URL(promo.url);
  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/18096435502');
  assert.equal(url.searchParams.get('text'), TAM_PROMO_INTENT);
  assert.doesNotMatch(TAM_PROMO_INTENT, /inscribir|matricular|pagar/i);
  assert.match(catalogReply(catalog, newConversation(), TAM_PROMO_INTENT)?.reply ?? '', /INTECA debe confirmar la próxima fecha de inicio y el cupo/);
  assert.match(promo.text, /5 meses.*\nInversión: inscripción RD\$2,500; mensualidad RD\$2,000/);
  assert.doesNotMatch(promo.text, /Máster|RD\$26,500/);
  assert.equal(tamPromotion(null), null);
  const aliasCatalog = { ...catalog, courses: catalog.courses.map(course => course.title === TAM_TITLE ? { ...course, title: 'Técnico/Oficial de Autorizaciones Médicas' } : course) };
  assert.match(tamPromotion(aliasCatalog)?.text || '', /Técnico\/Oficial de Autorizaciones Médicas/);
});

test('new promotion leads go through the missing registration data without repeating questions', () => {
  const c = newConversation();
  const stages = ['fullName', 'schedule', 'email', 'payment'];
  [ENROLLMENT_INTENT, 'Ana Pérez', 'Sábado en la tarde', 'ana@example.test'].forEach((text, index) => {
    rememberUser(c, text, String(index), false);
    rememberCatalogCourse(catalog, c, text);
    const r = tamEnrollmentGuide(catalog, c, text, { stage: 'enrollment', control: 'auto' });
    assert.equal(r?.awaiting, stages[index]);
    rememberReply(c, r!.reply, r!.awaiting);
  });
  assert.match(c.turns.at(-1)!.text, /disponibilidad.*instrucciones oficiales/);
  assert.doesNotMatch(c.turns.at(-1)!.text, /matrícula confirmada|pago validado/);
});

test('the technical flow does not take over other courses, factual questions, opt-outs or payment review', () => {
  const c = newConversation();
  c.facts = { course: TAM_TITLE, wantsEnrollment: true };
  const active = { stage: 'enrollment', control: 'auto' } as const;
  assert.equal(tamEnrollmentGuide(catalog, c, '¿Cuánto cuesta?', active), null);
  assert.equal(tamEnrollmentGuide(catalog, c, 'Quiero inscribirme en el Máster', active), null);
  assert.equal(tamEnrollmentGuide(catalog, c, ENROLLMENT_INTENT, { ...active, stage: 'payment_review' }), null);
  assert.equal(tamEnrollmentGuide(catalog, c, ENROLLMENT_INTENT, { ...active, control: 'opted_out' }), null);
  c.facts.course = 'Auxiliar de Enfermería';
  assert.equal(tamEnrollmentGuide(catalog, c, 'Quiero inscribirme', active), null);
});
