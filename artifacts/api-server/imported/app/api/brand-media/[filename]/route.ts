import { ApiRequest as NextRequest } from '@/src/lib/http';
import { isValidLocalBrandMediaFilename, readLocalBrandMedia } from '@/src/lib/media/local-brand-media';

export const runtime = 'nodejs';

type Context = { params: Promise<{ filename: string }> };

export async function GET(_request: NextRequest, context: Context): Promise<Response> {
  const { filename: rawFilename } = await context.params;
  const filename = (rawFilename ?? '').trim();
  if (!isValidLocalBrandMediaFilename(filename)) {
    return Response.json({ success: false, code: 'INVALID_FILENAME' }, { status: 400 });
  }
  const bytes = await readLocalBrandMedia(filename);
  if (!bytes) {
    return Response.json({ success: false, code: 'NOT_FOUND' }, { status: 404 });
  }
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
