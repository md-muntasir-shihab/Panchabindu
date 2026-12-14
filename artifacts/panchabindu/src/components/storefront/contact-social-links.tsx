import React from 'react';
import { ArrowUpRight, Globe } from 'lucide-react';
import { FaFacebookF, FaInstagram, FaTiktok, FaWhatsapp, FaYoutube } from 'react-icons/fa';
import { FaXTwitter, FaLinkedinIn, FaTelegram, FaThreads } from 'react-icons/fa6';
import { safeStoreUrl, type StorefrontConfig } from '@/lib/storefront/storefront-config';

type SocialLink = StorefrontConfig['socialLinks'][number];
const platforms = [
  { key: 'facebook', bn: 'ফেসবুক', en: 'Facebook', hosts: ['facebook.com', 'fb.com', 'fb.me'], Icon: FaFacebookF },
  { key: 'instagram', bn: 'ইনস্টাগ্রাম', en: 'Instagram', hosts: ['instagram.com'], Icon: FaInstagram },
  { key: 'x', bn: 'এক্স', en: 'X', hosts: ['x.com', 'twitter.com'], Icon: FaXTwitter },
  { key: 'linkedin', bn: 'লিংকডইন', en: 'LinkedIn', hosts: ['linkedin.com'], Icon: FaLinkedinIn },
  { key: 'whatsapp-channel', bn: 'হোয়াটসঅ্যাপ চ্যানেল', en: 'WhatsApp Channel', hosts: [], Icon: FaWhatsapp },
  { key: 'telegram', bn: 'টেলিগ্রাম', en: 'Telegram', hosts: ['t.me', 'telegram.me', 'telegram.org'], Icon: FaTelegram },
  { key: 'threads', bn: 'থ্রেডস', en: 'Threads', hosts: ['threads.net', 'threads.com'], Icon: FaThreads },
] as const;
function parseUrl(href: string): URL | null { try { return new URL(href); } catch { return null; } }
function hostMatches(host: string, domain: string) { return host === domain || host.endsWith(`.${domain}`); }
function isWhatsApp(link: SocialLink) {
  const host = parseUrl(link.href)?.hostname.toLowerCase() ?? '';
  return hostMatches(host, 'whatsapp.com') || host === 'wa.me';
}
function isChannel(link: SocialLink) {
  const url = parseUrl(link.href);
  return link.labelEn.trim().toLowerCase() === 'whatsapp channel' || (isWhatsApp(link) && /^\/channel(?:\/|$)/i.test(url?.pathname ?? ''));
}
function matchesPlatform(link: SocialLink, platform: typeof platforms[number]) {
  if (platform.key === 'whatsapp-channel') return isChannel(link);
  const host = parseUrl(link.href)?.hostname.toLowerCase() ?? '';
  return link.labelEn.trim().toLowerCase() === platform.en.toLowerCase() || platform.hosts.some(domain => hostMatches(host, domain));
}
function ExtraIcon({ href }: { href: string }) {
  const host = parseUrl(href)?.hostname.toLowerCase() ?? '';
  if (hostMatches(host, 'youtube.com') || host === 'youtu.be') return <FaYoutube size={19} aria-hidden />;
  if (hostMatches(host, 'tiktok.com')) return <FaTiktok size={19} aria-hidden />;
  return <Globe size={19} aria-hidden />;
}
export function ContactSocialLinks({ links, locale }: { links: SocialLink[]; locale: 'bn' | 'en' }) {
  const assigned = new Set<SocialLink>();
  const entries: { key: string; label: string; href: string; icon: React.ReactNode }[] = [];
  for (const platform of platforms) {
    const link = links.find(candidate => matchesPlatform(candidate, platform));
    if (link) assigned.add(link);
    if (link && !link.enabled) continue;
    const href = link?.href && safeStoreUrl(link.href) ? link.href : '';
    entries.push({ key: platform.key, label: link ? (locale === 'bn' ? link.labelBn : link.labelEn) : (locale === 'bn' ? platform.bn : platform.en), href, icon: <platform.Icon size={19} aria-hidden /> });
  }
  // Do not show the separate direct WhatsApp contact in this social section.
  for (const link of links) {
    if (assigned.has(link) || !link.enabled || isWhatsApp(link) || link.labelEn.trim().toLowerCase() === 'whatsapp') continue;
    entries.push({ key: `extra-${link.id}`, label: locale === 'bn' ? link.labelBn : link.labelEn, href: link.href && safeStoreUrl(link.href) ? link.href : '', icon: <ExtraIcon href={link.href} /> });
  }
  if (!entries.length) return null;
  return <section aria-labelledby="contact-social-title" className="rounded-2xl border border-[#dce8df] bg-[#edf6ef] p-4 sm:p-7">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-md">
        <p className="text-[11px] font-bold uppercase tracking-[.14em] text-[#287550]">{locale === 'bn' ? 'যুক্ত থাকুন' : 'Stay connected'}</p>
        <h2 id="contact-social-title" className="mt-1 text-lg sm:text-2xl font-bold text-[#162119]">{locale === 'bn' ? 'সামাজিক মাধ্যমে আমাদের সঙ্গে' : 'Find us on social media'}</h2>
        <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#53665a]">{locale === 'bn' ? 'নতুন পণ্য, গল্প আর প্রয়োজনের সময় সরাসরি যোগাযোগ—সব এক জায়গায়।' : 'Discover new products and stories, or reach out directly.'}</p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {entries.map((entry, index) => {
          const contents = <><span className="contact-social-link__icon grid h-8 w-8 place-items-center rounded-lg bg-[#edf6ef]">{entry.icon}</span><span className="sr-only">{entry.label}</span>{entry.href && <ArrowUpRight className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" aria-hidden="true" />}</>;
          const common = { className: 'contact-social-link group inline-flex min-h-12 items-center gap-2.5 rounded-xl border border-[#d7e6da] bg-white px-3.5 py-2.5 text-sm font-semibold text-[var(--store-accent)] shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--store-accent)]', style: { animationDelay: `${index * 70}ms` } };
          return entry.href ? <a key={entry.key} {...common} href={entry.href} target="_blank" rel="noopener noreferrer">{contents}</a> : <span key={entry.key} {...common} aria-disabled="true" title={locale === 'bn' ? 'লিংক এখনও যোগ করা হয়নি' : 'Link not added yet'}>{contents}<span className="sr-only">{locale === 'bn' ? ' — লিংক এখনও যোগ করা হয়নি' : ' — link not added yet'}</span></span>;
        })}
      </div>
    </div>
  </section>;
}
