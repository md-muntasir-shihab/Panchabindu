// The public page rewrite must target a concrete Vercel function. A rewrite to
// an arbitrary catch-all subpath can fail Vercel's filesystem destination check.
import app from '../artifacts/api-server/dist/app.mjs';

export const config = { api: { bodyParser: false }, maxDuration: 60 };

export default function handler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  req.url = `/__html${url.search}`;
  return app(req, res);
}
