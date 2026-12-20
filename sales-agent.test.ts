import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCatalog } from './whatsapp-catalog.ts';
import { newConversation, rememberUser } from './whatsapp-conversation.ts';
import {
  salesSignal,
  salesReply,
  SalesStore,
  issueSalesSession,
  verifySalesSession,
  type SalesOpportunity,
} from './sales-agent.ts';

test('the catalog supplies missing DOP quotes without replacing an agreed amount or guessing USD', async () => {
  const catalog = parseCatalog(readFileSync(new URL('./test-fixtures/whatsapp-catalog.txt', import.meta.url), 'utf8'));
  const sale = {
    stage: 'payment_review', expected_amount: null,
    contact_key: 'test-contact', updated_at: '2026-12-20T19:00:00+00:00',
    profile: { course: 'Técnico u Oficial de Autorizaciones Médicas' },
  } as SalesOpportunity;
  let writes = 0;
  let concurrentChange = false;
  const store = new SalesStore();
  store.request = async (path, method, body) => {
    if (method !== 'PATCH') return [{ ...sale, expected_amount: 3100 }];
    const filters = new URLSearchParams(path.split('?')[1]);
    assert.equal(filters.get('expected_amount'), 'is.null');
    assert.equal(filters.get('updated_at'), `eq.${sale.updated_at}`);
    assert.equal(filters.get('stage'), 'neq.won');
    writes++;
    return concurrentChange ? [] : [{ ...sale, ...(body as object) }];
  };
  assert.equal((await store.applyCatalogQuote(sale, catalog)).expected_amount, 2500);
  assert.equal((await store.applyCatalogQuote({ ...sale, expected_amount: 1800 }, catalog)).expected_amount, 1800);
  assert.equal((await store.applyCatalogQuote({ ...sale, profile: { ...sale.profile, paymentCurrency: 'USD' } }, catalog)).expected_amount, null);
  assert.equal((await store.applyCatalogQuote(sale, null)).expected_amount, null);
  assert.equal(writes, 1);
  concurrentChange = true;
  assert.equal((await store.applyCatalogQuote(sale, catalog)).expected_amount, 3100);
});

test('sales separates price, instructions, reported transfers and refusal', () => {
  const conversation = newConversation();
  rememberUser(conversation, 'Quiero inscribirme en Autorizaciones Médicas', 'a');
  assert.equal(salesSignal('Inscripción', conversation), 'enrollment');
  assert.equal(salesSignal('Cuánto cuesta', conversation), 'enrollment');
  assert.equal(salesSignal('Dame las instrucciones de pago', conversation), 'payment_pending');
  assert.equal(salesSignal('Ya pagué', conversation), 'payment_review');
  assert.equal(salesSignal('No he pagado todavía', conversation), 'enrollment');
  assert.equal(salesSignal('Necesito hablar con un asesor', conversation), 'human');
  assert.equal(salesSignal('No me escriban más', conversation), 'opted_out');
  conversation.facts.paymentRequested = true;
  assert.equal(
    salesSignal('Mensaje recibido de tipo image.', conversation, 'image'),
    'payment_review',
  );
});
test('receipt does not imply paid or enrollment; verified payment is not downgraded', () => {
  const sale = { stage: 'payment_review' } as SalesOpportunity;
  assert.match(salesReply(sale, 'payment_review', 'Ya pagué')!.reply, /aún debe verificarse/);
  assert.match(salesReply(sale, 'new', 'Estado del pago')!.reply, /aún debe verificarse/);
  assert.match(salesReply(sale, 'payment_review', 'Ya pagué')!.reply, /Sr\. Luis Ramírez.*809-706-5502/);
  assert.equal(salesReply(sale, 'interested', '¿Qué horarios tienen?'), null);
  sale.stage = 'won';
  assert.match(salesReply(sale, 'payment_review', 'Ya pagué')!.reply, /ya está validado/);
  assert.match(salesReply(sale, 'new', 'Estado del pago')!.reply, /campus siguen pendientes/);
});
test('signed administrator session rejects forgery, expiration and password rotation', () => {
  const token = issueSalesSession('test-secret', 'admin@example.test', 1000);
  const cookie = `other=1; crm_sales_session=${token}`;
  assert.equal(verifySalesSession(cookie, 'test-secret', 'admin@example.test', 1001), true);
  assert.equal(verifySalesSession(cookie, 'rotated', 'admin@example.test', 1001), false);
  assert.equal(verifySalesSession(cookie, 'test-secret', 'other@example.test', 1001), false);
  assert.equal(
    verifySalesSession(cookie, 'test-secret', 'admin@example.test', 1000 + 8 * 3600000),
    false,
  );
  assert.equal(
    verifySalesSession(cookie.replace(/.$/, '!'), 'test-secret', 'admin@example.test', 1001),
    false,
  );
  assert.equal(
    verifySalesSession('crm_sales_session=forged', 'test-secret', 'admin@example.test'),
    false,
  );
});
