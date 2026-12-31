import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowsCampaignPiece,CampaignService,canEnroll,parseCampaignCommand,publicCampaignCatalog,type CourseCampaign} from './course-campaign.ts';
import {campaignWhatsAppReply} from './campaign-sales.ts';
import {contentHash,planMonth} from './community-plan.ts';
import {publicationSvg} from './community-publication-art.ts';
import {parseCatalog} from './whatsapp-catalog.ts';
import {newConversation} from './whatsapp-conversation.ts';
const catalog=parseCatalog(readFileSync(new URL('./test-fixtures/whatsapp-catalog.txt',import.meta.url),'utf8'));
const tam=catalog.courses[0].title;
const campaign:CourseCampaign={id:'a'.repeat(32),course_title:tam,classes_start:'2027-02-01',
  promote_from:'2026-12-30',promote_until:'2027-01-31',enroll_from:'2027-01-04',enroll_until:'2027-01-29'};

test('WhatsApp understands the same course and cohort dates saved by the CRM',async()=>{
  const command=parseCampaignCommand('Lisa, promociona el curso técnico de oficial de autorizaciones médicas para iniciar las clases el 1 de febrero; inscripciones desde 04/01/2027 hasta 29/01/2027; promoción hasta 31/01/2027','2026-12-30');
  assert.equal(command?.kind,'save');
  if(command?.kind!=='save')throw Error('invalid parse');
  assert.equal(command.input.classes_start,'2027-02-01');
  assert.equal(command.input.enroll_until,'2027-01-29');
  assert.deepEqual(parseCampaignCommand('campaña actual'),{kind:'status'});
  const requests:any[]=[];
  const service=new CampaignService({request:async (path,_,args)=>{requests.push([path,args]);return campaign;}},{get:async()=>catalog},()=>new Date('2026-12-31T02:00:00Z'));
  await service.save(command.input,'whatsapp','first');
  assert.equal(requests[0][1].p_course,tam);
  assert.equal(requests[0][1].p_promote_until,'2027-01-31');
  assert.equal(requests[0][1].p_classes,'2027-02-01');
  await assert.rejects(service.save({...command.input,enroll_until:'2027-02-02'},'crm','second'),/CAMPAIGN_DATES/);
  assert.equal(requests.length,1);
});

test('exclusive calendar uses each format only within dates and a switch invalidates queued pieces',()=>{
  const original=planMonth(catalog,'2027-01-30');
  const rows=planMonth(catalog,'2027-01-30',campaign);
  assert.equal(rows.length,44);
  assert.deepEqual(new Set(rows.map(r=>r.payload.courseTitle)),new Set([tam]));
  assert.deepEqual(new Set(rows.map(r=>r.payload.kind)),new Set(['flyer','short','promo_video','avatar_video']));
  assert.ok(rows.every(r=>r.payload.caption.includes('1 de febrero de 2027')));
  const fly=rows.find(r=>r.payload.kind==='flyer')!;
  assert.match(publicationSvg(fly.payload,'data:image/png;base64,AAA'),/Inicio: .*feb/);
  assert.ok(allowsCampaignPiece(campaign,fly.payload,'2027-01-31'));
  assert.ok(!allowsCampaignPiece(campaign,fly.payload,'2027-02-01'));
  assert.ok(!allowsCampaignPiece(campaign,original[0].payload,'2027-01-31'));
  const other={...campaign,id:'b'.repeat(32),course_title:'Auxiliar de Enfermería'};
  assert.ok(!allowsCampaignPiece(other,fly.payload,'2027-01-31'));
  assert.ok(planMonth(catalog,'2027-01-31',other).every(row=>row.payload.courseTitle===other.course_title));
  assert.notEqual(contentHash(fly.payload),contentHash({...fly.payload,courseCampaign:{...campaign,classes_start:'2027-02-02'}}));
});

test('prospects get current dates and schedules without selling another course or collecting outside enrollment',()=>{
  const chat=newConversation();
  assert.deepEqual(publicCampaignCatalog(catalog,campaign).courses.map(c=>c.title),[tam]);
  const starts=campaignWhatsAppReply(campaign,catalog,chat,'¿Cuándo empieza?',false,'2027-01-05');
  assert.match(starts!.reply,/1 de febrero de 2027/);
  assert.match(starts!.reply,/8:00–10:00/);
  assert.match(campaignWhatsAppReply(campaign,catalog,chat,'¿Puedo inscribirme en Enfermería?',false,'2027-01-05')!.reply,/ofreciendo ahora/);
  assert.match(campaignWhatsAppReply(campaign,catalog,chat,'Instrucciones de pago',false,'2027-01-02')!.reply,/no están abiertas/);
  assert.equal(canEnroll(campaign,'2027-01-30'),false);
  assert.match(campaignWhatsAppReply(campaign,catalog,chat,'Hola',false,'2027-02-01')!.reply,/no hay una convocatoria/);
});
