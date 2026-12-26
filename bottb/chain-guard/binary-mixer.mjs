// Data mixer ONLY: canonical binary block/transaction observations, no
// cryptocurrency mixing, account access, signing, writes or payment methods.
export function qaBinaryMixerFactory(){
 const bytes=(s,n)=>{if(typeof s!=='string'||!new RegExp('^0x[0-9a-fA-F]{'+(n*2)+'}$').test(s))throw Error('BINARY_HEX');return Uint8Array.from(s.slice(2).match(/../g),x=>parseInt(x,16));},sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 const integer=n=>{if(!Number.isSafeInteger(n)||n<0)throw Error('BINARY_INT');return BigInt(n);};
 async function block(x,txHashes){
  if(!Array.isArray(txHashes)||txHashes.length>10000||x.transaction_count!==txHashes.length)throw Error('BINARY_TX_COUNT');
  const out=new Uint8Array(1+8*4+32*2+4+txHashes.length*32),dv=new DataView(out.buffer);out[0]=1;
  const nums=[x.height,x.timestamp_ms,x.gas_used,x.gas_limit];for(let i=0;i<nums.length;i++)dv.setBigUint64(1+i*8,integer(nums[i]));out.set(bytes(x.hash,32),33);out.set(bytes(x.parent_hash,32),65);dv.setUint32(97,txHashes.length);for(let i=0;i<txHashes.length;i++)out.set(bytes(txHashes[i],32),101+i*32);
  return {sha256:await sha(out),bytes:out.length,records:txHashes.length};
 }
 async function transactions(x){
  if(!Array.isArray(x.txs)||x.txs.length>10000)throw Error('BINARY_TX_COUNT');
  const out=new Uint8Array(1+64+4+x.txs.length*105),dv=new DataView(out.buffer);out[0]=2;out.set(bytes(x.hash,32),1);out.set(bytes(x.parent_hash,32),33);dv.setUint32(65,x.txs.length);
  let o=69;for(const t of x.txs){out.set(bytes(t.hash,32),o);out.set(bytes(t.from,20),o+32);out[o+52]=t.to===null?0:1;if(t.to!==null)out.set(bytes(t.to,20),o+53);if(typeof t.value!=='string'||!/^(0|[1-9][0-9]{0,77})$/.test(t.value))throw Error('BINARY_VALUE');const n=BigInt(t.value);if(n>=1n<<256n)throw Error('BINARY_VALUE');out.set(bytes('0x'+n.toString(16).padStart(64,'0'),32),o+73);o+=105;}
  return {sha256:await sha(out),bytes:out.length,records:x.txs.length};
 }
 async function batch(items,fn,limit=3){
  if(!Array.isArray(items)||items.length>32||!Number.isInteger(limit)||limit<1||limit>3)throw Error('BINARY_BATCH_LIMIT');
  let cursor=0,error=null;const result=new Array(items.length);
  async function lane(){while(!error&&cursor<items.length){const i=cursor++;try{result[i]=await fn(items[i],i);}catch(e){error=e;}}}
  await Promise.all(Array.from({length:Math.min(limit,items.length)},lane));if(error)throw error;return result;
 }
 return {block,transactions,batch,sha};
}
export const qaBinaryMixer=qaBinaryMixerFactory();
