import {qaBotChainObservation,qaWalletFlowObservation,qaChainNoiseFactory} from './chain-guard.mjs';
import {qaOriginalBotFactory} from './original-paper.mjs';
const guardBuild='CYBRA_V85_ORIGINAL_BOT_GUARD';
const denied=reason=>({scope:guardBuild,status:'BLOCKED',reason,live_order:false,financial_posting:false,runtime_dispatch:false});
const nonce=()=> '0x'+Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export async function runGuardCli(args,{input=process.stdin,transport=fetch,clock=Date.now}={}){
 try{
  if(args.length===1&&args[0]==='paper'){
   const b=qaChainNoiseFactory(qaOriginalBotFactory,{mode:'core'}),base=1798240000000;let x;
   for(let i=1;i<=180;i++){const p=.15*(1+.014*Math.sin(i/8)+.004*Math.sin(i*17)),t=base+i*1000;const chain={scope:'fixture',status:i>=90&&i<=110?'BLOCKED':'PASS',checked_ms:t,expires_ms:t+60000,parent_matched:true,retest_matched:true};x=await b.submit({seq:i,ts:t,a:p,b:i%23===0?p*1.1:p*(1+.0001*Math.sin(i)),volume:i%8<4?90000:310000},chain,t);}
   x=b.stop();const a=x.paper;return {scope:guardBuild,status:'PASS',mode:'PAPER_FIXTURE',accepted:x.accepted,rejected:x.rejected,new_entry_blocks:x.entryBlocked,opened:a.opened,closed:a.closed,open:a.open,cash:a.cash,clean_pnl:a.clean_pnl,owner_pool:a.owner_pool,fees:a.fees,accounting_reconciled:Math.abs(a.cash-(10000+a.clean_pnl-a.owner_pool))<1e-6,live_order:false,financial_posting:false,runtime_dispatch:false};
  }
  if(args.join(' ')==='observe --public-read')return await qaBotChainObservation({transport,clock,nonce:nonce(),build:guardBuild});
  if(args.join(' ')==='flow --public-read'){
   let raw='',n=0;for await(const chunk of input){n+=Buffer.byteLength(chunk);if(n>2048)return denied('INPUT_LIMIT');raw+=chunk;}
   const v=JSON.parse(raw);if(!v||Object.keys(v).sort().join(',')!=='anchor,cold,consent,hot,token'||v.consent!==true)return denied('EXPLICIT_PUBLIC_PAIR_CONSENT_REQUIRED');
   return await qaWalletFlowObservation({cold:v.cold,hot:v.hot,token:v.token,anchor:v.anchor,transport,clock,nonce:nonce(),build:guardBuild});
  }
  return denied('USE_PAPER_OR_EXPLICIT_PUBLIC_READ_ONLY');
 }catch{return denied('INVALID_INPUT_OR_UNAVAILABLE');}
}
