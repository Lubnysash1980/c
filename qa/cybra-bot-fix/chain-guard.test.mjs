import test from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {qaBotChainObservation,qaChainNoiseFactory,qaWalletFlowObservation} from '../../bottb/chain-guard/chain-guard.mjs';
import {runGuardCli} from '../../bottb/chain-guard/cli.mjs';
import {qaOriginalBotFactory} from '../../bottb/chain-guard/original-paper.mjs';

const now=1798240000000,nonce='0x'+'1'.repeat(64),hex=x=>'0x'+x.toString(16),hash=x=>'0x'+x.repeat(64);
const block=(h=100,clockNow=now)=>({number:hex(h),hash:hash(h===100?'a':'b'),parentHash:hash(h===100?'b':'c'),timestamp:hex(Math.floor(clockNow/1000)-(h===100?1:2)),gasUsed:'0x10',gasLimit:'0x100',transactions:[hash('d')]});
function rpc(bad=null,clockNow=now){let calls=[],same=0;return {calls,fetch:async(url,req)=>{const {id,method,params}=JSON.parse(req.body),second=url.includes('publicnode');calls.push([url,method,params]);assert.equal(req.credentials,'omit');assert.equal(req.redirect,'error');assert.ok(!req.headers.Authorization);let r;if(method==='eth_chainId')r=bad==='chain'&&second?'0x61':'0x38';else{const h=params[0]==='finalized'?100:Number(BigInt(params[0]));r=block(h,clockNow);if(h===100&&params[0]!=='finalized')same++;if(second&&bad==='fork'&&h===100)r.hash=hash('f');if(second&&bad==='parent'&&h===99)r.hash=hash('e');if(bad==='retest'&&same>=4&&h===100)r.hash=hash('f');if(bad==='stale')r.timestamp=hex(now/1000-999);}return Response.json({jsonrpc:'2.0',id,result:r});}};}
test('V85 actual bounded RPC protocol reads two finalized checkpoints and parent, retests same hash; rejects forks, wrong chain and stale',async()=>{
 const a=rpc();const r=await qaBotChainObservation({transport:a.fetch,clock:()=>now,nonce,build:'test'});assert.equal(r.status,'PASS');assert.equal(r.checkpoint.height,100);assert.equal(r.checkpoint.transaction_count,1);assert.equal(r.market_direction_verified,false);assert.equal(r.retest_matched,true);assert.equal(r.financial_posting,false);assert.equal(a.calls.length,10);assert.equal(new Set(a.calls.map(x=>x[0])).size,2);
 for(const bad of ['chain','fork','parent','retest','stale']){const f=rpc(bad),x=await qaBotChainObservation({transport:f.fetch,clock:()=>now,nonce,build:'test'});assert.equal(x.status,'BLOCKED',bad);assert.equal(x.checkpoint,undefined);}
});
const chain=(t,status='PASS')=>({scope:'fixture',status,checked_ms:t,expires_ms:t+60000,parent_matched:true,retest_matched:true});
const tick=(i,p)=>({seq:i,ts:now+i*1000,a:p,b:p,volume:i%8<4?90000:310000});
test('V85 original bot ignores disagreeing single price, blocks entry on chain loss but trusted price permits risk exit',async()=>{
 const b=qaChainNoiseFactory(qaOriginalBotFactory,{mode:'core'});let x,seq=0;
 for(let i=1;i<=180;i++){const t=tick(i,.15*(1+.014*Math.sin(i/8)+.004*Math.sin(i*17)));x=await b.submit(t,chain(t.ts),t.ts);seq=i;if(x.paper.open)break;}
 assert.ok(x.paper.open,'actual original CORE must open');const before=x.paper;
 const t=tick(++seq,before.open.price);x=await b.submit({...t,b:t.a*1.5},chain(t.ts),t.ts);assert.equal(x.paper.opened,before.opened);assert.equal(x.paper.closed,before.closed);assert.deepEqual(x.paper.open,before.open);assert.equal(x.paper.price,before.price);assert.equal(x.paper.confirmations,0);
 const adverse=before.open.side==='long'?before.open.price*.98:before.open.price*1.02;const good=tick(++seq,adverse);x=await b.submit(good,chain(good.ts,'BLOCKED'),good.ts);assert.equal(x.paper.closed,before.closed+1);assert.equal(x.paper.opened,before.opened);assert.equal(x.reason,'TRUSTED_PRICE_RISK_EXIT_CHAIN_BLOCKED');
 for(let i=seq+1;i<=seq+180;i++){const t=tick(i,.15*(1+.014*Math.sin(i/8)+.004*Math.sin(i*17)));x=await b.submit(t,chain(t.ts,'BLOCKED'),t.ts);}assert.equal(x.paper.opened,before.opened);assert.equal(x.paper.open,null);assert.equal(x.financial_posting,false);
});
test('V85 real checkpoint cannot be replaced with fixture, expiry blocks entry, duplicate tick never executes; old engine preserved',async()=>{
 const b=qaChainNoiseFactory(qaOriginalBotFactory,{scope:'public_checkpoint'});let x;
 for(let i=1;i<=180;i++){const t=tick(i,.15*(1+.014*Math.sin(i/8)+.004*Math.sin(i*17)));x=await b.submit(t,chain(t.ts),t.ts);}assert.equal(x.paper.opened,0);assert.equal(x.entryBlocked,180);
 const p=tick(180,.15);x=await b.submit(p,{...chain(p.ts),scope:'public_checkpoint'},p.ts);assert.equal(x.rejected,1);assert.equal(x.paper.step,180);
 const strict=qaChainNoiseFactory(qaOriginalBotFactory);x=await strict.submit(tick(1,.15),chain(now),now+60000);assert.equal(x.entryBlocked,1);

});

const cold='0x'+'1'.repeat(40),hot='0x'+'2'.repeat(40),token='0x'+'3'.repeat(40),other='0x'+'4'.repeat(40),transfer='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const addrTopic=a=>'0x'+'0'.repeat(24)+a.slice(2),vhex=n=>'0x'+n.toString(16).padStart(64,'0'),bh=n=>'0x'+n.toString(16).padStart(64,'0');
function flowRpc({erc=false,bad=false,clockNow=now}={}){
 const calls=[];const txs=(h)=>h===100?[{hash:bh(1001),from:cold,to:erc?token:hot,value:'0x10'},{hash:bh(1002),from:hot,to:erc?token:cold,value:'0x5'},{hash:bh(1003),from:cold,to:erc?token:hot,value:'0x8'},{hash:bh(1004),from:other,to:hot,value:'0x99'}]:[];
 const fetch=async(url,req)=>{const q=JSON.parse(req.body),second=url.includes('publicnode');calls.push(q);let result;if(q.method==='eth_chainId')result='0x38';else if(q.method==='eth_getBlockByNumber'){const h=q.params[0]==='finalized'?100:Number(BigInt(q.params[0]));result={number:hex(h),hash:bh(h),parentHash:bh(h-1),timestamp:hex(Math.floor(clockNow/1000)-100+h),gasUsed:'0x10',gasLimit:'0x100',transactions:q.params[1]?txs(h):txs(h).map(x=>x.hash)};}else if(q.method==='eth_getTransactionReceipt'){const tx=txs(100).find(t=>t.hash===q.params[0]);const status=tx.hash===bh(1003)?'0x0':'0x1',log={address:token,topics:[transfer,addrTopic(tx.from),addrTopic(tx.from===cold?hot:cold)],data:vhex(tx.from===cold?16n:5n),transactionHash:tx.hash,blockHash:bh(100),logIndex:'0x0'};result={transactionHash:tx.hash,blockHash:bh(100),blockNumber:'0x64',status:bad&&second?'0x0':status,logs:erc?[log]:[]};}else if(q.method==='eth_call'){assert.equal(q.params[0].data,'0x313ce567');result=vhex(6n);}else throw Error('unexpected');return Response.json({jsonrpc:'2.0',id:q.id,result});};return {fetch,calls};
}
test('V85 exact native cold/hot totals include only successful direct pair receipts; historical range not current',async()=>{const f=flowRpc();const x=await qaWalletFlowObservation({cold,hot,nonce,build:'x',transport:f.fetch,clock:()=>now});assert.equal(x.status,'PASS');assert.equal(x.totals.COLD_TO_HOT.amount_raw,'16');assert.equal(x.totals.HOT_TO_COLD.amount_raw,'5');assert.equal(x.events.length,2);assert.equal(x.decimals,18);assert.equal(x.current_window,true);assert.equal(x.reaction,'FLOW_OBSERVED_REVIEW_NEW_ENTRY');assert.equal(x.transactions_scanned,4);assert.equal(x.live_order,false);const older=await qaWalletFlowObservation({cold,hot,anchor:98,nonce,build:'x',transport:f.fetch,clock:()=>now});assert.equal(older.status,'PASS');assert.equal(older.current_window,false);assert.equal(older.events.length,0);});
test('V85 exact selected ERC20 successful Transfer logs and decimals; disagreement blocks, no false zero',async()=>{const f=flowRpc({erc:true});const x=await qaWalletFlowObservation({cold,hot,token,nonce,build:'x',transport:f.fetch,clock:()=>now});assert.equal(x.status,'PASS');assert.equal(x.decimals,6);assert.equal(x.totals.COLD_TO_HOT.amount_raw,'16');assert.equal(x.totals.HOT_TO_COLD.amount_raw,'5');assert.equal(x.events[0].log_index,0);assert.equal(x.third_party_erc20_transfer_from_covered,false);const bad=flowRpc({erc:true,bad:true}),b=await qaWalletFlowObservation({cold,hot,token,nonce,build:'x',transport:bad.fetch,clock:()=>now});assert.equal(b.status,'BLOCKED');assert.equal(b.totals,undefined);assert.equal(b.reason,'RECEIPT_DISAGREEMENT');});
test('V85 selected flow review blocks new PAPER entry but not a confirmed adverse exit; malformed owner pair blocked before RPC',async()=>{await assert.rejects(qaWalletFlowObservation({cold,hot:cold}),/PUBLIC_PAIR_REQUIRED/); const bot=qaChainNoiseFactory(qaOriginalBotFactory),flow={required:true,observation:{status:'PASS',checked_ms:now,expires_ms:now+60000,current_window:true,reaction:'FLOW_OBSERVED_REVIEW_NEW_ENTRY',market_direction_verified:false}};let x;
 for(let i=1;i<=180;i++){const t=tick(i,.15*(1+.014*Math.sin(i/8)+.004*Math.sin(i*17)));x=await bot.submit(t,chain(t.ts),t.ts,flow);}assert.equal(x.paper.opened,0);assert.equal(x.entryBlocked,180);assert.equal(x.reason,'WALLET_FLOW_REVIEW_HOLD');
});

test('existing main trading entry executes guarded PAPER before legacy dependencies; no keys, no old bot imports',()=>{
 const root=process.cwd(),out=execFileSync(process.execPath,['--permission','--allow-fs-read='+root,'cybra_trading_bot.mjs','--cybra-guard','paper'],{env:{},timeout:15000,cwd:root,encoding:'utf8'}),x=JSON.parse(out);
 assert.deepEqual([x.accepted,x.rejected,x.new_entry_blocks,x.opened,x.closed,x.open,x.accounting_reconciled,x.financial_posting,x.live_order],[173,7,20,10,10,null,true,false,false]);
 const pins=[['bottb/bot.js','69257a1f5dc61c65352bef315ec9ea1db09208af596580658d862fc5322fcea9'],['+07.04.26 bot.js','a37b537bdc84ab34dac55290891c156214a1af3b255f8c7790f2fae47ef0a96f']];
 for(const [p,h] of pins)assert.equal(createHash('sha256').update(readFileSync(p)).digest('hex'),h);
});
test('public read commands require explicit opt-in; no network on invalid command, live order command or consent failure',async()=>{
 let calls=0;const transport=async()=>{calls++;throw Error('must not call');};for(const args of [['MAIN'],['observe'],['flow'],['submit-order'],['flow','--public-read']]){const x=await runGuardCli(args,{transport,input:(async function*(){yield JSON.stringify({cold,hot,token:null,anchor:null,consent:false});})()});assert.equal(x.status,'BLOCKED');assert.equal(x.live_order,false);}assert.equal(calls,0);
 const f=rpc(),x=await runGuardCli(['observe','--public-read'],{transport:f.fetch,clock:()=>now});assert.equal(x.status,'PASS');assert.equal(f.calls.length,10);
 const g=flowRpc(),y=await runGuardCli(['flow','--public-read'],{transport:g.fetch,clock:()=>now,input:(async function*(){yield JSON.stringify({cold,hot,token:null,anchor:null,consent:true});})()});assert.equal(y.status,'PASS');assert.equal(y.events.length,2);
});
