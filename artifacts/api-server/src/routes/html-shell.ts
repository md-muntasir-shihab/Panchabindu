import fs from 'node:fs/promises';
import path from 'node:path';
import type { ApiRequest } from '../../imported/src/lib/http';
import { renderBrandedHtmlFromTemplate } from '../lib/html-metadata';

let cachedTemplateHtml: string | null = null;

async function loadIndexTemplate(): Promise<string | null> {
  if (cachedTemplateHtml !== null && process.env.NODE_ENV === 'production') {
    return cachedTemplateHtml;
  }

  const runtimeDir =
    typeof (globalThis as { __dirname?: string }).__dirname === 'string'
      ? (globalThis as { __dirname: string }).__dirname
      : process.cwd();

  const candidates = [
    path.resolve(process.cwd(), 'artifacts/api-server/dist/index.html'),
    path.resolve(runtimeDir, 'index.html'),
    path.resolve(process.cwd(), 'dist/index.html'),
    path.resolve(process.cwd(), 'artifacts/panchabindu/dist/public/index.html'),
    // Never fall back to the unbuilt Vite dev entry (/src/main.tsx) in production.
    ...(process.env.NODE_ENV === 'production'
      ? []
      : [path.resolve(process.cwd(), 'artifacts/panchabindu/index.html')]),
  ];

  for (const candidate of candidates) {
    try {
      const content = await fs.readFile(candidate, 'utf8');
      if (content.includes('<head>') || content.includes('<html')) {
        cachedTemplateHtml = content;
        return content;
      }
    } catch {
      // Try next template location
    }
  }
  return null;
}

export const GET = async (request: ApiRequest): Promise<Response> => {
  const url = new URL(request.url);
  const requestedPath = url.searchParams.get('__pb_html_path') || url.pathname || '/';
  const normalizedPath = requestedPath.startsWith('/') ? requestedPath : `/${requestedPath}`;

  const template = await loadIndexTemplate();
  if (!template) {
    return new Response('Application shell unavailable', {
      status: 503,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  }

  const html = await renderBrandedHtmlFromTemplate(template, normalizedPath);
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
