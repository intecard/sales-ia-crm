import {brandedMediaKey, brandedMediaMatches, publicationVideo} from './community-publication-assets.ts';
import {diversifyPlan} from './community-editorial-history.ts';
import {repeatedEditorial} from './community-editorial.ts';
import {officialCourseEditorial} from './community-course-topics.ts';
import { growthSummary } from './community-growth.ts';
import type { CatalogStore } from './whatsapp-catalog.ts';
import { hasDiscount, hasUnlistedPrice } from './advertising-agent.ts';
import { makeContent, planMonth, rdDay, sha, COMMUNITY_ROLLING_HORIZON_DAYS, COURSE_CAMPAIGN_HORIZON_DAYS, COMMUNITY_SCHEDULE_MODE, contentHash, communityPublicCopy, SOCIAL_CHANNELS, type SocialChannel, type CommunityPayload } from './community-plan.ts';
import { renderCommunityVideo, storeCommunityAsset } from './community-media.ts';
import type { NativeFlyerEngine } from './native-flyer-engine.ts';
import type {CloudCommunityStudio} from './community-cloud-studio.ts';
import { isPublishableFlyer, flyerOffer } from './community-flyer-offer.ts';
import {courseFamily} from './community-course-topics.ts';
import type { CommunityPublisher } from './community-publisher.ts';
import {allowsCampaignPiece,campaignIsOpen,type CourseCampaign} from './course-campaign.ts';
type Store={request:(r:string,m?:string,b?:unknown)=>Promise<any>};
export type CommunityJob={id:string;slot:string;channel:SocialChannel;state:string;scheduled_at:string;payload:CommunityPayload;content_hash:string;media_url:string|null;result:any;last_error:string|null;updated_at:string};
/** Allow a modest 2-hour delivery window for each of the 9am and 5pm
 * flyers when Render Free is waking. NEVER mass-post the morning job at night
 * or replay flyers from previous local dates.
 */
export function shouldMissCampaignSlot(row:Pick<CommunityJob,'scheduled_at'|'payload'>,now:Date):boolean{
  const at=Date.parse(row.scheduled_at);
  if(!Number.isFinite(at))return true;
  if(row.payload.kind==='flyer')return rdDay(new Date(at))!==rdDay(now)||now.getTime()-at>2*60*60_000;
  return now.getTime()-at>90*60_000;
}
/** Only the canonical v8 editorial flyer, auto-rendered MP4 and 21:00 avatar brief
 * belong to the current schedule. Older jobs stay auditable, never resurrected.
 */
export function isCurrentCommunityJob(row:Pick<CommunityJob,'slot'|'payload'>):boolean {
  return row.slot.startsWith('v6:') && row.slot.endsWith(':editorial-v8') && row.payload.creative?.version==='v8' && (
    (row.payload.kind==='flyer' && row.slot.includes(':flyer:')) ||
    (row.payload.kind==='short' && row.slot.includes(':short:') && row.slot.includes(':autorender-20261029')) ||
    (row.payload.kind==='promo_video' && row.slot.includes(':promo_video:') && row.slot.includes(':autorender-20261029')) ||
    (row.payload.kind==='avatar_video' && row.slot.includes(':avatar_video:') && row.slot.includes(':avatar-brief-20261030'))
  );
}
export class CommunityManager {
  private running=false;
  constructor(private store:Store,private catalog:Pick<CatalogStore,'get'>,private publisher:Pick<CommunityPublisher,'destination'|'verify'|'publish'|'metrics'>&Partial<Pick<CommunityPublisher,'resumeInstagram'>>, private nativeFlyers?:Pick<NativeFlyerEngine,'media'|'videoPhotoKey'|'readVideoPhoto'>,private cloud?:Pick<CloudCommunityStudio,'source'|'compose'>,private campaign?:()=>Promise<CourseCampaign|null>){}
  private async checkCampaign(row:CommunityJob){
    if(this.campaign&&!allowsCampaignPiece(await this.campaign(),row.payload))throw Error('CM_CAMPAIGN_SUPERSEDED');
  }
  async settings(){return (await this.store.request('crm_community_settings?id=eq.inteca&limit=1'))[0];}
  async snapshot(){
    // Display due/next works first instead of hiding them behind years of old archived jobs.
    const since=new Date(Date.now()-24*60*60*1000).toISOString();
    const visibleUntil=new Date(Date.now()+7*24*60*60*1000).toISOString();
    const [upcoming,recent,settings,observations,catalog,campaign]=await Promise.all([
      this.store.request(`crm_community_jobs?slot=like.*:editorial-v8&scheduled_at=gte.${encodeURIComponent(since)}&scheduled_at=lte.${encodeURIComponent(visibleUntil)}&order=scheduled_at.asc&limit=650`),
      this.store.request('crm_community_jobs?state=in.(published,blocked,review_required,missed)&order=updated_at.desc&limit=120'),
      this.settings(),
      this.store.request('crm_community_observations?order=checked_at.desc&limit=100'),
      this.catalog.get(),
      this.campaign?.()||null,
    ]);
    const all=[...new Map(([] as CommunityJob[]).concat(upcoming,recent).map(j=>[j.id,j])).values()];
    const matches=(j:CommunityJob)=>isCurrentCommunityJob(j)&&(!campaign||j.payload.courseCampaign?.id===campaign.id);
    const jobs:Array<CommunityJob>=all.filter(matches)
      .sort((a,b)=>Date.parse(a.scheduled_at)-Date.parse(b.scheduled_at));
    const historicalJobs=all.filter(j=>!matches(j))
      .sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at)).slice(0,100);
    const day=rdDay(new Date());
    return {
      settings,jobs,historicalJobs,observations,growth:growthSummary(jobs,observations),
      schedule:{mode:COMMUNITY_SCHEDULE_MODE,endsAt:null,horizonDays:campaign?COURSE_CAMPAIGN_HORIZON_DAYS:COMMUNITY_ROLLING_HORIZON_DAYS,
        dailyJobs:22, standardYouTubeVideos:1, avatarYouTubeBriefs:1,
        avatarAutomaticPublishing:false, localTimeZone:'America/Santo_Domingo'},
      featuredCourse:campaign?.course_title||(catalog?catalog.courses.find(c=>courseFamily(c.title)==='authorizations')?.title||null:null),
      campaign:campaign||null,
      campaignCourses:catalog?.courses.map(c=>c.title)||[],
      campaignMonth:day.slice(0,7),
      totalCatalogCourses:catalog?.courses.length||0,
      scope:'org_inteca_main',
      capabilities:{
        flyers:'El CRM compone en el servidor con logo, imagen del curso, inscripción y mensualidad. Usa una sesión fotográfica aprobada del banco institucional cuando no hay una imagen nueva.',
        verticalVideo:'Hasta 8 reels diarios por red, con escenas del curso y logo de INTECA. Un reel diario de Instagram prueba primero con no seguidores; Meta decide si amplía su distribución.',
        stories:'Calendario continuo sin caducidad: 1 post, 1 imagen y 8 reels al día en Facebook e Instagram; 1 video estándar en YouTube y 1 guion de INTEQUITO a las 21:00, pendiente de producción profesional',
        longVideo:'1 MP4 fotográfico diario en YouTube compuesto en el servidor, y un guion separado para INTEQUITO hablando, pendiente de producción profesional.',
        communityReplies:'Ganchos y CTA al 809-643-5502; moderación y respuestas públicas requieren permisos',
        paidPromotion:'Solo propuestas; presupuesto y descuentos requieren aprobación',
        monthlyRotation:'Curso fijo de Autorizaciones Médicas por la mañana y alternancia sin repeticiones consecutivas de los otros programas por la tarde',
        growth:'Ganchos educativos, preguntas, seguidores y conversaciones reales, sin interacciones artificiales',
        metrics:'Métricas disponibles de Facebook, Instagram y YouTube, sin estimar valores inexistentes',
        continuousOperation:'Sin fecha final: la ventana de 30 días se renueva diariamente mientras el CRM y el scheduler sigan operativos. Render, proveedores y credenciales pueden interrumpir entregas puntuales',
        diagnostics:'Registrar el paso de fallo (cuenta, render, storage o API) en lugar de error genérico',
      }
    };
  }
  async observe(){
    if(this.running)return;
    try{const s=await this.settings();if(!s?.enabled||s.metrics_checked_at&&Date.now()-Date.parse(s.metrics_checked_at)<12*3600000)return;
      const posts:CommunityJob[]=await this.store.request('crm_community_jobs?state=eq.published&order=scheduled_at.desc&limit=20');
      if(!posts.length)return;
      await this.store.request('crm_community_settings?id=eq.inteca','PATCH',{metrics_checked_at:new Date().toISOString()});
      for(const post of posts){if(!post.result.id)continue;try{const metrics=await this.publisher.metrics(post.channel,post.result.id);await this.store.request('crm_community_observations','POST',{job_id:post.id,metrics,recommendation:post.payload.caption.includes('Sigue a INTECA')?'Medir la evolución de seguidores sin atribuirla automáticamente a esta publicación.':'Comparar vistas e interacciones con otras piezas del mismo formato y tiempo publicado; probar otro gancho antes de proponer pauta.'});}catch{/* Missing metrics stay unavailable; never fabricate zeroes. */}}
    }catch{/* Observation failures cannot trigger external writes. */}
  }
  async setEnabled(enabled:boolean){return this.store.request('crm_community_settings?id=eq.inteca','PATCH',{enabled,updated_at:new Date().toISOString()});}
  async plan(){
    const settings=await this.settings();if(!settings)throw Error('CM_SETTINGS');
    const catalog=await this.catalog.get();if(!catalog)throw Error('CM_CATALOG');
    const now=new Date(),today=rdDay(now),campaign=await this.campaign?.();
    if(campaign&&!campaignIsOpen(campaign,today))return;
    // The v8 RPC must be installed before replacing queued legacy pieces.
    let record:any;
    try{record=(await this.store.request('crm_community_calendar_state?id=eq.inteca&limit=1'))?.[0];}
    catch{if(settings.plan_started_at)return;throw Error('CM_CALENDAR_MIGRATION_MISSING');}
    if(!record)throw Error('CM_CALENDAR_MIGRATION_MISSING');
    // A calendar is complete only when today's second (speaking avatar) slot exists.
    // Require the v8 marker and the daily avatar brief before considering renewal complete.
    if(record.last_planned_day===today&&record.catalog_hash===catalog.hash&&record.creative_version==='v8'){
      const avatarRows=await this.store.request(
        `crm_community_jobs?slot=like.${encodeURIComponent('v6:'+today+':avatar_video:*:editorial-v8')}${campaign?'&payload->courseCampaign->>id=eq.'+campaign.id:''}&select=id&limit=1`
      );
      if(avatarRows?.length)return;
    }
    const destinations=Object.fromEntries(SOCIAL_CHANNELS.map(c=>[c,this.publisher.destination(c)]));
    const autoVideo=process.env.CM_AUTOPUBLISH_RENDERED_VIDEOS==='true';
    const since=new Date(now.getTime()-7*86400000).toISOString();
    const until=new Date(now.getTime()+(campaign?COURSE_CAMPAIGN_HORIZON_DAYS+1:31)*86400000).toISOString();
    const history=await this.store.request(`crm_community_jobs?or=(slot.like.*:editorial-v8,and(slot.like.*:editorial-v7,state.in.(published,uploaded_private,preparing,executing,review_required)))&scheduled_at=gte.${encodeURIComponent(since)}&scheduled_at=lte.${encodeURIComponent(until)}&order=scheduled_at.asc&limit=1000`);
    const jobs=diversifyPlan(planMonth(catalog,today,campaign),history,catalog).map(item=>{
      const incomplete=item.payload.kind==='flyer'&&
        (!item.payload.flyerOffer||!isPublishableFlyer(item.payload.flyerOffer));
      return {
        slot:item.slot,channel:item.channel,scheduled_at:item.scheduled_at,payload:item.payload,
        state:item.repetitionBlocked||incomplete?'blocked':
          (item.payload.kind==='long_brief'||item.payload.kind==='avatar_video')?'brief':
          (item.payload.kind==='short'||item.payload.kind==='promo_video')&&!autoVideo?'brief':
          (item.payload.kind==='flyer'||item.payload.kind==='short'||item.payload.kind==='promo_video')?
            (Date.parse(item.scheduled_at)>now.getTime()?'queued':
              shouldMissCampaignSlot(item,now)?'missed':'queued'):
          new Date(item.scheduled_at)<now?'missed':'queued',
        ...(item.repetitionBlocked?{last_error:'CM_CREATIVE_TOO_SIMILAR'}:incomplete?{last_error:'CM_FLYER_PRICE_OR_CONTENT_MISSING'}:{}),
        content_hash:contentHash(item.payload),
      };
    });
    if(!jobs.length)return;
    console.info('community_calendar_roll_request',JSON.stringify({
      day:today,planned:jobs.length,avatarPlanned:jobs.filter(j=>j.payload.kind==='avatar_video').length
    }));
    const inserted=await this.store.request(this.campaign?'rpc/crm_community_roll_course_campaign':'rpc/crm_community_roll_plan_v8','POST',{
      p_jobs:jobs,p_destinations:destinations,p_day:today,p_catalog_hash:catalog.hash,
      ...(this.campaign?{p_campaign_id:campaign?.id||null}:{}),
    });
    console.info('community_calendar_roll_result',JSON.stringify({day:today,inserted}));
  }
  async retry(id:string){
    // Unknown external outcomes must be reconciled manually, never automatically republished.
    const rows=await this.store.request(`crm_community_jobs?id=eq.${id}&state=eq.blocked`);
    if(!rows.length)throw Error('CM_STATE');
    const candidate=rows[0] as CommunityJob;
    await this.checkCampaign(candidate);
    if(!isCurrentCommunityJob(candidate)||candidate.result?.id||candidate.result?.containerId)
      throw Error('CM_LEGACY_OR_UNCERTAIN');
    if(shouldMissCampaignSlot(candidate,new Date()))
      throw Error('CM_SLOT_MISSED');
    const settings=await this.settings();if(!settings.enabled)throw Error('CM_PAUSED');
    await this.store.request(`crm_community_jobs?id=eq.${id}&state=eq.blocked`,'PATCH',{state:'queued',last_error:null,scheduled_at:new Date().toISOString(),updated_at:new Date().toISOString()});
  }
  private async resumeInstagramJobs(settings:{enabled:boolean;destinations?:Record<string,string>}){
    if(!this.publisher.resumeInstagram)return;
    const pending='state=eq.executing&channel=eq.instagram&result->>phase=eq.instagram_processing';
    const rows:CommunityJob[]=await this.store.request(
      `crm_community_jobs?${pending}&order=scheduled_at.asc&limit=4`
    );
    for(const row of rows){
      const containerId=String(row.result?.containerId||'');
      let claimed=false;
      try{
        if(!isCurrentCommunityJob(row)||!/^\d{1,40}$/.test(containerId)||
           contentHash(row.payload)!==row.content_hash)throw Error('CM_EXTERNAL_UNKNOWN');
        await this.checkCampaign(row);
        if(shouldMissCampaignSlot(row,new Date())||Date.now()-Date.parse(row.updated_at)>5*60_000)
          throw Error('CM_PROCESSING_WINDOW_MISSED');
        const current=await this.settings();
        if(!current?.enabled||!settings.destinations?.instagram||
           current.destinations?.instagram!==settings.destinations.instagram||
           this.publisher.destination('instagram')!==settings.destinations.instagram)
          throw Error('CM_DESTINATION_CHANGED');
        const catalog=await this.catalog.get();
        if(!catalog||catalog.hash!==row.payload.catalogHash)throw Error('CM_CATALOG_CHANGED');
        const done=await this.publisher.resumeInstagram(containerId,async()=>{
          await this.checkCampaign(row);
          // The only successful claim changes the phase before POST media_publish.
          // Worker restarts or another instance cannot send it twice.
          const locked=await this.store.request(
            `crm_community_jobs?id=eq.${row.id}&${pending}&result->>containerId=eq.${containerId}`,'PATCH',
            {result:{containerId,phase:'instagram_publishing',trial:row.result?.trial===true,...(row.result?.trialRejected?{trialRejected:row.result.trialRejected}:{})},updated_at:new Date().toISOString()});
          claimed=locked.length===1;
          if(claimed)await this.checkCampaign(row);
          return claimed;
        });
        if(done?.state==='published'&&claimed)
          await this.store.request(
            `crm_community_jobs?id=eq.${row.id}&state=eq.executing&result->>phase=eq.instagram_publishing`,'PATCH',
            {state:'published',result:{...done,...(row.result?.trial===true?{delivery:'trial_non_followers'}:row.result?.trialRejected?{delivery:'standard_after_trial_rejection',trialRejected:row.result.trialRejected}:{})},last_error:null,updated_at:new Date().toISOString()});
      }catch(e){
        const reason=e instanceof Error&&/^CM_[A-Z_0-9]+$/.test(e.message)?e.message:'CM_INSTAGRAM_STATUS_UNAVAILABLE';
        // A read-only temporary provider error can resolve on the next scheduled poll.
        if(!claimed && (/^CM_PROVIDER_(429|5\d{2})$/.test(reason)||reason==='CM_INSTAGRAM_STATUS_UNAVAILABLE'))continue;
        const phase=claimed?'instagram_publishing':'instagram_processing';
        await this.store.request(`crm_community_jobs?id=eq.${row.id}&state=eq.executing&result->>phase=eq.${phase}`,'PATCH',
          {state:'review_required',last_error:reason,updated_at:new Date().toISOString()}).catch(()=>{});
      }
    }
  }
  async tick(){
    if(this.running)return;this.running=true;
    try{
      let settings=await this.settings();if(!settings?.enabled)return;
      await this.plan();settings=await this.settings();
      // Crash recovery retains an uncertain outcome for human reconciliation.
      await this.store.request(`crm_community_jobs?state=in.(preparing,executing)&or=(result->>phase.is.null,result->>phase.neq.instagram_processing)&updated_at=lt.${encodeURIComponent(new Date(Date.now()-10*60_000).toISOString())}`,'PATCH',{state:'review_required',last_error:'CM_INTERRUPTED_REVIEW',updated_at:new Date().toISOString()});
      await this.resumeInstagramJobs(settings).catch(()=>{});
      const now=new Date().toISOString();
      // Pending photos go after untried pieces. Include a full day's cross-channel schedule
      // so a photo batch waiting for the local worker cannot starve ready material.
      const rows:CommunityJob[]=await this.store.request(`crm_community_jobs?state=eq.queued&scheduled_at=lte.${encodeURIComponent(now)}&order=last_error.asc.nullsfirst,scheduled_at.asc,id.asc&limit=64`);
      for(const row of rows){
        let phase='validate';
        // For a daily flyer, preserve the opportunity to publish later on the SAME
        // Dominican calendar day after Render Free wakes up. Never flood past days.
        if(shouldMissCampaignSlot(row,new Date())){
          const reason=row.last_error==='CM_PHOTO_PENDING'?'CM_PHOTO_WINDOW_MISSED':'CM_SLOT_MISSED';
          await this.update(row.id,{state:'missed',last_error:reason});
          continue;
        }
        let claimed=false,external=false;
        try{
          if(!isCurrentCommunityJob(row))throw Error('CM_LEGACY_OR_UNCERTAIN');
          await this.checkCampaign(row);
          if(!SOCIAL_CHANNELS.includes(row.channel))throw Error('CM_CHANNEL');
          if(!settings.destinations?.[row.channel]||settings.destinations[row.channel]!==this.publisher.destination(row.channel))throw Error('CM_DESTINATION_CHANGED');
          const catalog=await this.catalog.get();if(!catalog||catalog.hash!==row.payload.catalogHash)throw Error('CM_CATALOG_CHANGED');
          const course=catalog.courses.find(c=>c.title===row.payload.courseTitle);
          if(!course||contentHash(row.payload)!==row.content_hash||hasDiscount(communityPublicCopy(row.payload))||hasUnlistedPrice(communityPublicCopy(row.payload),course.investment))throw Error('CM_CONTENT_REVIEW');
          const publicationOffer=flyerOffer(course,row.payload.editorialDate||rdDay(new Date(row.scheduled_at)),
            row.payload.editorialSlot==='afternoon'?1:0);
          if(!isPublishableFlyer(publicationOffer))throw Error('CM_PUBLICATION_PRICE_MISSING');
          const publication:CommunityPayload={...row.payload,flyerOffer:publicationOffer};
          if(row.payload.kind==='flyer'){
            const slot=row.payload.editorialSlot;
            const type=courseFamily(course.title);
            if(!row.slot.startsWith('v6:')||!slot||
               (!row.payload.courseCampaign&&((slot==='morning'&&type!=='authorizations')||
               (slot==='afternoon'&&type==='authorizations')))||
               !row.payload.flyerOffer||!isPublishableFlyer(row.payload.flyerOffer))
               throw Error('CM_FLYER_COURSE_MISMATCH');
            const expected=publicationOffer;
            const actual=row.payload.flyerOffer;
            if(actual.course!==course.title||actual.family!==expected.family||
               actual.focus!==expected.focus||actual.hook!==expected.hook||
               actual.registration!==expected.registration||actual.monthly!==expected.monthly||
               actual.duration!==expected.duration||
               JSON.stringify(actual.benefits)!==JSON.stringify(expected.benefits))
               throw Error('CM_FLYER_COURSE_MISMATCH');
          }
          if(!row.payload.creative||!officialCourseEditorial(course).topics.some(t=>t.label===row.payload.creative!.topic))
            throw Error('CM_CREATIVE_TOPIC_MISMATCH');
          const recent:CommunityJob[]=await this.store.request(`crm_community_jobs?channel=eq.${row.channel}&state=in.(published,uploaded_private,preparing,executing,review_required)&scheduled_at=gte.${encodeURIComponent(new Date(Date.now()-7*86400000).toISOString())}&order=scheduled_at.desc&limit=100`);
          const retryOf = row.channel==='instagram'&&row.result?.phase==='retry_rejected_instagram_create'
            ?row.result.recoveryOf:null;
          const creatives=recent.filter(p=>p.id!==row.id&&p.payload.creative&&!(
            p.id===retryOf&&p.state==='review_required'&&p.last_error==='CM_PROVIDER_400'&&
            p.channel===row.channel&&p.content_hash===row.content_hash&&p.payload.assetKey===row.payload.assetKey&&
            !p.result?.id&&!p.result?.containerId)).map(p=>p.payload.creative!);
          if(repeatedEditorial(row.payload.creative,creatives)||creatives[0]?.layout===row.payload.creative.layout)
            throw Error('CM_CREATIVE_TOO_SIMILAR');
          // Avatar scripts are never substituted by slideshow MP4s or sent to a paid provider automatically.
          if(row.payload.kind==='avatar_video')throw Error('CM_AVATAR_REQUIRES_PROFESSIONAL_RENDER');
          // Explicit opt-in is required before any autonomous local video is published.
          if(['short','promo_video'].includes(row.payload.kind)&&process.env.CM_AUTOPUBLISH_RENDERED_VIDEOS!=='true')throw Error('CM_VIDEO_AUTOPUBLISH_DISABLED');
          // Prefer a new approved photo. Compose from course-matched stock in the
          // CRM when a generation worker is offline.
          const video=publicationVideo(publication);
          let readyMedia:string|null=null;
          const videoPhoto = video ? await this.nativeFlyers?.videoPhotoKey(publication,row.scheduled_at) : null;
          // Only reuse a video composed from the exact generated photo. Cached
          // files from the old backup library must never count as new photos.
          const videoKey = videoPhoto ? brandedMediaKey(publication,'native-photo:'+videoPhoto) : null;
          const matchesVideo=(url:string|null)=>Boolean(videoKey&&brandedMediaMatches(publication,url)&&url?.endsWith('/'+videoKey+'.mp4'));
          if(videoKey){
            if(matchesVideo(row.media_url)) readyMedia=row.media_url;
            else {
              const siblings:Pick<CommunityJob,'media_url'>[]=await this.store.request(
                `crm_community_jobs?payload->>assetKey=eq.${row.payload.assetKey}&media_url=not.is.null&select=media_url&limit=8`);
              readyMedia=siblings.find(s=>matchesVideo(s.media_url))?.media_url||null;
            }
          } else if(publication.kind==='flyer'){
            const native=await this.nativeFlyers?.media(publication,row.scheduled_at);
            if(brandedMediaMatches(publication,native))readyMedia=native??null;
          }
          let cloudSource:Awaited<ReturnType<CloudCommunityStudio['source']>>=null;
          if(!readyMedia&&!videoKey&&this.cloud){
            cloudSource=await this.cloud.source(publication,rdDay(new Date(row.scheduled_at)),row.slot);
            if(cloudSource){
              const ending='/'+cloudSource.key+(video?'.mp4':'.jpg');
              const matches=(url:string|null)=>brandedMediaMatches(publication,url)&&url!.endsWith(ending);
              if(matches(row.media_url))readyMedia=row.media_url;
              else {
                const siblings:Pick<CommunityJob,'media_url'>[]=await this.store.request(
                  `crm_community_jobs?payload->>assetKey=eq.${row.payload.assetKey}&media_url=not.is.null&select=media_url&limit=8`);
                readyMedia=siblings.find(s=>matches(s.media_url))?.media_url||null;
              }
            }
          }
          if(!readyMedia&&!videoKey&&!cloudSource){
            if(row.last_error!=='CM_PHOTO_PENDING')await this.store.request(
              `crm_community_jobs?id=eq.${row.id}&state=eq.queued`,'PATCH',{last_error:'CM_PHOTO_PENDING'});
            continue;
          }
          // Identity must be valid before generating or sending anything to this channel.
          phase='verify';
          await this.publisher.verify(row.channel);
          const locks=await this.store.request(`crm_community_jobs?id=eq.${row.id}&state=eq.queued`,'PATCH',{state:'preparing',updated_at:new Date().toISOString()});if(!locks.length)continue;claimed=true;
          // Preserve the reviewed payload exactly. Earlier automatic
          // rewrites could silently reset afternoon variant 1 to morning 0
          // because slot.split(':')[2] is the literal kind, not the variant.
          // Every change of catalog or contents requires a new immutable piece.
          phase='render';
          let mediaUrl=readyMedia;
          if(!mediaUrl){
            if(cloudSource&&this.cloud)mediaUrl=await this.cloud.compose(publication,cloudSource);
            else {
              if(!videoPhoto||!videoKey||!this.nativeFlyers)throw Error('CM_PHOTO_PENDING');
              const bytes=await renderCommunityVideo(publication,await this.nativeFlyers.readVideoPhoto(videoPhoto));
              phase='storage';
              mediaUrl=await storeCommunityAsset(videoKey,bytes,true);
            }
          }
          if(mediaUrl!==row.media_url)await this.update(row.id,{media_url:mediaUrl});
          const active=await this.settings();if(!active.enabled||sha(active.destinations)!==sha(settings.destinations))throw Error('CM_PAUSED');
          const fresh=await this.catalog.get();if(fresh?.hash!==row.payload.catalogHash)throw Error('CM_CATALOG_CHANGED');
          await this.checkCampaign(row);
          phase='publish';
          if(this.campaign){
            const sent=await this.store.request(`crm_community_jobs?id=eq.${row.id}&state=eq.preparing`,'PATCH',{state:'executing',updated_at:new Date().toISOString()});
            if(sent.length!==1)continue;
          }else await this.update(row.id,{state:'executing'});
          external=true;
          const result=await this.publisher.publish(row.channel,publication,mediaUrl!,async (id,flags)=>{
            await this.update(row.id,{result:{containerId:id,...(row.channel==='instagram'?{phase:'instagram_processing',trial:flags?.trial===true,...(flags?.trialRejected?{trialRejected:flags.trialRejected}:{})}:{})},last_error:null});
          },()=>this.checkCampaign(row));
          if(result.state!=='processing')await this.update(row.id,{state:result.state,result,last_error:null});
        }catch(e){
          const raw=e instanceof Error?e.message:'';
          const reason=/^CM_[A-Z_0-9]+$/.test(raw)?raw:
            (e&&typeof e==='object'&&'code' in e&&(e as any).code==='ENOENT')?'CM_MEDIA_ASSET_MISSING':
            phase==='verify'?'CM_ACCOUNT_VERIFY_FAILED':
            phase==='render'?'CM_RENDER_FAILED':
            phase==='storage'?'CM_STORAGE_FAILED':
            phase==='publish'?'CM_PUBLISH_UNCERTAIN':'CM_VALIDATION_FAILED';
          // Safe diagnostic codes/phase only; never log tokens or arbitrary upstream error bodies.
          console.warn('community_manager_job_failed',JSON.stringify({jobId:row.id,channel:row.channel,phase,reason,uncertainExternalOutcome:external}));
          await this.store.request(`crm_community_jobs?id=eq.${row.id}&state=in.(${external?'executing':claimed?'preparing':'queued'})`,'PATCH',{
            state:external?'review_required':'blocked',last_error:reason,updated_at:new Date().toISOString(),
          }).catch(()=>{});
        }
        // At most one externally eligible job per tick; blocked channels do not stop others.
        if(claimed)break;
      }
    }catch(e){
      const reason=e instanceof Error&&/^CM_[A-Z0-9_]+$/.test(e.message)?e.message:'CM_TICK_FAILED';
      console.warn('community_calendar_tick_failed',JSON.stringify({reason}));
    }
    finally{this.running=false;}
  }
  private update(id:string,value:Record<string,unknown>){return this.store.request(`crm_community_jobs?id=eq.${id}`,'PATCH',{...value,updated_at:new Date().toISOString()});}
}
