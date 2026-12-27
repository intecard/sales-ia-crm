import test from 'node:test';
import assert from 'node:assert/strict';
import {isTrustedHostedPhotoRun,validHostedPhotoWorker} from './community-hosted-worker-auth.ts';

test('hosted photo access is limited to a trusted production workflow and runner',async()=>{
 const claims={sub:'repo:intecard/sales-ia-crm:ref:refs/heads/main',repository:'intecard/sales-ia-crm',
  repository_id:'1372358711',repository_owner_id:'216626406',ref:'refs/heads/main',
  workflow_ref:'intecard/sales-ia-crm/.github/workflows/inteca-cloud-photos.yml@refs/heads/main',
  runner_environment:'github-hosted',event_name:'schedule'};
 assert.equal(isTrustedHostedPhotoRun(claims),true);
 assert.equal(isTrustedHostedPhotoRun({...claims,sub:'repo:intecard@216626406/sales-ia-crm@1372358711:ref:refs/heads/main'}),true);
 assert.equal(isTrustedHostedPhotoRun({...claims,sub:'repo:intecard@216626406/sales-ia-crm@9:ref:refs/heads/main'}),false);
 for(const m of [{repository_id:'987'},{repository_owner_id:'987'},{event_name:'pull_request'},{ref:'refs/heads/demo'},
  {workflow_ref:'intecard/sales-ia-crm/.github/workflows/other.yml@refs/heads/main'},{runner_environment:'self-hosted'}])
   assert.equal(isTrustedHostedPhotoRun({...claims,...m}),false);
 assert.equal(await validHostedPhotoWorker('Bearer '+Buffer.alloc(32).toString('base64url')),false);
});
