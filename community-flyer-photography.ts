import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { courseFamily, type CourseFamily } from './community-course-topics.ts';
import { publicationVideo } from './community-publication-assets.ts';
import type { CommunityPayload } from './community-plan.ts';

const workplaces: Record<CourseFamily, string> = {
  authorizations: 'healthcare authorizations call center',
  master_authorizations: 'healthcare authorization escalation team office',
  precertification: 'medical precertification administrative desk',
  patient_service: 'clinic reception and appointment counter',
  pharmacology: 'medical representative training room',
  nursing: 'nursing simulation classroom with training mannequin',
  health_insurance_promoter: 'health insurance orientation office',
  health_promoter: 'community health education workshop',
  medical_billing: 'medical billing back office',
  pharmacy: 'pharmacy training lab',
  unknown: 'vocational training classroom',
};
const courseDetails:Record<CourseFamily,readonly string[]> = {
  authorizations:['headsets and desktop workstations','telephone headsets and monitors','headset and case folders'],
  master_authorizations:['dual monitors at a review desk','paper folders and planning board','supervisor workstation and headsets'],
  precertification:['document scanner and filing trays','case folders at a workstation','scanner and organized paperwork'],
  patient_service:['waiting chairs and reception desk','appointment counter and monitor','accessible reception desk'],
  pharmacology:['unbranded medicine packages','molecular models and sample boxes','plain sample containers'],
  nursing:['simulation bed and mannequin','blood pressure cuff and training equipment','mannequin and classroom instrument tray'],
  health_insurance_promoter:['benefits consultation desk','folders and meeting table','consultation desk with brochures'],
  health_promoter:['workshop tables and educational supplies','health education props and chairs','community classroom materials'],
  medical_billing:['practice billing forms','organized claim document trays','desktop monitor and practice paperwork'],
  pharmacy:['dispensing counter and plain packages','inventory shelves of unbranded boxes','workbench and medicine containers'],
  unknown:['hands-on teaching supplies','training desk and equipment','learning materials and classroom equipment'],
};
const scenes = [
  'two Dominican professionals at work, candid eye-level view',
  'empty workplace with no people, wide architectural view from entrance',
  'Dominican coworkers of different ages working together, three-quarter view',
  'close view of work equipment with no people, textured side light',
  'one Dominican professional concentrating at a workstation, over-the-shoulder angle',
  'empty workplace with no people, window side, warm late-afternoon light',
  'Dominican professional in navy at work, equipment in foreground',
  'unoccupied workplace, no people, high-angle wide composition',
];
const views = ['white walls', 'light oak furniture', 'beige walls', 'gray workstations', 'glass partitions', 'plants in background', 'wood and white desks', 'pale blue wall'];
export function flyerPhotoPrompt(p: CommunityPayload, options: {studio?:boolean;attempt?:number}={}) {
  const date = p.editorialDate || '';
  const day = Date.parse(date + 'T00:00:00Z') / 86_400_000 - Date.UTC(2026,0,1)/86_400_000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(day) || !p.creative || (!p.editorialSlot&&!publicationVideo(p)))
    throw Error('CM_FLYER_PHOTO_INVALID_PAYLOAD');
  const hashByte=createHash('sha256').update(p.assetKey).digest()[0];
  // The on-demand studio favors people at work rather than the calendar's quiet interiors.
  const studioScenes=[scenes[0],scenes[2],scenes[4],scenes[6]];
  const offset = day + (p.editorialSlot === 'afternoon' ? 3 : 0)+(options.attempt===2?1:0);
  const scene = (options.studio||publicationVideo(p))?studioScenes[(hashByte+(options.attempt??1))%studioScenes.length]:scenes[((offset % scenes.length) + scenes.length) % scenes.length];
  const palette = views[hashByte % views.length];
  const family=courseFamily(p.courseTitle);
  const context=courseDetails[family][(hashByte+(options.attempt??1))%courseDetails[family].length];
  return `Sharp focus, photorealistic documentary photograph, ${workplaces[family]} in Santo Domingo, ${scene}, ${context}, natural window light, neutral colors, ${palette}`;
}

// Sample at the same size regardless of the source. Require intensity edges
// across the frame, so a single sharp object cannot rescue a uniformly soft photo.
export async function hasUsablePhotoDetail(photo: Buffer) {
  const w=180,h=96;
  const gray=await sharp(photo,{limitInputPixels:4_000_000}).greyscale().resize(w,h,{fit:'fill'}).raw().toBuffer();
  let clear=0,distinct=0,fine=0;
  const tiles=new Uint16Array(24);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;
    const magnitude=Math.abs(gray[i+1]-gray[i-1])+Math.abs(gray[i+w]-gray[i-w]);
    if(magnitude>=18){clear++;tiles[Math.floor(y/24)*6+Math.floor(x/30)]++;}
    if(magnitude>=28)distinct++;
    if(Math.abs(2*gray[i]-gray[i-1]-gray[i+1])+Math.abs(2*gray[i]-gray[i-w]-gray[i+w])>=15)fine++;
  }
  const count=(w-2)*(h-2);
  return clear/count>=.20 && distinct/count>=.10 && fine/count>=.08 && tiles.filter(n=>n>=60).length>=8;
}

export async function photoFingerprint(photo: Buffer) {
  const pixels = await sharp(photo,{limitInputPixels:10_000_000}).greyscale().resize(9,8,{fit:'fill'}).raw().toBuffer();
  let fingerprint = '';
  for (let i=0;i<8;i++) for (let j=0;j<8;j++)
    fingerprint += pixels[i*9+j] > pixels[i*9+j+1] ? '1' : '0';
  return fingerprint;
}
