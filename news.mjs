// TradeMind AI — Vercel serverless function: /api/news
// Yahoo Finance RSS -> JSON (per-symbol / per-market), with CDATA-aware parsing.
// Same output shape as the local Python bridge: { items: [...], count: n }.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36';

const MARKET_SYMBOLS = {
  IN: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'ICICIBANK.NS', 'INFY.NS', 'SBIN.NS', 'BHARTIARTL.NS', '^NSEI'],
  US: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', '^GSPC'],
};

const CACHE_SEC = 600;
const newsCache = new Map();   // per warm instance

function field(block, tag) {
  const m = block.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  let s = m[1].trim();
  if (s.startsWith('<![CDATA[') && s.endsWith(']]>')) s = s.slice(9, -3);
  return s.trim();
}

function parseRss(xml) {
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const title = field(m[1], 'title');
    if (!title) continue;
    items.push({
      title,
      link: field(m[1], 'link'),
      pubDate: field(m[1], 'pubDate'),
      desc: field(m[1], 'description'),
    });
  }
  return items;
}

export default async function handler(req, res) {
  try {
    const u = new URL(req.url, 'https://local');
    const market = (u.searchParams.get('market') || '').toUpperCase();
    const symbol = (u.searchParams.get('symbol') || '').toUpperCase();
    const key = market + '|' + symbol;

    const hit = newsCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_SEC * 1000) {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
      return res.status(200).json(hit.value);
    }

    const symbols = symbol ? [symbol] : MARKET_SYMBOLS[market] || MARKET_SYMBOLS.US;
    const merged = [];
    const seen = new Set();
    for (const s of symbols) {
      try {
        const url = 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=' + encodeURIComponent(s);
        const r = await fetch(url, { headers: { 'User-Agent': UA } });
        if (!r.ok) continue;
        for (const it of parseRss(await r.text())) {
          if (seen.has(it.title)) continue;
          seen.add(it.title);
          let ts = Date.parse(it.pubDate);
          if (Number.isNaN(ts)) ts = 0;
          merged.push({
            symbol: s.replace('.NS', ''),
            title: it.title,
            link: it.link,
            desc: it.desc.slice(0, 300),
            pubTs: ts,
            pubDate: it.pubDate,
          });
        }
      } catch (e) { /* skip this feed, keep going */ }
    }
    merged.sort((a, b) => b.pubTs - a.pubTs);
    const value = { items: merged.slice(0, 60), count: merged.length };
    newsCache.set(key, { at: Date.now(), value });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
    res.status(200).json(value);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e && e.message ? e.message : e).slice(0, 200) });
  }
}
