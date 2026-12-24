import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {sha,pins,indexPins,pinned,inventory,audit,patch,parseOnly} from './static-audit.mjs';
import {restoreCandidate} from './recovery.mjs';
export async function run(root){
 const dir=await mkdtemp(join(tmpdir(),'cybra-bot-fix-'));try{
  const source=[],indexes=[];
  for(const [path,pin] of Object.entries(indexPins)){const bytes=await pinned(root,path,pin);indexes.push({path,blob:pin,...inventory(bytes)});}
  let n=0;
  for(const [path,pin] of Object.entries(pins)){
   const bytes=await pinned(root,path,pin),baseHash=sha(bytes),caseRoot=join(dir,String(++n));await mkdir(caseRoot);
   const before=await parseOnly(bytes,join(caseRoot,'before.mjs'));if(before.status!=='FAIL')throw Error('EXPECTED_BAD_BASELINE');
   const corrected=patch(bytes);const after=await parseOnly(corrected,join(caseRoot,'after.mjs'));if(after.status!=='PASS')throw Error('SYNTAX_REPAIR_FAILED');
   const recovery=await restoreCandidate(corrected,caseRoot);if(sha(await readFile(join(root,path)))!==baseHash)throw Error('ORIGINAL_CHANGED');
   source.push({path,blob:pin,before_sha256:baseHash,candidate_sha256:sha(corrected),before,after,findings:audit(bytes),recovery});
  }
  const other=await parseOnly(await pinned(root,'cybra_trading_bot.mjs','0049c3f61aef25bd8c3f1d56c8fcd91c69f07942'),join(dir,'engine.mjs'));const connector=await parseOnly(await pinned(root,'bot_integration.js','385dde0493be2da5cbb45b7e6b624bad953d2cdc'),join(dir,'integration.mjs'));
  return {format:'CYBRA_LEGACY_FIX_V1',baseline:'1c3c75d9ef6a6d9b79cf6633b7796400c5c8c3e5',indexes,source,engine_syntax:other,connector_syntax:connector,status:'LOCAL_SYNTAX_AND_RECOVERY_PASS',candidate_execution:false,source_original_changed:false,runtime_dispatch:false,financial_posting:false,production_ready:false};
 }finally{await rm(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await run(resolve(process.argv[2]||'.')),null,2));}catch(e){console.error('CYBRA_FIX_BLOCKED',e.message);process.exitCode=1;}}
