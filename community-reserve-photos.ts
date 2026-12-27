import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { courseFamily, type CourseFamily } from './community-course-topics.ts';
import type { CommunityPayload } from './community-plan.ts';

const tam = 'Técnico en Oficial de Autorizaciones Médicas';
const seguros = 'Técnico en Promoción de Seguros';

type Approved = { course: string; kind: CommunityPayload['kind']; day: string };
const approval = (course: string, kind: CommunityPayload['kind']): Approved => ({
  course,
  kind,
  day: '2026-12-19',
});

// One original approved visual per editorial piece, shared only by its destination copies.
// The native worker remains the first choice. This list cannot apply to another course or date.
const approved: Readonly<Record<string, Approved>> = Object.freeze({
  '17a152cf1de26ada5161673eb3d65753': approval(tam, 'flyer'),
  cde4a9a0dbb349e9817b7bbe65905d7b: approval(tam, 'short'),
  '4fd66196c1b8bc56489f786310fd4a53': approval(seguros, 'flyer'),
  '3a500aa3daf1a146e526347a7126aa3c': approval(seguros, 'short'),
  '0a0a077d1474c784365491e805f07957': approval(seguros, 'short'),
  '3d7f1ca6e7a31ecd5f1b4f72c76df237': approval(seguros, 'promo_video'),
  '1f19e3ef7f5b946d9828e41a1841af8b': approval(seguros, 'short'),
  '05f75723d8f74b123396c4a48e4f6d8a': approval(seguros, 'short'),
});

export async function approvedCommunityPhoto(
  p: CommunityPayload,
  localDay: string,
  root = process.cwd(),
) {
  if (!/^[0-9a-f]{32}$/.test(p.assetKey)) return null;
  const record = approved[p.assetKey];
  if (
    !record ||
    record.day !== localDay ||
    record.day !== p.editorialDate ||
    record.course !== p.courseTitle ||
    record.kind !== p.kind
  )
    return null;
  try {
    return await readFile(resolve(root, 'assets', 'community-reserve', p.assetKey + '.jpg'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

// These scenes are institutional marketing assets, not portraits of students or
// testimonials. Keep every image mapped to the field it actually depicts.
const office = 'public/creative/call-center.webp';
const nursing = 'public/creative/nursing.webp';
const pharmacy = 'public/creative/pharmacy.webp';
const oldPhoto = (id: string) => 'assets/community-reserve/' + id + '.jpg';
const backup = (name: string) => 'assets/community-reserve/rolling/' + name + '.jpg';
const support = [
  backup('patient-1'), backup('patient-2'),
  backup('patient-3'), backup('patient-4'), backup('patient-5'),
  oldPhoto('05f75723d8f74b123396c4a48e4f6d8a'),
];
const administration = [
  backup('authorizations-1'), backup('authorizations-2'), backup('authorizations-3'),
  backup('authorizations-4'), oldPhoto('17a152cf1de26ada5161673eb3d65753'),
  oldPhoto('cde4a9a0dbb349e9817b7bbe65905d7b'), office,
];
const promotion = [
  backup('promotion-1'), backup('promotion-2'), backup('promotion-3'), backup('promotion-4'),
  oldPhoto('1f19e3ef7f5b946d9828e41a1841af8b'),
  oldPhoto('3d7f1ca6e7a31ecd5f1b4f72c76df237'),
];
const series = (name: string, first: number, last: number) =>
  Array.from({length: last - first + 1}, (_, index) => backup(name + '-' + (first + index)));

const archive: Partial<Record<CourseFamily, readonly string[]>> = {
  authorizations: administration,
  master_authorizations: series('master', 1, 6),
  precertification: series('precertification', 1, 6),
  patient_service: support,
  health_promoter: promotion,
  health_insurance_promoter: [
    oldPhoto('4fd66196c1b8bc56489f786310fd4a53'),
    oldPhoto('0a0a077d1474c784365491e805f07957'),
    oldPhoto('3a500aa3daf1a146e526347a7126aa3c'),
    oldPhoto('3d7f1ca6e7a31ecd5f1b4f72c76df237'), ...series('insurance', 1, 2),
  ],
  nursing: [...series('nursing', 1, 5), nursing],
  pharmacology: [...series('pharmacology', 1, 5), pharmacy],
  pharmacy: [backup('pharmacy-1'), pharmacy],
  medical_billing: [backup('billing-1'), administration[1], office],
};

export function rollingCommunityPhotoPath(
  p: CommunityPayload, localDay: string, slot: string,
): string | null {
  if (p.editorialDate !== localDay || !/^\d{4}-\d{2}-\d{2}$/.test(localDay)) return null;
  if (!/^[0-9a-f]{32}$/.test(p.assetKey)) return null;
  const parts = slot.split(':');
  const format = p.kind;
  if (parts[0] !== 'v6' || parts[1] !== localDay || parts[2] !== format ||
    parts.at(-1) !== 'editorial-v8' || !/^[0-7]$/.test(parts[3])) return null;
  const family = courseFamily(p.courseTitle);
  const pool = archive[family];
  if (!pool?.length) return null;
  const day = Math.floor(Date.parse(localDay + 'T00:00:00Z') / 86_400_000);
  if (!Number.isFinite(day)) return null;
  const variant = Number(parts[3]);
  let position: number;
  if (format === 'flyer' && variant <= 1) {
    // A smaller catalog can use Autorizaciones for both of its blocks.
    position = family === 'authorizations' && variant === 1 ? 6 : 0;
  } else if (format === 'promo_video' && variant === 0) {
    position = 1;
  } else if (format === 'short') {
    if (variant < 4 && family !== 'authorizations') return null;
    // Keep each flyer, YouTube video and Reel on a distinct scene even when
    // a course appears in both halves of the day.
    position = variant < 4 ? 2 + variant
      : family === 'authorizations' ? 7 + variant - 4 : 2 + variant - 4;
  } else return null;
  // When the archive is small, keep the remaining posts available for fresh
  // photos rather than running the same scene twice for that course in a day.
  return position < pool.length ? pool[(day + position) % pool.length] : null;
}

export async function rollingCommunityPhoto(
  p: CommunityPayload, localDay: string, slot: string, root = process.cwd(),
) {
  const file = rollingCommunityPhotoPath(p, localDay, slot);
  if (!file) return null;
  try {
    const photo = await readFile(resolve(root, file));
    if (p.kind === 'short' || p.kind === 'promo_video') {
      // The trusted archive includes compact JPEG and WebP originals. The
      // normal video renderer still requires a photograph at least 640×360.
      return await sharp(photo, {limitInputPixels: 4_000_000})
        .rotate().resize(960, 520, {fit: 'cover'}).jpeg({quality: 90}).toBuffer();
    }
    return photo;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function studioArchivePhoto(courseTitle:string,variant:number,root=process.cwd()){
  const pool=archive[courseFamily(courseTitle)];
  if(!pool?.length)return null;
  for(let offset=0;offset<pool.length;offset++){
    try{
      return await sharp(await readFile(resolve(root,pool[(variant+offset)%pool.length])),{limitInputPixels:4_000_000})
        .rotate().resize(960,520,{fit:'cover'}).jpeg({quality:90}).toBuffer();
    }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
  return null;
}
