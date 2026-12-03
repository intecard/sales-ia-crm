import { useState, type FormEvent } from 'react';
import type { EducationTaxResult } from '../../accounting/education-tax';

const forms = [
  ['IT-1', 'IT-1 · Clasificar ventas e ITBIS'],
  ['IR-17', 'IR-17 · Retenciones a terceros'],
  ['IR-3', 'IR-3 · Estimar retención de nómina'],
  ['IR-2-ACT', 'IR-2 y ACT · Cierre fiscal de la SRL'],
  ['ANTICIPOS', 'Anticipos ISR · Micro y pequeñas empresas (2027)'],
] as const;

type Form = (typeof forms)[number][0];
const field = 'block w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-white';
const button = 'rounded-lg bg-cyan-800 px-3 py-2 text-white disabled:opacity-50';
const dop = new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP' });
const years = ['2026', '2027', '2028', '2029'];

function Money({ name, label }: { name: string; label: string }) {
  return (
    <label className="text-sm">
      {label}
      <input name={name} className={field} inputMode="decimal" placeholder="0.00" required />
    </label>
  );
}

function Confirm({ children }: { children: React.ReactNode }) {
  return (
    <label className="sm:col-span-2 text-sm">
      <input name="confirmed" type="checkbox" className="mr-2" required />
      {children}
    </label>
  );
}

export function EducationTaxWorkspace({ base, period }: { base: string; period: string }) {
  const [form, setForm] = useState<Form>('IT-1');
  const [companyClass, setCompanyClass] = useState('pending');
  const [result, setResult] = useState<EducationTaxResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const validYear = years.includes(period.slice(0, 4)) ? period.slice(0, 4) : '2026';

  async function preview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const values: Record<string, string | boolean> = Object.fromEntries(
      Array.from(data, ([key, value]) => [key, String(value).trim()]),
    );
    for (const key of [
      'educational',
      'standard',
      'unclassified',
      'base',
      'monthlyTaxable',
      'grossIncome',
      'netTaxable',
      'taxableAssets',
      'previousIsr',
    ]) {
      if (typeof values[key] === 'string') values[key] = values[key].replace(',', '.');
    }
    if ('confirmed' in values) values.confirmed = true;
    if (form === 'ANTICIPOS') values.fiscalYear = '2027';
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const response = await fetch(base + '/education-tax/preview', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CRM-Action': 'accounting' },
        body: JSON.stringify({ ...values, form }),
      });
      const value = await response.json();
      if (!response.ok) throw Error(value.error || 'No se pudo preparar el cálculo.');
      setResult(value);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'inteca-papel-de-trabajo-' + result.input.form.toLowerCase() + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <details open className="rounded-xl border border-cyan-800 bg-slate-950 p-4 space-y-3">
      <summary className="text-lg font-bold text-cyan-200 cursor-pointer">
        Contador Junior IA · Formularios fiscales de INTECA
      </summary>
      <p className="text-sm text-slate-300">
        Ingresa las bases verificadas en pesos dominicanos, sin separador de miles. Escribe 0 solo
        cuando hayas comprobado que no hubo importe. Descarga el cálculo para revisión. Usa
        «Obligaciones tributarias y constancias» para guardar la aplicabilidad y la fecha
        confirmadas en la Oficina Virtual.
      </p>
      <label className="block text-sm">
        Formulario
        <select
          name="form"
          className={field}
          value={form}
          disabled={busy}
          onChange={(e) => {
            setForm(e.target.value as Form);
            setResult(null);
            setError('');
            setCompanyClass('pending');
          }}
        >
          {forms.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <form
        key={form}
        onSubmit={(e) => void preview(e)}
        onChange={() => {
          setResult(null);
          setError('');
        }}
      >
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          {form === 'IT-1' && (
            <>
              <label className="text-sm">
                Período
                <input
                  name="period"
                  type="month"
                  defaultValue={period}
                  className={field}
                  required
                />
              </label>
              <Money
                name="educational"
                label="Enseñanza exenta: inscripción, mensualidades, cursos y talleres"
              />
              <Money name="standard" label="Ventas confirmadas al 18 % (base sin ITBIS)" />
              <Money
                name="unclassified"
                label="Cobros separados sin clasificar (certificados, materiales u otros)"
              />
            </>
          )}
          {form === 'IR-17' && (
            <>
              <label className="text-sm">
                Fecha de pago o acreditación aplicable
                <input
                  name="paidOn"
                  type="date"
                  min="2026-01-01"
                  max="2028-12-31"
                  className={field}
                  required
                />
              </label>
              <label className="text-sm">
                Concepto
                <select name="kind" className={field} required defaultValue="">
                  <option value="" disabled>
                    Elige el concepto
                  </option>
                  <option value="independent_teacher">
                    Honorarios de facilitador independiente (persona física residente)
                  </option>
                  <option value="individual_rent">
                    Alquiler pagado a persona física residente
                  </option>
                  <option value="dividend">Dividendos de fuente dominicana · tasa general</option>
                </select>
              </label>
              <Money name="base" label="Base sujeta a retención" />
              <Confirm>
                Confirmo que apliqué la categoría general y revisé que no hay una excepción para
                este pago.
              </Confirm>
            </>
          )}
          {form === 'IR-3' && (
            <>
              <label className="text-sm">
                Período
                <input
                  name="period"
                  type="month"
                  defaultValue={period}
                  min="2026-01"
                  max="2027-12"
                  className={field}
                  required
                />
              </label>
              <Money
                name="monthlyTaxable"
                label="Sueldo mensual fijo sujeto a ISR, después de deducciones aplicables"
              />
              <Confirm>
                Confirmo que el caso es de un empleado residente con sueldo fijo y que la base
                mensual está depurada.
              </Confirm>
            </>
          )}
          {form === 'IR-2-ACT' && (
            <>
              <label className="text-sm">
                Ejercicio fiscal
                <select name="fiscalYear" className={field} defaultValue={validYear}>
                  {years.map((year) => (
                    <option key={year}>{year}</option>
                  ))}
                </select>
              </label>
              <Money
                name="grossIncome"
                label="Ingresos brutos del ejercicio (para determinar la tasa)"
              />
              <Money
                name="netTaxable"
                label="Renta neta imponible después de ajustes (0 si hubo pérdida fiscal)"
              />
              <Money
                name="taxableAssets"
                label="Activos imponibles después de exclusiones y ajustes"
              />
              <Confirm>
                Confirmo que este escenario corresponde al régimen ordinario y que revisé las bases.
              </Confirm>
            </>
          )}
          {form === 'ANTICIPOS' && (
            <>
              <label className="text-sm">
                Clasificación fiscal confirmada para 2027
                <select
                  name="classification"
                  className={field}
                  value={companyClass}
                  onChange={(e) => setCompanyClass(e.target.value)}
                >
                  <option value="pending">Sin confirmar</option>
                  <option value="micro">Microempresa confirmada</option>
                  <option value="small">Pequeña empresa confirmada</option>
                  <option value="other">Otra clasificación</option>
                </select>
              </label>
              {companyClass === 'small' && (
                <Money name="previousIsr" label="ISR liquidado del ejercicio fiscal anterior" />
              )}
            </>
          )}
          <button type="submit" className={button + ' w-fit'}>
            Preparar papel de trabajo
          </button>
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="rounded bg-rose-950 p-3">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="space-y-3 border border-slate-600 p-3 rounded-lg">
          <p className="font-semibold text-amber-200">Estimación interna · pendiente de revisión</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            {result.metrics.map(({ label, dop: value }) => (
              <div key={label}>
                <dt className="text-sm">{label}</dt>
                <dd className="font-semibold">{dop.format(Number(value))}</dd>
              </div>
            ))}
          </dl>
          <ul className="list-disc pl-5 text-sm text-slate-300">
            {result.review.map((review) => (
              <li key={review}>{review}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3 items-center text-sm">
            <button type="button" className={button} onClick={download}>
              Descargar JSON interno
            </button>
            {result.sources.map(({ label, url }) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noreferrer"
                className="text-cyan-300 underline"
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      )}
    </details>
  );
}
