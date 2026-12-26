import {createHash} from 'node:crypto';
import {readFile,writeFile,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const blob=b=>createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex');
export const pins=Object.freeze({'bottb/bot.js':'1eedeb4319e456cbe076370e42063efbdc7e4f00','+07.04.26 bot.js':'e00632cd1ef57a0b8787cad15001af1d84769408'});
export const indexPins=Object.freeze({'.cybra_index':'0311dee6bbc7464966f2c57790ee4e4373d9eccf','.cybra_module_index':'ad912738c0a9bdc68fe78ac663f74d14266b6a68'});
export async function pinned(root,path,expected){
 const f=join(root,path),st=await lstat(f);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>1048576)throw Error('SOURCE_TYPE');const bytes=await readFile(f);if(blob(bytes)!==expected)throw Error('SOURCE_PIN');return bytes;
}
export function inventory(bytes){
 const rows=bytes.toString('utf8').split(/\r?\n/).filter(Boolean);return {records:rows.length,unique_records:new Set(rows).size,dependency_records:rows.filter(s=>s.startsWith('./node_modules/')).length,other_records:rows.filter(s=>!s.startsWith('./node_modules/')).length};
}
export function audit(bytes){
 const s=bytes.toString('utf8'),lines=s.split(/\r?\n/),numbered=[...s.matchAll(/(?:^|\n)\s*\[?\s*\/\/[^\n]*?\bMODULE\s+(\d+)\b/gi)].map(m=>Number(m[1]));
 const mentions=(re)=>[...s.matchAll(re)].length;
 const declarations=[...s.matchAll(/\b(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m=>m[1]);
 const counts=Object.fromEntries([...new Set(declarations)].map(n=>[n,declarations.filter(k=>k===n).length]));
 const duplicates=Object.entries(counts).filter(([,n])=>n>1).sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=>({name,count}));
 return {lines:lines.length-(lines.at(-1)===''?1:0),numbered_sections:new Set(numbered).size,section_headers:numbered.length,named_function_declarations:declarations.length,duplicate_function_name_candidates:duplicates,heuristic:{force_entry_markers:mentions(/FORCE ENTRY/gi),cooldown_disable_assignments:mentions(/cooldown\.ENABLED\s*=\s*false/g),timer_calls:mentions(/\bsetInterval\s*\(/g),order_calls:mentions(/\bplaceOrder\s*\(/g),empty_catch:mentions(/catch\s*\([^)]*\)\s*\{\s*\}/g),stub_mentions:mentions(/\bSTUBS?\b/gi)},runtime_verified:false,financial_posting:false};
}
export function patch(bytes){
 const s=bytes.toString('utf8'),needle='[// ================== MODULE 60: REAL TRADING FINAL FIX ==================';
 if(s.split(needle).length!==2)throw Error('PATCH_CONTEXT');
 // Remove only the stray bracket. The resulting candidate stays non-executable text;
 // never import/execute it or copy it into the live bot.
 return Buffer.from(s.replace(needle,needle.slice(1)));
}
export async function parseOnly(bytes,path){
 // Fresh isolated candidate, not an import. Node --check parses the file only.
 await writeFile(path,bytes,{flag:'wx',mode:0o600});
 try{execFileSync(process.execPath,['--check',path],{stdio:['ignore','ignore','pipe'],timeout:10000,env:{PATH:process.env.PATH||''}});return {status:'PASS'};}
 catch(e){const m=String(e.stderr||'').match(/:(\d+)\r?\n/);return {status:'FAIL',line:m?Number(m[1]):null};}
}
