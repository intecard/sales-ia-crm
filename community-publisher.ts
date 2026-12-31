import {campaignCohortText} from './course-campaign.ts';
import { openingReelText } from './community-publication-art.ts';
import {brandedMediaMatches} from './community-publication-assets.ts';
import {isPublishableFlyer} from './community-flyer-offer.ts';
import type { AdvertisingAgent } from './advertising-agent.ts';
import type { SocialChannel, CommunityPayload } from './community-plan.ts';
export type PublicationResult =
  | { state: 'published' | 'uploaded_private'; id: string; url: string | null }
  | { state: 'processing'; containerId: string };
type TrialRejection = { code: number; subcode?: number };
type SaveContainer = (id: string, flags?: { trial: boolean; trialRejected?: TrialRejection }) => Promise<void>;
class CommunityProviderError extends Error {
 constructor(readonly http:number,readonly graph?:TrialRejection){super(`CM_PROVIDER_${http}`);}
}

export function targetsNonFollowersFirst(p: Pick<CommunityPayload,'kind'|'editorialDate'|'designSeed'>) {
  if (p.kind!=='short'||!p.editorialDate||!/^\d{4}-\d{2}-\d{2}$/.test(p.editorialDate))return false;
  // One test among eight Reels, leaving the rest on normal public distribution.
  const day = Number(p.editorialDate.slice(8,10));
  return day >= 1 && day <= 31 && p.designSeed===day*37+4*111;
}

export class CommunityPublisher {
  constructor(private ads:AdvertisingAgent,private env=process.env,private fetcher:typeof fetch=fetch){}
  destination(channel:SocialChannel){return this.env[channel==='facebook'?'META_PAGE_ID':channel==='instagram'?'INSTAGRAM_BUSINESS_ACCOUNT_ID':'YOUTUBE_CHANNEL_ID']?.trim()||'';}
  async verify(channel:SocialChannel){return this.ads.verify(channel);}
  async metrics(channel:SocialChannel,id:string){
    if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id))throw Error('CM_ID');
    const count=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
    if(channel==='instagram'){
      const [d,account,insights]=await Promise.all([
        this.graph(`${id}?fields=like_count,comments_count`),
        this.graph(`${this.destination(channel)}?fields=followers_count`).catch(()=>({})),
        this.graph(`${id}/insights?metric=views,reach,shares`).catch(()=>({})),
      ]);
      const insight=(name:string)=>{
        const item=Array.isArray(insights.data)?insights.data.find((v:any)=>v.name===name):null;
        return count(item?.total_value?.value??item?.values?.at(-1)?.value);
      };
      return {likes:count(d.like_count),comments:count(d.comments_count),followers:count(account.followers_count),
        views:insight('views'),reach:insight('reach'),shares:insight('shares'),websiteVisits:null,conversions:null};
    }
    if(channel==='facebook'){
      const d=await this.graph(`${id}?fields=shares,reactions.limit(0).summary(true),comments.limit(0).summary(true)`);
      const account=await this.graph(`${this.destination(channel)}?fields=followers_count`).catch(()=>({}));
      return {shares:count(d.shares?.count),reactions:count(d.reactions?.summary?.total_count),comments:count(d.comments?.summary?.total_count),followers:count(account.followers_count),views:null,reach:null,websiteVisits:null,conversions:null};
    }
    try{
      const t=await this.youtubeToken();
      const headers={Authorization:`Bearer ${t}`};
      const d=await this.json(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(id)}`,{headers});
      const video=d.items?.find((item:any)=>item.id===id&&item.snippet?.channelId===this.destination(channel));
      if(!video)throw Error('CM_DESTINATION_CHANGED');
      const c=await this.json(`https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${encodeURIComponent(this.destination(channel))}`,{headers}).catch(()=>({}));
      const account=c.items?.find((item:any)=>item.id===this.destination(channel));
      return {views:count(video.statistics?.viewCount),likes:count(video.statistics?.likeCount),comments:count(video.statistics?.commentCount),followers:account?.statistics?.hiddenSubscriberCount?null:count(account?.statistics?.subscriberCount),followersApproximate:true,reach:null,websiteVisits:null,conversions:null};
    }catch{return {views:null,likes:null,comments:null,followers:null,reach:null,websiteVisits:null,conversions:null,note:'Estadísticas YouTube no disponibles con la conexión actual. Revisar permisos; no se solicitan permisos nuevos automáticamente.'};}
  }
  private async youtubeToken(){
    const t=await this.json('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:this.env.YOUTUBE_CLIENT_ID||'',client_secret:this.env.YOUTUBE_CLIENT_SECRET||'',refresh_token:this.env.YOUTUBE_REFRESH_TOKEN||''}).toString()});
    if(!t.access_token)throw Error('CM_YOUTUBE_AUTH');return String(t.access_token);
  }
  private async json(url:string,init:RequestInit={}){
    const r=await this.fetcher(url,{...init,redirect:'error',signal:AbortSignal.timeout(60000)});
    if(!r.ok){
      let graph:TrialRejection|undefined;
      if(new URL(url).hostname==='graph.facebook.com'&&r.status===400){
        const data=await r.json().catch(()=>null);
        const code=data?.error?.code, subcode=data?.error?.error_subcode;
        if(Number.isSafeInteger(code)&&code>0)graph={code,...(Number.isSafeInteger(subcode)&&subcode>0?{subcode}:{})};
      }
      throw new CommunityProviderError(r.status,graph);
    }
    return r.json();
  }
  private get graphVersion(){
    return /^v\d+\.0$/.test(this.env.META_GRAPH_API_VERSION||'')?this.env.META_GRAPH_API_VERSION:'v26.0';
  }
  private graph(resource:string,body?:unknown){
    return this.json(`https://graph.facebook.com/${this.graphVersion}/${resource}`,{headers:{Authorization:`Bearer ${this.env.META_PAGE_ACCESS_TOKEN||''}`,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  }
  private async facebookReel(url:string,title:string,description:string,saveContainer:SaveContainer,beforePublish:()=>Promise<void>):Promise<PublicationResult>{
    const reelPath = this.destination('facebook') + '/video_reels';
    const created = await this.graph(reelPath, {upload_phase:'start'});
    const id = String(created.video_id||'');
    if(!/^\d{1,40}$/.test(id))throw Error('CM_EXTERNAL_UNKNOWN');
    // Save the provider id before moving to phases with uncertain external outcomes.
    await saveContainer(id);
    const stored = await this.json(`https://rupload.facebook.com/video-upload/${this.graphVersion}/${id}`,{
      method:'POST',
      headers:{Authorization:`OAuth ${this.env.META_PAGE_ACCESS_TOKEN||''}`,file_url:url},
    });
    if(stored.success!==true)throw Error('CM_FACEBOOK_REEL_UPLOAD');
    const finishParams = new URLSearchParams({upload_phase:'finish',video_id:id,video_state:'PUBLISHED',title,description});
    await beforePublish();
    const accepted = await this.graph(reelPath+'?'+finishParams.toString(), {});
    if(accepted.success!==true)throw Error('CM_FACEBOOK_REEL_FINISH');
    // A successful finish accepts the Reel for encoding; it is not proof of publication.
    for(let i=0;i<8;i++){
      const check=await this.graph(`${id}?fields=status,permalink_url`);
      const status=check.status;
      if(status?.publishing_phase?.status==='complete'&&status?.video_status==='ready'){
        const permalink=check.permalink_url;
        return { id, url:typeof permalink==='string'&&permalink.startsWith('https://')
          ?permalink:`https://www.facebook.com/reel/${id}`, state:'published' };
      }
      if(status?.video_status==='error'||status?.processing_phase?.status==='error')
        throw Error('CM_FACEBOOK_REEL_PROCESSING');
      if(i<7)await new Promise(resolve=>setTimeout(resolve,4000));
    }
    throw Error('CM_FACEBOOK_REEL_REVIEW');
  }
  // Resuming a container never uploads the clip again. The caller claims the publish phase
  // immediately before the one provider-side mutation.
  async resumeInstagram(id:string, claim:()=>Promise<boolean>):Promise<PublicationResult|null>{
    if(!/^\d{1,40}$/.test(id))throw Error('CM_EXTERNAL_UNKNOWN');
    const {status_code:code}=await this.graph(`${id}?fields=status_code`);
    if(code==='IN_PROGRESS')return null;
    if(code==='PUBLISHED')throw Error('CM_EXTERNAL_ALREADY_PUBLISHED');
    if(code!=='FINISHED')throw Error('CM_PROCESSING_FAILED');
    if(!await claim())return null;
    const result=await this.graph(`${this.destination('instagram')}/media_publish`,{creation_id:id});
    if(!/^\d{1,40}$/.test(String(result.id||'')))throw Error('CM_EXTERNAL_UNKNOWN');
    const link=await this.graph(`${result.id}?fields=permalink`).catch(()=>({}));
    return {id:String(result.id),url:typeof link.permalink==='string'?link.permalink:null,state:'published'};
  }
  async publish(channel:SocialChannel,p:CommunityPayload,url:string,saveContainer:SaveContainer,beforePublish:()=>Promise<void>=async()=>{}):Promise<PublicationResult>{
    const offer=p.flyerOffer;
    if(!offer||offer.course!==p.courseTitle||!isPublishableFlyer(offer))throw Error('CM_PUBLICATION_PRICE_MISSING');
    const media=new URL(url);
    if(media.origin!==new URL(this.env.SUPABASE_URL||'').origin||!brandedMediaMatches(p,url))throw Error('CM_UNBRANDED_MEDIA');
    const summary=[p.courseTitle,`Inscripción: ${offer.registration} · Mensualidad: ${offer.monthly}`,
      `Duración: ${offer.duration}${offer.modality?' · Modalidad: '+offer.modality:''}`].join('\n');
    const cohort=p.courseCampaign?campaignCohortText(p.courseCampaign):'';
    const responseText = encodeURIComponent('Hola, quiero conocer los turnos y los pasos de inscripción para ' + p.courseTitle + (cohort?' · '+cohort:'.'));
    const contact = channel==='instagram'?'Escríbenos por WhatsApp: 809-643-5502.'
      :'Consulta fechas y pasos de inscripción en WhatsApp: https://wa.me/18096435502?text='+responseText;
    const opening = p.kind === 'short' || p.kind === 'promo_video';
    const headline = p.creative?.headline || p.title;
    const hook = opening&&p.creative ? openingReelText(p.creative) : headline;
    const detail = opening && p.creative?.points[0] ? p.creative.points[0] : '';
    const editorialCopy = p.caption.startsWith(headline) ? p.caption.slice(headline.length).trimStart() : p.caption;
    const caption = (opening ? [hook, detail, summary, cohort, contact, editorialCopy] : [summary, cohort, hook, contact, editorialCopy])
      .filter(Boolean).join('\n\n');
    if(channel==='facebook') {
      if(p.kind==='short')return this.facebookReel(url,p.courseTitle.slice(0,100),caption,saveContainer,beforePublish);
      const result=await this.graph(`${this.destination(channel)}/photos`,{url,caption,published:true});
      const id=String(result.post_id||result.id||'');if(!/^\d+(?:_\d+)?$/.test(id))throw Error('CM_EXTERNAL_UNKNOWN');
      const link=await this.graph(`${id}?fields=permalink_url`).catch(()=>({}));
      return {id,url:typeof link.permalink_url==='string'?link.permalink_url:null,state:'published'};
    }
    if(channel==='instagram') {
      const video=p.kind==='short';
      const trial=targetsNonFollowersFirst(p);
      const createMedia=`${this.destination(channel)}/media`;
      const payload={
        ...(video?{media_type:'REELS',video_url:url}:p.kind==='story'?{media_type:'STORIES',image_url:url}:{image_url:url}),
        ...(p.kind!=='story'?{caption:caption.slice(0,2200)}:{}),
      };
      let container:any, trialRejected:TrialRejection|undefined;
      if(trial){
        // Graph documents trial_params as a JSON value on the media creation query.
        const param=new URLSearchParams({trial_params:JSON.stringify({graduation_strategy:'SS_PERFORMANCE'})});
        try{container=await this.graph(createMedia+'?'+param,payload);}
        catch(e){
          // Only an explicit Meta validation rejection of creation can fall back.
          // Never re-upload after a timeout, auth failure, throttling, or a container id.
          if(!(e instanceof CommunityProviderError)||e.http!==400||!e.graph||
             ![10,100,200].includes(e.graph.code))throw e;
          trialRejected=e.graph;
          container=await this.graph(createMedia,{...payload,share_to_feed:true});
        }
      }else container=await this.graph(createMedia,video?{...payload,share_to_feed:true}:payload);
      if(!/^\d+$/.test(String(container.id||'')))throw Error('CM_EXTERNAL_UNKNOWN');
      await saveContainer(String(container.id),{trial:trial&&!trialRejected,...(trialRejected?{trialRejected}:{})});
      return {containerId:String(container.id),state:'processing'};
    }
    const t=await this.json('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:this.env.YOUTUBE_CLIENT_ID||'',client_secret:this.env.YOUTUBE_CLIENT_SECRET||'',refresh_token:this.env.YOUTUBE_REFRESH_TOKEN||''}).toString()});
    if(!t.access_token)throw Error('CM_YOUTUBE_AUTH');
    const r=await this.fetcher(url,{redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok||!r.headers.get('content-type')?.startsWith('video/mp4'))throw Error('CM_MEDIA');
    const reader=r.body?.getReader();if(!reader)throw Error('CM_MEDIA');const chunks:Uint8Array[]=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>20*1024*1024){await reader.cancel();throw Error('CM_MEDIA');}chunks.push(value);}
    const boundary='crm_lisa_video';const metadata={snippet:{title:p.courseTitle.slice(0,100),description:caption,categoryId:'27'},status:{privacyStatus:'public',selfDeclaredMadeForKids:false}};
    const body=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`),...chunks,Buffer.from(`\r\n--${boundary}--\r\n`)]);
    await beforePublish();
    const result=await this.json('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status&notifySubscribers=false',{method:'POST',headers:{Authorization:`Bearer ${t.access_token}`,'Content-Type':`multipart/related; boundary=${boundary}`},body});
    if(!result.id)throw Error('CM_EXTERNAL_UNKNOWN');
    return {id:String(result.id),state:result.status?.privacyStatus==='public'?'published':'uploaded_private',url:null};
  }
}
