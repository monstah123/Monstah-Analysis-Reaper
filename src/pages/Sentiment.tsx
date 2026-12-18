import React, { useMemo, useState, useEffect } from 'react';
import { useApp } from '../contexts/AppContext';
import { BarChart, Bar, XAxis, YAxis, Tooltip, LabelList } from 'recharts';
import MyfxbookWidget from '../components/MyfxbookWidget';
import COTHistory from '../components/COTHistory';
import SqueezeRadar from '../components/SqueezeRadar';
import EconomicHeatmap from '../components/EconomicHeatmap';

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="custom-tooltip" style={{ background: '#0f1623', border: '1px solid #1e2d48', padding: '10px', borderRadius: '6px' }}>
        <p className="label" style={{ margin: 0, fontWeight: 700 }}>{label}</p>
        <p style={{ margin: 0, color: '#3b82f6' }}>Longs: {payload[0].value}%</p>
        <p style={{ margin: 0, color: '#ef4444' }}>Shorts: {payload[1].value}%</p>
        {payload[0].payload.source && <p style={{ margin: '4px 0 0', fontSize: '10px', color: '#8b9ab8' }}>Src: {payload[0].payload.source}</p>}
      </div>
    );
  }
  return null;
};

const Sentiment: React.FC = () => {
  const [chartWidth, setChartWidth] = useState(
    typeof window !== 'undefined' ? Math.max(300, window.innerWidth - 300) : 800
  );

  useEffect(() => {
    const handleResize = () => {
      setChartWidth(Math.max(300, window.innerWidth > 1024 ? window.innerWidth - 300 : window.innerWidth - 50));
    };
    window.addEventListener('resize', handleResize);
    handleResize(); 
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const app = useApp();
  const { assets, dataSyncStatus } = app;
  
  const sortedAssets = useMemo(() => {
    if (!Array.isArray(assets)) return [];
    return [...assets].sort((a, b) => (b.cot || 0) - (a.cot || 0));
  }, [assets]);

  const stockAssets = useMemo(
    () => assets.filter(a => a.category === 'Stocks'),
    [assets]
  );

  // Reaper 17.0 - Institutional Parity Charting
  const cotChartData = useMemo(() => {
    if (!sortedAssets.length) return [];
    return sortedAssets
      .filter(a => a.name && a.category !== 'Stocks')
      .map(a => {
        // Use the synchronized state from AppContext (Zero-Failure Protocol)
        const long = a.longPct ?? 50;
        const rankScore = Math.abs(long - 50);
        
        return {
          id: a.id,
          name: a.name,
          cotScore: a.cot || 0,
          long: long, 
          short: 100 - long,
          rankScore,
          source: a.source || (a.category === 'Crypto' ? 'Binance / Network' : 'Market Pulse')
        };
      })
      .sort((a, b) => b.rankScore - a.rankScore);
  }, [sortedAssets]);


  // --- Reaper Leaderboard Logic (Correct Extremes) ---
  const mostBullish = useMemo(() => {
    if (!cotChartData.length) return null;
    return [...cotChartData].sort((a, b) => b.long - a.long)[0];
  }, [cotChartData]);

  const mostBearish = useMemo(() => {
    if (!cotChartData.length) return null;
    return [...cotChartData].sort((a, b) => a.long - b.long)[0];
  }, [cotChartData]);



  return (
    <div className="page-container">
      <header className="header" style={{ padding: 0 }}>
        <div className="header-title">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1>📡 Sentiment Analysis</h1>
            {dataSyncStatus.institutional && (
               <div className="verified-badge">
                 ✓ Verified Live Institutional Feed
               </div>
             )}
          </div>
          <p>Commitment of Traders (COT) vs Retail Positioning (Contrarian)</p>
        </div>
      </header>

      <SqueezeRadar assets={assets} />

      <div className="stats-bar" style={{ padding: '1.5rem 0' }}>
        <div className="stat-card">
          <div className="stat-icon">🏦</div>
          <div className="stat-body">
            <span className="stat-label">Most Bullish (Inst.)</span>
            <span className="stat-value" style={{ color: '#3b82f6' }}>{mostBullish?.name}</span>
            <span className="stat-sub">COT Score: {(mostBullish?.cotScore ?? 0) > 0 ? `+${mostBullish?.cotScore}` : mostBullish?.cotScore}</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">⚠️</div>
          <div className="stat-body">
            <span className="stat-label">Most Bearish (Inst.)</span>
            <span className="stat-value" style={{ color: '#ef4444' }}>{mostBearish?.name}</span>
            <span className="stat-sub">COT Score: {mostBearish?.cotScore}</span>
          </div>
        </div>
      </div>

      {/* Institutional COT Chart */}
      <div className="settings-card" style={{ marginTop: '1.5rem', background: '#0f1623', border: '1px solid #1e2d48' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 className="settings-section-title" style={{ color: '#fff' }}>🏦 Institutional Positioning (COT)</h2>
            <p className="settings-hint">Smart money (Non-commercials) net longs vs shorts — Updates Every Friday.</p>
            {stockAssets.length > 0 && (
              <p className="settings-hint" style={{ marginTop: '0.35rem', color: '#94a3b8' }}>
                COT unavailable — CFTC does not report single stocks. Excluded: {stockAssets.map(a => a.name).join(', ')}.
              </p>
            )}
          </div>
          <div className="verified-badge" style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6', borderColor: 'rgba(59, 130, 246, 0.3)' }}>
            ✓ CFTC GOV DATA PULSE
          </div>
        </div>
        
        {cotChartData.length > 0 ? (
          <div style={{ width: '100%', marginTop: '20px', overflowX: 'auto', minHeight: '300px' }}>
                <BarChart 
                  width={chartWidth} 
                  height={Math.max(100, cotChartData.length * 45 + 50)}
                  data={cotChartData} 
                  layout="vertical" 
                  margin={{ top: 5, right: 30, left: 10, bottom: 5 }} 
                  barSize={28}
                >
                <XAxis type="number" hide domain={[0, 100]} />
                <YAxis dataKey="name" type="category" width={100} tick={{ fill: '#94a3b8', fontSize: 13, fontWeight: 700 }} axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} isAnimationActive={false} />
                <Bar 
                  key="bar-long"
                  dataKey="long" 
                  stackId="a" 
                  fill="#3b82f6" 
                  radius={[4, 0, 0, 4]} 
                  isAnimationActive={false}
                >
                  <LabelList dataKey="long" position="insideLeft" formatter={(v: any) => (typeof v === 'number' && !isNaN(v) && v > 10) ? `${v.toFixed(1)}%` : ''} style={{ fill: '#fff', fontSize: '11px', fontWeight: 900 }} />
                </Bar>
                <Bar 
                  key="bar-short"
                  dataKey="short" 
                  stackId="a" 
                  fill="#ef4444" 
                  radius={[0, 4, 4, 0]} 
                  isAnimationActive={false}
                >
                  <LabelList dataKey="short" position="insideRight" formatter={(v: any) => (typeof v === 'number' && !isNaN(v) && v > 10) ? `${v.toFixed(1)}%` : ''} style={{ fill: '#fff', fontSize: '11px', fontWeight: 900 }} />
                </Bar>
              </BarChart>
          </div>
        ) : (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#4a5775', fontSize: '0.85rem' }}>
            Syncing CFTC institutional data…
          </div>
        )}
      </div>

      {/* Official Myfxbook Retail Outlook Widget Section */}
      <div className="settings-card" style={{ marginTop: '2rem', minHeight: '700px', background: '#0f1623', border: '1px solid #1e2d48' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div>
            <h2 className="settings-section-title" style={{ color: '#fff' }}>📡 Official Myfxbook Retail Sentiment</h2>
            <p className="settings-hint">Direct Community Outlook feed (Social Sentiment / Contrarian).</p>
          </div>
          <div className="verified-badge" style={{ background: 'rgba(168, 85, 247, 0.1)', color: '#a855f7', borderColor: 'rgba(168, 85, 247, 0.3)' }}>
            ✓ LIVE MYFXBOOK SYNC
          </div>
        </div>
        <div style={{ background: '#141b2d', padding: '15px', borderRadius: '8px', border: '1px solid #1e2d48', minHeight: '650px' }}>
          <MyfxbookWidget />
        </div>
      </div>

      {/* COT Data History (Institutional Grade) */}
      <COTHistory initialSymbol="NASDAQ" />

      {/* Real-time Economic Heatmap */}
      <EconomicHeatmap />
    </div>
  );
};

export default Sentiment;
