import { defineConfig, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import { pageInfo } from './src/dims';

// Browsers can't read other sites' pages, so the dev server fetches product pages for "Add from link".
const fetchPage: Connect.NextHandleFunction = async (req, res) => {
  const send = (code: number, body: object) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  try {
    const url = new URL(new URL(req.url ?? '', 'http://x').searchParams.get('url') ?? '');
    // Only public web pages: never let a pasted link reach this machine or the home network.
    if (!/^https?:$/.test(url.protocol) || /^(localhost|.*\.local|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(url.hostname))
      return send(400, { error: 'That is not a public web link.' });
    const r = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept': 'text/html', 'Accept-Language': 'en-US,en' },
    });
    if (!r.ok) return send(502, { error: `The shop's site refused the request (${r.status}).` });
    send(200, pageInfo((await r.text()).slice(0, 3_000_000)));
  } catch {
    send(502, { error: 'Could not open that link.' });
  }
};

export default defineConfig({
  plugins: [react(), {
    name: 'fetch-page',
    configureServer(s) { s.middlewares.use('/api/page', fetchPage); },
    configurePreviewServer(s) { s.middlewares.use('/api/page', fetchPage); },
  }],
  base: '/arcada-planner/',
});
