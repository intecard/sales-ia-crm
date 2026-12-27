import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {brandedMediaKey,publicationVideo} from './community-publication-assets.ts';
import {rollingCommunityPhoto,studioArchivePhoto} from './community-reserve-photos.ts';
import {hasUsablePhotoDetail} from './community-flyer-photography.ts';
import {renderINTECAFlyer} from './community-flyer-renderer.ts';
import {renderCommunityVideo,storeCommunityAsset} from './community-media.ts';
import type {CommunityPayload} from './community-plan.ts';

export async function archiveStudioCandidates(course:string,seed:number){
  const start=Math.abs(seed);
  const photos=await Promise.all(Array.from({length:7},(_,i)=>studioArchivePhoto(course,start+i)));
  const distinct=new Map<string,Buffer>();
  for(const photo of photos)if(photo&&await hasUsablePhotoDetail(photo))distinct.set(digest(photo),photo);
  return [...distinct.values()];
}
const digest=(photo:Buffer)=>createHash('sha256').update(photo).digest('hex');

export class CloudCommunityStudio {
  constructor(private env=process.env, private fetcher=fetch){}
  async source(p:CommunityPayload,day:string,slot:string){
    if(this.env.CM_CLOUD_STUDIO_ENABLED==='false')return null;
    const original=await rollingCommunityPhoto(p,day,slot);
    if(!original||!await hasUsablePhotoDetail(original))return null;
    const photo=await sharp(original,{limitInputPixels:4_000_000}).rotate().resize(960,520,{fit:'cover'}).jpeg({quality:90}).toBuffer();
    if(!await hasUsablePhotoDetail(photo))return null;
    return {photo,key:brandedMediaKey(p,'cloud-archive-v1:'+digest(photo))};
  }
  async compose(p:CommunityPayload,source:{photo:Buffer;key:string}){
    const video=publicationVideo(p);
    const media=video?await renderCommunityVideo(p,source.photo):await renderINTECAFlyer(p,process.cwd(),source.photo);
    return storeCommunityAsset(source.key,media,video,this.env,this.fetcher);
  }
}
