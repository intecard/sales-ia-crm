export const WEEKLY_CLASS_SCHEDULE = 'Las clases se imparten un solo día a la semana, en el día y turno que elijas entre los disponibles.';
export const NURSING_CLASS_SCHEDULE = 'Las clases de Auxiliar de Enfermería se imparten únicamente los sábados, en un solo turno: de 8:00 a 10:00 a. m. o de 11:00 a. m. a 1:00 p. m.';
export const CLASS_SCHEDULE_POLICY = WEEKLY_CLASS_SCHEDULE+' '+NURSING_CLASS_SCHEDULE+
  ' Al informar sobre horarios o dar una ficha completa, indica la frecuencia semanal. El día o turno elegido no cambia la duración del curso. No confundas las clases con los horarios de pasantía, que deben confirmarse por separado.';

export const isNursingCourse = (title: string) => /enfermer[ií]a/i.test(title);
export const isScheduleQuestion = (normalized: string) =>
  /horario|turno|\bhora\b|que dias?|a que hora|cuando (?:son|se dan|dan) las clases|cuantos dias|dia[s]? a la semana|frecuencia|\b(?:sabados?|domingos?|lunes|martes|miercoles|jueves|viernes)\b.{0,28}\b(?:y|o|ambos)\b.{0,28}\b(?:sabados?|domingos?|lunes|martes|miercoles|jueves|viernes)\b/.test(normalized) ||
  /\b(?:clases|puedo|pudiera|haciendol[oa]|asistir|se da|solamente|solo|al mismo tiempo)\b/.test(normalized) &&
  /\b(?:sabados?|domingos?|lunes|martes|miercoles|jueves|viernes)\b/.test(normalized);

// Apply the director's schedule decision even if an old copy of the catalog is cached or restored.
export function applyNursingSchedule(text: string) {
  return text
    .replace(/^Auxiliar de Enfermer[ií]a:[^\r\n]+$/im, 'Auxiliar de Enfermería: '+NURSING_CLASS_SCHEDULE)
    .replace(/(^\d+\.\s+(?:Auxiliar de )?Enfermer[ií]a[^\r\n]*\r?\n(?:(?!^\d+\.\s)[^\r\n]*\r?\n)*?^Horario:)\s*[^\r\n]*/im,
      (_, heading:string) => heading+' '+NURSING_CLASS_SCHEDULE);
}
