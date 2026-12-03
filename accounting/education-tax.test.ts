import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, documentSchema } from '../fiscal/engine.ts';
import {
  INTECA_ORGANIZATION,
  tamBillingLine,
  TAM_BILLING,
  tamPlanTotal,
} from '../fiscal/education-billing.ts';
import { educationTaxSchema, prepareEducationTax } from './education-tax.ts';

const preview = (input: unknown) =>
  prepareEducationTax(INTECA_ORGANIZATION, educationTaxSchema.parse(input));
const numbers = (input: unknown) => preview(input).metrics.map((row) => row.dop);

test('education template stays exempt in a mixed draft, with no ITBIS on enrollment or tuition', () => {
  const input = documentSchema.parse({
    idempotencyKey: '12e6abff-3aba-48d4-898c-3aa81f983f88',
    type: '32',
    issuedOn: '2026-12-03',
    receiver: { name: 'Alumno de prueba' },
    items: [
      tamBillingLine('enrollment'),
      { ...tamBillingLine('monthly'), quantity: String(TAM_BILLING.installments) },
      {
        description: 'Otra venta confirmada gravada',
        kind: 'goods',
        unit: 'unidad',
        quantity: '1',
        unitPrice: '100',
        tax: 'ITBIS18',
      },
    ],
  });
  const result = calculate(input);
  assert.equal(result.bases.EXENTO, '12500.00');
  assert.equal(result.bases.EXENTO, tamPlanTotal);
  assert.equal(result.bases.ITBIS0, '0.00');
  assert.deepEqual(
    result.items.map((row) => row.itbis),
    ['0.00', '0.00', '18.00'],
  );
  assert.equal(result.fiscalTotal, '12618.00');
});

test('IT-1 segregates unclassified payments instead of silently exempting them', () => {
  const result = preview({
    form: 'IT-1',
    period: '2026-12',
    educational: '12500',
    standard: '200',
    unclassified: '700',
  });
  assert.deepEqual(
    result.metrics.map((row) => row.dop),
    ['12500.00', '0.00', '36.00', '700.00'],
  );
  assert.equal(result.officialSubmission, false);
  assert.ok(result.review.some((line) => line.includes('certificado')));
});

test('IR-17 changes the rate at the date boundary for independent services and retains the general dividend rate', () => {
  const base = { form: 'IR-17', kind: 'independent_teacher', base: '1000', confirmed: true };
  assert.deepEqual(numbers({ ...base, paidOn: '2026-06-30' }), ['100.00', '900.00']);
  assert.deepEqual(numbers({ ...base, paidOn: '2026-07-01' }), ['150.00', '850.00']);
  assert.deepEqual(numbers({ ...base, kind: 'dividend', paidOn: '2026-07-01' }), [
    '100.00',
    '900.00',
  ]);
  assert.equal(
    educationTaxSchema.safeParse({ ...base, kind: 'employee', paidOn: '2026-07-01' }).success,
    false,
  );
  assert.equal(educationTaxSchema.safeParse({ ...base, paidOn: '2026-06-31' }).success, false);
  assert.equal(
    educationTaxSchema.safeParse({ ...base, paidOn: '2026-07-01', confirmed: false }).success,
    false,
  );
});

test('IR-3 applies published year-specific thresholds to an individual fixed taxable salary', () => {
  const base = { form: 'IR-3', monthlyTaxable: '40000', confirmed: true };
  assert.deepEqual(numbers({ ...base, period: '2026-12' }), ['480000.00', '797.25']);
  assert.deepEqual(numbers({ ...base, period: '2027-01' }), ['480000.00', '0.00']);
  assert.equal(educationTaxSchema.safeParse({ ...base, period: '2028-01' }).success, false);
});

test('IR-2 and ACT compare gross asset tax to ISR with temporary rate and no negative amount', () => {
  const base = {
    form: 'IR-2-ACT',
    fiscalYear: '2028',
    netTaxable: '100000',
    taxableAssets: '5000000',
    confirmed: true,
  };
  assert.deepEqual(numbers({ ...base, grossIncome: '999999999.99' }), [
    '27000.00',
    '50000.00',
    '23000.00',
  ]);
  assert.deepEqual(numbers({ ...base, grossIncome: '1000000000' }), [
    '30000.00',
    '50000.00',
    '20000.00',
  ]);
  assert.deepEqual(
    numbers({ ...base, fiscalYear: '2029', grossIncome: '1000000000', taxableAssets: '1000' }),
    ['27000.00', '10.00', '0.00'],
  );
  assert.deepEqual(numbers({ ...base, grossIncome: '0', netTaxable: '0' }), [
    '0.00',
    '50000.00',
    '50000.00',
  ]);
});

test('2027 advance previews do not assume unconfirmed classification', () => {
  const base = { form: 'ANTICIPOS', fiscalYear: '2027' };
  assert.deepEqual(numbers({ ...base, classification: 'pending' }), []);
  assert.deepEqual(numbers({ ...base, classification: 'micro' }), ['0.00']);
  assert.deepEqual(numbers({ ...base, classification: 'small', previousIsr: '1000.01' }), [
    '500.01',
    '300.00',
    '200.00',
  ]);
  assert.equal(educationTaxSchema.safeParse({ ...base, classification: 'small' }).success, false);
  assert.equal(
    educationTaxSchema.safeParse({ ...base, fiscalYear: '2026', classification: 'micro' }).success,
    false,
  );
});
