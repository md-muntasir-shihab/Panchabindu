export type SocialPlatformKey =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'linkedin'
  | 'whatsapp-channel'
  | 'whatsapp'
  | 'telegram'
  | 'threads'
  | 'youtube'
  | 'tiktok'
  | 'other';

export interface SocialLinkLike {
  id?: string;
  labelBn?: string;
  labelEn?: string;
  href?: string;
}

const DOMAIN_MAP: ReadonlyArray<{ platform: SocialPlatformKey; domains: readonly string[] }> = [
  { platform: 'facebook', domains: ['facebook.com', 'fb.com', 'fb.me'] },
  { platform: 'instagram', domains: ['instagram.com'] },
  { platform: 'x', domains: ['x.com', 'twitter.com'] },
  { platform: 'linkedin', domains: ['linkedin.com'] },
  { platform: 'telegram', domains: ['t.me', 'telegram.me', 'telegram.org'] },
  { platform: 'threads', domains: ['threads.net', 'threads.com'] },
  { platform: 'youtube', domains: ['youtube.com', 'youtu.be'] },
  { platform: 'tiktok', domains: ['tiktok.com'] },
];

export function resolveSocialPlatform(link: SocialLinkLike): SocialPlatformKey {
  const fields = [link.labelEn, link.labelBn, link.id]
    .map((v) => (v ?? '').trim().toLowerCase())
    .filter(Boolean);

  if (
    fields.some(
      (f) =>
        f === 'whatsapp channel' ||
        f === 'whatsapp-channel' ||
        f.includes('whatsapp channel') ||
        f.includes('whatsapp-channel') ||
        f.includes('হোয়াটসঅ্যাপ চ্যানেল') ||
        f.includes('হোয়াটসঅ্যাপ চ্যানেল'),
    )
  ) {
    return 'whatsapp-channel';
  }
  if (fields.some((f) => f === 'facebook' || f.includes('ফেসবুক'))) return 'facebook';
  if (fields.some((f) => f === 'instagram' || f.includes('ইনস্টাগ্রাম'))) return 'instagram';
  if (fields.some((f) => f === 'x' || f === 'twitter' || f === 'এক্স')) return 'x';
  if (fields.some((f) => f === 'linkedin' || f.includes('লিংকডইন'))) return 'linkedin';
  if (fields.some((f) => f === 'telegram' || f.includes('টেলিগ্রাম'))) return 'telegram';
  if (fields.some((f) => f === 'threads' || f.includes('থ্রেডস'))) return 'threads';
  if (fields.some((f) => f === 'youtube' || f.includes('ইউটিউব'))) return 'youtube';
  if (fields.some((f) => f === 'tiktok' || f.includes('টিকটক'))) return 'tiktok';
  if (
    fields.some(
      (f) => f === 'whatsapp' || f.includes('হোয়াটসঅ্যাপ') || f.includes('হোয়াটসঅ্যাপ'),
    )
  ) {
    return 'whatsapp';
  }

  try {
    const parsed = new URL((link.href ?? '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'other';
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'whatsapp.com' || host.endsWith('.whatsapp.com') || host === 'wa.me') {
      return /^\/channel(?:\/|$)/i.test(parsed.pathname) ? 'whatsapp-channel' : 'whatsapp';
    }
    for (const entry of DOMAIN_MAP) {
      if (entry.domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
        return entry.platform;
      }
    }
  } catch {
    return 'other';
  }

  return 'other';
}
