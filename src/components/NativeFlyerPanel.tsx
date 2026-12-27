import {useEffect,useState} from 'react';
import {fetchSnapshot} from '../lib/snapshot-subscription';

const base='/api/advertising/community/photos/local';
type Engine={enabled:boolean;paired:boolean;connected:boolean;hostedGeneration?:boolean;cloudStudio?:boolean;lastSeen?:string|null;recent:Array<{state:string;scheduled_at:string;error_code:string|null}>};
const states:Record<string,string>={rendering:'Generando foto',uploading:'Armando flyer',ready:'Foto lista',failed:'Foto no disponible'};
export function NativeFlyerPanel(){
 const [engine,setEngine]=useState<Engine|null>(null);
 const [token,setToken]=useState('');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  const read=()=>void fetchSnapshot<Engine>(base+'/status',controller.signal)
    .then(setEngine).catch(()=>{if(!controller.signal.aborted)setEngine(null);});
  read();
  const id=window.setInterval(read,25_000);
  return ()=>{controller.abort();window.clearInterval(id);};
 },[]);
 async function action(name:'pair'|'disconnect'){
  setBusy(true);setNotice('');
  try{
   const response=await fetch(base+'/'+name,{method:'POST',headers:{'X-CRM-Action':'advertising','Content-Type':'application/json'},body:'{}'});
   const data=await response.json();
   if(!response.ok)throw Error(data.error);
   setToken(data.token||'');
   setEngine(await fetchSnapshot<Engine>(base+'/status'));
   if(name==='disconnect')setNotice('Equipo desconectado.');
  }catch(e){setNotice(e instanceof Error?e.message:'No se pudo guardar el cambio.');}
  finally{setBusy(false);}
 }
 const status=!engine?'Estado no disponible':engine.hostedGeneration?'Generación programada':engine.cloudStudio?'Estudio en la nube':engine.connected?'Equipo conectado':engine.paired?'Esperando al equipo':'Falta enlazar un equipo';
 const recent=engine?.recent.slice(0,5)??[];
 return <div className="rounded-lg border border-slate-600 p-3 text-sm text-slate-200 space-y-2">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <p className="font-semibold">{engine?.hostedGeneration?'Generador de fotos en la nube':'Generador de fotos y banco visual'}</p>
   <span className="rounded-full bg-slate-800 px-3 py-1 text-cyan-200">{status}</span>
  </div>
  <p>{engine?.hostedGeneration?'El CRM encarga fotos nuevas al generador en la nube. Si una imagen no llega a tiempo o no pasa el control de nitidez, el calendario puede usar una foto del banco del curso. No necesitas dejar la PC encendida.':'El CRM puede generar piezas en la nube con el banco visual del curso, incluso cuando no está conectado el generador local.'}</p>
  {engine?.hostedGeneration&&engine.lastSeen&&<p>Último contacto del generador: {new Date(engine.lastSeen).toLocaleString('es-DO',{timeZone:'America/Santo_Domingo'})}.</p>}
  {!engine?.hostedGeneration && engine?.paired && !engine.connected && <p role="status" className="text-amber-200">
   {engine.lastSeen ? `Última conexión del generador: ${new Date(engine.lastSeen).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo' })}. ` : ''}
   El equipo local es opcional para las piezas cubiertas por el banco visual.
  </p>}
  {!engine?.hostedGeneration&&<><div className="flex flex-wrap gap-2">
   <a href={base+'/download/windows'} className="rounded border border-slate-600 px-3 py-2 text-white">Descargar generador fotográfico para Windows (D:)</a>
   <button type="button" onClick={()=>void action('pair')} disabled={busy||!engine}
    className="rounded bg-cyan-700 px-3 py-2 text-white disabled:opacity-50">{engine?.paired?'Crear un nuevo código':'Crear código de enlace'}</button>
   {engine?.paired&&<button type="button" onClick={()=>void action('disconnect')} disabled={busy}
    className="rounded border border-slate-600 px-3 py-2 text-white disabled:opacity-50">Desconectar equipo</button>}
  </div>
  {token&&<div className="rounded-lg bg-slate-800 p-3 space-y-2">
   <p>Este código privado se muestra una sola vez. El código anterior deja de funcionar al crear uno nuevo.</p>
   <input aria-label="Código privado del equipo" className="w-full rounded bg-slate-950 p-2 font-mono text-white" readOnly value={token} onClick={e=>e.currentTarget.select()}/>
   <button type="button" className="text-cyan-300 underline" onClick={()=>void navigator.clipboard.writeText(token).then(()=>setNotice('Código copiado.')).catch(()=>setNotice('Selecciona y copia el código manualmente.'))}>Copiar código</button>
  </div>}
  <details>
   <summary className="cursor-pointer text-cyan-200">Instalar en Windows 64 bits</summary>
   <ol className="mt-2 list-decimal space-y-1 pl-5">
    <li>Instala Python 3.10 o superior si el equipo aún no lo tiene.</li>
    <li>Descomprime el ZIP y abre <strong>Instalar-INTECA-Fotos.cmd</strong>. Descarga el modelo ligero (unos 1,6 GB) en D:.</li>
    <li>El instalador usa el enlace anterior. Si no lo encuentra, pega el código en la ventana que se abre.</li>
    <li>Deja el disco D: conectado y la PC sin suspender. El generador inicia al entrar a Windows y el CRM prepara sus propias publicaciones.</li>
   </ol>
  </details></>}
  {notice&&<p role="status" className="text-cyan-200">{notice}</p>}
  {recent.length>0&&<div className="space-y-1 border-t border-slate-700 pt-2">
    <p className="font-semibold">Próximas fotos</p>
    {recent.map((job,index)=><p key={job.scheduled_at+index} className="text-slate-300">
      {new Date(job.scheduled_at).toLocaleString('es-DO',{timeZone:'America/Santo_Domingo',dateStyle:'medium',timeStyle:'short'})} · {job.error_code==='IMAGE_QUALITY_LOW'?'Foto descartada por falta de nitidez':states[job.state]||'En preparación'}
    </p>)}
  </div>}
 </div>;
}
