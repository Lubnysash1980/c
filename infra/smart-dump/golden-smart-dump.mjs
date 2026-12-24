import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,rename,rm,open} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeDump,verifyDump} from './raw-dump.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
// Golden is an immutable, independently verified recovery checkpoint; never a claim of production readiness.
export async function createGolden(sourcePath,goldenPath){
 if(resolve(sourcePath)===resolve(goldenPath))throw Error('Distinct source and golden paths required');
 const source=await readFile(sourcePath);
 const dump=makeDump(source);
 const checked=verifyDump(dump);
 if(!checked.equals(source))throw Error('Golden source mismatch');
 const record={schema:'cybra-golden-smart-dump/v1',source_sha256:sha(source),dump};
 await mkdir(dirname(goldenPath),{recursive:true});
 const temp=goldenPath+'.tmp-'+process.pid;
 let reserved=false;
 try{
  const lock=await open(goldenPath,'wx',0o600);await lock.close();reserved=true;
  await writeFile(temp,JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
  const verify=await readFile(temp,'utf8');
  if(!verifyGolden(JSON.parse(verify)).equals(source))throw Error('Golden verification failed');
  await rename(temp,goldenPath);
  const published=verifyGolden(JSON.parse(await readFile(goldenPath,'utf8')));
  if(!published.equals(source))throw Error('Golden published checkpoint mismatch');
 }catch(e){await rm(temp,{force:true});if(reserved)await rm(goldenPath,{force:true});throw e;}
 return {status:'green',sha256:record.source_sha256,bytes:source.length};
}
export function verifyGolden(record){
 if(record?.schema!=='cybra-golden-smart-dump/v1'||typeof record.source_sha256!=='string')throw Error('Invalid golden schema');
 const bytes=verifyDump(record.dump);
 if(sha(bytes)!==record.source_sha256)throw Error('Golden checksum mismatch');
 return bytes;
}
export async function restoreGolden(goldenPath,destination){
 if(resolve(goldenPath)===resolve(destination))throw Error('Distinct golden and destination paths required');
 const bytes=verifyGolden(JSON.parse(await readFile(goldenPath,'utf8')));
 await mkdir(dirname(destination),{recursive:true});
 const file=await open(destination,'wx',0o600);
 try{await file.writeFile(bytes);}finally{await file.close();}
 const restored=await readFile(destination);
 if(!restored.equals(bytes))throw Error('Golden restore mismatch');
 return {status:'green',sha256:sha(restored),bytes:restored.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [command,source,target]=process.argv.slice(2);
  if(!source)throw Error('Usage: golden-smart-dump.mjs create SOURCE GOLDEN | verify GOLDEN | restore GOLDEN DEST');
  const result=command==='create'?await createGolden(source,target):command==='restore'?await restoreGolden(source,target):command==='verify'?{status:'green',bytes:verifyGolden(JSON.parse(await readFile(source,'utf8'))).length}:null;
  if(!result)throw Error('Unknown command or missing arguments');
  console.log(JSON.stringify(result));
 }catch(e){console.error('GOLDEN BLOCKED:',e.message);process.exitCode=1;}
}
