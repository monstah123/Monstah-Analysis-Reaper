import React, { useEffect, useRef } from 'react';
import type { AssetData } from '../data/assetRegistry';
import { useApp } from '../contexts/AppContext';

const getValueClass = (value: number): string => {
  if (value >= 2) return 'val-pos-high';
  if (value === 1) return 'val-pos-mid';
  if (value === -1) return 'val-neg-mid';
  if (value <= -2) return 'val-neg-high';
  return 'val-neutral';
};

const getBiasClass = (bias: AssetData['bias']): string => {
  const map: Record<AssetData['bias'], string> = {
    'Very Bullish': 'bias-very-bullish',
    Bullish: 'bias-bullish',
    Neutral: 'bias-neutral',
    Bearish: 'bias-bearish',
    'Very Bearish': 'bias-very-bearish',
  };
  return map[bias];
};

interface AnalysisTableProps {
  assets: AssetData[];
  onRowClick?: (asset: AssetData) => void;
}

const columns = [
  { key: 'cot', label: 'COT', hideMobile: false, hint: 'Institutional COT positioning score (per instrument).' },
  { key: 'gdp', label: 'GDP', hideMobile: true, hint: 'US GDP score — global macro backdrop, identical on every row.' },
  { key: 'inflation', label: 'US CPI', hideMobile: true, hint: 'US CPI (YoY) score — global macro backdrop, identical on every row.' },
  { key: 'employmentChange', label: 'US Jobs', hideMobile: true, hint: 'US Non-Farm Payrolls monthly change score — global macro backdrop, identical on every row.' },
  { key: 'interestRates', label: 'US Rates', hideMobile: true, hint: 'US Fed Funds rate score — global macro backdrop, identical on every row.' },
];

const formatMacroDate = (date?: string | null): string => {
  if (!date) return '';
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};

const getScoreColor = (score: number): string => {
  if (score >= 8) return '#22c55e'; // Green for Very Bullish (Monstah Style)
  if (score >= 5) return '#4ade80'; 
  if (score >= 2) return '#84cc16';
  if (score >= -1) return '#94a3b8';
  if (score >= -5) return '#f9b17a';
  return '#ef4444'; // Red for Bearish
};

const AnalysisTable: React.FC<AnalysisTableProps> = ({ assets, onRowClick }) => {
  const playedSqueeze = useRef<Set<string>>(new Set());
  const { macroData } = useApp();

  const macroMeta: Record<string, { label: string; value: number | null | undefined; unit: string; date?: string | null }> = {
    inflation: { label: 'US CPI', value: macroData?.CPI, unit: '% YoY', date: macroData?.dates?.CPI },
    employmentChange: { label: 'US Non-Farm Payrolls', value: macroData?.NFP, unit: 'k monthly change', date: macroData?.dates?.NFP },
    interestRates: { label: 'US Fed Funds Rate', value: macroData?.FedRate, unit: '%', date: macroData?.dates?.FedRate },
  };

  useEffect(() => {
    let hasNewSqueeze = false;

    assets.forEach(asset => {
      const iLongPct = ( (asset.cotLong || 0) / ((asset.cotLong || 0) + (asset.cotShort || 0)) ) * 100;
      const rLongPct = ( (asset.retailLong || 0) / ((asset.retailLong || 0) + (asset.retailShort || 0)) ) * 100;
      const isSqueeze = (iLongPct >= 65 && rLongPct <= 35) || (iLongPct <= 35 && rLongPct >= 65);

      if (isSqueeze && !playedSqueeze.current.has(asset.id)) {
        hasNewSqueeze = true;
        playedSqueeze.current.add(asset.id);
      } else if (!isSqueeze) {
        // Remove from set if it's no longer a squeeze, so it can re-trigger if it happens again later
        playedSqueeze.current.delete(asset.id);
      }
    });

    if (hasNewSqueeze) {
      try {
        const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2018/2018-preview.mp3');
        audio.volume = 0.6;
        audio.play().catch(() => { /* Ignore autoplay block errors */ });
      } catch (err) {}
    }
  }, [assets]);

  return (
    <div className="table-container">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th className="th-asset">Asset</th>
              <th className="th-bias">Bias</th>
              <th className="th-score">Score</th>
              {columns.map((col) => (
                <th key={col.key} className={`th-metric ${col.hideMobile ? 'hide-mobile' : ''}`} title={col.hint}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {assets.map((asset, index) => {
              // Institutional Parity: Combine contracts and normalized % for robust triggering
              const iTotal = (asset.cotLong || 0) + (asset.cotShort || 0);
              const iLongPct = asset.longPct ?? (iTotal > 0 ? ( (asset.cotLong || 0) / iTotal ) * 100 : 50);
              const rTotal = (asset.retailLong || 0) + (asset.retailShort || 0);
              const rLongPct = rTotal > 0 ? ( (asset.retailLong || 0) / rTotal ) * 100 : 50;
              
              const isBullSqueeze = iLongPct >= 64 && rLongPct <= 36;
              const isBearSqueeze = iLongPct <= 36 && rLongPct >= 64;
              
              let rowClass = "table-row";
              if (isBullSqueeze) rowClass += " squeeze-bull";
              if (isBearSqueeze) rowClass += " squeeze-bear";

              return (
              <tr key={asset.id} className={rowClass} style={{ animationDelay: `${index * 60}ms`, cursor: onRowClick ? 'pointer' : 'default' }} onClick={() => onRowClick?.(asset)}>
                <td className="td-asset relative">
                  <div className="asset-info">
                    <span className="asset-rank">#{index + 1}</span>
                    <div className="flex flex-col">
                      <span className={`asset-name ${asset.score > 0 ? 'text-pos' : asset.score < 0 ? 'text-neg' : ''}`} style={{ fontWeight: 800 }}>
                        {asset.name}
                      </span>
                      {asset.ticker && <span style={{ fontSize: '0.65rem', color: '#64748b', fontWeight: 600, letterSpacing: '0.05em' }}>{asset.ticker}</span>}
                    </div>
                    {(isBullSqueeze || isBearSqueeze) && (
                      <span className="text-[0.6rem] font-black uppercase tracking-widest px-2 py-0.5 rounded-sm ml-2 animate-pulse" style={{ 
                        background: isBullSqueeze ? 'rgba(59,130,246,0.2)' : 'rgba(239,68,68,0.2)', 
                        color: isBullSqueeze ? '#3b82f6' : '#f87171', 
                        border: `1px solid ${isBullSqueeze ? '#3b82f6' : '#ef4444'}`,
                        boxShadow: `0 0 10px ${isBullSqueeze ? 'rgba(59,130,246,0.3)' : 'rgba(239,68,68,0.3)'}`
                      }}>
                        {isBullSqueeze ? '⚡ SQUEEZE' : '⚠️ TRAP'}
                      </span>
                    )}
                  </div>
                </td>
                <td className="td-bias">
                  <span className={`bias-badge ${getBiasClass(asset.bias)}`} style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {asset.bias}
                  </span>
                </td>
                <td className="td-score">
                  <div className="flex items-center gap-2">
                    <span
                      className="score-pill"
                      style={{ 
                        '--score-color': getScoreColor(asset.score),
                        fontWeight: 900,
                        fontSize: '0.85rem'
                      } as React.CSSProperties}
                    >
                      {asset.score > 0 ? `+${asset.score.toFixed(1)}` : asset.score.toFixed(1)}
                    </span>
                    {Math.abs(asset.score) >= 6 && <span style={{ fontSize: '1rem' }}>🏗️</span>}
                  </div>
                </td>
                {columns.map((col) => {
                  const meta = macroMeta[col.key];
                  const macroTitle = meta && meta.value !== null && meta.value !== undefined
                    ? `${meta.label}: ${meta.value}${meta.unit}${meta.date ? ` · ${formatMacroDate(meta.date)}` : ''}`
                    : undefined;
                  const isCotUnavailable = col.key === 'cot' && asset.category === 'Stocks';
                  const value = asset[col.key as keyof AssetData] as number;

                  return (
                  <td key={col.key} className={`metric-cell ${col.hideMobile ? 'hide-mobile' : ''}`}>
                    <span
                      className={`metric-pill ${getValueClass(isCotUnavailable ? 0 : value)}`}
                      title={isCotUnavailable ? 'COT unavailable — CFTC does not report single stocks' : macroTitle}
                      style={{ cursor: (isCotUnavailable || macroTitle) ? 'help' : undefined }}
                    >
                      {isCotUnavailable ? 'N/A' : value > 0 ? `+${value}` : value}
                    </span>
                  </td>
                  );
                })}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AnalysisTable;
