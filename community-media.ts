import sharp from 'sharp';
import {renderEditorialImage} from './community-editorial-renderer.ts';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import type { CommunityPayload } from './community-plan.ts';
import { renderINTECAFlyer } from './community-flyer-renderer.ts';
const exec = promisify(execFile);
export const editorialVisualSignature=(p:CommunityPayload)=>`${p.editorialDate||'legacy'}:${p.designSeed??0}:${p.assetKey}`;
export async function renderCommunityImage(p:CommunityPayload,slide=0,assetRoot=process.cwd()) {
 if(p.kind==='flyer')return renderINTECAFlyer(p,assetRoot);
 return renderEditorialImage(p,slide);
}
export async function renderCommunityVideo(p:CommunityPayload,photo:Buffer) {
  if(!photo?.length)throw Error('CM_PHOTO_PENDING');
  // A real scene is mandatory. Reframe it gently across the opening, lesson
  // and call to action while keeping course, logo and offer readable.
  const meta=await sharp(photo,{limitInputPixels:4_000_000}).metadata();
  if(meta.format!=='jpeg'||(meta.width??0)<640||(meta.height??0)<360)throw Error('CM_VIDEO_PHOTO_INVALID');
  const image=await sharp(photo).resize(960,520,{fit:'cover'}).jpeg({quality:90}).toBuffer();
  const dir=await mkdtemp(path.join(tmpdir(),'crm-lisa-'));
  try {
    const crops=[{left:0,top:0,width:960,height:520},{left:18,top:15,width:880,height:475},{left:54,top:24,width:880,height:475}];
    for(let i=0;i<crops.length;i++){
      const shot=await sharp(image).extract(crops[i]).jpeg({quality:92}).toBuffer();
      await writeFile(path.join(dir,`${i}.jpg`),await renderEditorialImage(p,i,shot));
    }
    const output=path.join(dir,'short.mp4');
    const timeline=path.join(dir,'reel.ffconcat');
    // Reveal the useful detail promptly, then hold the application and CTA for reading.
    await writeFile(timeline,"ffconcat version 1.0\nfile '0.jpg'\nduration 4\nfile '1.jpg'\nduration 10\nfile '2.jpg'\nduration 10\nfile '2.jpg'\n");
    await exec(ffmpeg.path,['-y','-f','concat','-safe','1','-i',timeline,'-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=44100','-t','24','-c:v','libx264','-preset','veryfast','-threads','1','-r','30','-pix_fmt','yuv420p','-c:a','aac','-max_muxing_queue_size','4096','-shortest','-movflags','+faststart',output],{timeout:120000,maxBuffer:1024*1024});
    return await readFile(output);
  } finally {await rm(dir,{recursive:true,force:true});}
}
export function communityAssetUrl(key:string,video:boolean,env=process.env) {
  const base=new URL(env.SUPABASE_URL||'');if(base.protocol!=='https:')throw Error('CM_STORAGE');
  return `${base.origin}/storage/v1/object/public/crm-community/${key}.${video?'mp4':'jpg'}`;
}
export async function storeCommunityAsset(key:string,data:Buffer,video:boolean,env=process.env,fetcher=fetch) {
  const base=new URL(env.SUPABASE_URL||'');if(base.protocol!=='https:')throw Error('CM_STORAGE');
  const file=`${key}.${video?'mp4':'jpg'}`,bucket='crm-community';
  const response=await fetcher(`${base.origin}/storage/v1/object/${bucket}/${file}`,{method:'POST',headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY||'',Authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY||''}`,'Content-Type':video?'video/mp4':'image/jpeg','x-upsert':'false'},body:new Uint8Array(data),signal:AbortSignal.timeout(30000)});
  // A deterministic asset may already exist after a process restart or for another channel.
  if(!response.ok&&response.status!==409){const body=await response.json().catch(()=>({}));if(body.statusCode!=='409'&&body.error!=='Duplicate')throw Error(`CM_STORAGE_HTTP_${response.status}`);}
  return communityAssetUrl(key,video,env);
}
