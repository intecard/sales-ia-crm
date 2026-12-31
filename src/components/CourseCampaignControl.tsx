import {useState,type FormEvent} from 'react';
export type CourseCampaignView={id:string;course_title:string;classes_start:string;promote_from:string;promote_until:string;enroll_from:string;enroll_until:string};
const fields=[
 ['classes_start','Inicio de clases'],
 ['promote_from','Promoción desde'],
 ['promote_until','Promoción hasta'],
 ['enroll_from','Inscripción desde'],
 ['enroll_until','Inscripción hasta'],
] as const;
export function CourseCampaignControl({campaign,courses,refresh}:{campaign:CourseCampaignView|null;courses:string[];refresh:()=>Promise<unknown>}){
 const [editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState('');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santo_Domingo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const display=(iso:string)=>new Intl.DateTimeFormat('es-DO',{timeZone:'UTC',dateStyle:'medium'}).format(new Date(iso+'T12:00:00Z'));
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setError('');setResult('');
  const body=Object.fromEntries([...new FormData(event.currentTarget)].filter(([,v])=>v!==''));
  setBusy(true);
  try{
   const r=await fetch('/api/advertising/community/campaign',{method:'POST',headers:{'Content-Type':'application/json','X-CRM-Action':'advertising'},
    body:JSON.stringify({requestId:crypto.randomUUID(),schedule:body})});
   const response=await r.json();if(!r.ok)throw Error(response.error||'No se pudo guardar.');
   setEditing(false);setResult('Campaña guardada. El calendario se actualiza con el nuevo curso.');
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo actualizar la vista de la campaña.');}
  finally{setBusy(false);}
 }
 return <section className="rounded-lg border border-cyan-700 bg-slate-800 p-4 space-y-3">
  <div className="flex flex-wrap gap-2 items-center justify-between">
   <h3 className="font-semibold text-white">Campaña de curso único</h3>
   <button type="button" onClick={()=>{setEditing(!editing);setError('');}} className="rounded bg-cyan-800 px-3 py-2 text-white" disabled={!courses.length||busy}>{editing?'Cerrar':campaign?'Cambiar campaña':'Programar campaña'}</button>
  </div>
  {campaign?<div className="space-y-1 text-slate-200">
   <p><strong>{campaign.course_title}</strong> · {today<campaign.promote_from?'Programada':today>campaign.promote_until?'Finalizada; promoción y ventas en pausa':'Activa'}</p>
   <p>Inicio de clases: {display(campaign.classes_start)} · Inscripciones: {display(campaign.enroll_from)} al {display(campaign.enroll_until)}</p>
   <p>Publicaciones: {display(campaign.promote_from)} al {display(campaign.promote_until)} (hora dominicana).</p>
  </div>:<p className="text-slate-300">Todavía se usa el calendario general. Elige un curso para dedicarle todas las publicaciones y nuevas ventas.</p>}
  {editing&&<form onSubmit={e=>void save(e)} className="space-y-3">
   <label className="block text-sm text-slate-100">Curso
    <select required name="course" defaultValue={campaign?.course_title||''} className="mt-1 block w-full rounded bg-slate-950 p-2">
     <option value="">Selecciona un curso</option>{courses.map(c=><option key={c} value={c}>{c}</option>)}
    </select>
   </label>
   <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
    {fields.map(([key,label])=><label key={key} className="text-sm text-slate-100">{label}
     <input type="date" required={key==='classes_start'} name={key} defaultValue={campaign?.[key]||''} className="mt-1 block w-full rounded bg-slate-950 p-2"/>
    </label>)}
   </div>
   <p className="text-xs text-slate-300">Si dejas las demás fechas en blanco, la campaña y las inscripciones abrirán hoy y cerrarán el día anterior a clases. Al guardar, las piezas aún pendientes de la campaña anterior se sustituyen.</p>
   <button type="submit" disabled={busy} className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-60">{busy?'Guardando…':'Guardar campaña'}</button>
  </form>}
  {error&&<p role="alert" className="text-amber-300">{error}</p>}
  {result&&<p role="status" className="text-cyan-200">{result}</p>}
  <p className="text-xs text-slate-300">Desde el WhatsApp del director puedes escribir «campaña actual» o «Promociona Autorizaciones Médicas; inicio 01/02/2027; promoción hasta 31/01/2027».</p>
 </section>;
}
