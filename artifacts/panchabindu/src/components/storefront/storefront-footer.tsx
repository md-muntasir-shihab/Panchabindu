import * as React from 'react';
import { Link } from 'wouter';
import { ArrowUpRight, Globe, Mail, Phone } from 'lucide-react';
import { FaFacebookF, FaInstagram, FaTiktok, FaWhatsapp, FaYoutube } from 'react-icons/fa';
import { FaXTwitter, FaLinkedinIn, FaTelegram, FaThreads } from 'react-icons/fa6';
import { getStorefrontConfig, safeStoreUrl } from '@/lib/storefront/storefront-config';
import { resolveSocialPlatform, type SocialLinkLike } from '@/lib/storefront/social-platform';
import { openConsentSettings } from '@/lib/analytics/consent-banner';
import { useLocaleStore } from '@/store/use-locale-store';
import type { PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { BrandMark } from './brand-mark';
import './storefront-footer.css';

function SocialIcon({ link }: { link: SocialLinkLike }) {
  const platform = resolveSocialPlatform(link);
  const Icon =
    platform === 'facebook'
      ? FaFacebookF
      : platform === 'instagram'
      ? FaInstagram
      : platform === 'x'
      ? FaXTwitter
      : platform === 'linkedin'
      ? FaLinkedinIn
      : platform === 'whatsapp-channel' || platform === 'whatsapp'
      ? FaWhatsapp
      : platform === 'telegram'
      ? FaTelegram
      : platform === 'threads'
      ? FaThreads
      : platform === 'youtube'
      ? FaYoutube
      : platform === 'tiktok'
      ? FaTiktok
      : Globe;
  return <Icon size={17} aria-hidden="true" />;
}

export function StorefrontFooter({ siteSettings }: { siteSettings: PublicSafeSiteSettingsDTO }) {
  const locale = useLocaleStore(s => s.locale);
  const text = (bn: string, en: string) => locale === 'bn' ? bn : en;
  const config = getStorefrontConfig(siteSettings);
  const brandName = text(siteSettings.brandNameBn, siteSettings.brandNameEn);
  const phone = (siteSettings.supportPhone || '').replace(/[^\d+\-() ]/g, '').trim();
  const links = config.footerLinks.filter(link => link.enabled && safeStoreUrl(link.href));
  const socials = config.socialLinks.filter(link => link.enabled && link.href && safeStoreUrl(link.href));
  const legal = Object.entries(siteSettings.legalPages);
  const hours = text(siteSettings.aboutContactPage?.helplineHoursBn ?? '', siteSettings.aboutContactPage?.helplineHoursEn ?? '');
  return <footer className="store-footer">
    <div className="store-footer__inner">
      <div className="store-footer__main">
        <div className="store-footer__brand">
          <Link href="/" aria-label={brandName}><BrandMark settings={siteSettings} compact /></Link>
          {text(config.footerTextBn, config.footerTextEn) && <p className="store-footer__description">{text(config.footerTextBn, config.footerTextEn)}</p>}
          {socials.length > 0 && <div className="store-footer__socials" aria-label={text('সামাজিক মাধ্যম', 'Social media')}>
            {socials.map(link => <a key={link.id} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={text(link.labelBn, link.labelEn)}><SocialIcon link={link} /></a>)}
          </div>}
        </div>
        {links.length > 0 && <nav className="store-footer__explore" aria-label={text('ফুটার লিংক', 'Footer links')}>
          <p className="store-footer__eyebrow">{text('ঘুরে দেখুন', 'Explore')}</p>
          <ul>{links.map(link => <li key={link.id}>
            {link.href.startsWith('/') && !link.href.startsWith('//') ? <Link href={link.href} className="store-footer__large-link"><span>{text(link.labelBn, link.labelEn)}</span><ArrowUpRight size={18} aria-hidden="true" /></Link> : <a href={link.href} className="store-footer__large-link" {...(link.href.startsWith('https://') ? { target:'_blank', rel:'noopener noreferrer' } : {})}><span>{text(link.labelBn, link.labelEn)}</span><ArrowUpRight size={18} aria-hidden="true" /></a>}
          </li>)}</ul>
        </nav>}
      </div>
      <div className="store-footer__lower">
        <div className="store-footer__contact">
          <p className="store-footer__eyebrow">{text('যোগাযোগ', 'Get in touch')}</p>
          {phone && <a href={`tel:${phone}`}><Phone size={15} aria-hidden="true" />{siteSettings.supportPhone}</a>}
          {siteSettings.supportEmail && <a href={`mailto:${siteSettings.supportEmail}`}><Mail size={15} aria-hidden="true" />{siteSettings.supportEmail}</a>}
          {hours && <span>{hours}</span>}
        </div>
        <nav className="store-footer__legal" aria-label={text('নীতিমালা', 'Policies')}>
          <p className="store-footer__eyebrow">{text('প্রয়োজনীয় তথ্য', 'Useful information')}</p>
          <div>{legal.map(([slug, page]) => <Link key={slug} href={slug === 'about' ? '/about' : `/legal/${encodeURIComponent(slug)}`}>{text(page.titleBn, page.titleEn)}</Link>)}<button type="button" onClick={openConsentSettings}>{text('কুকি সেটিংস', 'Cookie settings')}</button></div>
        </nav>
      </div>
      <div className="store-footer__copyright"><span>{text(config.copyrightBn, config.copyrightEn).replaceAll('{year}', String(new Date().getFullYear())).replaceAll('{brand}', brandName)}</span>{text(config.footerNoteBn, config.footerNoteEn) && <span>{text(config.footerNoteBn, config.footerNoteEn)}</span>}</div>
    </div>
  </footer>;
}
