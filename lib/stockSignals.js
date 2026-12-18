/**
 * Live stock-specific signal engine.
 *
 * Isolated from the CFTC COT + macro scoring path used by FX, indices,
 * commodities and crypto. Stocks are scored from live market data returned by
 * TradingView's scanner endpoint (momentum vs S&P 500, trend, RSI, analyst
 * consensus, and fundamentals).
 */

export const STOCK_TV_SYMBOLS = {
  NVDA: 'NASDAQ:NVDA',
  AAPL: 'NASDAQ:AAPL',
  AMZN: 'NASDAQ:AMZN',
  GOOGL: 'NASDAQ:GOOGL',
  META: 'NASDAQ:META',
  MSFT: 'NASDAQ:MSFT',
  IBM: 'NYSE:IBM',
  TSLA: 'NASDAQ:TSLA',
  AMD: 'NASDAQ:AMD',
  ORCL: 'NYSE:ORCL',
  JPM: 'NYSE:JPM',
  V: 'NYSE:V',
  XOM: 'NYSE:XOM',
  LLY: 'NYSE:LLY',
  WMT: 'NASDAQ:WMT',
  COST: 'NASDAQ:COST',
  AVGO: 'NASDAQ:AVGO',
  NFLX: 'NASDAQ:NFLX',
  'BRK.B': 'NYSE:BRK.B',
  PLTR: 'NASDAQ:PLTR',
  TSM: 'NYSE:TSM',
  MU: 'NASDAQ:MU',
  QCOM: 'NASDAQ:QCOM',
  INTC: 'NASDAQ:INTC',
  CRM: 'NYSE:CRM',
  NOW: 'NYSE:NOW',
  ADBE: 'NASDAQ:ADBE',
  CRWD: 'NASDAQ:CRWD',
  JNJ: 'NYSE:JNJ',
  PG: 'NYSE:PG',
  KO: 'NYSE:KO',
  MCD: 'NYSE:MCD',
  UNH: 'NYSE:UNH',
  HD: 'NYSE:HD',
  CVX: 'NYSE:CVX',
  CAT: 'NYSE:CAT',
};

export const STOCK_IDS = Object.keys(STOCK_TV_SYMBOLS);

const BENCHMARK_SYMBOL = 'AMEX:SPY';
const SCAN_URL = 'https://scanner.tradingview.com/america/scan';
const CACHE_TTL_MS = 2 * 60 * 1000;

const COLUMNS = [
  'close',
  'change',
  'Perf.1M',
  'Perf.3M',
  'Perf.6M',
  'Perf.YTD',
  'RSI',
  'SMA50',
  'SMA200',
  'price_earnings_ttm',
  'earnings_per_share_diluted_ttm',
  'recommendation_mark',
  'relative_volume_10d_calc',
];

let cache = { ts: 0, stocks: null };

const clamp2 = (n) => Math.max(-2, Math.min(2, n));
const round = (n, digits = 2) =>
  typeof n === 'number' && Number.isFinite(n) ? +n.toFixed(digits) : null;

function componentRelativeStrength(perf1M, perf3M, perf6M, bench) {
  const rel = (stock, market) =>
    typeof stock === 'number' && typeof market === 'number' ? stock - market : null;

  const r1 = rel(perf1M, bench.perf1M);
  const r3 = rel(perf3M, bench.perf3M);
  const r6 = rel(perf6M, bench.perf6M);

  // Blend short, medium and longer relative performance (3M weighted highest).
  const parts = [
    [r1, 0.2],
    [r3, 0.5],
    [r6, 0.3],
  ].filter(([value]) => value !== null);

  if (!parts.length) return 0;

  const weightTotal = parts.reduce((sum, [, weight]) => sum + weight, 0);
  const blended = parts.reduce((sum, [value, weight]) => sum + value * weight, 0) / weightTotal;

  if (blended >= 10) return 2;
  if (blended >= 3) return 1;
  if (blended <= -10) return -2;
  if (blended <= -3) return -1;
  return 0;
}

function componentTrend(price, sma50, sma200) {
  let score = 0;
  let available = 0;

  if (typeof price === 'number' && typeof sma50 === 'number') {
    available += 1;
    score += price > sma50 ? 1 : price < sma50 ? -1 : 0;
  }
  if (typeof price === 'number' && typeof sma200 === 'number') {
    available += 1;
    score += price > sma200 ? 1 : price < sma200 ? -1 : 0;
  }

  return available ? clamp2(score) : 0;
}

function componentRsi(rsi) {
  if (typeof rsi !== 'number') return 0;
  if (rsi >= 65) return 2;
  if (rsi >= 55) return 1;
  if (rsi <= 35) return -2;
  if (rsi <= 45) return -1;
  return 0;
}

function componentAnalyst(recommendationMark) {
  if (typeof recommendationMark !== 'number') return 0;
  // TradingView recommendation_mark: 1 = Strong Buy, 5 = Strong Sell.
  if (recommendationMark <= 1.75) return 2;
  if (recommendationMark <= 2.25) return 1;
  if (recommendationMark <= 2.75) return 0;
  if (recommendationMark <= 3.25) return -1;
  return -2;
}

function componentFundamentals(peTTM, epsTTM) {
  if (typeof peTTM !== 'number' && typeof epsTTM !== 'number') return 0;

  let score = 0;
  if (typeof epsTTM === 'number') {
    if (epsTTM > 0) score += 1;
    else if (epsTTM < 0) score -= 2;
  }
  if (typeof peTTM === 'number' && peTTM > 0) {
    if (peTTM <= 25) score += 1;
    else if (peTTM > 60) score -= 1;
  } else if (typeof epsTTM === 'number' && epsTTM < 0) {
    score -= 1;
  }

  return clamp2(score);
}

function biasFromScore(score) {
  if (score >= 5) return 'Very Bullish';
  if (score >= 1) return 'Bullish';
  if (score === 0) return 'Neutral';
  if (score >= -4) return 'Bearish';
  return 'Very Bearish';
}

export function scoreStockRow(row, benchmark = {}) {
  const cols = {};
  COLUMNS.forEach((name, index) => {
    cols[name] = row[index];
  });

  const price = cols.close;
  const perf1M = cols['Perf.1M'];
  const perf3M = cols['Perf.3M'];
  const perf6M = cols['Perf.6M'];
  const rsi = cols.RSI;
  const sma50 = cols.SMA50;
  const sma200 = cols.SMA200;
  const peTTM = cols.price_earnings_ttm;
  const epsTTM = cols.earnings_per_share_diluted_ttm;
  const analystMark = cols.recommendation_mark;

  const signals = {
    relativeStrength: componentRelativeStrength(perf1M, perf3M, perf6M, benchmark),
    trend: componentTrend(price, sma50, sma200),
    rsi: componentRsi(rsi),
    analyst: componentAnalyst(analystMark),
    fundamentals: componentFundamentals(peTTM, epsTTM),
  };

  const score = Object.values(signals).reduce((sum, value) => sum + value, 0);

  return {
    score,
    bias: biasFromScore(score),
    signals,
    raw: {
      price: round(price),
      changePct: round(cols.change),
      perf1M: round(perf1M),
      perf3M: round(perf3M),
      perf6M: round(perf6M),
      perfYTD: round(cols['Perf.YTD']),
      rsi: round(rsi),
      sma50: round(sma50),
      sma200: round(sma200),
      peTTM: round(peTTM),
      epsTTM: round(epsTTM),
      analystMark: round(analystMark),
      relativeVolume: round(cols.relative_volume_10d_calc),
    },
  };
}

function columnsToObject(row) {
  const obj = {};
  COLUMNS.forEach((name, index) => {
    obj[name] = row[index];
  });
  return obj;
}

async function fetchAllStockSignals() {
  const tickers = [...STOCK_IDS.map((id) => STOCK_TV_SYMBOLS[id]), BENCHMARK_SYMBOL];
  const body = {
    symbols: { tickers, query: { types: [] } },
    columns: COLUMNS,
  };

  const res = await fetch(SCAN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`TradingView scanner error ${res.status}`);
  }

  const json = await res.json();
  const rows = json?.data;
  if (!Array.isArray(rows) || !rows.length) {
    throw new Error('TradingView scanner returned no stock data');
  }

  const bySymbol = new Map();
  for (const row of rows) {
    if (row && typeof row.s === 'string' && Array.isArray(row.d)) {
      bySymbol.set(row.s, columnsToObject(row.d));
    }
  }

  const benchmarkRow = bySymbol.get(BENCHMARK_SYMBOL) || {};
  const benchmark = {
    perf1M: benchmarkRow['Perf.1M'],
    perf3M: benchmarkRow['Perf.3M'],
    perf6M: benchmarkRow['Perf.6M'],
  };

  const now = Date.now();
  const stocks = {};
  for (const id of STOCK_IDS) {
    const tvSymbol = STOCK_TV_SYMBOLS[id];
    const cols = bySymbol.get(tvSymbol);
    if (!cols) continue;

    const row = COLUMNS.map((name) => cols[name]);
    const scored = scoreStockRow(row, benchmark);

    stocks[id] = {
      id,
      symbol: tvSymbol,
      ...scored,
      source: 'TradingView Scanner (Live)',
      lastUpdated: now,
    };
  }

  return stocks;
}

export async function fetchStockSignals(assetIds = []) {
  const now = Date.now();
  const stale = !cache.stocks || now - cache.ts > CACHE_TTL_MS;

  if (stale) {
    try {
      const stocks = await fetchAllStockSignals();
      cache = { ts: now, stocks };
    } catch (error) {
      // Keep serving the last good snapshot during a transient upstream outage.
      if (!cache.stocks) throw error;
    }
  }

  const requested = assetIds.length ? assetIds : STOCK_IDS;
  const result = {};
  for (const id of requested) {
    if (cache.stocks[id]) result[id] = cache.stocks[id];
  }
  return result;
}
