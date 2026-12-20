import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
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
