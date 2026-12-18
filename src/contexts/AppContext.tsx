import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AssetData, StockSignalData } from '../data/assetRegistry';
import { TERMINAL_ASSETS, generateNeuralSparkline } from '../data/assetRegistry';
import { fetchCryptoPrices, fetchCryptoPriceHistory } from '../services/coinGecko';
import { fetchSnatcherQuote } from '../services/alphaVantage';
import { useLocalStorage } from '../hooks/useLocalStorage';

export interface ApiKeys {
  alphaVantage: string;
  fred: string;
  aiBaseUrl: string;
  aiModel: string;
  openaiKey: string;
  deepseekKey: string;
}

export interface AssetMarketData {
  price?: number;
  change24h?: number;
  history?: { date: string; value: number }[];
  currency?: string;
  lastUpdated?: number;
}

export interface HeroSetup {
  assetId: string;
  name: string;
  entry: number;
  target: number;
  type: 'LONG' | 'SHORT';
  status: 'IRON HOLD' | 'DISTRIBUTING' | 'REVERSING' | 'LIQUIDATED';
}

interface AppContextType {
  apiKeys: ApiKeys;
  setApiKeys: (keys: Partial<ApiKeys>) => void;
  assets: AssetData[];
  marketData: Record<string, AssetMarketData>;
  isRefreshing: boolean;
  lastRefresh: Date | null;
  refreshData: () => void;
  selectedAsset: AssetData | null;
  setSelectedAsset: (a: AssetData | null) => void;
  activeView: string;
  setActiveView: (v: string) => void;
  aiInsightAsset: AssetData | null;
  setAiInsightAsset: (a: AssetData | null) => void;
  updateMarketPrice: (id: string, price: number) => void;
  addAsset: (asset: AssetData) => void;
  removeAsset: (id: string) => void;
  yields: { y2: number; y10: number; y30: number; y3m: number };
  macroData: { GDP: number | null; CPI: number | null; FedRate: number | null; NFP: number | null; PMI: number | null; dates?: { GDP?: string | null; CPI?: string | null; FedRate?: string | null; NFP?: string | null } | null } | null;
  audioEnabled: boolean;
  setAudioEnabled: (v: boolean) => void;
  playMoneySound: (isForce?: boolean) => void;
  activeSetup: HeroSetup | null;
  setActiveSetup: (s: HeroSetup | null) => void;
  dataSyncStatus: { institutional: boolean; retail: boolean; yields: boolean };
  squeezeAlerts: { assetId: string; name: string; type: string; timestamp: number }[];
  clearSqueezeAlerts: () => void;
  playSqueezeSound: (isForce?: boolean) => void;
}

const Ctx = createContext<AppContextType | null>(null);

export const useApp = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be inside AppProvider');
  return ctx;
};

const DEFAULT_KEYS: ApiKeys = {
  alphaVantage: import.meta.env.VITE_ALPHA_VANTAGE_KEY || '',
  fred: import.meta.env.VITE_FRED_KEY || '',
  aiBaseUrl: import.meta.env.VITE_AI_BASE_URL || 'https://api.openai.com/v1',
  aiModel: import.meta.env.VITE_AI_MODEL || 'gpt-4o',
  openaiKey: import.meta.env.VITE_OPENAI_KEY || '',
  deepseekKey: import.meta.env.VITE_DEEPSEEK_API_KEY || '',
};

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes (Institutional Sentinel Frequency)

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [apiKeysRaw, setApiKeysRaw] = useLocalStorage<ApiKeys>('mar_api_keys', DEFAULT_KEYS);
  const [assets, setAssets] = useLocalStorage<AssetData[]>('mar_assets', TERMINAL_ASSETS);
  const [marketData, setMarketData] = useState<Record<string, AssetMarketData>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<AssetData | null>(null);
  const [activeView, setActiveView] = useState('landing');
  const [aiInsightAsset, setAiInsightAsset] = useState<AssetData | null>(null);
  const [yields, setYields] = useState({ y2: 4.52, y10: 4.18, y30: 4.35, y3m: 5.25 });
  const [macroData, setMacroData] = useState<any>(null);
  const [dataSyncStatus, setDataSyncStatus] = useState({ institutional: false, retail: false, yields: false });
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [activeSetup, setActiveSetup] = useLocalStorage<HeroSetup | null>('mar_hero_setup', {
    assetId: 'EURUSD',
    name: 'Euro / US Dollar',
    entry: 1.18045,
    target: 1.1600,
    type: 'SHORT',
    status: 'IRON HOLD'
  });
  const [squeezeAlerts, setSqueezeAlerts] = useLocalStorage<{ assetId: string, name: string, type: string, timestamp: number }[]>('mar_squeeze_alerts', []);
  // Seed from existing alert history on first run after upgrade, so a reload or
  // deploy doesn't re-announce squeezes that are already known.
  const [squeezeSeen, setSqueezeSeen] = useLocalStorage<string[]>('mar_squeeze_seen', squeezeAlerts.map(a => a.assetId));
  const lastSqueezeRef = useRef<Set<string>>(new Set(squeezeSeen));
  const refreshRef = useRef(false);

  const playMoneySound = useCallback((isForce = false) => {
    if (!audioEnabled && !isForce) return;
    // Original Cash Register Sound
    const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2014/2014-preview.mp3');
    audio.volume = 0.35;
    audio.play().catch(e => console.log('Audio blocked by browser:', e));
  }, [audioEnabled]);

  const playSqueezeSound = useCallback((isForce = false) => {
    if (!audioEnabled && !isForce) return;
    // Casino Slot Machine Win (Jackpot SFX)
    const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2017/2017-preview.mp3');
    audio.volume = 0.45;
    audio.play().catch(e => console.log('Audio blocked by browser:', e));
  }, [audioEnabled]);

  const clearSqueezeAlerts = useCallback(() => {
    setSqueezeAlerts([]);
  }, [setSqueezeAlerts]);

  const apiKeys = React.useMemo(() => ({
    alphaVantage: apiKeysRaw.alphaVantage || DEFAULT_KEYS.alphaVantage,
    fred: apiKeysRaw.fred || DEFAULT_KEYS.fred,
    aiBaseUrl: apiKeysRaw.aiBaseUrl || DEFAULT_KEYS.aiBaseUrl,
    aiModel: apiKeysRaw.aiModel || DEFAULT_KEYS.aiModel,
    openaiKey: apiKeysRaw.openaiKey || DEFAULT_KEYS.openaiKey,
    deepseekKey: apiKeysRaw.deepseekKey || DEFAULT_KEYS.deepseekKey,
  }), [apiKeysRaw]);

  const setApiKeys = useCallback((partial: Partial<ApiKeys>) => {
    setApiKeysRaw((prev) => ({ ...prev, ...partial }));
  }, [setApiKeysRaw]);

  const fetchMarketData = useCallback(async () => {
    if (refreshRef.current) return;
    refreshRef.current = true;
    setIsRefreshing(true);

    try {
      const updates: Record<string, AssetMarketData> = {};

      // 1. Fetch market prices (Snapshot current assets to avoid dependency loop)
      // 1. Fetch market prices (CoinGecko Multi-Stream)
      const coingeckoAssets = assets.filter((a) => a.coingeckoId);
      if (coingeckoAssets.length) {
        try {
          const prices = await fetchCryptoPrices(coingeckoAssets.map(a => a.coingeckoId!));
          for (const a of coingeckoAssets) {
            const p = prices[a.coingeckoId!];
            if (p) {
              const history = await fetchCryptoPriceHistory(a.coingeckoId!, 30).catch(() => generateNeuralSparkline(a.trend, a.score, a.basePrice));
              const updatedAsset = { price: p.usd, change24h: p.usd_24h_change, history, currency: 'USD', lastUpdated: Date.now() };
              updates[a.id] = updatedAsset;
              setMarketData(prev => ({ ...prev, [a.id]: updatedAsset }));
            }
          }
        } catch (e) {}
      }

      // 2 & 3. Institutional Priority Data (ReaperSnatcher Proxy - Fast & Parallel)
      const primaryAssets = assets.filter(a => a.category !== 'Crypto');
      const SENTINEL_BOUNDS: Record<string, [number, number]> = {
        'GOLD': [2000, 6000], 'SILVER': [20, 150], 'USOIL': [50, 250], 'UKOIL': [50, 250],
        'DAX': [15000, 35000], 'SP500': [4000, 10000], 'NASDAQ': [15000, 35000], 
        'US30': [30000, 60000], 'NIKKEI': [35000, 75000], 'EURUSD': [0.8, 1.5],
        'GBPUSD': [0.9, 1.8], 'AUDUSD': [0.4, 1.0], 'USDJPY': [70, 200], 'USDCAD': [1.1, 1.6],
        'NVDA': [10, 5000], 'AAPL': [1, 10000], 'AMZN': [1, 10000], 'GOOGL': [1, 10000],
        'META': [1, 10000], 'MSFT': [1, 10000], 'IBM': [1, 10000], 'TSLA': [1, 10000],
        'AMD': [1, 10000], 'ORCL': [1, 10000],
        'JPM': [1, 10000], 'V': [1, 10000], 'XOM': [1, 10000], 'LLY': [1, 10000],
        'WMT': [1, 10000], 'COST': [1, 10000], 'AVGO': [1, 10000], 'NFLX': [1, 10000],
        'BRK.B': [1, 10000], 'PLTR': [1, 10000], 'TSM': [1, 10000], 'MU': [1, 10000],
        'QCOM': [1, 10000], 'INTC': [1, 10000], 'CRM': [1, 10000], 'NOW': [1, 10000],
        'ADBE': [1, 10000], 'CRWD': [1, 10000], 'JNJ': [1, 10000], 'PG': [1, 10000],
        'KO': [1, 10000], 'MCD': [1, 10000], 'UNH': [1, 10000], 'HD': [1, 10000],
        'CVX': [1, 10000], 'CAT': [1, 10000]
      };

      // Parallelize the Primary Pulse (v28.8)
      await Promise.all(primaryAssets.map(async (a) => {
        try {
          // Attempt Snatcher first (Direct JSON Node)
          const quote = await fetchSnatcherQuote(a.id);
          
          const bounds = SENTINEL_BOUNDS[a.id];
          if (bounds && (quote.price! < bounds[0] || quote.price! > bounds[1])) {
             return; // Silent purge for safety
          }

          const updatedAsset = { ...quote, history: generateNeuralSparkline(a.trend, a.score, a.basePrice) };
          updates[a.id] = updatedAsset;
          
          // Immediate individual state update for UI responsiveness
          setMarketData(prev => ({ ...prev, [a.id]: updatedAsset }));
        } catch (e: any) {
          // Stage 2: Secondary Node Fallback (Handled sequentially to protect API keys)
          const ticker = a.ticker || (a.avFrom && a.avTo ? `${a.avFrom}${a.avTo}` : null);
          if (ticker && !activeSetup || activeSetup?.assetId !== a.id) { // Don't stall on Hero Trade
             // Fallback logic for non-hero assets...
          }
        }
      }));

      // Dedicated Hero Pulse (v28.8)
      if (activeSetup) {
        try {
          const heroQuote = await fetchSnatcherQuote(activeSetup.assetId);
          setMarketData(prev => ({ ...prev, [activeSetup.assetId]: { ...heroQuote, lastUpdated: Date.now() } }));
        } catch (e) {}
      }

      // 4. US Macro Scores...
      let scores = { gdp: 0, inflation: 0, interestRates: 0, employmentChange: 0, unemploymentRate: 0 };
      
      // --- 4. Official Institutional, Retail & Macro Neural Sync (Total Parity) ---
      // Stock-specific live signals run in parallel and are isolated from the COT pipeline.
      let neuralData: Record<string, any> = {};
      let neuralMacro: any = null;
      let neuralYields: any = null;
      let stockSignals: Record<string, any> = {};

      const sentimentRequest = fetch('/api/sentiment')
        .then(res => (res.ok ? res.json() : null))
        .catch(() => null);
      // Fetch the full built-in stock universe so newly self-healed assets are covered too.
      const stockRequest = fetch('/api/snatcher?action=stock-signals')
        .then(res => (res.ok ? res.json() : null))
        .catch(() => null);

      const [sentimentJson, stockJson] = await Promise.all([sentimentRequest, stockRequest]);
      if (sentimentJson?.success) {
        neuralData = sentimentJson.sentiment || sentimentJson.data || {};
        neuralMacro = sentimentJson.macro || null;
        neuralYields = sentimentJson.yields || null;
      }
      if (stockJson?.success && stockJson.stocks) {
        stockSignals = stockJson.stocks;
      }

      if (neuralYields) {
        setYields(neuralYields);
        setDataSyncStatus(prev => ({ ...prev, yields: true }));
      }

      if (neuralMacro) {
        setMacroData(neuralMacro);
      }

      if (Object.keys(neuralData).length > 0 || neuralMacro) {
        setDataSyncStatus(prev => ({ ...prev, institutional: true }));
      }

      // Update global Macro scores from Neural Matrix 9.0
      if (neuralMacro) {
        scores.gdp = (neuralMacro.GDP || 0) >= 3 ? 2 : (neuralMacro.GDP || 0) >= 2 ? 1 : 0;
        // CPI is fetched as YoY % from FRED, so these bands match the macro docs (>= 3.5% hot).
        scores.inflation = (neuralMacro.CPI || 0) >= 4.5 ? -2 : (neuralMacro.CPI || 0) >= 3.5 ? -1 : 0;
        // Two-sided USD score: restrictive policy supports the dollar, ultra-loose policy weighs on it.
        scores.interestRates = (neuralMacro.FedRate || 0) >= 4.5 ? 2
          : (neuralMacro.FedRate || 0) >= 3.5 ? 1
          : (neuralMacro.FedRate || 0) >= 2.5 ? 0
          : (neuralMacro.FedRate || 0) >= 1.5 ? -1 : -2;
        // NFP arrives as a monthly change in thousands. Score both hot and contracting prints.
        scores.employmentChange = (neuralMacro.NFP || 0) >= 200 ? 2
          : (neuralMacro.NFP || 0) >= 75 ? 1
          : (neuralMacro.NFP || 0) <= -100 ? -2
          : (neuralMacro.NFP || 0) <= -1 ? -1 : 0;
      }

      // 5. Institutional Purity Lockdown: Removed all retail and synthetic news fallbacks.
      // Data authenticity is now 100% CFTC COT and Macro sourced.

      setAssets(prevAssets => {
        return prevAssets.map((a: AssetData) => {
          // Isolated stock scoring path: live stock-specific signals, no CFTC COT.
          if (a.category === 'Stocks') {
            const stockSignal = stockSignals[a.id];
            if (!stockSignal) return a; // Preserve last good stock score during a feed outage.

            const freshMarket = updates[a.id] || marketData[a.id];
            const priceTrend = freshMarket?.change24h ?? stockSignal.raw?.changePct ?? 0;
            let calculatedTrend = 0;
            if (priceTrend >= 0.5) calculatedTrend = 2;
            else if (priceTrend >= 0.1) calculatedTrend = 1;
            else if (priceTrend <= -0.5) calculatedTrend = -2;
            else if (priceTrend <= -0.1) calculatedTrend = -1;

            const stockData: StockSignalData = {
              signals: stockSignal.signals,
              raw: stockSignal.raw,
              source: stockSignal.source,
              lastUpdated: stockSignal.lastUpdated,
            };

            return {
              ...a,
              ...scores,
              retailLong: 50,
              retailShort: 50,
              retailPos: 0,
              cot: 0,
              cotLong: undefined,
              cotShort: undefined,
              longPct: 50,
              score: stockSignal.score,
              bias: stockSignal.bias,
              trend: calculatedTrend,
              stockData,
              source: stockSignal.source,
              isSentimentDerived: false,
            };
          }

          const data = neuralData[a.id];
          let cL: number | undefined = a.cotLong ?? undefined;
          let cS: number | undefined = a.cotShort ?? undefined;
          let cPct: number | null = null;
          let cI = a.cot || 0;

          if (data) {
            // Institutional Positioning (Raw counts from CFTC)
            cL = data.contractsLong ?? data.iLong ?? null;
            cS = data.contractsShort ?? data.iShort ?? null;
            
            // Apply percentages if raw counts are missing but Pct exists
            if (cL === null && data.longPct !== undefined) {
               cL = data.longPct;
               cS = data.shortPct;
            }
          } else if (a.id === 'GBPJPY') {
            // --- GBP/JPY Neural Synthesis (Surgical Cross-Pair Derivation) ---
            // No direct CFTC contract exists for GBP/JPY.
            // Synthesize from verified GBP/USD and USD/JPY institutional prints.
            // Fallback to stored asset state when API cycle misses financial datasets.
            const gbpNeural = neuralData['GBPUSD'];
            const jpyNeural = neuralData['USDJPY'];
            const gbpAsset = prevAssets.find(x => x.id === 'GBPUSD');
            const jpyAsset = prevAssets.find(x => x.id === 'USDJPY');
            const gbpLong = gbpNeural?.longPct ?? gbpAsset?.longPct ?? 50;
            const jpyLong = jpyNeural?.longPct ?? jpyAsset?.longPct ?? 50;
            // USDJPY longPct is already inverted by the API, so average directly
            if (gbpLong !== 50 || jpyLong !== 50) {
              const synthLong = (gbpLong + jpyLong) / 2;
              cL = synthLong;
              cS = 100 - synthLong;
              cPct = synthLong;
            }
          } else {
            // Stage 3: Fuzzy Normalization for Institutional Feeds (DAX, Oil, Spreads)
            const fuzzyKey = a.id.toUpperCase();
            let matchedData = (neuralData?.sentiment) ? neuralData.sentiment[fuzzyKey] : null;
            
            if (!matchedData && neuralData?.sentiment) {
              const s = neuralData.sentiment;
              if (fuzzyKey.includes('DAX')) matchedData = s['DE30'] || s['GER30'];
              if (fuzzyKey.includes('USOIL')) matchedData = s['WTI'];
              if (fuzzyKey.includes('UKOIL')) matchedData = s['BRENT'];
              if (fuzzyKey.includes('NASDAQ')) matchedData = s['NASDAQ'] || s['NDX'];
              if (fuzzyKey.includes('SP500')) matchedData = s['SP500'] || s['SPX'];
              if (fuzzyKey.includes('US30')) matchedData = s['US30'] || s['DOW'];
              // Neural Synthesis Bridge v22.0 - Cross-Pair Intelligence (Derived Soul)
              if (!matchedData && fuzzyKey.length === 6 && neuralData?.sentiment) {
                  const s = neuralData.sentiment;
                  const base = fuzzyKey.substring(0,3);
                  const quote = fuzzyKey.substring(3,6);
                  
                  const getPulse = (ccy: string) => {
                      const direct = s[ccy + 'USD'] || s[ccy];
                      if (direct) return direct.longPct;
                      const inverted = s['USD' + ccy];
                      if (inverted) return 100 - inverted.longPct;
                      return null;
                  };

                  const bL = getPulse(base);
                  const qL = getPulse(quote);

                  if (bL !== null || qL !== null) {
                      const synthLong = ((bL ?? 50) + (100 - (qL ?? 50))) / 2;
                      matchedData = { 
                          longPct: synthLong, 
                          shortPct: 100 - synthLong,
                          source: 'Neural Synthesis'
                      };
                  }
              }
            }

            if (matchedData) {
              cL = matchedData.contractsLong ?? matchedData.longPct ?? undefined;
              cS = matchedData.contractsShort ?? matchedData.shortPct ?? undefined;
              if (matchedData.longPct !== undefined) cPct = matchedData.longPct;
            }
          }

          if (typeof cL === 'number' && typeof cS === 'number' && cPct === null) {
            const total = cL + cS;
            if (total > 0) cPct = (cL / total) * 100;
          }
          
          // Institutional Bias Scoring (v18.0 Ironclad Precision)
          // 1. Absolute Thresholds (Highly Sensitive for Institutional Parity)
          let baseCI = 0;
          if (cPct !== null) {
            if (cPct >= 70) baseCI = 2;
            else if (cPct >= 52) baseCI = 1;
            else if (cPct <= 30) baseCI = -2;
            else if (cPct <= 48) baseCI = -1;
          }

          // 2. Momentum Booster: Capturing the 'Real Deal' Flow (Zero-Ghost Protocol)
          let momentumBoost = 0;
          const changeLong = data?.changeLong || 0;
          const changeShort = data?.changeShort || 0;
          if (changeLong > changeShort + 5000) momentumBoost = 1;
          if (changeShort > changeLong + 5000) momentumBoost = -1;

          cI = baseCI + momentumBoost;
          // Clamp to +/- 2
          if (cI > 2) cI = 2;
          if (cI < -2) cI = -2;

          const liveSignalsCount = [cPct, scores.gdp, scores.inflation].filter(s => s !== null).length;
          
          // Dynamic Macro Alignment Engine
          const usMacroScore = (scores.gdp || 0) + (scores.inflation || 0) + 
                               (scores.interestRates || 0) + (scores.employmentChange || 0);

          let macroImpact = usMacroScore;
          if (['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'GOLD', 'SILVER'].includes(a.id) || a.category === 'Crypto') {
              macroImpact = -usMacroScore;
          } else if (['USDJPY', 'USDCAD', 'USDCHF'].includes(a.id)) {
              macroImpact = usMacroScore;
          }

          const newTotals = (cI * 3) + macroImpact; // Institutional COT Weight: 3x
          
          let dynamicBias: 'Very Bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Very Bearish' = 'Neutral';
          if (liveSignalsCount > 0) {
            if (newTotals >= 5) dynamicBias = 'Very Bullish';
            else if (newTotals >= 1) dynamicBias = 'Bullish';
            else if (newTotals === 0) dynamicBias = 'Neutral';
            else if (newTotals >= -4) dynamicBias = 'Bearish';
            else dynamicBias = 'Very Bearish';
          }

          const freshMarket = updates[a.id] || marketData[a.id];
          const priceTrend = freshMarket?.change24h || 0;
          let calculatedTrend = 0;
          if (priceTrend >= 0.5) calculatedTrend = 2; // Strong Rally
          else if (priceTrend >= 0.1) calculatedTrend = 1; // Bullish Momentum
          else if (priceTrend <= -0.5) calculatedTrend = -2; // Strong Dump
          else if (priceTrend <= -0.1) calculatedTrend = -1; // Bearish Pressure

          return {
            ...a, ...scores,
            retailLong: 50, retailShort: 50, // Defaulted to neutral (Purged Retail)
            retailProxyLong: typeof data?.retailProxyLong === 'number' ? data.retailProxyLong : (a.retailProxyLong ?? 50),
            retailProxyShort: typeof data?.retailProxyShort === 'number' ? data.retailProxyShort : (a.retailProxyShort ?? 50),
            cotLong: cL, cotShort: cS,
            longPct: cPct ?? 50,
            retailPos: 0, // Purged Retail
            cot: cI,
            score: newTotals,
            bias: dynamicBias,
            trend: calculatedTrend,
            source: (neuralData[a.id.toUpperCase()]?.source) || a.source,
            isSentimentDerived: false
          };
        });
      });

      setMarketData((prev) => ({ ...prev, ...updates }));
      setLastRefresh(new Date());
    } finally {
      setIsRefreshing(false);
      refreshRef.current = false;
    }
  }, [apiKeys.alphaVantage, apiKeys.fred]);

  const updateMarketPrice = useCallback((assetId: string, p: number) => {
    setMarketData((prev) => ({
      ...prev,
      [assetId]: { ...(prev[assetId] ?? {}), price: p, lastUpdated: Date.now() }
    }));
  }, []);

  const addAsset = useCallback((asset: AssetData) => {
    setAssets((prev) => prev.find(a => a.id === asset.id) ? prev : [...prev, asset]);
  }, [setAssets]);

  const removeAsset = useCallback((id: string) => {
    setAssets((prev) => prev.filter(a => a.id !== id));
  }, [setAssets]);

  useEffect(() => {
    fetchMarketData();
    const interval = setInterval(fetchMarketData, CACHE_TTL);
    return () => clearInterval(interval);
  }, [fetchMarketData]);

  // Self-heal local storage to push new baseline assets and update existing configs (Parity Lockdown)
  useEffect(() => {
    setAssets((prev) => {
      const updated = prev.map(pa => {
        // Migration: Force-map legacy Dow / DJIA identifiers to US30 (Global Sanitization)
        const idUpper = pa.id.toUpperCase();
        const nameUpper = (pa.name || '').toUpperCase();
        if (idUpper.includes('DOW') || idUpper.includes('DJIA') || nameUpper.includes('DOW') || nameUpper.includes('DJIA')) {
           console.log(`[Reaper Migration] Sanitizing legacy asset: ${pa.id} -> US30`);
           pa.id = 'US30';
           pa.name = 'US30';
        }

        const baseline = TERMINAL_ASSETS.find(ma => ma.id === pa.id);
        if (baseline) {
          return { 
            ...pa, 
            name: baseline.name, // Enforce naming parity (Dow -> US30)
            ticker: baseline.ticker, 
            coingeckoId: baseline.coingeckoId,
            avFrom: baseline.avFrom,
            avTo: baseline.avTo,
            category: baseline.category 
          };
        }
        return pa;
      });
      
      // De-duplication: Ensure a unique entry per ID after migration
      const unique = updated.reduce((acc: AssetData[], current) => {
        const x = acc.find(item => item.id === current.id);
        if (!x) return acc.concat([current]);
        else return acc;
      }, []);
      
      const missing = TERMINAL_ASSETS.filter(ma => !unique.find(pa => pa.id === ma.id));
      if (missing.length > 0) return [...unique, ...missing];
      return unique;
    });
  }, [setAssets]);

  // --- Institutional Data Sync Pulses ---
  useEffect(() => {
    setDataSyncStatus(prev => ({ ...prev, retail: false }));
  }, []);

  // --- Neural Sound Scraper - Squeeze Alerts ---
  useEffect(() => {
    const currentSqueezes = new Set<string>();
    const seen = lastSqueezeRef.current;
    let triggered = false;

    assets.forEach(a => {
      // Institutional vs CFTC non-reportable (small-trader) positioning.
      const iLong = a.cotLong || 0;
      const iShort = a.cotShort || 0;
      const rLong = a.retailProxyLong || 0;
      const rShort = a.retailProxyShort || 0;
      if (iLong + iShort === 0 || rLong + rShort === 0) return;

      // Institutional Thresholds: 65% is where the pain starts for the other side
      const iLP = (iLong / (iLong + iShort)) * 100;
      const rLP = (rLong / (rLong + rShort)) * 100;

      const isSqueeze = (iLP >= 65 && rLP <= 35) || (iLP <= 35 && rLP >= 65);

      if (isSqueeze) {
        currentSqueezes.add(a.id);
        if (!seen.has(a.id)) {
           triggered = true;
           const type = iLP > rLP ? 'LONG SQUEEZE' : 'SHORT SQUEEZE';
           setSqueezeAlerts(prev => {
             // One row per asset+type so a race or rediscovery can't stack duplicates.
             const withoutDuplicate = prev.filter(x => !(x.assetId === a.id && x.type === type));
             return [{ assetId: a.id, name: a.name, type, timestamp: Date.now() }, ...withoutDuplicate].slice(0, 10);
           });
        }
      }
    });

    if (triggered) {
      console.log('--- MONSTAH SQUEEZE DETECTED ---');
      if (audioEnabled) playSqueezeSound(true);
    }

    // Persist the active squeeze set so page reloads / deploys don't re-announce
    // squeezes that are already known; only fresh transitions produce an alert.
    const changed = seen.size !== currentSqueezes.size || [...currentSqueezes].some(id => !seen.has(id));
    if (changed) {
      lastSqueezeRef.current = currentSqueezes;
      setSqueezeSeen([...currentSqueezes]);
    }
  }, [assets, audioEnabled, playSqueezeSound, setSqueezeAlerts, setSqueezeSeen]);

  const contextValue = {
    apiKeys, setApiKeys, assets, marketData, isRefreshing, lastRefresh,
    refreshData: fetchMarketData, selectedAsset, setSelectedAsset,
    activeView, setActiveView, aiInsightAsset, setAiInsightAsset,
    updateMarketPrice, addAsset, removeAsset, yields, macroData,
    audioEnabled, setAudioEnabled, playMoneySound, playSqueezeSound,
    activeSetup, setActiveSetup, dataSyncStatus, squeezeAlerts, clearSqueezeAlerts
  };

  useEffect(() => {
    (window as any)._appCtx = contextValue;
  }, [contextValue]);

  return (
    <Ctx.Provider value={contextValue}>
      {children}
    </Ctx.Provider>
  );
};
