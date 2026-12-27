import {createRemoteJWKSet,jwtVerify,type JWTPayload} from 'jose';

const issuer='https://token.actions.githubusercontent.com';
export const INTECA_PHOTO_WORKER_AUDIENCE='https://sales.ia.crm.inteca.com.do/api/local-flyer/worker';
const keys=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'),{timeoutDuration:5000});
const repository='intecard/sales-ia-crm';
const ref='refs/heads/main';
const subjects=new Set(['repo:'+repository+':ref:'+ref,'repo:intecard@216626406/sales-ia-crm@1372358711:ref:'+ref]);
export function isTrustedHostedPhotoRun(p:JWTPayload){
  // GitHub adds immutable IDs to the subject for newer repositories. Keep
  // the same strict repo, owner, ref, workflow and runner checks for both formats.
  return typeof p.sub==='string'&&subjects.has(p.sub) &&
    p.repository===repository && p.repository_id==='1372358711' && p.repository_owner_id==='216626406' &&
    p.ref===ref && p.workflow_ref===repository+'/.github/workflows/inteca-cloud-photos.yml@'+ref &&
    p.runner_environment==='github-hosted'&&['schedule','workflow_dispatch','push'].includes(String(p.event_name));
}
export async function validHostedPhotoWorker(header:string|undefined){
  const token=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header||'')?.[1];
  if(!token||token.length>8192)return false;
  try{
    const {payload}=await jwtVerify(token,keys,{issuer,audience:INTECA_PHOTO_WORKER_AUDIENCE,algorithms:['RS256'],
      requiredClaims:['exp','iat','nbf','sub'],maxTokenAge:'6m',clockTolerance:'15s'});
    return isTrustedHostedPhotoRun(payload);
  }catch{return false;}
}
