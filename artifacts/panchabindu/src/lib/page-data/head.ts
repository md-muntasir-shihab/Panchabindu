// Applies serialized Next-style Metadata objects to document.head.
type ImageLike = string | { url?: string };
type IconLike = string | { url?: string; sizes?: string; type?: string };
export interface PageMetadata {
  title?: string | { absolute?: string; default?: string };
  description?: string;
  manifest?: string;
  themeColor?: string;
  appleTitle?: string;
  robots?: { index?: boolean; follow?: boolean } | string;
  alternates?: { canonical?: string };
  icons?: {
    icon?: IconLike | IconLike[];
    shortcut?: IconLike | IconLike[];
    apple?: IconLike | IconLike[];
  };
  openGraph?: { title?: string; description?: string; type?: string; images?: ImageLike[] | ImageLike };
  twitter?: { card?: string; title?: string; description?: string; images?: ImageLike[] | ImageLike };
}

const MARK = 'data-page-meta';

function imgs(v: ImageLike[] | ImageLike | undefined): string[] {
  if (!v) return [];
  return (Array.isArray(v) ? v : [v]).map((i) => (typeof i === 'string' ? i : i.url ?? '')).filter(Boolean);
}

function normalizeIcons(v: IconLike | IconLike[] | undefined): Array<{ href: string; sizes?: string; type?: string }> {
  if (!v) return [];
  return (Array.isArray(v) ? v : [v])
    .map((item) =>
      typeof item === 'string'
        ? { href: item }
        : { href: item.url ?? '', sizes: item.sizes, type: item.type }
    )
    .filter((item) => Boolean(item.href));
}

function add(tag: 'meta' | 'link', attrs: Record<string, string>) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.setAttribute(MARK, '');
  document.head.appendChild(el);
}

export function applyMetadata(meta: PageMetadata | undefined) {
  document.head.querySelectorAll(`[${MARK}]`).forEach((el) => el.remove());
  if (!meta) return;
  const title = typeof meta.title === 'string' ? meta.title : meta.title?.absolute ?? meta.title?.default;
  if (title) document.title = title;
  if (meta.description) add('meta', { name: 'description', content: meta.description });
  if (meta.manifest) {
    const existingManifest = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (existingManifest) {
      if (existingManifest.getAttribute('href') !== meta.manifest) {
        existingManifest.setAttribute('href', meta.manifest);
      }
    } else {
      add('link', { rel: 'manifest', href: meta.manifest });
    }
  }
  if (meta.themeColor) {
    const existingTheme = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (existingTheme) {
      existingTheme.setAttribute('content', meta.themeColor);
    } else {
      add('meta', { name: 'theme-color', content: meta.themeColor });
    }
  }
  if (meta.appleTitle) {
    const existingAppleTitle = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (existingAppleTitle) {
      existingAppleTitle.setAttribute('content', meta.appleTitle);
    } else {
      add('meta', { name: 'apple-mobile-web-app-title', content: meta.appleTitle });
    }
  }
  if (meta.robots) {
    const content = typeof meta.robots === 'string' ? meta.robots
      : `${meta.robots.index === false ? 'noindex' : 'index'}, ${meta.robots.follow === false ? 'nofollow' : 'follow'}`;
    add('meta', { name: 'robots', content });
  }
  if (meta.alternates?.canonical) add('link', { rel: 'canonical', href: meta.alternates.canonical });
  if (meta.icons) {
    document.head
      .querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')
      .forEach((el) => el.remove());
    for (const icon of normalizeIcons(meta.icons.icon)) {
      const attrs: Record<string, string> = { rel: 'icon', href: icon.href };
      if (icon.type) attrs.type = icon.type;
      if (icon.sizes) attrs.sizes = icon.sizes;
      add('link', attrs);
    }
    for (const shortcut of normalizeIcons(meta.icons.shortcut)) {
      const attrs: Record<string, string> = { rel: 'shortcut icon', href: shortcut.href };
      if (shortcut.type) attrs.type = shortcut.type;
      add('link', attrs);
    }
    for (const apple of normalizeIcons(meta.icons.apple)) {
      const attrs: Record<string, string> = { rel: 'apple-touch-icon', href: apple.href };
      if (apple.sizes) attrs.sizes = apple.sizes;
      add('link', attrs);
    }
  }
  const og = meta.openGraph;
  if (og) {
    if (og.title) add('meta', { property: 'og:title', content: og.title });
    if (og.description) add('meta', { property: 'og:description', content: og.description });
    if (og.type) add('meta', { property: 'og:type', content: og.type });
    imgs(og.images).forEach((u) => add('meta', { property: 'og:image', content: u }));
  }
  const tw = meta.twitter;
  if (tw) {
    if (tw.card) add('meta', { name: 'twitter:card', content: tw.card });
    if (tw.title) add('meta', { name: 'twitter:title', content: tw.title });
    if (tw.description) add('meta', { name: 'twitter:description', content: tw.description });
    imgs(tw.images).forEach((u) => add('meta', { name: 'twitter:image', content: u }));
  }
}
