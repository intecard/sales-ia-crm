import { subscribeSnapshot, fetchSnapshot } from '../lib/snapshot-subscription';
import { useCallback, useEffect, useState } from 'react';
import { LocalVideoPanel } from './LocalVideoPanel';
import {CourseCampaignControl,type CourseCampaignView} from './CourseCampaignControl';
import {NativeFlyerPanel} from './NativeFlyerPanel';
type Job={id:string;channel:string;scheduled_at:string;state:string;payload:{creative?:{angle:string;topic:string;layout:string};title:string;courseTitle:string;kind:string;pillar:string;caption:string;slides:string[];editorialDate?:string;campaignMonth?:string;designSeed?:number;script?:{actor:string;duration:number;format:string;scenes:Array<{from:number;to:number;location:string;action:string;camera:string;dialogue:string;subtitle:string;audio:string}>;requirements:string[];state:string}};media_url:string|null;result:{id?:string;url?:string;containerId?:string;delivery?:string;phase?:string};last_error:string|null};
type Growth={leaders?:Array<{jobId:string;title:string;format:string;interactions:number;checkedAt:string}>;channel:string;observedPosts:number;views:number|null;likes:number|null;comments:number|null;shares:number|null;followers:number|null;followersChange:number|null;baselineAt:string|null;checkedAt:string|null;websiteVisits:null;recommendation:string};
type VideoProviderStatus={providers:{heygen:{provider:string;ready:boolean;apiKeyConfigured:boolean;avatarConfigured:boolean;officialImageConfigured:boolean;voiceConfigured:boolean;reason:string|null};runway:{provider:string;referencePresent:boolean;runwayConfigured:boolean;elevenConfigured:boolean;renderReady:boolean;reason:string|null}};renderReady:boolean;automaticSpending:boolean;note:string};
type VideoGeneration={id:string;job_id:string;provider:'heygen'|'runway';state:string;provider_job_id:string|null;result:Record<string,unknown>;updated_at:string};
type Diagnostics={storageStatus:string;assets:Record<string,boolean>;channelsConfigured:Record<string,boolean>;reasons:Record<string,string>};
type Snapshot={campaign?:CourseCampaignView|null;campaignCourses?:string[];featuredCourse:string|null;campaignMonth:string;totalCatalogCourses:number;growth?:Growth[];settings:{enabled:boolean;plan_started_at:string|null;destinations:Record<string,string>};jobs:Job[];historicalJobs?:Job[];schedule?:{mode:string;endsAt:null;horizonDays:number;dailyJobs:number;standardYouTubeVideos:number;avatarYouTubeBriefs:number;avatarAutomaticPublishing:boolean;localTimeZone:string};observations:Array<{job_id:string;checked_at:string;metrics:Record<string,unknown>;recommendation:string}>;capabilities:Record<string,string|boolean>};
const states:Record<string,string>={queued:'Programado',preparing:'Produciendo',executing:'Enviando al proveedor',published:'Publicado',uploaded_private:'Subido; revisar visibilidad',blocked:'Bloqueado',review_required:'Revisar resultado antes de repetir',missed:'Horario omitido',brief:'Guion pendiente de producción'};
export function CommunityManagerCenter(){
 const [provider,setProvider]=useState<VideoProviderStatus|null>(null);
 const [diagnostics,setDiagnostics]=useState<Diagnostics|null>(null);
 const [diagnosticResult,setDiagnosticResult]=useState<string>('');
 const [diagnosing,setDiagnosing]=useState(false);
 const [engine,setEngine]=useState<'heygen'|'runway'>('heygen');
 const [approvedSpend,setApprovedSpend]=useState(false);
 const [generations,setGenerations]=useState<VideoGeneration[]>([]);
 const [generationStorageReady,setGenerationStorageReady]=useState(false);
 const [data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('all'),[calendarView,setCalendarView]=useState<'active'|'history'>('active');
 const receive=useCallback(([snapshot,providerResult,generationResult]:any[])=>{setData(snapshot);setProvider(providerResult);setGenerationStorageReady(generationResult!==null);setGenerations(generationResult||[]);setError('');},[]);
 const read=useCallback((signal?:AbortSignal)=>Promise.all([
  fetchSnapshot<Snapshot>('/api/advertising/community',signal),
  fetchSnapshot<VideoProviderStatus>('/api/advertising/community/video-provider',signal).catch(()=>null),
  fetchSnapshot<VideoGeneration[]>('/api/advertising/community/video/generations',signal).catch(()=>null),
 ]),[]);
 const load=(signal?:AbortSignal)=>read(signal).then(receive);
 useEffect(()=>subscribeSnapshot(read,receive,e=>setError(e.message),15000),[read,receive]);
 async function act(action:string,body:unknown={}){setBusy(true);setError('');try{const r=await fetch('/api/advertising/community/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-CRM-Action':'advertising'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'No se pudo ejecutar la solicitud.');await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function generateVideo(communityJobId:string){
   if(!approvedSpend){setError('Debes aprobar expresamente el consumo de créditos del proveedor.');return;}
   const existing=generations.find(g=>g.job_id===communityJobId&&g.provider===engine);
   if(existing){setError('Ya existe una solicitud para esta pieza y proveedor. Consulta primero su resultado.');return;}
   const configured=engine==='heygen'?provider?.providers.heygen.ready:provider?.providers.runway.renderReady;
   if(!configured||!generationStorageReady){setError('Faltan credenciales, avatar, imagen o migración de base de datos.');return;}
   const description=engine==='heygen'
    ?'HeyGen producirá un video de INTEQUITO con su avatar y voz. El precio depende de los créditos de tu cuenta.'
    :'Runway producirá solo un plano de 5 segundos de INTEQUITO, con un coste estimado de 60 créditos Runway.';
   if(!window.confirm(description+' ¿Autorizas expresamente el gasto de esta generación en el proveedor seleccionado?'))return;
   setApprovedSpend(false);
   await act('video/generate',{communityJobId,provider:engine,requestId:crypto.randomUUID(),confirmSpend:true,...(engine==='runway'?{maxRunwayCredits:60}:{})});
 }
 async function checkGeneration(id:string){
   setBusy(true);setError('');
   try{const r=await fetch('/api/advertising/community/video/generations/'+id+'/status',{cache:'no-store'});
       const d=await r.json();if(!r.ok)throw Error(d.error||'No se pudo revisar el video.');
       await load();}
   catch(e){setError((e as Error).message);}
   finally{setBusy(false);}
 }
 async function diagnose(test=false){
   setDiagnosing(true);setError('');setDiagnosticResult('');
   try{
     const base='/api/advertising/community/diagnostics';
     const r=await fetch(test?base+'/test':base,test?{
       method:'POST',headers:{'Content-Type':'application/json','X-CRM-Action':'advertising'},body:'{}',
     }:{cache:'no-store'});
     const data=await r.json();
     if(!r.ok)throw Error(data.error||'No se pudo realizar el diagnóstico.');
     if(test){
       setDiagnosticResult('JPEG y almacenamiento verificados sin publicar en redes. Canales: '+
         Object.entries(data.channels||{}).map(([name,value])=>name+': '+((value as {ok?:boolean}).ok?'conectado':'requiere revisión')).join(', '));
     }else setDiagnostics(data);
   }catch(e){setError((e as Error).message);}
   finally{setDiagnosing(false);}
 }
 const errorExplanations:Record<string,string>={
   CM_CONNECTION_OR_STORAGE:'Error histórico genérico; antes no se guardaba la fase del fallo.',
   CM_CAMPAIGN_SUPERSEDED:'Esta pieza quedó fuera de la campaña de curso vigente.',
   CM_SLOT_MISSED:'Hora omitida: no se recupera automáticamente para evitar saturar las redes.',
   CM_CREATIVE_TOO_SIMILAR:'La propuesta repite contenido reciente. Se necesita otro enfoque antes de publicarla.',
   CM_CREATIVE_TOPIC_MISMATCH:'El tema no corresponde al contenido oficial del curso.',
   CM_CALENDAR_SUPERSEDED:'Trabajo del calendario antiguo sustituido sin reenviarlo.',
   CM_STORAGE_FAILED:'Error al subir el flyer a Supabase; revisar conexión y permisos.',
   CM_PUBLICATION_PRICE_MISSING:'El catálogo requiere duración, inscripción y mensualidad verificadas para publicar.',
   CM_OFFICIAL_LOGO_MISSING:'Falta el logo oficial de INTECA requerido para publicar.',
   CM_PHOTO_PENDING:'Esperando la foto nueva que prepara el motor del CRM. Inicia el generador local para reanudar la publicación.',
   CM_PHOTO_WINDOW_MISSED:'El horario terminó sin una foto lista. La pieza no se publicó.',
   CM_UNBRANDED_MEDIA:'El archivo debe volver a generarse con la marca y los precios.',
   CM_MEDIA_ASSET_MISSING:'Falta una imagen o el logo en los archivos de Render.',
   CM_IMAGE_RENDER_FAILED:'Fallo al crear el JPEG.',
   CM_RENDER_FAILED:'Fallo en el generador multimedia del servidor.',
   CM_ACCOUNT_VERIFY_FAILED:'La conexión de la red social no pudo verificarse.',
   CM_PUBLISH_UNCERTAIN:'Resultado externo incierto; revisar la red antes de intentar otra vez.',
 };
 const currentJobs=data?.jobs||[],jobs=calendarView==='active'?currentJobs:(data?.historicalJobs||[]),visible=jobs.filter(j=>filter==='all'||j.state===filter);
 return <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-white">Lisa Parkerd · Community Manager</h2><p className="text-sm text-slate-300">INTECA · INTEQUITO protagonista · Calendario, guiones y publicación orgánica</p></div><span className="rounded-full bg-slate-800 px-3 py-1 text-sm text-cyan-300">{data?.settings.enabled?'Operación habilitada':'En pausa'}</span></div>
  {error&&<p role="alert" className="text-amber-300">{error}</p>}
  <div className="flex flex-wrap gap-2"><button disabled={busy||!data} onClick={()=>void act('settings',{enabled:!data?.settings.enabled})} className="rounded bg-blue-600 px-3 py-2 text-white">{data?.settings.enabled?'Pausar publicaciones':'Reanudar publicaciones'}</button><button disabled={busy} onClick={()=>void act('run')} className="rounded border border-slate-500 px-3 py-2 text-slate-100">Procesar siguiente publicación</button><button disabled={busy} onClick={()=>void load().catch(e=>setError(e.message))} className="rounded border border-slate-500 px-3 py-2 text-slate-100">Actualizar estado</button></div>
  <CourseCampaignControl campaign={data?.campaign||null} courses={data?.campaignCourses||[]} refresh={()=>load()}/>
  {!data?.campaign&&<div className="rounded-lg border border-cyan-700 bg-slate-800 p-3">
    <p className="font-semibold text-cyan-200">Curso fijo de la mañana · {data?.campaignMonth||'Mes actual'}</p>
    <p className="text-lg font-bold text-white">{data?.featuredCourse||'Consultando catálogo académico de INTECA…'}</p>
    <p className="text-xs text-slate-300">Publicación diaria a las 9:00 a. m. de Autorizaciones Médicas. A las 5:00 p. m., un flyer profesional de otro curso del catálogo, rotando sin repetir el mismo curso dos días seguidos. Todos con precios, temas verificados y WhatsApp.</p>
  </div>}
  <NativeFlyerPanel/>
  <div className="rounded-lg border border-slate-600 p-3 space-y-2">
    <p className="text-sm text-white font-semibold">Diagnóstico de publicación y almacenamiento</p>
    <div className="flex flex-wrap gap-2">
      <button disabled={diagnosing} onClick={()=>void diagnose()} className="rounded border border-slate-500 px-3 py-2 text-sm text-slate-100 disabled:opacity-50">Revisar configuración</button>
      <button disabled={diagnosing} onClick={()=>void diagnose(true)} className="rounded border border-cyan-500 px-3 py-2 text-sm text-cyan-200 disabled:opacity-50">Probar flyer y almacenamiento (sin publicar)</button>
    </div>
    {diagnostics&&<div className="text-xs text-slate-300 space-y-1">
      <p>Supabase Storage: {diagnostics.storageStatus} · Logo: {diagnostics.assets.logo?'Disponible':'Falta'} · Fotografías: {['callCenter','nursing','pharmacy'].every(k=>diagnostics.assets[k])?'Disponibles':'Faltan archivos'}</p>
      <p>Imagen oficial de INTEQUITO: {diagnostics.assets.intequitoOfficial?'Instalada':'No instalada (el flyer puede generarse con la marca de INTECA, sin inventar mascota)'}</p>
      <p>Renderizador de video FFmpeg: {diagnostics.assets.ffmpeg?'Disponible':'No encontrado'} · Destinos configurados: {Object.entries(diagnostics.channelsConfigured).map(([name,configured])=>name+': '+(configured?'sí':'no')).join(' · ')}</p>
    </div>}
    {diagnosticResult&&<p className="text-sm text-cyan-200">{diagnosticResult}</p>}
    <p className="text-xs text-slate-400">Los bloqueos históricos no indican su causa exacta porque el código anterior los agrupaba. La versión corregida registra si falló la cuenta, el renderizado, el almacenamiento o la publicación.</p>
  </div>
  <div className="rounded-lg border border-emerald-700 bg-slate-800 p-4 space-y-2">
    <p className="text-white font-semibold">{data?.campaign?'Calendario de la campaña de curso único':'Calendario maestro permanente'}</p>
    <p className="text-sm text-slate-300">{data?.campaign?'Solo se programan piezas de este curso dentro de la vigencia.':'El calendario general se renueva diariamente.'} Cada jornada: Facebook e Instagram, 2 diseños (09:00 y 17:00) y 8 reels (08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00 y 22:00). YouTube: 1 video normal a las 19:30 y 1 guion para video hablado de INTEQUITO a las 21:00. Zona horaria de República Dominicana.</p>
    <p className="text-sm text-amber-200">El video hablado de INTEQUITO queda agendado diariamente, pero no se publica automáticamente hasta contar con avatar oficial, voz, motor audiovisual disponible, controles de calidad y autorización del gasto del proveedor. Un guion no cuenta como video publicado.</p>
    <p className="text-xs text-slate-300">Publicación y resultados reales sujetos a conexión de las plataformas, Render y Supabase. Sin descuentos automáticos ni gastos en servicios de video no aprobados.</p>
  </div>
  <LocalVideoPanel calendar={currentJobs}/>
  <div className="rounded-xl border border-cyan-800 p-4 space-y-3">
    <h3 className="font-bold text-white">Estudio audiovisual INTEQUITO · HeyGen y Runway</h3>
    <p className="text-sm text-slate-300">Usa ambos proveedores por separado para el mismo guion, sin perder la identidad de INTEQUITO. HeyGen genera la presentación hablada con avatar oficial; Runway produce planos animados de 5 segundos. Combinar escenas requiere posproducción y aprobación.</p>
    <div className="grid gap-2 md:grid-cols-2">
      <div className="rounded bg-slate-800 p-3"><p className="font-semibold text-white">HeyGen · Avatar y diálogo</p><p className="text-sm text-slate-300">API: {provider?.providers.heygen.apiKeyConfigured?'Configurada':'Sin configurar'} · Avatar INTEQUITO: {provider?.providers.heygen.avatarConfigured?'Configurado':'Pendiente'} · Imagen oficial HeyGen: {provider?.providers.heygen.officialImageConfigured?'Importada':'Sin configurar'} · Voz española: {provider?.providers.heygen.voiceConfigured?'Configurada':'Pendiente'}</p><p className="text-xs text-amber-200">{provider?.providers.heygen.reason||'Listo para solicitar un video con aprobación.'}</p></div>
      <div className="rounded bg-slate-800 p-3"><p className="font-semibold text-white">Runway · Animación</p><p className="text-sm text-slate-300">API: {provider?.providers.runway.runwayConfigured?'Configurada':'Sin configurar'} · Imagen de INTEQUITO: {provider?.providers.runway.referencePresent?'Instalada':'Pendiente'} · Voz ElevenLabs (opcional): {provider?.providers.runway.elevenConfigured?'Configurada':'Pendiente'}</p><p className="text-xs text-amber-200">{provider?.providers.runway.reason||'Listo para solicitar un plano animado con aprobación.'}</p></div>
    </div>
    <label className="block text-sm text-slate-200">Motor para la próxima generación
      <select value={engine} onChange={e=>{setEngine(e.target.value as 'heygen'|'runway');setApprovedSpend(false);}} className="block mt-1 bg-slate-800 rounded p-2 w-full max-w-md">
        <option value="heygen">HeyGen · Avatar con labios y subtítulos</option>
        <option value="runway">Runway · Plano animado de 5 segundos</option>
      </select>
    </label>
    <label className="flex items-start gap-2 text-sm text-amber-100">
      <input type="checkbox" checked={approvedSpend} onChange={e=>setApprovedSpend(e.target.checked)} className="mt-1" />
      Autorizo iniciar manualmente una generación que puede consumir créditos de la cuenta seleccionada. No autorizo gasto automático recurrente.
    </label>
    <p className="text-xs text-slate-400">Registro persistente: {generationStorageReady?'Disponible':'Pendiente de aplicar migración en Supabase'}. Nunca se repite una generación de resultado incierto. La publicación requiere revisión de audio, logotipo, continuidad, ortografía, duración y derechos comerciales.</p>
  </div>
  <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{['published','queued','blocked','review_required'].map(s=><div key={s} className="rounded bg-slate-800 p-3"><p className="text-xs text-slate-300">{states[s]}</p><strong className="text-xl text-white">{currentJobs.filter(j=>j.state===s).length}</strong></div>)}</div>
  <div className="rounded-xl border border-cyan-800 p-4 space-y-3"><h3 className="font-bold text-white">Crecimiento de la comunidad</h3><p className="text-sm text-slate-300">Lisa alterna ganchos educativos, INTEQUITO y preguntas sobre los cursos con invitaciones a seguir, guardar, compartir y visitar el programa. Compara temas y formatos con las métricas recibidas, sin comprar seguidores ni fabricar interacciones. Las nuevas piezas aún sin producir usan esta estrategia.</p>
   <div className="overflow-x-auto"><table className="w-full text-left text-sm text-slate-200"><thead><tr>{['Red','Seguidores / suscriptores','Cambio observado','Vistas','Me gusta / reacciones','Comentarios','Compartidos'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{(data?.growth||[]).map(g=><tr key={g.channel} className="border-t border-slate-700"><td className="p-2">{g.channel}</td>{[g.followers,g.followersChange,g.views,g.likes,g.comments,g.shares].map((v,i)=><td key={i} className="p-2">{v===null?'No disponible':v.toLocaleString('es-DO')}</td>)}</tr>)}</tbody></table></div>
   <p className="text-xs text-slate-400">Muestra las últimas observaciones disponibles, no toda la cuenta histórica. Las vistas e interacciones se suman una sola vez por publicación observada. El cambio de seguidores compara las observaciones guardadas y no demuestra qué publicación lo causó; YouTube puede redondear suscriptores. Las visitas al sitio requieren analítica web conectada. Sin datos no se muestra un cero.</p>
   <p className="text-xs text-slate-300">Piezas a estudiar (interacciones observadas; no prueba causal de éxito): {(data?.growth||[]).flatMap(g=>(g.leaders||[]).map(l=>`${g.channel}: ${l.title} (${l.format}, ${l.interactions})`)).join(" · ")||"Aún no hay métricas suficientes."}</p>
   {(data?.growth||[]).map(g=><p key={g.channel} className="text-xs text-slate-300">{g.channel} · {g.observedPosts} piezas observadas · {g.checkedAt?new Date(g.checkedAt).toLocaleString('es-DO'):'Sin lectura todavía'} · {g.recommendation}</p>)}
  </div>
  <details className="rounded border border-slate-700 p-3"><summary className="cursor-pointer text-cyan-300">Funciones y límites verificados</summary><ul className="list-disc space-y-2 p-4 text-sm text-slate-300">{Object.entries(data?.capabilities||{}).map(([k,v])=><li key={k}>{k}: {String(v)}</li>)}</ul><p className="text-sm text-slate-300">Catálogo de Supabase antes de publicar. Las conexiones son las cuentas globales del dueño. No ejecuta gasto ni descuentos. Los MP4 llevan texto, imágenes y logo; no simulan docentes ni testimonios reales. Los horarios son hipótesis de prueba, no garantías de rendimiento.</p></details>
  <div className="flex gap-2"><button type="button" aria-pressed={calendarView==='active'} onClick={()=>setCalendarView('active')} className={'rounded px-3 py-2 text-sm '+(calendarView==='active'?'bg-cyan-700 text-white':'border border-slate-600 text-slate-200')}>Calendario vigente</button><button type="button" aria-pressed={calendarView==='history'} onClick={()=>setCalendarView('history')} className={'rounded px-3 py-2 text-sm '+(calendarView==='history'?'bg-cyan-700 text-white':'border border-slate-600 text-slate-200')}>Historial y calendarios antiguos</button></div>
  <p className="text-xs text-slate-300">{calendarView==='active'?'Piezas del calendario maestro actual, sin mezclar versiones anteriores. Vista de los próximos siete días y resultados recientes.':'Historial reciente conservado para auditoría. Las piezas antiguas no se republican automáticamente.'}</p>
  <label className="block text-sm text-slate-200">Filtrar calendario <select className="ml-2 rounded bg-slate-800 p-2" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Todos</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <div className="max-h-[800px] space-y-3 overflow-auto">{visible.slice(0,100).map(j=><article key={j.id} className="rounded-xl border border-slate-700 p-4 space-y-2"><div className="flex flex-wrap justify-between gap-2"><strong className="text-white">{j.channel} · {j.payload.kind} · {j.payload.pillar}</strong><span className="text-xs text-cyan-300">{j.state==='published'&&j.result?.delivery==='trial_non_followers'?'Prueba con no seguidores':j.state==='executing'&&j.result?.phase==='instagram_processing'?'Instagram está procesando':states[j.state]||j.state}</span></div><p className="text-xs text-slate-400">{new Date(j.scheduled_at).toLocaleString('es-DO',{timeZone:'America/Santo_Domingo'})} · Hora RD</p><h3 className="font-semibold text-slate-100">{j.payload.title}</h3>{j.payload.creative&&<p className="text-xs text-teal-200">{j.payload.creative.angle} · {j.payload.creative.topic}</p>}<details><summary className="cursor-pointer text-sm text-blue-300">Ver texto y guion</summary><p className="whitespace-pre-wrap text-sm text-slate-200">{j.payload.caption}</p>{j.payload.script&&<div className="mt-3 space-y-2"><p className="font-semibold text-cyan-200">Guion técnico · {j.payload.script.actor} · {j.payload.script.duration} s · {j.payload.script.format}</p>{j.payload.script.scenes.map((s,i)=><div className="rounded border border-slate-600 p-2" key={i}><p className="font-semibold">Escena {i+1} ({s.from}–{s.to} s) · {s.location}</p><p>Acción: {s.action}</p><p>Cámara: {s.camera}</p><p>Diálogo: {s.dialogue}</p><p>Subtítulos: {s.subtitle}</p><p>Sonido: {s.audio}</p></div>)}<p className="text-amber-200">Guion pendiente de producción: requiere avatar oficial de INTEQUITO, voz, sincronización labial, render MP4 y revisión. El guion no equivale a un video publicado.</p></div>}</details>{j.state==='brief'&&j.payload.script&&
    <div className="rounded border border-cyan-900 p-2 space-y-2">
      <button disabled={busy||!approvedSpend||!generationStorageReady||!(engine==='heygen'?provider?.providers.heygen.ready:provider?.providers.runway.renderReady)||generations.some(g=>g.job_id===j.id&&g.provider===engine)}
        onClick={()=>void generateVideo(j.id)}
        className="rounded bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-40">
        {generations.some(g=>g.job_id===j.id&&g.provider===engine)?'Generación ya solicitada':'Generar con '+(engine==='heygen'?'HeyGen':'Runway')}
      </button>
      {generations.filter(g=>g.job_id===j.id).map(g=><div key={g.id} className="text-xs text-slate-300">
        <span className="font-semibold text-cyan-200">{g.provider==='heygen'?'HeyGen':'Runway'}</span> · {g.state} · ID de producción: {g.provider_job_id||'Pendiente de conciliación'}
        <button disabled={busy||g.state!=='submitted'} onClick={()=>void checkGeneration(g.id)} className="ml-2 rounded border border-slate-500 px-2 py-1 text-xs text-slate-100 disabled:opacity-40">Consultar resultado</button>
        {typeof g.result.videoUrl==='string'&&<a href={g.result.videoUrl} target="_blank" rel="noreferrer" className="ml-2 text-blue-300 underline">Ver video para revisión</a>}{Array.isArray(g.result.output)&&typeof g.result.output[0]==='string'&&g.result.output[0].startsWith('https://')&&<a href={g.result.output[0]} target="_blank" rel="noreferrer" className="ml-2 text-blue-300 underline">Ver clip Runway para revisión</a>}
      </div>)}
    </div>}{j.media_url&&(['short','promo_video','avatar_video'].includes(j.payload.kind)?<video controls preload="none" src={j.media_url} className="max-h-96 rounded"/>:<img loading="lazy" src={j.media_url} alt={j.payload.courseTitle} className="max-h-96 rounded"/>)}{j.result.id&&<p className="break-all text-xs text-slate-300">ID del proveedor: {j.result.id}</p>}{j.result.url&&<a className="block text-blue-300 underline" href={j.result.url} target="_blank" rel="noreferrer">Ver publicación en la plataforma</a>}{data?.observations?.find(o=>o.job_id===j.id)&&<details><summary className="text-sm text-cyan-300">Últimas métricas observadas</summary><pre className="whitespace-pre-wrap text-xs text-slate-300">{JSON.stringify(data.observations.find(o=>o.job_id===j.id),null,2)}</pre></details>}{j.last_error&&<p className="text-xs text-amber-300">{j.last_error} · {errorExplanations[j.last_error]||'Revisar diagnóstico y conexiones.'}</p>}{j.state==='blocked'&&j.payload.editorialDate&&<button disabled={busy} onClick={()=>void act(`jobs/${j.id}/retry`)} className="rounded border border-slate-500 px-3 py-2 text-sm text-white">Reintentar tras corregir el bloqueo</button>}</article>)}</div>
  <p className="text-xs text-slate-400">Mostrando {Math.min(100,visible.length)} de {visible.length} trabajos de la ventana reciente y futura. Las consultas y matrículas se gestionan en Ventas, WhatsApp y Matrícula. El chat de Lisa conserva la conversación y permite coordinar tareas con Marketing.</p>
 </section>;
}
