import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { verifyPublicSocialListsGate } from './verify-public-social-lists-gate';

export async function verifyPublicSocialCountsGate(adapter:GiteaAdapter,owner:Identity,member:Identity,peers:Identity[],passwords:Map<string,string>,work:string){
  await verifyPublicSocialListsGate(adapter,owner,member,peers,passwords,work);
  const prior=JSON.parse(readFileSync(path.join(work,'public-social-lists-native.json'),'utf8')),counts:Record<string,number>={}; let completed=false;
  try{
    for(const kind of ['following','followers']){const ids:number[]=[];let ended=false;for(let page=1;page<=6;page++){const r=await adapter.request<any[]>(`/api/v1/users/${member.user.login}/${kind}?page=${page}&limit=20`,owner);assert.equal(r.status,200);if(!r.data.length){ended=true;break;}ids.push(...r.data.map(u=>u.id));}assert.ok(ended);assert.equal(new Set(ids).size,21);assert.equal(ids.length,21);counts[kind]=ids.length;}
    prior.checks.push('full drain ends on actual empty page and confirms21/21 restored native relationships, not unfiltered profile counters');completed=true;return `Public social counts native: ${prior.checks.length} groups`;
  }finally{writeFileSync(path.join(work,'public-social-counts-native.json'),JSON.stringify({...prior,completed,counts,scope:'NATIVE_ONLY_REUSES_PUBLIC_LIST_GATE'},null,2));}
}
