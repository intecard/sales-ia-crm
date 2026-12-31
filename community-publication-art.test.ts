import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import {renderCommunityVideo} from './community-media.ts';
import {openingReelText,publicationSvg} from './community-publication-art.ts';
import {approvedCommunityPhoto,rollingCommunityPhoto,rollingCommunityPhotoPath} from './community-reserve-photos.ts';
import {makeContent,planMonth} from './community-plan.ts';
import {flyerOffer} from './community-flyer-offer.ts';
import {parseCatalog} from './whatsapp-catalog.ts';
import {CommunityPublisher,targetsNonFollowersFirst} from './community-publisher.ts';
import {brandedMediaKey,brandedMediaMatches} from './community-publication-assets.ts';

test('Facebook does not finish publishing a reel when the campaign changes during upload',async()=>{
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const course=catalog.courses[0],date='2026-12-31';
 const p={...makeContent(course,catalog,date,'short',0),flyerOffer:flyerOffer(course,date)};
 const env={SUPABASE_URL:'https://test.supabase.co',META_PAGE_ID:'101'};
 let live=true;
 const calls:string[]=[];
 const pub=new CommunityPublisher({} as never,env,async input=>{
  const url=String(input);calls.push(url);
  if(url.includes('rupload.facebook.com')){live=false;return Response.json({success:true});}
  return Response.json({video_id:'123'});
 });
 const media=env.SUPABASE_URL+'/storage/v1/object/public/crm-community/'+brandedMediaKey(p)+'.mp4';
 await assert.rejects(pub.publish('facebook',p,media,async()=>{},async()=>{
  if(!live)throw Error('CM_CAMPAIGN_SUPERSEDED');
 }),/CM_CAMPAIGN_SUPERSEDED/);
 assert.equal(calls.length,2);
 assert.ok(calls.every(url=>!url.includes('upload_phase=finish')));
});

test('publisher rejects pre-update assets, and metadata starts with the exact course and both prices',async()=>{
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const course=catalog.courses.find(c=>c.title.endsWith('Autorizaciones Médicas'))!;
 assert.ok(course);
 const base=makeContent(course,catalog,'2026-11-26','short',1);
 const p={...base,flyerOffer:flyerOffer(course,'2026-11-26')};
 const calls:Array<{url:string;body?:unknown;fileUrl?:string|null}>=[];
 const fetcher:typeof fetch=async(url,init)=>{
  calls.push({url:String(url),body:init?.body?JSON.parse(String(init.body)):undefined,fileUrl:new Headers(init?.headers).get('file_url')});
  if(calls.length===1)return Response.json({video_id:'123',upload_url:'https://unexpected.invalid'});
  if(calls.length<=3)return Response.json({success:true});
  return Response.json({status:{video_status:'ready',publishing_phase:{status:'complete'}},permalink_url:'https://www.facebook.com/reel/123'});
 };
 const env={SUPABASE_URL:'https://test.supabase.co',META_PAGE_ID:'101'};
 const pub=new CommunityPublisher({} as never,env,fetcher);
 const old=env.SUPABASE_URL+'/storage/v1/object/public/crm-community/'+p.assetKey+'.mp4';
 await assert.rejects(()=>pub.publish('facebook',p,old,async()=>{}),/CM_UNBRANDED_MEDIA/);
 assert.equal(calls.length,0);
 const url=env.SUPABASE_URL+'/storage/v1/object/public/crm-community/'+brandedMediaKey(p)+'.mp4';
 assert.equal(brandedMediaMatches({...p,assetKey:'unrelated'},url),false);
 assert.equal(brandedMediaMatches(p,url.replace(/\.mp4$/,'.jpg')),false);
 const containerIds:string[]=[];
 assert.equal((await pub.publish('facebook',p,url,async id=>{containerIds.push(id);})).state,'published');
 assert.deepEqual(containerIds,['123']);
 assert.equal(new URL(calls[0].url).pathname,'/v26.0/101/video_reels');
 assert.deepEqual(calls[0].body,{upload_phase:'start'});
 assert.equal(new URL(calls[1].url).hostname,'rupload.facebook.com');
 assert.equal(calls[1].fileUrl,url);
 const sent=new URL(calls[2].url).searchParams;
 assert.equal(sent.get('video_state'),'PUBLISHED');
 assert.equal(sent.get('title'),p.courseTitle);
 assert.ok(sent.get('description')?.startsWith(openingReelText(p.creative!)));
 assert.ok(sent.get('description')?.includes(`${p.courseTitle}\nInscripción: ${p.flyerOffer.registration} · Mensualidad: ${p.flyerOffer.monthly}`));
 assert.match(sent.get('description')||'',/https:\/\/wa.me\/18096435502\?text=/);
});

test('scheduled reserve photos are real JPEGs, usable only by the matching course, format and date', async()=>{
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const course=catalog.courses.find(c=>c.title.endsWith('Autorizaciones Médicas'))!;
 const initial=makeContent(course,catalog,'2026-12-19','flyer',0);
 const p={...initial,assetKey:'17a152cf1de26ada5161673eb3d65753'};
 const photo=await approvedCommunityPhoto(p,'2026-12-19');
 assert.ok(photo);
 const info=await sharp(photo).metadata();
 assert.equal(info.format,'jpeg');
 assert.ok(info.width>=640&&info.height>=360);
 assert.equal(await approvedCommunityPhoto(p,'2026-12-20'),null);
 assert.equal(await approvedCommunityPhoto({...p,courseTitle:'Otro curso'},'2026-12-19'),null);
 assert.equal(await approvedCommunityPhoto({...p,kind:'short'},'2026-12-19'),null);
});


test('Instagram resumes the same branded clip after Meta processing and claims publishing exactly once',async()=>{
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const course=catalog.courses.find(c=>c.title.endsWith('Autorizaciones Médicas'))!;
 const p={...makeContent(course,catalog,'2026-12-19','short',1),flyerOffer:flyerOffer(course,'2026-12-19')};
 const env={SUPABASE_URL:'https://test.supabase.co',INSTAGRAM_BUSINESS_ACCOUNT_ID:'101'};
 const url=env.SUPABASE_URL+'/storage/v1/object/public/crm-community/'+brandedMediaKey(p)+'.mp4';
 const calls:string[]=[]; let status='IN_PROGRESS';
 const fetcher:typeof fetch=async(input)=>{
  const path=new URL(String(input)).pathname;
  calls.push(path);
  if(path.endsWith('/media'))return Response.json({id:'123'});
  if(path.endsWith('/123'))return Response.json({status_code:status});
  if(path.endsWith('/media_publish'))return Response.json({id:'456'});
  return Response.json({permalink:'https://www.instagram.com/reel/test/'});
 };
 const pub=new CommunityPublisher({} as never,env,fetcher);
 const saved:string[]=[];
 const started=await pub.publish('instagram',p,url,async id=>{saved.push(id);});
 assert.deepEqual(started,{state:'processing',containerId:'123'});
 assert.deepEqual(saved,['123']);
 assert.equal(await pub.resumeInstagram('123',async()=>{throw Error('Premature publish');}),null);
 status='FINISHED';
 assert.equal(await pub.resumeInstagram('123',async()=>false),null);
 assert.equal((await pub.resumeInstagram('123',async()=>true))?.state,'published');
 status='PUBLISHED';
 await assert.rejects(pub.resumeInstagram('123',async()=>{throw Error('Duplicate publish');}),/CM_EXTERNAL_ALREADY_PUBLISHED/);
 assert.equal(calls.filter(path=>path.endsWith('/media')).length,1);
 assert.equal(calls.filter(path=>path.endsWith('/media_publish')).length,1);
 const first=publicationSvg(p,'data:image/png;base64,Logo',0);
 const lesson=publicationSvg(p,'data:image/png;base64,Logo',1);
 assert.ok(first.indexOf('id="opening-hook"') < first.indexOf('id="course-title"'));
 for(const frame of [first,lesson]){
  assert.match(frame,/id="institutional-logo"/);
  assert.match(frame,/id="course-title"/);
  assert.match(frame,/id="course-prices"/);
 }
});


test('only one scheduled reel enters the Instagram trial; its brand, offer and organic CTA are preserved',async()=>{
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const course=catalog.courses.find(c=>c.title.endsWith('Autorizaciones Médicas'))!;
 const plan=Array.from({length:8},(_,variant)=>({
  ...makeContent(course,catalog,'2026-12-19','short',variant),
  flyerOffer:flyerOffer(course,'2026-12-19'),
 }));
 assert.equal(plan.filter(targetsNonFollowersFirst).length,1);
 const lesson=plan[4].creative!;
 assert.equal(openingReelText({...lesson,headline:'No es lo mismo: orientación sobre afiliación',question:'¿Qué debe saber una persona antes de afiliarse?'}),'¿Qué debe saber una persona antes de afiliarse?');
 assert.equal(targetsNonFollowersFirst({...plan[4],kind:'flyer'}),false);
 const p=plan[4];
 const calls:{url:URL,body:Record<string,unknown>}[]=[];
 const env={SUPABASE_URL:'https://test.supabase.co',INSTAGRAM_BUSINESS_ACCOUNT_ID:'101'};
 const pub=new CommunityPublisher({} as never,env,async(url,init)=>{
  calls.push({url:new URL(String(url)),body:JSON.parse(String(init?.body))});
  return Response.json({id:'999'});
 });
 const url=env.SUPABASE_URL+'/storage/v1/object/public/crm-community/'+brandedMediaKey(p)+'.mp4';
 const flags:unknown[]=[];
 await pub.publish('instagram',p,url,async(_id,opt)=>{flags.push(opt);});
 assert.deepEqual(JSON.parse(calls[0].url.searchParams.get('trial_params')||'null'),{graduation_strategy:'SS_PERFORMANCE'});
 assert.equal(calls[0].body.share_to_feed,undefined);
 assert.match(String(calls[0].body.caption),/WhatsApp: 809-643-5502/);
 assert.deepEqual(flags,[{trial:true}]);

 let attempts=0;
 const fallback=new CommunityPublisher({} as never,env,async(request,init)=>{
  attempts++;const query=new URL(String(request)).searchParams;
  if(attempts===1){
   assert.ok(query.has('trial_params'));
   return Response.json({error:{code:100,error_subcode:1234,message:'untrusted detail'}},{status:400});
  }
  assert.equal(query.has('trial_params'),false);
  assert.equal(JSON.parse(String(init?.body)).share_to_feed,true);
  return Response.json({id:'777'});
 });
 const fallbacks:unknown[]=[];
 await fallback.publish('instagram',p,url,async(id,opt)=>{fallbacks.push([id,opt]);});
 assert.deepEqual(fallbacks,[['777',{trial:false,trialRejected:{code:100,subcode:1234}}]]);

 let uncertain=0;
 const timeout=new CommunityPublisher({} as never,env,async()=>{uncertain++;throw new Error('temporary transport');});
 await assert.rejects(timeout.publish('instagram',p,url,async()=>{}),/temporary transport/);
 assert.equal(uncertain,1);
});

test('the recurring calendar has a same-course reserve after Dec 19, including a photo for daily YouTube', async () => {
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 for (const date of ['2026-12-23','2026-12-24','2027-01-01']) {
   const jobs=planMonth(catalog,date).filter(j=>j.payload.editorialDate===date);
   const unique=[...new Map(jobs.map(j=>[j.payload.assetKey,j])).values()];
   const paths=new Map<string,Set<string>>();
   for(const job of unique) {
     const path=rollingCommunityPhotoPath(job.payload,date,job.slot);
     if (!path) continue;
     const perCourse=paths.get(job.payload.courseTitle)??new Set();
     assert.ok(!perCourse.has(path), `Repeat on ${date}: ${job.payload.courseTitle}`);
     perCourse.add(path);
     paths.set(job.payload.courseTitle,perCourse);
     const photo=await rollingCommunityPhoto(job.payload,date,job.slot);
     assert.ok(photo);
     if (job.payload.kind==='short'||job.payload.kind==='promo_video') {
       const info=await sharp(photo).metadata();
       assert.equal(info.format,'jpeg');
       assert.ok(info.width>=640&&info.height>=360);
     }
   }
   const morning=jobs.find(j=>j.payload.kind==='flyer'&&j.payload.editorialSlot==='morning')!;
   const youtube=jobs.find(j=>j.payload.kind==='promo_video')!;
   assert.ok(await rollingCommunityPhoto(morning.payload,date,morning.slot));
   assert.ok(await rollingCommunityPhoto(youtube.payload,date,youtube.slot));
   assert.equal(await rollingCommunityPhoto(morning.payload,'2026-12-19',morning.slot),null);
   assert.equal(rollingCommunityPhotoPath({...morning.payload,courseTitle:'Programa sin fotos'},date,morning.slot),null);
   assert.equal(rollingCommunityPhotoPath(morning.payload,date,morning.slot.replace(':flyer:',':avatar_video:')),null);
 }
 const course=catalog.courses.find(c=>c.title.endsWith('Autorizaciones Médicas'))!;
 const a=makeContent(course,catalog,'2026-12-31','flyer',0);
 const b=makeContent(course,catalog,'2027-01-01','flyer',0);
 assert.notEqual(
   rollingCommunityPhotoPath(a,'2026-12-31','v6:2026-12-31:flyer:0:facebook:hash:editorial-v8'),
   rollingCommunityPhotoPath(b,'2027-01-01','v6:2027-01-01:flyer:0:facebook:hash:editorial-v8'),
 );
});

test('a compact reserve photo is accepted by the real Reel renderer',async()=>{
 const catalog=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const date='2026-12-23';
 const job=planMonth(catalog,date).find(j=>j.payload.kind==='short'&&j.slot.startsWith('v6:'+date+':short:1:'))!;
 const course=catalog.courses.find(c=>c.title===job.payload.courseTitle)!;
 const payload={...job.payload,flyerOffer:flyerOffer(course,date)};
 const photo=await rollingCommunityPhoto(payload,date,job.slot);
 assert.ok(photo);
 const video=await renderCommunityVideo(payload,photo);
 assert.equal(video.subarray(4,8).toString(),'ftyp');
});


test('all eight daily Reels have distinct reserve scenes across INTECA’s active courses',async()=>{
 const fixture=parseCatalog(readFileSync('test-fixtures/whatsapp-catalog.txt','utf8'));
 const morning=fixture.courses.find(c=>c.title==='Técnico en Oficial de Autorizaciones Médicas')!;
 const currentAfternoonCourses=[
   'Técnico en Atención al Usuario y al Paciente',
   'Técnico en Promoción de Salud',
   'Técnico en Promoción de Seguros',
   'Técnico en Precertificaciones Médicas',
   'Farmacología Aplicada para Visitadores Médicos',
   'Auxiliar de Enfermería',
   'Máster en Oficial de Autorizaciones Médicas',
 ];
 const date='2026-12-23';
 for(const title of currentAfternoonCourses) {
   const catalog={...fixture,courses:[morning,{...morning,title,text:title}]};
   const plan=planMonth(catalog,date).filter(j=>j.payload.editorialDate===date);
   const reels=plan.filter(j=>j.payload.kind==='short');
   for(const channel of ['facebook','instagram']) assert.equal(reels.filter(j=>j.channel===channel).length,8);
   assert.equal(reels.filter(j=>j.payload.courseTitle===title).length,8);
   const unique=[...new Map(plan.filter(j=>j.payload.kind!=='avatar_video').map(j=>[j.payload.assetKey,j])).values()];
   assert.equal(unique.length,11);
   const photos=new Set<string>();
   for(const job of unique) {
     const file=rollingCommunityPhotoPath(job.payload,date,job.slot);
     assert.ok(file, `Reserve missing for ${title}, ${job.slot}`);
     assert.ok(readFileSync(file).length>0);
     photos.add(file);
   }
   assert.equal(photos.size,11,`Repeated photo for the morning and afternoon slots with ${title}`);
 }
});
