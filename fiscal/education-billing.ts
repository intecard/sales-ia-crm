/** Presets for commercial drafts only; formal emission belongs to the e-CF integration. */
export const INTECA_ORGANIZATION = 'org_inteca_main';

export const EDUCATION_AUTHORITY =
  'https://dgii.gov.do/legislacion/decretos/Documents/2011/Decreto293-11.pdf#page=2';

export const TAM_BILLING = {
  course: 'Técnico en Oficial de Autorizaciones Médicas',
  currency: 'DOP',
  enrollment: '2500.00',
  monthly: '2000.00',
  installments: 5,
  indicator: 4,
} as const;

export const tamPlanTotal = (
  Number(TAM_BILLING.enrollment) +
  Number(TAM_BILLING.monthly) * TAM_BILLING.installments
).toFixed(2);

export const tamBillingChoices = [
  ['enrollment', 'Inscripción'],
  ['monthly', 'Mensualidad'],
] as const;

export function tamBillingLine(option: (typeof tamBillingChoices)[number][0]) {
  const label = option === 'enrollment' ? 'Inscripción' : 'Mensualidad';
  return {
    description: label + ' · ' + TAM_BILLING.course,
    kind: 'service' as const,
    unit: 'unidad',
    quantity: '1',
    unitPrice: TAM_BILLING[option],
    discount: '0',
    tax: 'EXENTO' as const,
  };
}
