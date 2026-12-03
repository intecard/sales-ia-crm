import { z } from 'zod';
import { amount, cents, money, period } from './engine.ts';
import { EDUCATION_AUTHORITY } from '../fiscal/education-billing.ts';

const law = 'https://dgii.gov.do/transparencia/baseLegal/Documents/Leyes/30-26.pdf';
const isr =
  'https://dgii.gov.do/cicloContribuyente/obligacionesTributarias/principalesImpuestos/Paginas/impuestoSobreRenta.aspx';
const retention =
  'https://ayuda.dgii.gov.do/conversations/retenciones-y-retribuciones-complementarias/ca59-qu-porcentaje-del-isr-deben-retener-las-personas-jurdicas-a-las-personas-fsicas-en-la-prestacin-de-servicios/5f3c175f8cd858ce879a130f';
const payroll2026 =
  'https://ayuda.dgii.gov.do/conversations/impuesto-sobre-la-renta-isr/ca687-cul-es-la-escala-salarial-correspondiente-al-ao-2026-del-impuesto-sobre-la-renta-isr/696a664277932619036537b8';
const dividends =
  'https://www.dgii.gov.do/legislacion/codigoTributario/Cdigo%20Tributario/Titulo2.pdf#page=29';

const date = z.iso.date();
const positiveMoney = money.refine((value) => cents(value) > 0n, 'La base debe ser mayor a cero.');
const confirmation = z.literal(true, {
  error: 'Confirma el alcance del cálculo antes de preparar.',
});
const paymentKinds = ['independent_teacher', 'individual_rent', 'dividend'] as const;

export const educationTaxSchema = z.discriminatedUnion('form', [
  z.strictObject({
    form: z.literal('IT-1'),
    period,
    educational: money,
    standard: money,
    unclassified: money,
  }),
  z.strictObject({
    form: z.literal('IR-17'),
    paidOn: date.refine(
      (v) => v >= '2026-01-01' && v < '2029-01-01',
      'Usa una fecha de 2026 a 2028.',
    ),
    kind: z.enum(paymentKinds),
    base: positiveMoney,
    confirmed: confirmation,
  }),
  z.strictObject({
    form: z.literal('IR-3'),
    period: period.refine((v) => /^202[67]-/.test(v), 'La escala cargada cubre 2026 y 2027.'),
    monthlyTaxable: money,
    confirmed: confirmation,
  }),
  z.strictObject({
    form: z.literal('IR-2-ACT'),
    fiscalYear: z.enum(['2026', '2027', '2028', '2029']),
    grossIncome: money,
    netTaxable: money,
    taxableAssets: money,
    confirmed: confirmation,
  }),
  z
    .strictObject({
      form: z.literal('ANTICIPOS'),
      fiscalYear: z.literal('2027'),
      classification: z.enum(['pending', 'micro', 'small', 'other']),
      previousIsr: money.optional(),
    })
    .superRefine((v, ctx) => {
      if (v.classification === 'small' && v.previousIsr === undefined)
        ctx.addIssue({
          code: 'custom',
          path: ['previousIsr'],
          message: 'Indica el ISR liquidado del ejercicio anterior.',
        });
    }),
]);

type TaxInput = z.infer<typeof educationTaxSchema>;
type Metric = { label: string; dop: string };
type Source = { label: string; url: string };
export type EducationTaxResult = {
  classification: 'PAPEL_DE_TRABAJO_INTERNO';
  officialSubmission: false;
  organization: string;
  currency: 'DOP';
  input: TaxInput;
  metrics: Metric[];
  review: string[];
  sources: Source[];
};

const pct = (base: bigint, rate: bigint) => (base * rate + 50n) / 100n;
const maxZero = (value: bigint) => (value > 0n ? value : 0n);
const metric = (label: string, value: bigint): Metric => ({ label, dop: amount(value) });

type Band = { threshold: bigint; fixed: bigint; rate: bigint };
const bands: Record<'2026' | '2027', Band[]> = {
  '2026': [
    { threshold: 86712300n, fixed: 7977600n, rate: 25n },
    { threshold: 62432900n, fixed: 3121600n, rate: 20n },
    { threshold: 41622000n, fixed: 0n, rate: 15n },
  ],
  '2027': [
    { threshold: 480000000n, fixed: 104825000n, rate: 27n },
    { threshold: 91000000n, fixed: 7575000n, rate: 25n },
    { threshold: 68500000n, fixed: 3075000n, rate: 20n },
    { threshold: 48000000n, fixed: 0n, rate: 15n },
  ],
};

export function prepareEducationTax(organization: string, input: TaxInput): EducationTaxResult {
  const result = {
    classification: 'PAPEL_DE_TRABAJO_INTERNO',
    officialSubmission: false,
    currency: 'DOP',
    organization,
    input,
  } as const;

  switch (input.form) {
    case 'IT-1': {
      const unclassified = cents(input.unclassified);
      return {
        ...result,
        metrics: [
          metric('Base exenta de enseñanza · indicador 4', cents(input.educational)),
          metric('ITBIS de la enseñanza', 0n),
          metric(
            'ITBIS generado solo por ventas confirmadas al 18 %',
            pct(cents(input.standard), 18n),
          ),
          metric('Cobros separados pendientes de clasificación', unclassified),
        ],
        review: [
          'Conciliar facturas, ventas exentas y gravadas y revisar operaciones con otro tratamiento. El resultado no es el ITBIS a pagar ni presume crédito de compras.',
          ...(unclassified
            ? [
                'Verificar con la DGII el tratamiento del certificado, material u otro cobro separado antes de incorporarlo al IT-1.',
              ]
            : []),
          'Confirmar en la Oficina Virtual si el IT-1 y los envíos 606/607 están asignados al RNC; la exención de la enseñanza no confirma ni elimina obligaciones.',
        ],
        sources: [{ label: 'Decreto 293-11, artículo 14', url: EDUCATION_AUTHORITY }],
      };
    }
    case 'IR-17': {
      const rate = input.kind === 'dividend' || input.paidOn < '2026-07-01' ? 10n : 15n;
      const base = cents(input.base);
      const withheld = pct(base, rate);
      return {
        ...result,
        metrics: [
          metric('ISR a retener (' + rate + ' %)', withheld),
          metric('Base menos este ISR (antes de otros ajustes)', base - withheld),
        ],
        review: [
          'Confirma beneficiario, documento, fecha y base. Verifica excepciones, pagos al exterior, retenciones de ITBIS y otros descuentos por separado.',
          input.kind === 'independent_teacher'
            ? 'Solo para honorarios de un facilitador independiente. Si existe relación laboral, revisar nómina e IR-3.'
            : 'Aplicación de la tasa general al concepto seleccionado. Conciliar todas las retenciones antes de preparar el IR-17.',
        ],
        sources: [
          input.kind === 'dividend'
            ? { label: 'Código Tributario, artículo 308', url: dividends }
            : { label: 'DGII: retenciones a personas físicas y vigencia', url: retention },
        ],
      };
    }
    case 'IR-3': {
      const year = input.period.startsWith('2027') ? '2027' : '2026';
      const annualBase = 12n * cents(input.monthlyTaxable);
      const band = bands[year].find((b) => annualBase > b.threshold);
      const annualIsr = band ? band.fixed + pct(annualBase - band.threshold, band.rate) : 0n;
      return {
        ...result,
        metrics: [
          metric('Base anualizada con un sueldo mensual fijo', annualBase),
          metric('ISR mensual estimado', (annualIsr + 6n) / 12n),
        ],
        review: [
          'Para un asalariado residente con remuneración fija y base mensual ya depurada. Si hay remuneración variable, varios empleadores, ajustes o pagos extraordinarios, revisar por separado.',
          'Conciliar la nómina con TSS, INFOTEP cuando aplique, recibos y el IR-3 generado en el sistema oficial. El papel de trabajo no calcula cotizaciones.',
        ],
        sources: [
          {
            label: 'Escala salarial publicada para ' + year,
            url: year === '2026' ? payroll2026 : law + '#page=14',
          },
        ],
      };
    }
    case 'IR-2-ACT': {
      const rate =
        input.fiscalYear !== '2029' && cents(input.grossIncome) >= 100000000000n ? 30n : 27n;
      const liquidated = pct(cents(input.netTaxable), rate);
      const assetTax = pct(cents(input.taxableAssets), 1n);
      return {
        ...result,
        metrics: [
          metric('ISR estimado antes de créditos y anticipos (' + rate + ' %)', liquidated),
          metric('Impuesto teórico sobre activos (1 %)', assetTax),
          metric('Exceso estimado de activos sobre ISR', maxZero(assetTax - liquidated)),
        ],
        review: [
          'Escenario del régimen ordinario. Usar el cierre y las bases fiscales confirmadas, no ingresos, utilidad o activos contables sin depurar. Indica 0 de renta imponible si hay pérdida fiscal confirmada.',
          'Revisar anexos, compensaciones, anticipos y exenciones específicas. Confirmar en la OFV el vencimiento del IR-2 según el cierre (plazo general: 120 días).',
          'Identifica las colegiaturas cobradas por adelantado que abarcan dos ejercicios; contrasta su tratamiento de ISR y el año del cobro con la DGII antes de conciliar.',
        ],
        sources: [
          { label: 'Ley 30-26, tasa de las personas jurídicas', url: law + '#page=17' },
          { label: 'DGII: ISR y activos', url: isr },
        ],
      };
    }
    case 'ANTICIPOS': {
      const { classification, previousIsr } = input;
      const small = classification === 'small' && previousIsr !== undefined;
      const prior = cents(previousIsr ?? '0');
      const sixth = pct(prior, 50n),
        ninth = pct(prior, 30n);
      // Keep the sum exact at the cent even when individual percentages round.
      const twelfth = prior - sixth - ninth;
      return {
        ...result,
        metrics: small
          ? [
              metric('Mes 6 · 50 %', sixth),
              metric('Mes 9 · 30 %', ninth),
              metric('Mes 12 · saldo del 20 %', twelfth),
            ]
          : classification === 'micro'
            ? [metric('Anticipos bajo la clasificación microempresa confirmada', 0n)]
            : [],
        review: [
          'La regla de anticipos de micro y pequeñas empresas comienza en el período fiscal 2027. Selecciona micro o pequeña solamente si la clasificación por ingresos aplicable a este RNC está confirmada.',
          'Verifica la base, las cuotas y fechas exactas en la OFV. Para clasificación pendiente u otra categoría, el agente no estima un importe.',
        ],
        sources: [{ label: 'Ley 30-26, artículo 23', url: law + '#page=25' }],
      };
    }
  }
}
