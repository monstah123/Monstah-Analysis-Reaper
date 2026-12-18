import { fetchStockSignals } from '../lib/stockSignals.js';

/**
 * GET /api/stock-signals?symbols=NVDA,AAPL,...
 *
 * Returns live stock-specific signal scores. Non-stock instruments keep using
 * the existing CFTC COT + macro pipeline in /api/sentiment.
 */
export default async function handler(req, res) {
  try {
    const symbolsParam = String(req.query?.symbols || '');
    const assetIds = symbolsParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const stocks = await fetchStockSignals(assetIds);

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    return res.status(200).json({
      success: true,
      stocks,
      count: Object.keys(stocks).length,
      lastUpdated: Date.now(),
    });
  } catch (error) {
    console.error('[StockSignals] Error:', error);
    return res.status(502).json({
      success: false,
      error: 'Live stock signals unavailable',
      detail: error.message,
    });
  }
}
