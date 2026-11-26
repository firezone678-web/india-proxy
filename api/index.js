export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const fullUrl = new URL(req.url, `${proto}://${host}`);

  const targetUrl = fullUrl.searchParams.get('url');
  if (!targetUrl) {
    return res.status(200).send('DONKU TV Mumbai (India) Ultra-Fast Proxy Active!');
  }

  const dnsIp = (fullUrl.searchParams.get('dns_ip') || '').trim();
  const indiaIp = fullUrl.searchParams.get('ip') || '49.36.128.1';

  const baseHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept': '*/*',
    'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,hi;q=0.7',
    'X-Forwarded-For': indiaIp,
    'X-Real-IP': indiaIp,
    'CF-IPCountry': 'IN'
  };

  async function fetchFromSource(useOriginAndRef = true) {
    const parsedTarget = new URL(targetUrl);
    const isValidIpv4 = /^\d+\.\d+\.\d+\.\d+$/.test(dnsIp);
    const fetchUrl = isValidIpv4
      ? `${parsedTarget.protocol}//${dnsIp}${parsedTarget.pathname}${parsedTarget.search}`
      : targetUrl;

    const headers = { ...baseHeaders };
    if (useOriginAndRef) {
      headers['Referer'] = parsedTarget.origin + '/';
      headers['Origin'] = parsedTarget.origin;
    }
    if (isValidIpv4) {
      headers['Host'] = parsedTarget.host;
      headers['X-Resolved-DNS-IP'] = dnsIp;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const resp = await fetch(fetchUrl, {
        method: req.method === 'HEAD' ? 'GET' : req.method,
        headers,
        redirect: 'follow',
        signal: controller.signal
      });
      clearTimeout(timer);
      return resp;
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  }

  try {
    let upstream = await fetchFromSource(true);
    if (!upstream.ok && [403, 401, 400, 502, 503].includes(upstream.status)) {
      upstream = await fetchFromSource(false);
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    const isPlaylist = /\.(m3u8|m3u)(\?|$)/i.test(targetUrl) ||
      contentType.includes('mpegurl') ||
      contentType.includes('x-mpegurl');

    res.status(upstream.status);

    if (isPlaylist) {
      const rawText = await upstream.text();
      const dnsParam = /^\d+\.\d+\.\d+\.\d+$/.test(dnsIp) ? `&dns_ip=${encodeURIComponent(dnsIp)}` : '';
      const proxyBase = `${fullUrl.origin}${fullUrl.pathname}?ip=${encodeURIComponent(indiaIp)}${dnsParam}&url=`;

      const rewritten = rawText.split('\n').map(line => {
        const trimmed = line.trim();
        if (!trimmed) return line;

        if (trimmed.startsWith('#')) {
          if (trimmed.includes('URI="')) {
            return trimmed.replace(/URI="([^"]+)"/g, (match, uri) => {
              try {
                const absUri = new URL(uri, targetUrl).href;
                return `URI="${proxyBase}${encodeURIComponent(absUri)}"`;
              } catch {
                return match;
              }
            });
          }
          return line;
        }

        try {
          const absUrl = new URL(trimmed, targetUrl).href;
          return proxyBase + encodeURIComponent(absUrl);
        } catch {
          return line;
        }
      }).join('\n');

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.send(rewritten);
    }

    res.setHeader('Content-Type', contentType || 'video/mp2t');
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15');

    const arrayBuffer = await upstream.arrayBuffer();
    return res.send(Buffer.from(arrayBuffer));
  } catch (err) {
    return res.status(502).send('Mumbai Proxy Error: ' + err.message);
  }
}
