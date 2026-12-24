import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,lstat,readFile,writeFile,mkdir,mkdtemp,link,rm} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {verifyDump} from './raw-dump.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
async function readRegular(path){
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const stat=await fd.stat();
  if(!stat.isFile()||stat.nlink!==1)throw Error('Dump must be a regular unaliased file');
  return await fd.readFile();
 }finally{await fd.close();}
}
async function requireAbsent(path){
 try{await lstat(path);}catch(e){if(e.code==='ENOENT')return;throw e;}
 throw Error('Recovery destination already exists');
}
// Fail closed: recover into a fresh destination only; a release can pin the trusted raw SHA-256.
export async function fixDump(primaryPath,backupPath,destinationPath,expectedSha256){
 if(new Set([primaryPath,backupPath,destinationPath].map(p=>resolve(p))).size!==3)throw Error('Distinct paths required');
 if(expectedSha256!==undefined&&!/^[a-f0-9]{64}$/.test(expectedSha256))throw Error('Invalid expected SHA-256');
 await requireAbsent(destinationPath);
 const readAndCheck=raw=>verifyDump(JSON.parse(raw.toString('utf8')));
 const checkPin=bytes=>{if(expectedSha256!==undefined&&digest(bytes)!==expectedSha256)throw Error('Unexpected recovery baseline');};
 let primary;
 try{primary=await readRegular(primaryPath);}catch(e){if(e.code!=='ENOENT')throw e;}
 let valid;
 try{if(primary)valid=readAndCheck(primary);}catch{ /* Damaged primary is not trusted. */ }
 if(valid){checkPin(valid);return {status:'green',action:'primary_verified'};}
 const backup=await readRegular(backupPath);
 const bytes=readAndCheck(backup);checkPin(bytes);
 await mkdir(dirname(destinationPath),{recursive:true});
 const tempDir=await mkdtemp(join(dirname(destinationPath),'.cybra-fix-'));
 const temp=join(tempDir,'candidate');
 try{
  await writeFile(temp,backup,{flag:'wx',mode:0o600});
  const written=await readFile(temp);
  const recovered=readAndCheck(written);checkPin(recovered);
  if(!recovered.equals(bytes)||!written.equals(backup))throw Error('Recovery mismatch');
  // Atomic no-clobber, even if another process creates the destination after the precheck.
  await link(temp,destinationPath);
 }finally{await rm(tempDir,{recursive:true,force:true});}
 return {status:'yellow',action:'restored_from_verified_backup'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [primary,backup,destination,expectedSha256,...extra]=process.argv.slice(2);
  if(!primary||!backup||!destination||extra.length)throw Error('Usage: node binary-smart-dump-fix.mjs PRIMARY BACKUP OUTPUT [EXPECTED_SHA256]');
  const result=await fixDump(primary,backup,destination,expectedSha256);
  console.log(JSON.stringify(result));
 }catch(e){console.error('FIX BLOCKED:',e.message);process.exitCode=1;}
}
