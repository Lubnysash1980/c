import test from 'node:test';import assert from 'node:assert/strict';
import {qaBinaryMixer as mixer} from '../../bottb/chain-guard/binary-mixer.mjs';import {qaBotChainObservation} from '../../bottb/chain-guard/chain-guard.mjs';
const h=c=>'0x'+c.repeat(64),a=c=>'0x'+c.repeat(40),block={height:100,hash:h('a'),parent_hash:h('b'),timestamp_ms:1798240000000,transaction_count:2,gas_used:100,gas_limit:1000};
test('V87 binary block mixer hashes exact ordered hashes, every field, and rejects malformed count',async()=>{
 const x=await mixer.block(block,[h('c'),h('d')]);assert.equal(x.bytes,165);assert.equal(x.records,2);assert.match(x.sha256,/^[a-f0-9]{64}$/);assert.equal((await mixer.block(block,[h('c'),h('d')])).sha256,x.sha256);
 assert.notEqual((await mixer.block(block,[h('d'),h('c')])).sha256,x.sha256);assert.notEqual((await mixer.block({...block,gas_used:101},[h('c'),h('d')])).sha256,x.sha256);await assert.rejects(mixer.block(block,[h('c')]));await assert.rejects(mixer.block(block,[h('c'),'bad']));
});
test('V87 binary transaction mixer exact uint256, null recipient distinct, and mutation changes digest',async()=>{
 const tx={hash:h('c'),from:a('1'),to:null,value:((1n<<256n)-1n).toString()},b={hash:h('a'),parent_hash:h('b'),txs:[tx]},x=await mixer.transactions(b);assert.equal(x.bytes,174);assert.notEqual((await mixer.transactions({...b,txs:[{...tx,to:a('0')}]})).sha256,x.sha256);assert.notEqual((await mixer.transactions({...b,txs:[{...tx,value:'1'}]})).sha256,x.sha256);await assert.rejects(mixer.transactions({...b,txs:[{...tx,value:(1n<<256n).toString()}]}));
});
test('V87 bounded mixer parallelizes independent reads with stable output order and fails closed on any error',async()=>{
 let active=0,max=0;const r=await mixer.batch([3,1,2,0],async x=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,10+x));active--;return x;},3);assert.equal(max,3);assert.deepEqual(r,[3,1,2,0]);await assert.rejects(mixer.batch([1,2,3],async x=>{if(x===2)throw Error('RPC_FAILURE');return x},2),/RPC_FAILURE/);await assert.rejects(mixer.batch([1],async x=>x,4),/BINARY_BATCH_LIMIT/);
});
test('V87 real RPC protocol schedules block and parent reads in parallel, rejects differing transaction hashes even with same count',async()=>{
 const clock=()=>1798240000000;let active=0,max=0;
 const mock=(tamper=false)=>async(url,req)=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,4));active--;const q=JSON.parse(req.body);let result;if(q.method==='eth_chainId')result='0x38';else{const n=q.params[0]==='finalized'?100:Number(BigInt(q.params[0]));result={number:'0x'+n.toString(16),hash:n===100?h('a'):h('b'),parentHash:n===100?h('b'):h('c'),timestamp:'0x'+Math.floor(clock()/1000-1).toString(16),gasUsed:'0x64',gasLimit:'0x3e8',transactions:[h('d'),tamper&&url.includes('publicnode')?h('e'):h('f')]};}return Response.json({jsonrpc:'2.0',id:q.id,result});};
 const x=await qaBotChainObservation({transport:mock(),clock,nonce:'0x'+'1'.repeat(64),build:'x'});assert.equal(x.status,'PASS');assert.equal(max,4);assert.equal(x.binary_mixer.ordered_tx_hashes_verified,true);assert.equal(x.checkpoint.binary_bytes,165);const bad=await qaBotChainObservation({transport:mock(true),clock,nonce:'0x'+'1'.repeat(64),build:'x'});assert.equal(bad.status,'BLOCKED');assert.equal(bad.reason,'FINALIZED_DISAGREEMENT');
});
