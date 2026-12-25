// Exact reviewed legacy module 41 PAPER functions only. The full bot is NEVER run.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const files=[['bottb/bot.js','69257a1f5dc61c65352bef315ec9ea1db09208af596580658d862fc5322fcea9'],['+07.04.26 bot.js','a37b537bdc84ab34dac55290891c156214a1af3b255f8c7790f2fae47ef0a96f']];
const hash=x=>createHash('sha256').update(x).digest('hex');
function functions(file,pin){const bytes=readFileSync(path.join(root,file));assert.equal(hash(bytes),pin);const s=bytes.toString('utf8');const a=s.indexOf('  async function simulatePlaceOrder(side, quantity, price) {'),b=s.indexOf('  // Перевірка TP/SL для всіх відкритих позицій',a);assert.ok(a>=0&&b>a&&b-a<6000);assert.equal(s.indexOf('  async function simulatePlaceOrder(side, quantity, price) {',a+1),-1);
 const section=s.slice(a,b);assert.doesNotMatch(section,/\b(?:fetch|WebSocket|require|import|process|global|eval|Function|setInterval|setTimeout)\b/);return section;}
async function cases(file,pin){
 const code=functions(file,pin),state={balance:1000,positions:[],trades:[]},cfg={SPREAD:0,SLIPPAGE_FACTOR:0,FEE_TAKER:0.001};const math=Object.create(Math);math.random=()=>0.5;
 const context=vm.createContext({simState:state,SIM_CFG:cfg,Math:math,Date:{now:()=>1},console:{log(){}},Number},{codeGeneration:{strings:false,wasm:false}});
 new vm.Script(code).runInContext(context,{timeout:1000});const open=context.simulatePlaceOrder,close=context.closePosition;const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 const results=[];const run=async(name,fn)=>{await fn();results.push(name);};
 await run('short unchanged price returns margin, both fees charged',async()=>{await open('short',10,10);approx(state.balance,994.9);const p=state.positions[0];approx(close(p,10),-.2);approx(state.balance,999.8);assert.equal(close(p,10),null);approx(state.balance,999.8);});
 await run('long unchanged price pays both fees',async()=>{const start=state.balance;await open('long',10,10);const p=state.positions.at(-1);approx(close(p,10),-.2);approx(state.balance,start-.2);});
 await run('profitable short returns principal plus gain minus fees',async()=>{const start=state.balance;await open('short',10,10);const p=state.positions.at(-1);const pnl=close(p,9);approx(pnl,10-.1-.09);approx(state.balance,start+pnl);});
 await run('losing short retains full loss and both fees',async()=>{const start=state.balance;await open('short',10,10);const p=state.positions.at(-1);const pnl=close(p,11);approx(pnl,-10-.1-.11);approx(state.balance,start+pnl);});
 await run('invalid side price quantity reject with no mutation',async()=>{const before=JSON.stringify(state);for(const [s,q,p] of [['bad',1,1],['short',-1,1],['long',1,0],['long',Infinity,1],['short',1,NaN],['short',1e308,1e308]])assert.equal(await open(s,q,p),null);assert.equal(JSON.stringify(state),before);});
 await run('insufficient collateral rejects without debiting',async()=>{let before=JSON.stringify(state);assert.equal(await open('short',1000000,10),null);assert.equal(JSON.stringify(state),before);});
 await run('invalid or foreign close cannot settle',async()=>{const before=JSON.stringify(state);assert.equal(close({side:'short'},1),null);assert.equal(close(state.positions.at(-1),-1),null);assert.equal(JSON.stringify(state),before);});
 await run('insolvent paper balance stops new entries',async()=>{state.balance=-1;assert.equal(await open('long',1,1),null);assert.equal(state.balance,-1);});
 return {path:file,candidate_sha256:pin,module_41_cases:results,pass:results.length};
}
const command=process.argv[2]??'';
if(command==='--worker'){
 // No external or real exchange input; only the pinned functions are evaluated.
 const rows=[];for(const [file,pin] of files)rows.push(await cases(file,pin));
 console.log(JSON.stringify({kind:'PAPER_RUNTIME_COMPLETE',rows,financial_posting:false,live_order:false}));
}else if(command==='--hold'){
 console.log(JSON.stringify({kind:'PAPER_RUNTIME_READY'}));
 setInterval(()=>{},1000);
}else if(command==='--run'){
 const entry=fileURLToPath(import.meta.url);
 const allowed=[entry,...files.map(([f])=>path.join(root,f))];
 function child(mode,stop){return new Promise((resolve,reject)=>{
   const proc=spawn(process.execPath,['--permission',...allowed.map(p=>'--allow-fs-read='+p),entry,mode],{cwd:root,env:{},stdio:['ignore','pipe','pipe']});
   let data='',error='',requested=false;const timer=setTimeout(()=>{proc.kill('SIGKILL');reject(Error('PAPER_RUNTIME_TIMEOUT'));},8000);
   proc.stdout.on('data',b=>{data+=b.toString();if(data.length>65536){proc.kill('SIGKILL');return;}if(stop&&!requested&&data.includes('PAPER_RUNTIME_READY')){requested=true;proc.kill('SIGTERM');}});
   proc.stderr.on('data',b=>{error+=b.toString();if(error.length>65536)proc.kill('SIGKILL');});
   proc.on('error',e=>{clearTimeout(timer);reject(e);});proc.on('exit',(code,signal)=>{clearTimeout(timer);if(stop){if(!requested||signal!=='SIGTERM')return reject(Error('SAFE_STOP_NOT_VERIFIED'));return resolve({ready:true,signal,exit_confirmed:true});}if(code!==0||signal)return reject(Error('PAPER_WORKER_FAILED'));try{const x=JSON.parse(data.trim());assert.equal(x.kind,'PAPER_RUNTIME_COMPLETE');assert.equal(x.financial_posting,false);resolve(x);}catch(e){reject(e);}});
 });}
 const report=await child('--worker',false),stopped=await child('--hold',true);
 const core={format:'CYBRA_LEGACY_PAPER_RUNTIME_V1',mode:'PAPER_ONLY',source_repo:'Lubnysash1980/c',base_head:'46fe7e099e274b3ba158aee82a3d6301c95e080c',runner_sha256:hash(readFileSync(entry)),rows:report.rows,tests_passed:report.rows.reduce((a,b)=>a+b.pass,0),node_process_exit_verified:true,safe_stop:stopped,full_legacy_bot_executed:false,node_remote_verified:false,pm2_verified:false,financial_posting:false,live_order:false,production_ready:false};console.log(JSON.stringify({...core,receipt_sha256:hash(JSON.stringify(core))}));
}else{console.error('Use --run for exact isolated PAPER checks only');process.exitCode=2;}
