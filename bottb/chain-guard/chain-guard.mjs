import {qaBinaryMixer} from './binary-mixer.mjs';
// V85: actual public BSC finalized checkpoint, plus separate PAPER noise gate.
// A block is evidence of chain state, never buy/sell evidence for a CEX market.
const bcProviders=['https://bsc-dataseed.bnbchain.org','https://bsc-rpc.publicnode.com'];
const bcHex=/^0x[0-9a-f]{64}$/i,bcQuantity=/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/i;
const bcSha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),b=>b.toString(16).padStart(2,'0')).join('');
function bcRpc(url,transport){
 let id=0;return async(method,params)=>{
  if(!bcProviders.includes(url)||!['eth_chainId','eth_getBlockByNumber','eth_getTransactionReceipt','eth_call'].includes(method))throw Error('RPC_POLICY');
  const requestId=++id,r=await transport(url,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})});
  if(!r.ok||r.redirected||!r.body)throw Error('RPC_HTTP_'+r.status);
  const reader=r.body.getReader(),chunks=[];let count=0;try{for(;;){const {value,done}=await reader.read();if(done)break;count+=value.length;if(count>524288){await reader.cancel();throw Error('RPC_SIZE');}chunks.push(value);}}finally{reader.releaseLock();}
  const raw=new Uint8Array(count);let off=0;for(const c of chunks){raw.set(c,off);off+=c.length;}
  const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));if(x.jsonrpc!=='2.0'||x.id!==requestId||x.error||!Object.hasOwn(x,'result'))throw Error('RPC_RESPONSE');return x.result;
 };
}
export async function qaBotChainObservation({transport=fetch,clock=Date.now,nonce,build}={}){
 const base={format:'CYBRA_BOT_BSC_FINALIZED_V1',network:'BSC_MAINNET_READ_ONLY',chain_id:56,nonce,build,providers:bcProviders.map(x=>new URL(x).hostname),financial_posting:false,live_order:false,market_direction_verified:false};
 const rpcs=bcProviders.map(x=>bcRpc(x,transport)),both=(m,p)=>Promise.all(rpcs.map(call=>call(m,p)));
 const qty=x=>typeof x==='string'&&bcQuantity.test(x)&&BigInt(x)<=BigInt(Number.MAX_SAFE_INTEGER);
 async function project(x){if(!x||![x.number,x.timestamp,x.gasUsed,x.gasLimit].every(qty)||!bcHex.test(x.hash)||!bcHex.test(x.parentHash)||!Array.isArray(x.transactions)||x.transactions.length>10000||!x.transactions.every(h=>typeof h==='string'&&bcHex.test(h)))throw Error('BLOCK_SCHEMA');const gas=Number(BigInt(x.gasUsed)),limit=Number(BigInt(x.gasLimit));if(limit<=0||gas>limit)throw Error('BLOCK_GAS');const p={height:Number(BigInt(x.number)),hash:x.hash.toLowerCase(),parent_hash:x.parentHash.toLowerCase(),timestamp_ms:Number(BigInt(x.timestamp))*1000,transaction_count:x.transactions.length,gas_used:gas,gas_limit:limit};const mix=await qaBinaryMixer.block(p,x.transactions);return {...p,binary_sha256:mix.sha256,binary_bytes:mix.bytes};}
 try{
  const chains=await both('eth_chainId',[]);if(!chains.every(x=>qty(x)&&BigInt(x)===56n))throw Error('CHAIN_MISMATCH');
  const tips=await Promise.all((await both('eth_getBlockByNumber',['finalized',false])).map(project)),h=Math.min(...tips.map(x=>x.height));if(h<1||Math.abs(tips[0].height-tips[1].height)>128)throw Error('FINALIZED_LAG');
  const at='0x'+h.toString(16),parent='0x'+(h-1).toString(16),[rows,prev]=await qaBinaryMixer.batch([at,parent],async tag=>Promise.all((await both('eth_getBlockByNumber',[tag,false])).map(project)),2),equal=(a,b)=>a.binary_sha256===b.binary_sha256&&JSON.stringify(a)===JSON.stringify(b);
  if(!equal(rows[0],rows[1])||rows[0].height!==h||tips.some(t=>t.height===h&&!equal(t,rows[0])))throw Error('FINALIZED_DISAGREEMENT');
  if(!equal(prev[0],prev[1])||prev[0].height!==h-1||prev[0].hash!==rows[0].parent_hash||prev[0].timestamp_ms>rows[0].timestamp_ms)throw Error('PARENT_DISAGREEMENT');
  const retest=await Promise.all((await both('eth_getBlockByNumber',[at,false])).map(project));
  if(retest.some(x=>!equal(x,rows[0])))throw Error('FINALIZED_CHANGED');
  const checked_ms=clock();if(!Number.isSafeInteger(checked_ms)||checked_ms-rows[0].timestamp_ms>120000||rows[0].timestamp_ms>checked_ms+2000)throw Error('FINALIZED_STALE');
  const summary={...base,status:'PASS',binary_mixer:{format:'CYBRA_BINARY_MIXER_V1',data_only:true,parallel_stage_pairs:2,block_sha256:rows[0].binary_sha256,parent_sha256:prev[0].binary_sha256,ordered_tx_hashes_verified:true},checkpoint:rows[0],checked_ms,expires_ms:checked_ms+60000,independent_reads:2,parent_matched:true,retest_matched:true};
  return {...summary,receipt_sha256:await bcSha(summary)};
 }catch(e){return {...base,status:'BLOCKED',reason:/^(RPC_|BLOCK_|CHAIN_|FINALIZED_|PARENT_)[A-Z0-9_]+$/.test(e.message)?e.message:'RPC_UNAVAILABLE',checked_ms:clock()};}
}
// Input contract intentionally distinguishes actual public checkpoint from a
// fixture, and synthetic price pairs from real market evidence.
export function qaChainNoiseFactory(original,{mode='core',budget=10000,scope='fixture'}={}){
 if(!['fixture','public_checkpoint'].includes(scope))throw Error('SCOPE');
 const engine=original({mode,budget}),base=1798240000000;let prevTs=base,prevSeq=0,accepted=0,rejected=0,entryBlocked=0,reason='READY',running=false,stopped=false,events=[];
 const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1e8;
 const report=(reason,detail)=>{events.push({seq:prevSeq,reason,detail});if(events.length>160)events.shift();};
 const snapshot=()=>({scope,market_scope:'SYNTHETIC_PAPER_QUOTES',accepted,rejected,entryBlocked,reason,events:[...events],paper:engine.snapshot(),live_order:false,financial_posting:false});
 function chainOK(c,now){return c?.status==='PASS'&&c.scope===scope&&Number.isSafeInteger(now)&&Number.isSafeInteger(c.checked_ms)&&Number.isSafeInteger(c.expires_ms)&&c.checked_ms<=now&&now<c.expires_ms&&c.expires_ms-c.checked_ms<=60000&&c.parent_matched===true&&c.retest_matched===true;}
 async function submit(t,chain,now,flow={required:false}){
  if(running||stopped)throw Error('BUSY_OR_STOPPED');running=true;
  try{
   const before=engine.snapshot(),bad=()=>{rejected++;engine.invalidateConfirmations();reason=before.open?'POSITION_DATA_UNVERIFIED_NO_NEW_DECISION':'MARKET_NOISE_REJECTED';report(reason,'Оригінальний стан позиції не змінено; одиночний шум не виконує угоду.');return snapshot();};
   if(!t||!Number.isSafeInteger(t.ts)||!Number.isSafeInteger(t.seq)||t.ts<=prevTs||t.ts-prevTs>3600000||t.seq<=prevSeq||!valid(t.a)||!valid(t.b)||!Number.isFinite(t.volume)||t.volume<0||t.volume>1e15)return bad();
   prevTs=t.ts;prevSeq=t.seq;
   const price=(t.a+t.b)/2;if(Math.abs(t.a-t.b)/price>.0015)return bad();
   // After a rejected tick, retained prior confirmations are invalidated.
   // A real, independently corroborated large move is NOT clamped: the original
   // stop-loss / risk-exit still sees it; chain loss only blocks new entries.
   const flowOK=!flow.required||flow.observation?.status==='PASS'&&flow.observation.checked_ms<=now&&flow.observation.expires_ms>now&&flow.observation.current_window===true&&flow.observation.reaction==='NO_PAIR_TRANSFER_IN_THIS_RANGE'&&flow.observation.market_direction_verified===false;const allowEntry=chainOK(chain,now)&&flowOK;if(!allowEntry){entryBlocked++;engine.invalidateConfirmations();}
   const result=await engine.tick(price,t.volume,t.ts,{bids:[[price,150]],asks:[[price,150]]},{allowEntry});
   accepted++;reason=!allowEntry?(result.closed>before.closed?'TRUSTED_PRICE_RISK_EXIT_CHAIN_BLOCKED':(!flowOK?'WALLET_FLOW_REVIEW_HOLD':'CHAIN_BLOCK_NEW_ENTRY')):result.lastReason;
   if(!allowEntry||result.opened!==before.opened||result.closed!==before.closed)report(reason,'Підтверджена синтетична ціна · оригінальна логіка · без live order');
   return snapshot();
  }finally{running=false;}
 }
 function stop(){if(running)throw Error('BUSY');stopped=true;const p=engine.stop();reason='MANUAL_SAFE_STOP_PAPER_LAST_ACCEPTED_PRICE';report(reason,'Ручне завершення лише PAPER за останньою прийнятою синтетичною ціною.');return snapshot();}
 return {submit,snapshot,stop};
}
// Exact user-labelled address pair only. Direct native transfers and selected
// ERC20 Transfer logs from transactions initiated by either labelled wallet.
// Does not infer custody, exchange ownership, third-party intent, internal calls,
// or whole-market whale flows; no arbitrary destinations or transaction writes.
const flowAddress=/^0x[0-9a-f]{40}$/i,flowTransfer='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const flowValue=/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i;
export async function qaWalletFlowObservation({cold,hot,token=null,anchor=null,nonce,build,transport=fetch,clock=Date.now}={}){
 const good=a=>typeof a==='string'&&flowAddress.test(a)&&!/^0x0{40}$/i.test(a);
 if(!good(cold)||!good(hot)||cold.toLowerCase()===hot.toLowerCase()||token!==null&&!good(token))throw Error('PUBLIC_PAIR_REQUIRED');
 if(anchor!==null&&(!Number.isSafeInteger(anchor)||anchor<3))throw Error('RANGE');cold=cold.toLowerCase();hot=hot.toLowerCase();token=token?.toLowerCase()??null;
 const pair_sha256=await bcSha({cold,hot,token}),base={format:'CYBRA_WALLET_FLOW_V1',build,nonce,pair_sha256,network:'BSC_MAINNET_READ_ONLY',scope:token?'SELECTED_ERC20_WALLET_INITIATED_TRANSFERS':'DIRECT_NATIVE_BNB',financial_posting:false,live_order:false,market_direction_verified:false,wallet_roles_owner_declared:true};
 try{
  const cp=await qaBotChainObservation({transport,clock,nonce,build});if(cp.status!=='PASS')throw Error('CHECKPOINT_'+cp.reason);
  const rpcs=bcProviders.map(x=>bcRpc(x,transport)),both=(m,p)=>Promise.all(rpcs.map(call=>call(m,p))),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const h=cp.checkpoint.height,end=anchor===null?h:anchor,start=end-2;if(!Number.isSafeInteger(end)||start<1||end>h||h-end>5000)throw Error('RANGE');
  const direction=(from,to)=>from===cold&&to===hot?'COLD_TO_HOT':from===hot&&to===cold?'HOT_TO_COLD':null;
  const txQty=x=>typeof x==='string'&&flowValue.test(x);
  async function full(x,n){
   if(!x||!bcQuantity.test(x.number)||Number(BigInt(x.number))!==n||!bcHex.test(x.hash)||!bcHex.test(x.parentHash)||!Array.isArray(x.transactions)||x.transactions.length>10000)throw Error('FULL_BLOCK_SCHEMA');
   const seen=new Set(),txs=x.transactions.map(t=>{if(!t||!bcHex.test(t.hash)||!good(t.from)||t.to!==null&&!flowAddress.test(t.to)||!txQty(t.value)||seen.has(t.hash.toLowerCase()))throw Error('TX_SCHEMA');seen.add(t.hash.toLowerCase());return {hash:t.hash.toLowerCase(),from:t.from.toLowerCase(),to:t.to?.toLowerCase()??null,value:BigInt(t.value).toString()};});
   const p={hash:x.hash.toLowerCase(),parent_hash:x.parentHash.toLowerCase(),txs};const mix=await qaBinaryMixer.transactions(p);return {...p,binary_sha256:mix.sha256,binary_bytes:mix.bytes};
  }
  const events=[];let prev=anchor===null?cp.checkpoint.hash:null,scanned=0,candidates=0,endHash=null;
  const heights=Array.from({length:3},(_,i)=>end-i),packed=await qaBinaryMixer.batch(heights,async height=>Promise.all((await both('eth_getBlockByNumber',['0x'+height.toString(16),true])).map(x=>full(x,height))),3),binary_blocks=[];
  for(let i=0;i<heights.length;i++){const height=heights[i],b=packed[i];
   if(b[0].binary_sha256!==b[1].binary_sha256)throw Error('BLOCK_BINARY_DISAGREEMENT');binary_blocks.push({height,sha256:b[0].binary_sha256,bytes:b[0].binary_bytes});
   if(!same(b[0],b[1])||prev!==null&&b[0].hash!==prev)throw Error('BLOCK_PAIR_DISAGREEMENT');if(endHash===null)endHash=b[0].hash;prev=b[0].parent_hash;scanned+=b[0].txs.length;
   for(const tx of b[0].txs){
    if(token?tx.from!==cold&&tx.from!==hot:!direction(tx.from,tx.to)||tx.value==='0')continue;
    if(++candidates>16)throw Error('CANDIDATE_LIMIT');
    function receipt(x){
     if(!x||x.transactionHash?.toLowerCase()!==tx.hash||x.blockHash?.toLowerCase()!==b[0].hash||!bcQuantity.test(x.blockNumber)||Number(BigInt(x.blockNumber))!==height||!['0x0','0x1'].includes(x.status)||!Array.isArray(x.logs)||x.logs.length>1000)throw Error('RECEIPT_SCHEMA');
     if(x.status==='0x0')return {success:false,events:[]};
     if(!token)return {success:true,events:[{tx_hash:tx.hash,height,direction:direction(tx.from,tx.to),amount_raw:tx.value,log_index:null}]};
     const found=[],ids=new Set();
     for(const l of x.logs){
      if(l?.address?.toLowerCase()!==token||l.topics?.[0]?.toLowerCase()!==flowTransfer)continue;
      // ERC721 has a fourth indexed topic; ignore instead of counting NFTs.
      if(!Array.isArray(l.topics)||l.topics.length!==3)continue;
      const t=l.topics.slice(1);if(!t.every(v=>typeof v==='string'&&/^0x0{24}[a-f0-9]{40}$/i.test(v))||!bcHex.test(l.data)||!bcQuantity.test(l.logIndex)||ids.has(l.logIndex)||l.removed===true||l.transactionHash?.toLowerCase()!==tx.hash||l.blockHash?.toLowerCase()!==b[0].hash)throw Error('TRANSFER_LOG_SCHEMA');
      ids.add(l.logIndex);const d=direction('0x'+t[0].slice(-40).toLowerCase(),'0x'+t[1].slice(-40).toLowerCase());if(d&&BigInt(l.data)>0n)found.push({tx_hash:tx.hash,height,direction:d,amount_raw:BigInt(l.data).toString(),log_index:Number(BigInt(l.logIndex))});
     }
     return {success:true,events:found};
    }
    const checked=(await both('eth_getTransactionReceipt',[tx.hash])).map(receipt);if(!same(checked[0],checked[1]))throw Error('RECEIPT_DISAGREEMENT');events.push(...checked[0].events);
   }
  }
  const endAgain=(await both('eth_getBlockByNumber',['0x'+end.toString(16),false]));if(endAgain.some(x=>x?.hash?.toLowerCase()!==endHash))throw Error('CHECKPOINT_CHANGED');
  let decimals=18;
  if(token){decimals=null;try{const ds=await both('eth_call',[{to:token,data:'0x313ce567'},'0x'+end.toString(16)]);if(ds.every(x=>bcHex.test(x)&&BigInt(x)<=255n)&&ds[0].toLowerCase()===ds[1].toLowerCase())decimals=Number(BigInt(ds[0]));}catch{}}
  const totals={};for(const d of ['COLD_TO_HOT','HOT_TO_COLD']){const list=events.filter(e=>e.direction===d);totals[d]={count:list.length,amount_raw:list.reduce((n,e)=>n+BigInt(e.amount_raw),0n).toString()};}
  const checked_ms=clock(),core={...base,status:'PASS',binary_mixer:{format:'CYBRA_BINARY_MIXER_V1',data_only:true,parallel_block_pairs:3,blocks:binary_blocks},checkpoint_height:end,checkpoint_hash:endHash,current_window:anchor===null,current_finalized_height:h,from_height:start,to_height:end,blocks:3,transactions_scanned:scanned,candidate_receipts:candidates,decimals,events,totals,checked_ms,expires_ms:checked_ms+60000,reaction:events.length?'FLOW_OBSERVED_REVIEW_NEW_ENTRY':'NO_PAIR_TRANSFER_IN_THIS_RANGE',coverage:'EXACT_3_FINALIZED_BLOCKS_NOT_FULL_HISTORY',native_internal_transfers_covered:false,third_party_erc20_transfer_from_covered:false};
  return {...core,receipt_sha256:await bcSha(core)};
 }catch(e){return {...base,status:'BLOCKED',reason:/^(CHECKPOINT_|RPC_|FULL_|TX_|BLOCK_|RECEIPT_|TRANSFER_|CANDIDATE_|RANGE)[A-Z0-9_]*$/.test(e.message)?e.message:'FLOW_UNAVAILABLE',checked_ms:clock(),reaction:'HOLD_NEW_ENTRIES_NO_MARKET_DIRECTION'};}
}
