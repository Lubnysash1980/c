// Pinned original source snippets. Local globals and deterministic clock; no imports or external API.
export function qaOriginalBotFactory(opts={}){
 const {budget=10000,direction='mixed',mode='consensus',entryFeePct=.04,exitFeePct=.04}=opts;
 if(!Number.isSafeInteger(budget)||budget<100||budget>100000||!['mixed','long','short'].includes(direction)||!['core','consensus'].includes(mode)||![entryFeePct,exitFeePct].every(x=>Number.isFinite(x)&&x>=0&&x<=10))throw Error('INPUT');
 let time=1798240000000,step=0,closed=0,opened=0,dailyLoss=0,pool=0,fees=0,realized=0,stopped=false,riskLocked=false,cooldownUntil=0,lastSide=null,events=[],ticks=[],lastVote=null,lastReason='WARMUP',lastPrice=.15;
 const console={log(){}},Date={now:()=>time},global={},CONFIG={signal:{WINDOW:30,TIME_WINDOW:10000,CONFIRM_TICKS:3},risk:{TAKE_PROFIT:.2,STOP_LOSS:.35},cooldown:{ENABLED:true,MIN_MS:5000,MULTIPLIER:.5,SWING_LOOKBACK:14,SWING_THRESHOLD_PERCENT:.3}};
 const SIM_CFG={SPREAD:0,SLIPPAGE_FACTOR:0,FEE_TAKER:entryFeePct/100},simState={balance:budget,positions:[],trades:[]},state={status:'IDLE',entry:null,side:null},adaptiveState={get:()=>({deviation:.001,volatility:.0005,volume:1.3})};
 class RingBuffer {
  constructor(size) {
    this.size = size;
    this.prices = [];
    this.volumes = [];
  }
  push(price, volume) {
    this.prices.push(price);
    this.volumes.push(volume);
    if (this.prices.length > this.size) this.prices.shift();
    if (this.volumes.length > this.size) this.volumes.shift();
  }
  get length() { return this.prices.length; }
  getPrices() { return [...this.prices]; }
  getVolumes() { return [...this.volumes]; }
}
 const buffers=new RingBuffer(30);let tsQueue=[],tsHead=0,volStats={n:0,mean:0,M2:0},cachedVolumeSpike=1;
 const avg = arr => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0;

function addTimestamp(ts) { tsQueue.push(ts); }
function pruneTimestamps(now) {
  const limit = now - CONFIG.signal.TIME_WINDOW;
  while (tsHead < tsQueue.length && tsQueue[tsHead] < limit) tsHead++;
}
function getRecentCount() { return tsQueue.length - tsHead; }

function updateVolStats(x) {
  volStats.n++;
  const delta = x - volStats.mean;
  volStats.mean += delta / volStats.n;
  const delta2 = x - volStats.mean;
  volStats.M2 += delta * delta2;
}
function volatility() { return volStats.n < 2 ? 0 : Math.sqrt(volStats.M2 / (volStats.n - 1)); }
function deviation(price) {
  if (buffers.length < 5) return 0;
  const prices = buffers.getPrices();
  const mean = avg(prices);
  return mean === 0 ? 0 : (price - mean) / mean;
}
function volumeSpike() { return buffers.length < 5 ? 1 : cachedVolumeSpike; }

function getAverageSwingPercent() {
  const prices = buffers.getPrices();
  if (prices.length < CONFIG.cooldown.SWING_LOOKBACK) return 0;
  const recent = prices.slice(-CONFIG.cooldown.SWING_LOOKBACK);
  let swings = [];
  for (let i = 1; i < recent.length; i++) {
    const change = Math.abs((recent[i] - recent[i-1]) / recent[i-1]) * 100;
    if (change >= CONFIG.cooldown.SWING_THRESHOLD_PERCENT) swings.push(change);
  }
  if (swings.length === 0) return 0;
  return swings.reduce((a,b)=>a+b,0) / swings.length;
}

function calculateCooldownDuration() {
  if (!CONFIG.cooldown.ENABLED) return 0;
  const swing = getAverageSwingPercent();
  if (swing === 0) return CONFIG.cooldown.MIN_MS;
  const dynamicMs = swing * CONFIG.cooldown.MULTIPLIER * 1000;
  return Math.max(CONFIG.cooldown.MIN_MS, dynamicMs);
}
 function checkDeviation(price) {
  const dev = deviation(price);
  const threshold = adaptiveState.get().deviation;
  return Math.abs(dev) > threshold ? dev : null;
}
function checkVolatility() { return volatility() > adaptiveState.get().volatility; }
function checkVolume() { return volumeSpike() > adaptiveState.get().volume; }
function buildSignal(price) {
  const dev = checkDeviation(price);
  if (!dev) return null;
  if (!checkVolatility()) return null;
  if (!checkVolume()) return null;
  return { side: dev > 0 ? "short" : "long", dev, vol: volatility(), volSpike: volumeSpike(), ts: Date.now() };
}
function tripleCheck() {
  const now = Date.now();
  addTimestamp(now);
  pruneTimestamps(now);
  return getRecentCount() >= CONFIG.signal.CONFIRM_TICKS;
}
function detectManipulation() {
  if (buffers.length < 10) return false;
  const prices = buffers.getPrices();
  const recent = prices.slice(-10);
  const last = recent[recent.length-1];
  const mean = avg(recent);
  const variance = avg(recent.map(p => Math.pow(p-mean,2)));
  const std = Math.sqrt(variance);
  if (std === 0) return false;
  const z = (last - mean) / std;
  const volSpike = volumeSpike();
  if (Math.abs(z) > 2.5 && volSpike > 2.5) {
    console.log("\n[MANIPULATION]");
    return true;
  }
  return false;
}
 function exitSignal(price) {
  if (state.status !== "IN_TRADE") return null;
  const tpPrice = state.side === "long"
    ? state.entry * (1 + CONFIG.risk.TAKE_PROFIT / 100)
    : state.entry * (1 - CONFIG.risk.TAKE_PROFIT / 100);
  const slPrice = state.side === "long"
    ? state.entry * (1 - CONFIG.risk.STOP_LOSS / 100)
    : state.entry * (1 + CONFIG.risk.STOP_LOSS / 100);
  let exit = null;
  if (state.side === "long") {
    if (price >= tpPrice) exit = "TP";
    if (price <= slPrice) exit = "SL";
  } else {
    if (price <= tpPrice) exit = "TP";
    if (price >= slPrice) exit = "SL";
  }
  return exit;
}
global.getTrend = function(price) {
  const prices = buffers.getPrices();
  if (prices.length < 10) return "SIDEWAYS";
  const short = avg(prices.slice(-5));
  const long = avg(prices.slice(-10));
  if (short > long * 1.001) return "UP";
  if (short < long * 0.999) return "DOWN";
  return "SIDEWAYS";
};
global.getMomentum = function(price) {
  const prices = buffers.getPrices();
  if (prices.length < 3) return 0;
  return (prices.at(-1) - prices.at(-3)) / prices.at(-3);
};
global.getATR = function(price) {
  const prices = buffers.getPrices();
  if (prices.length < 14) return price * 0.01;
  let tr = 0;
  for (let i = 1; i < 14; i++) {
    tr += Math.abs(prices.at(-i) - prices.at(-i-1));
  }
  return tr / 14;
};
 // Exact original decision module IIFEs; only a local object can be written.
 (function initSmartTrading() {
  if (global.__MODULE_12__) return;
  global.__MODULE_12__ = true;
  console.log("🧠 MODULE 12 ACTIVE");

  const cfg = {
    impulse: 0.004,
    fakeThreshold: 0.002,
    minMove: 0.003
  };
  const st = { lastPrice: null, lastHigh: null, lastLow: null, direction: null, entry: null, peak: 0 };

  global.smartTrade = function(price) {
    if (!st.lastPrice) {
      st.lastPrice = price;
      st.lastHigh = price;
      st.lastLow = price;
      return { action: "WAIT" };
    }
    const change = (price - st.lastPrice) / st.lastPrice;
    if (price > st.lastHigh) st.lastHigh = price;
    if (price < st.lastLow) st.lastLow = price;
    const fakeUp = price < st.lastHigh * (1 - cfg.fakeThreshold);
    const fakeDown = price > st.lastLow * (1 + cfg.fakeThreshold);
    if (fakeUp || fakeDown) {
      console.log("🚫 FAKE BREAKOUT");
      return { action: "HOLD", reason: "fake" };
    }
    if (Math.abs(change) < cfg.impulse) return { action: "HOLD", reason: "no_impulse" };
    const direction = change > 0 ? "LONG" : "SHORT";
    console.log("📊 SIGNAL:", direction, change);
    st.lastPrice = price;
    return { action: direction, confidence: Math.abs(change) };
  };

  global.managePosition = function(price) {
    if (!st.entry) return;
    const profit = (price - st.entry) / st.entry;
    if (profit > st.peak) st.peak = profit;
    if (profit < st.peak - 0.002) {
      console.log("💰 TAKE PROFIT (dynamic)");
      st.entry = null; st.peak = 0;
      return "CLOSE";
    }
    return "HOLD";
  };

  global.openPosition = function(price, direction) {
    st.entry = price;
    st.direction = direction;
    st.peak = 0;
    console.log("🚀 OPEN", direction, "at", price);
  };
})();
(function initModule13() {
  if (global.__MODULE_13__) return;
  global.__MODULE_13__ = true;
  console.log("⚖️ MODULE 13 ACTIVE");
  const bs = { lastTrade: null, streak: 0 };
  global.balanceFilter = function(signal) {
    if (!signal || signal.action === "HOLD") return signal;
    if (bs.lastTrade === signal.action) bs.streak++;
    else bs.streak = 0;
    if (bs.streak >= 2) {
      console.log("⚖️ BLOCKED OVERBIAS:", signal.action);
      return { action: "HOLD", reason: "overbias" };
    }
    bs.lastTrade = signal.action;
    return signal;
  };
})();
(function initModule15() {
  if (global.__MODULE_15__) return;
  global.__MODULE_15__ = true;
  console.log("⚡ MODULE 15 ACTIVE (з перевіркою ціни)");

  const vf = { prices: [] };
  const vcfg = {
    window: 20,
    minVolatility: 0.02,     // %
    maxVolatility: 5,        // %
    minPrice: 0.0001,        // мінімальна реальна ціна (DOGE ~0.15)
    maxPrice: 1000           // максимальна реальна ціна
  };

  global.volatilityCheck = function(price) {
    // 1. ВІДСІЧЕННЯ НЕКОРЕКТНИХ ЦІН
    if (!price || !Number.isFinite(price) || price <= 0) {
      return { action: "WAIT", reason: "invalid_price" };
    }
    if (price < vcfg.minPrice || price > vcfg.maxPrice) {
      // тихо ігноруємо – не спамимо в лог
      return { action: "WAIT", reason: "price_out_of_range" };
    }

    // 2. Накопичення тільки чистих цін
    vf.prices.push(price);
    if (vf.prices.length > vcfg.window) vf.prices.shift();
    if (vf.prices.length < vcfg.window) {
      return { action: "WAIT", reason: "collecting" };
    }

    // 3. Обчислення волатильності (min > 0 гарантовано)
    const min = Math.min(...vf.prices);
    const max = Math.max(...vf.prices);
    const volPercent = ((max - min) / min) * 100;

    // 4. Захист від аномалій (хоча їх вже не буде)
    if (!Number.isFinite(volPercent) || volPercent > 100) {
      return { action: "HOLD", reason: "vol_out_of_range" };
    }
    if (volPercent < vcfg.minVolatility) return { action: "HOLD", reason: "low_vol" };
    if (volPercent > vcfg.maxVolatility) return { action: "HOLD", reason: "high_vol" };

    return { action: "TRADE", volatility: volPercent };
  };
})();
(function initModule14() {
  if (global.__MODULE_14__) return;
  global.__MODULE_14__ = true;
  console.log("📈 MODULE 14 ACTIVE");
  const at = { entry: null, peak: 0, direction: null };
  global.adaptiveTrade = function(price, action) {
    if (action === "LONG" || action === "SHORT") {
      at.entry = price;
      at.peak = 0;
      at.direction = action;
      console.log("🚀 ENTRY:", action, price);
      return;
    }
    if (!at.entry) return;
    let profit = 0;
    if (at.direction === "LONG") profit = (price - at.entry) / at.entry;
    else profit = (at.entry - price) / at.entry;
    if (profit > at.peak) at.peak = profit;
    if (profit < at.peak - 0.003) {
      console.log("💰 ADAPTIVE CLOSE:", profit);
      at.entry = null; at.peak = 0;
      return "CLOSE";
    }
  };
})();
(function initModule16() {
  if (global.__MODULE_16__) return;
  global.__MODULE_16__ = true;
  console.log("🤖 MODULE 16 ACTIVE");
  const aa = { history: [], lastUpdate: Date.now() };
  const aacfg = { window: 50, adaptInterval: 10000 };
  global.autoAdapt = function(price) {
    aa.history.push(price);
    if (aa.history.length > aacfg.window) aa.history.shift();
    if (aa.history.length < aacfg.window) return;
    const now = Date.now();
    if (now - aa.lastUpdate < aacfg.adaptInterval) return;
    const max = Math.max(...aa.history);
    const min = Math.min(...aa.history);
    const vol = (max - min) / min;
    if (vol < 0.002) {
      console.log("🤖 ADAPT: LOW MARKET");
    } else if (vol < 0.005) {
      console.log("🤖 ADAPT: NORMAL MARKET");
    } else {
      console.log("🤖 ADAPT: HIGH VOL MARKET");
    }
    aa.lastUpdate = now;
  };
})();
(function initModule17() {
  if (global.__MODULE_17__) return;
  global.__MODULE_17__ = true;
  console.log("🔁 MODULE 17 ACTIVE");
  const ar = { history: [] };
  const arcfg = { window: 10, reversalThreshold: 0.002 };
  global.antiReversalCheck = function(price) {
    ar.history.push(price);
    if (ar.history.length > arcfg.window) ar.history.shift();
    if (ar.history.length < arcfg.window) return true;
    const first = ar.history[0];
    const last = ar.history[ar.history.length - 1];
    const move = (last - first) / first;
    if (Math.abs(move) > arcfg.reversalThreshold) {
      console.log("⚠️ POSSIBLE REVERSAL");
      return false;
    }
    return true;
  };
})();
(function initModule18() {
  if (global.__MODULE_18__) return;
  global.__MODULE_18__ = true;
  console.log("🛑 MODULE 18 ACTIVE");
  const lc = { losses: 0 };
  global.lossControl = function(result) {
    if (result === "LOSS") {
      lc.losses++;
      console.log("📉 LOSS COUNT:", lc.losses);
    }
    if (result === "PROFIT") lc.losses = 0;
    if (lc.losses >= 3) {
      console.log("🛑 STOP TRADING (LOSS LIMIT)");
      return false;
    }
    return true;
  };
})();
(function initModule19() {
  if (global.__MODULE_19__) return;
  global.__MODULE_19__ = true;
  console.log("💰 MODULE 19 ACTIVE");
  const rp = { entry: null, direction: null };
  global.setEntry = function(price, direction) { rp.entry = price; rp.direction = direction; };
  global.calculatePnL = function(price) {
    if (!rp.entry || !rp.direction) return null;
    let pnl = 0;
    if (rp.direction === "LONG") pnl = (price - rp.entry) / rp.entry;
    else pnl = (rp.entry - price) / rp.entry;
    return pnl;
  };
  global.closeTrade = function(price) {
    const pnl = global.calculatePnL(price);
    if (pnl === null) return null;
    console.log("💰 PnL:", (pnl * 100).toFixed(3) + "%");
    const result = pnl > 0 ? "PROFIT" : "LOSS";
    rp.entry = null; rp.direction = null;
    return result;
  };
})();
(function initModule26_27() {

  if (global.__MODULE_26_27__) return;
  global.__MODULE_26_27__ = true;

  console.log("🧠 MODULE 26 + 27 ACTIVE");

  // ================= MODULE 27: LIQUIDITY FILTER =================
  global.liquidityFilter = function(price) {
    try {
      const orderBook = global.getOrderBook?.();

      if (!orderBook) return true;

      const bids = orderBook.bids || [];
      const asks = orderBook.asks || [];

      const bidVolume = bids.reduce((sum, b) => sum + parseFloat(b[1] || 0), 0);
      const askVolume = asks.reduce((sum, a) => sum + parseFloat(a[1] || 0), 0);

      const imbalance = bidVolume - askVolume;

      // ❌ avoid low liquidity
      if (bidVolume + askVolume < 100) return false;

      // ❌ avoid extreme imbalance (manipulation zones)
      if (Math.abs(imbalance) > (bidVolume + askVolume) * 0.8) return false;

      return true;

    } catch (e) {
      console.log("❌ LIQUIDITY ERROR:", e.message);
      return true;
    }
  };

  // ================= MODULE 26: ENTRY =================
  global.optimizeEntry = function(price, signal) {
    try {
      if (!signal || !signal.action) return null;

      // liquidity check (MODULE 27)
      if (!global.liquidityFilter(price)) return null;

      const trend = global.getTrend?.(price);
      const momentum = global.getMomentum?.(price);

      // avoid sideways market
      if (trend === "SIDEWAYS") return null;

      // momentum confirmation
      if (signal.action === "LONG" && momentum < 0) return null;
      if (signal.action === "SHORT" && momentum > 0) return null;

      return {
        action: signal.action,
        strength: Math.abs(momentum || 0)
      };

    } catch (e) {
      console.log("❌ ENTRY ERROR:", e.message);
      return null;
    }
  };

  // ================= MODULE 26: EXIT =================
  global.optimizeExit = function(price, position) {
    try {
      if (!position) return "HOLD";

      const pnl = global.calculatePnL?.(price) || 0;
      const atr = global.getATR?.(price) || 0;

      // take profit
      if (pnl > atr * 2) {
        return "TAKE_PROFIT";
      }

      // stop loss
      if (pnl < -atr * 1.5) {
        return "STOP_LOSS";
      }

      // trailing
      if (pnl > atr) {
        return "TRAIL";
      }

      return "HOLD";

    } catch (e) {
      console.log("❌ EXIT ERROR:", e.message);
      return "HOLD";
    }
  };

})();
  async function simulatePlaceOrder(side, quantity, price) {
    // PAPER only: reject invalid inputs and charge the entry fee for both sides.
    if (!['long','short'].includes(side) || !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(price) || price <= 0 || !Number.isFinite(simState.balance) || simState.balance <= 0) return null;
    const spreadCost = price * SIM_CFG.SPREAD;
    const slippage = price * SIM_CFG.SLIPPAGE_FACTOR * (Math.random() - 0.5);
    const executionPrice = Math.max(side === 'long' ? price + spreadCost / 2 + slippage : price - spreadCost / 2 + slippage, 1e-8);
    const notional = executionPrice * quantity;
    const fee = notional * SIM_CFG.FEE_TAKER;
    const margin = side === 'short' ? notional * 0.05 : 0;
    const debit = side === 'long' ? notional + fee : margin + fee;
    if (![executionPrice,notional,fee,margin,debit].every(Number.isFinite) || fee < 0 || debit <= 0 || simState.balance < debit) {
      console.log("SIM: insufficient or invalid paper collateral");
      return null;
    }
    simState.balance -= debit;
    simState.positions.push({side,entryPrice:executionPrice,quantity,timestamp:Date.now(),fee,margin,closed:false});
    return {price:executionPrice,quantity,fee};
  }

  function closePosition(position, currentPrice, reason = 'MANUAL') {
    // PAPER only: principal/margin returned once; both entry and exit fees accounted once.
    if (!position || position.closed || !simState.positions.includes(position) ||
        !['long','short'].includes(position.side) || !Number.isFinite(currentPrice) || currentPrice <= 0) return null;
    const {side,entryPrice,quantity,fee:entryFee,margin} = position;
    if (![entryPrice,quantity,entryFee,margin,simState.balance].every(Number.isFinite) ||
        entryPrice <= 0 || quantity <= 0 || entryFee < 0 || margin < 0) return null;
    const pnl = (side === 'long' ? currentPrice-entryPrice : entryPrice-currentPrice) * quantity;
    const exitFee = currentPrice * quantity * SIM_CFG.FEE_TAKER;
    const credit = side === 'long' ? currentPrice*quantity-exitFee : margin+pnl-exitFee;
    const totalPnL = pnl-entryFee-exitFee;
    const nextBalance = simState.balance+credit;
    if (![pnl,exitFee,credit,totalPnL,nextBalance].every(Number.isFinite) || exitFee < 0) return null;
    simState.balance = nextBalance;
    position.closed = true;
    simState.trades.push({side,entryPrice,exitPrice:currentPrice,quantity,pnl:totalPnL,timestamp:Date.now(),reason});
    return totalPnL;
  }
 // Pinned Module 30 weights; collect once per tick, rather than mutating smartTrade three times.
 // Original fallback could bypass core risk checks; here consensus cannot override them.
 const weights=[1.5,1.2,1,1.2,2,1.3];let recentConfirm=0;
 const event=(type,detail={})=>{events.push({step,ts:time,type,...detail});if(events.length>240)events.shift();};
 const pos=()=>simState.positions.find(p=>!p.closed);
 function snapshot(){const p=pos();return {step,ts:time,price:lastPrice,cash:simState.balance,open:p?{side:p.side,price:p.entryPrice,qty:p.quantity}:null,opened,closed,clean_pnl:realized,owner_pool:pool,fees,risk_locked:riskLocked,stopped,lastReason,lastVote,confirmations:recentConfirm,events:[...events],ticks:[...ticks],financial_posting:false,live_order:false};}
 function close(price,why){const p=pos();if(!p)return;SIM_CFG.FEE_TAKER=exitFeePct/100;let pnl;try{pnl=closePosition(p,price,why);}finally{SIM_CFG.FEE_TAKER=entryFeePct/100;}if(pnl===null)throw Error('PAPER_CLOSE');const owner=pnl>0?pnl/2:0;simState.balance-=owner;pool+=owner;realized+=pnl;fees+=price*p.quantity*exitFeePct/100;closed++;if(pnl<0)dailyLoss-=pnl;global.lossControl(pnl>0?'PROFIT':'LOSS');global.closeTrade(price);state.status='IDLE';state.entry=null;state.side=null;simState.positions=[];simState.trades=[];cooldownUntil=time+calculateCooldownDuration();event('CLOSE',{side:p.side,reason:why,pnl,owner_fee:owner});}
 let busy=false;
 async function tick(price,volume,ts,book=null,gate={allowEntry:true}){
  if(stopped||busy)throw Error('STOPPED_OR_BUSY');if(!Number.isFinite(price)||price<=0||price>1e8||!Number.isFinite(volume)||volume<0||volume>1e15||!Number.isSafeInteger(ts)||ts<=time||ts-time>3600000)throw Error('BAD_TICK');
  if(book!==null&&(!Array.isArray(book.bids)||!Array.isArray(book.asks)||book.bids.length>20||book.asks.length>20||[...book.bids,...book.asks].some(x=>!Array.isArray(x)||x.length!==2||!x.every(n=>Number.isFinite(n)&&n>=0))))throw Error('BOOK');
  busy=true;try{
   time=ts;step++;lastPrice=price;buffers.push(price,volume);updateVolStats(price);const vols=buffers.getVolumes();cachedVolumeSpike=avg(vols)===0?1:volume/avg(vols);global.getOrderBook=()=>book;
   const vol=global.volatilityCheck(price),smart=global.smartTrade(price),filtered=global.balanceFilter(smart),anti=global.antiReversalCheck(price),loss=global.lossControl('CHECK'),liquidity=book!==null&&global.liquidityFilter(price);
   global.autoAdapt(price);const votes=[vol?.action==='TRADE',smart?.action==='LONG'||smart?.action==='SHORT',filtered?.action!=='HOLD'&&filtered?.action!=='WAIT',anti,loss,liquidity],ratio=votes.reduce((a,v,i)=>a+(v?weights[i]:0),0)/weights.reduce((a,b)=>a+b,0);
   const signal=buildSignal(price),manip=detectManipulation();const directionCheck=signal&&global.optimizeEntry(price,{action:signal.side.toUpperCase()});lastVote={votes,ratio,smart:smart?.reason??smart?.action,volatility:vol?.reason??vol?.action,book:book===null?'UNKNOWN':'FIXTURE',signal:signal?.side??null,entry26:directionCheck?.action??null,loss_guard:loss,manipulation:manip};
   // Always evaluate exits before entry locks, fixing the original riskCheck-before-exit ordering.
   if(pos()){const e=exitSignal(price),adaptive=global.adaptiveTrade(price,'HOLD');if(e)close(price,e);else if(mode==='consensus'&&adaptive==='CLOSE')close(price,'M14_TRAILING');}
   if(dailyLoss>=budget*.05||!loss||simState.balance<=0){riskLocked=true;if(pos())close(price,'RISK_STOP');}
   if(riskLocked)lastReason='RISK_LOCK';else if(pos())lastReason='IN_POSITION';else if(gate.allowEntry!==true){invalidateConfirmations();lastReason='EXTERNAL_ENTRY_GATE';}else if(opened>=10)lastReason='DAILY_TRADE_LIMIT';else if(time<cooldownUntil)lastReason='COOLDOWN';else if(manip)lastReason='MANIPULATION';else if(!signal)lastReason='NO_CORE_SIGNAL';else if(direction!=='mixed'&&direction!==signal.side)lastReason='DIRECTION_FILTER';else if(mode==='consensus'&&(!liquidity||ratio<.55))lastReason='M30_CONSENSUS_BLOCK';else{
    // Same original 10-second time window; additional same-side reset avoids mixing opposing signals.
    if(lastSide!==signal.side){lastSide=signal.side;tsQueue=[];tsHead=0;}
    const confirmed=tripleCheck();recentConfirm=getRecentCount();lastReason=confirmed?'PAPER_ENTRY':'WAIT_3_IN_10_SECONDS';
    if(confirmed){const qty=Math.floor(Math.min(simState.balance*.01/(price*.0035),simState.balance*.1/price)*1000)/1000;
     const out=qty>0?await simulatePlaceOrder(signal.side,qty,price):null;
     if(out){state.status='IN_TRADE';state.entry=out.price;state.side=signal.side;opened++;fees+=out.fee;global.setEntry(out.price,signal.side.toUpperCase());global.adaptiveTrade(out.price,signal.side.toUpperCase());event('OPEN',{side:signal.side,price:out.price,qty:out.quantity,reason:mode==='consensus'?'CORE_AND_M30':'CORE',votes:ratio});}else lastReason='COLLATERAL_BLOCK';
     tsQueue=[];tsHead=0;recentConfirm=0;
    }
   }
   // Keep time queue bounded without altering the active window.
   pruneTimestamps(time);if(tsHead>64){tsQueue=tsQueue.slice(tsHead);tsHead=0;}recentConfirm=getRecentCount();
   ticks.push({step,price,reason:lastReason});if(ticks.length>120)ticks.shift();return snapshot();
  }finally{busy=false;}
 }
 function stop(){if(busy)throw Error('BUSY');if(!stopped){if(pos())close(lastPrice,'SAFE_STOP');stopped=true;}return snapshot();}
 function invalidateConfirmations(){tsQueue=[];tsHead=0;recentConfirm=0;lastSide=null;}
 return {tick,stop,snapshot,invalidateConfirmations};
}
