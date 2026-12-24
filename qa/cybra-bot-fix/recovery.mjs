import {createHash} from 'node:crypto';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {makeDump,verifyDump} from '../../infra/smart-dump/raw-dump.mjs';
import {fixDump} from '../../infra/smart-dump/binary-smart-dump-fix.mjs';
import {createGolden,restoreGolden} from '../../infra/smart-dump/golden-smart-dump.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function restoreCandidate(bytes,dir){
 const pin=sha(bytes),raw=join(dir,'candidate.txt'),good=join(dir,'verified.raw.json'),bad=join(dir,'corrupted.raw.json'),fixed=join(dir,'repaired.raw.json'),golden=join(dir,'golden.json'),restored=join(dir,'restored.txt');
 const write=(p,b)=>writeFile(p,b,{flag:'wx',mode:0o600});
 await write(raw,bytes);await write(good,JSON.stringify(makeDump(bytes)));
 const damaged=makeDump(bytes);damaged.payload=(damaged.payload[0]==='A'?'B':'A')+damaged.payload.slice(1);await write(bad,JSON.stringify(damaged));
 let corruptRejected=false;try{verifyDump(damaged);}catch{corruptRejected=true;}if(!corruptRejected)throw Error('CORRUPTION_NOT_DETECTED');
 const recovery=await fixDump(bad,good,fixed,pin);const repaired=verifyDump(JSON.parse(await readFile(fixed,'utf8')));if(!repaired.equals(bytes))throw Error('REPAIR_MISMATCH');
 const g=await createGolden(raw,golden);await restoreGolden(golden,restored);const recovered=await readFile(restored);if(!recovered.equals(bytes)||g.sha256!==pin)throw Error('GOLDEN_MISMATCH');
 let overwriteRejected=false;try{await fixDump(bad,good,fixed,pin);}catch{overwriteRejected=true;}if(!overwriteRejected)throw Error('OVERWRITE');
 return {sha256:pin,bytes:bytes.length,corruptRejected,fix_status:recovery.status,exact_readback:true,golden_roundtrip:true,overwriteRejected,original_changed:false,financial_posting:false};
}
