'use client';
import { localizedFetch as fetch } from '@/lib/i18n/localized-fetch';

// src/components/storefront/contact-client.tsx
// Botanical Heritage Calm — Contact & About Showcase
// Features:
//   - Editorial Company Story & Consignment Provenance
//   - Transparent QC & Warehouse Trust Guarantees
//   - Verified Support Channels (Phone, WhatsApp, Email, Hub Address)
//   - Interactive Message & Inquiry Form with Toast confirmation

import * as React from 'react';
import { Link } from 'wouter';
import {
  PhoneCall,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  Truck,
  RotateCcw,
  Send,
  CheckCircle2,
  ArrowLeft,
  MessageSquare,
} from 'lucide-react';
import type {
  CategoryRecord,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import { useLocaleStore } from '@/store/use-locale-store';
import { StorefrontShell } from './storefront-shell';
import { ContactSocialLinks } from './contact-social-links';
import './contact-social-links.css';
import { ContactAlbum } from './contact-album';
import { ContactVendors } from './contact-vendors';
import './contact-vendors.css';
import { getStorefrontConfig } from '@/lib/storefront/storefront-config';

export interface ContactClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
  categories: CategoryRecord[];
  mode?: 'about' | 'contact';
}

export function ContactClient({
  siteSettings,
  categories,
  mode = 'contact',
}: ContactClientProps) {
  const locale = useLocaleStore((s) => s.locale);
  const brandName =
    locale === 'bn' ? siteSettings.brandNameBn : siteSettings.brandNameEn;

  const aboutSettings = siteSettings.aboutContactPage;
  const storefront = getStorefrontConfig(siteSettings);
  const hasVendors = storefront.contactVendors.some(vendor => vendor.enabled && (vendor.nameBn.trim() || vendor.nameEn.trim()));

  const savedAboutTitle = locale === 'bn' ? aboutSettings?.titleBn?.trim() : aboutSettings?.titleEn?.trim();
  const legacyAboutTitle = locale === 'bn' ? 'যোগাযোগ ও আমাদের পরিচিতি' : 'Contact & About Us';
  const titleText = mode === 'about'
    ? (savedAboutTitle && savedAboutTitle !== legacyAboutTitle ? savedAboutTitle : (locale === 'bn' ? 'আমাদের পরিচিতি' : 'Our Story'))
    : (locale === 'bn' ? 'যোগাযোগ' : 'Contact Us');

  const subtitleText =
    locale === 'bn'
      ? aboutSettings?.subtitleBn ||
        'বাংলাদেশের তৃণমূল কারিগর ও গ্রাহকদের মাঝে নির্ভরযোগ্য, কিউসি-যাচাইকৃত কনসাইনমেন্ট প্ল্যাটফর্ম।'
      : aboutSettings?.subtitleEn ||
        'Reliable, QC-verified consignment platform bridging authentic artisans and valued customers.';

  const storyTitle =
    locale === 'bn'
      ? aboutSettings?.storyTitleBn || `${brandName} কীভাবে কাজ করে?`
      : aboutSettings?.storyTitleEn || `How ${brandName} works`;

  const storyP1 =
    locale === 'bn'
      ? aboutSettings?.storyParagraph1Bn ||
        `${brandName} একটি আধুনিক মাল্টি-ভেন্ডর কনসাইনমেন্ট কমার্স প্ল্যাটফর্ম। আমরা বাংলাদেশের স্থানীয় তাঁতি, চাষী ও কারিগরদের সাথে সরাসরি কাজ করি। প্রতিটি পণ্য আমাদের নিজস্ব সেন্ট্রাল ওয়্যারহাউসে রিসিভ করে অভিজ্ঞ টিম দ্বারা গুণগত মান (QC) নিশ্চিত করার পর প্যাকেজিং ও ডেলিভারি করা হয়।`
      : aboutSettings?.storyParagraph1En ||
        `${brandName} is a transparent consignment commerce platform connecting verified regional artisans with consumers nationwide. Every consignment lot undergoes strict physical quality checks at our central warehouse prior to customer dispatch.`;

  const storyP2 =
    locale === 'bn'
      ? aboutSettings?.storyParagraph2Bn ||
        'আমাদের প্রধান লক্ষ্য হলো—ক্রেতা যেন ঘরে বসেই শতভাগ খাঁটি পণ্য পান, এবং প্রান্তিক উৎপাদক যেন তাদের পণ্যের সঠিক ন্যায্যমূল্য ও সঠিক সময়ে পেমেন্ট পান।'
      : aboutSettings?.storyParagraph2En ||
        'Our mission is simple: ensure authentic provenance and fair trade for suppliers, while guaranteeing pristine product quality and peace of mind for every customer.';

  const warehouseAddress =
    locale === 'bn'
      ? aboutSettings?.warehouseAddressBn ||
        'প্লট ১২, রোড ৪/এ, ধানমন্ডি আ/এ, ঢাকা-১২০৯'
      : aboutSettings?.warehouseAddressEn ||
        'Plot 12, Road 4/A, Dhanmondi R/A, Dhaka-1209';

  const helplineHours =
    locale === 'bn'
      ? aboutSettings?.helplineHoursBn || 'সকাল ৯টা – রাত ১০টা (প্রতিদিন)'
      : aboutSettings?.helplineHoursEn || '9 AM – 10 PM Everyday';

  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !message.trim()) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/storefront/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          subject: subject.trim(),
          message: message.trim(),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSubmitted(true);
        setName('');
        setPhone('');
        setSubject('');
        setMessage('');
        window.setTimeout(() => setSubmitted(false), 5000);
      } else {
        setSubmitError(res.status === 429 ? (locale === 'bn' ? 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।' : 'Too many attempts. Please try again later.') : locale === 'bn' ? (data.error?.message || 'বার্তা পাঠাতে ত্রুটি ঘটেছে।') : 'Could not send the message. Check your name, Bangladeshi phone number and message and try again.');
      }
    } catch {
      setSubmitError(locale === 'bn' ? 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।' : 'Could not connect to the server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const albumItems =
    storefront.contactAlbumEnabled === false
      ? []
      : storefront.contactAlbumConfigured
        ? storefront.contactAlbum
        : storefront.contactAlbum.length > 0
          ? storefront.contactAlbum
          : siteSettings.heroBanners.map((banner) => ({
              id: banner.id,
              imageUrl: banner.imageUrl,
              labelBn: banner.titleBn,
              labelEn: banner.titleEn,
              enabled: true,
            }));

  const storyChapters = storefront.aboutStorySections.filter(
    (section) =>
      section.enabled &&
      (section.titleBn.trim() ||
        section.titleEn.trim() ||
        section.contentBn.trim() ||
        section.contentEn.trim())
  );

  return (
    <StorefrontShell siteSettings={siteSettings} categories={categories}>
      <div className="max-w-7xl mx-auto px-3.5 sm:px-4 py-5 sm:py-12 space-y-8 sm:space-y-12">
        {mode === 'about' && albumItems.length > 0 && (
          <ContactAlbum locale={locale} items={albumItems} />
        )}

        {/* Breadcrumb & Title */}
        <div className="space-y-3 rounded-3xl border border-[#dce9dd] bg-gradient-to-br from-[#f3faf1] via-[#fbfcf7] to-[#f8f4ea] p-5 sm:p-8 shadow-[0_14px_45px_rgba(27,67,50,0.05)]">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-[#5A655D] hover:text-[var(--store-accent)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{locale === 'bn' ? 'হোমে ফিরে যান' : 'Back to Home'}</span>
          </Link>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
            <div>
              <p className="text-[11px] sm:text-xs font-semibold text-[var(--store-accent)] uppercase tracking-wider">
                {mode === 'about' ? (locale === 'bn' ? 'আমাদের গল্প' : 'Our story') : (locale === 'bn' ? 'আমরা আছি আপনার পাশে' : 'We are here to help')}
              </p>
              <h1 className="text-2xl sm:text-4xl font-bold text-[#162119] tracking-tight mt-1 [text-wrap:balance]">
                {titleText}
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[#5A655D] max-w-md">
              {mode === 'about' ? subtitleText : (locale === 'bn' ? 'প্রশ্ন বা মতামত থাকলে আমাদের সঙ্গে যোগাযোগ করুন।' : 'Have a question or feedback? Get in touch with us.')}
            </p>
          </div>
        </div>

        {mode === 'contact' && <ContactSocialLinks links={storefront.socialLinks} locale={locale} />}

        {/* Story and vendor profiles form an independent row. */}
        {mode === 'about' && <div className={`grid grid-cols-1 ${hasVendors ? 'md:grid-cols-2' : ''} gap-5 sm:gap-7 lg:gap-9 items-start`}>
            <section aria-labelledby="contact-story-heading" className="min-w-0 p-5 sm:p-8 rounded-3xl border border-[#e2e9df] bg-[#fffdf8] shadow-[0_14px_40px_rgba(27,67,50,0.05)] space-y-4 sm:space-y-5">
              <span className="text-xs font-semibold text-[var(--store-accent)] tracking-wide">
                {locale === 'bn' ? 'আমাদের গল্প ও দর্শন' : 'Our Story & Heritage'}
              </span>
              <h2 id="contact-story-heading" className="text-lg sm:text-2xl font-bold text-[#162119] leading-snug [overflow-wrap:anywhere]">
                {storyTitle}
              </h2>
              <p className="text-sm text-[#5A655D] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                {storyP1}
              </p>
              <p className="text-sm text-[#5A655D] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                {storyP2}
              </p>

              {/* Trust Pillars Inside Story */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">{siteSettings.trustBadges.map(badge => <div key={badge.id} className="p-3.5 rounded-xl border border-[#E4E2DC] bg-[#FAF9F5]"><ShieldCheck className="w-4 h-4 text-[var(--store-accent)]" /><p className="text-xs font-bold mt-2">{locale === 'bn' ? badge.labelBn : badge.labelEn}</p><p className="text-[11px] text-[#5A655D] mt-1">{locale === 'bn' ? badge.descBn : badge.descEn}</p></div>)}</div>
            </section>
            {hasVendors && <ContactVendors items={storefront.contactVendors} locale={locale} />}
        </div>}

        {/* Structured History & Story Chapters */}
        {mode === 'about' && storyChapters.length > 0 && (
          <div className="space-y-6">
            <div className="space-y-1 px-1">
              <p className="text-xs font-semibold text-[var(--store-accent)] tracking-wide">
                {locale === 'bn' ? 'আমাদের যাত্রা ও ইতিহাস' : 'Our Journey & Milestones'}
              </p>
              <h2 className="text-xl sm:text-2xl font-bold text-[#162119]">
                {locale === 'bn' ? 'ইতিহাস ও গল্পের অধ্যায়সমূহ' : 'History & Story Chapters'}
              </h2>
            </div>

            <div className="space-y-5">
              {storyChapters.map((section, idx) => {
                const tag = (
                  locale === 'bn'
                    ? section.yearOrTagBn || section.yearOrTagEn
                    : section.yearOrTagEn || section.yearOrTagBn
                )?.trim();
                const heading = (
                  locale === 'bn'
                    ? section.titleBn || section.titleEn
                    : section.titleEn || section.titleBn
                ).trim();
                const body = (
                  locale === 'bn'
                    ? section.contentBn || section.contentEn
                    : section.contentEn || section.contentBn
                ).trim();
                const hasImage = Boolean(section.imageUrl?.trim());
                const reverseOnDesktop = idx % 2 === 1;

                return (
                  <section
                    key={section.id}
                    className="rounded-3xl border border-[#e2e9df] bg-[#fffdf8] p-5 sm:p-8 shadow-[0_14px_40px_rgba(27,67,50,0.05)] min-w-0"
                  >
                    <div
                      className={
                        hasImage
                          ? 'grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-8 items-center'
                          : ''
                      }
                    >
                      <div
                        className={
                          hasImage
                            ? `md:col-span-7 space-y-3 ${reverseOnDesktop ? 'md:order-2' : ''}`
                            : 'space-y-3'
                        }
                      >
                        {tag && (
                          <p className="text-xs font-semibold text-[var(--store-accent)] tracking-wide">
                            {tag}
                          </p>
                        )}
                        {heading && (
                          <h3 className="text-lg sm:text-2xl font-bold text-[#162119] leading-snug [overflow-wrap:anywhere]">
                            {heading}
                          </h3>
                        )}
                        {body && (
                          <p className="text-sm leading-relaxed text-[#5A655D] whitespace-pre-wrap [overflow-wrap:anywhere]">
                            {body}
                          </p>
                        )}
                      </div>

                      {hasImage && (
                        <div
                          className={`md:col-span-5 ${reverseOnDesktop ? 'md:order-1' : ''}`}
                        >
                          <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[#dce6da] bg-[#f4f2ec]">
                            <img
                              src={section.imageUrl}
                              alt={heading || tag || `Story chapter ${idx + 1}`}
                              className="h-full w-full object-cover"
                              loading="lazy"
                              decoding="async"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {/* Contact methods and inquiry form form a separate responsive row. */}
        {mode === 'contact' && <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-7 lg:gap-9 items-start">
            <section aria-labelledby="contact-channels-heading" className="min-w-0 p-5 sm:p-8 rounded-3xl border border-[#e2e9df] bg-[#f8faf5] shadow-[0_14px_40px_rgba(27,67,50,0.04)] space-y-5">
              <h2 id="contact-channels-heading" className="text-lg sm:text-xl font-bold text-[#162119]">
                {locale === 'bn' ? 'সরাসরি যোগাযোগের ঠিকানা ও মাধ্যম' : 'Contact Channels & Hub'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-xs">
                <a href={`tel:${siteSettings.supportPhone}`} className="flex items-start gap-3 p-3.5 rounded-xl border border-[#E4E2DC] bg-[#F2EFE9] hover:border-[var(--store-accent)] transition-colors min-w-0">
                  <PhoneCall className="w-4 h-4 text-[var(--store-accent)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#162119]">
                      {locale === 'bn' ? 'হেল্পলাইন ও কল সাপোর্ট' : 'Customer Helpline'}
                    </p>
                    <p className="text-sm font-bold text-[#162119] tabular-nums mt-0.5 break-all">
                      {siteSettings.supportPhone}
                    </p>
                    <p className="text-[11px] text-[#5A655D] mt-0.5">
                      {helplineHours}
                    </p>
                  </div>
                </a>

                <a href={`mailto:${siteSettings.supportEmail || 'support@panchabindu.com.bd'}`} className="flex items-start gap-3 p-3.5 rounded-xl border border-[#E4E2DC] bg-[#F2EFE9] hover:border-[var(--store-accent)] transition-colors min-w-0">
                  <Mail className="w-4 h-4 text-[var(--store-accent)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#162119]">
                      {locale === 'bn' ? 'অফিসিয়াল ইমেইল' : 'Email Support'}
                    </p>
                    <p className="font-medium text-[#162119] mt-0.5 break-all">
                      {siteSettings.supportEmail || 'support@panchabindu.com.bd'}
                    </p>
                    <p className="text-[11px] text-[#5A655D] mt-0.5">
                      {locale === 'bn' ? '২৪ ঘণ্টার মধ্যে রিপ্লাই' : 'Response within 24h'}
                    </p>
                  </div>
                </a>

                <div className="flex items-start gap-3 p-3.5 rounded-xl border border-[#E4E2DC] bg-[#F2EFE9] min-w-0">
                  <MapPin className="w-4 h-4 text-[var(--store-accent)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#162119]">
                      {locale === 'bn' ? 'সেন্ট্রাল ওয়্যারহাউস ও অফিস' : 'Central Warehouse Hub'}
                    </p>
                    <p className="text-muted mt-0.5 leading-snug break-words">
                      {warehouseAddress}
                    </p>
                  </div>
                </div>

                <Link href="/order-tracking" className="flex items-start gap-3 p-3.5 rounded-xl border border-[#E4E2DC] bg-[#F2EFE9] hover:border-[var(--store-accent)] transition-colors min-w-0">
                  <Clock className="w-4 h-4 text-[var(--store-accent)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#162119]">
                      {locale === 'bn' ? 'ডেলিভারি ট্র্যাকিং সাপোর্ট' : 'Delivery Tracking'}
                    </p>
                    <p className="text-muted mt-0.5 leading-snug">
                      {locale === 'bn'
                        ? 'অর্ডার নম্বর দিয়ে লাইভ ট্র্যাকিং পেজ দেখুন'
                        : 'Track parcel status with order number'}
                    </p>
                  </div>
                </Link>
              </div>
            </section>

          <section aria-labelledby="contact-message-heading" className="min-w-0 p-5 sm:p-8 rounded-3xl border border-[#e2e9df] bg-[#fffdf8] shadow-[0_14px_40px_rgba(27,67,50,0.05)] space-y-5">
              <div>
                <p className="text-xs font-semibold text-[var(--store-accent)]">
                  {locale === 'bn' ? 'বার্তা পাঠান' : 'Send a Message'}
                </p>
                <h2 id="contact-message-heading" className="text-lg sm:text-xl font-bold text-[#162119] mt-0.5">
                  {locale === 'bn'
                    ? 'আপনার জিজ্ঞাসা বা মতামত জানান'
                    : 'Customer Inquiry / Feedback'}
                </h2>
                <p className="text-xs text-[#5A655D] mt-1 leading-relaxed">
                  {locale === 'bn'
                    ? 'যেকোনো পণ্য, কাস্টম অর্ডার বা ডেলিভারি বিষয়ে জানতে নিচের ফর্মটি পূরণ করুন।'
                    : 'Fill out the form below for product inquiries, custom requests or order feedback.'}
                </p>
              </div>

              {submitted && (
                <div className="p-4 rounded-xl border border-[#15803D]/30 bg-[#E8F0EC] flex items-center gap-2.5 text-xs text-[#15803D] font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {locale === 'bn'
                      ? 'আপনার বার্তা গ্রহণ করা হয়েছে।'
                      : 'Your message has been received.'}
                  </span>
                </div>
              )}

              {submitError && (
                <div className="p-3.5 rounded-xl border border-red-300 bg-red-50 text-xs text-red-700 font-medium">
                  {submitError}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                <div>
                  <label htmlFor="inquiry-name" className="block font-semibold text-[#162119] mb-1">
                    {locale === 'bn' ? 'আপনার নাম *' : 'Your Name *'}
                  </label>
                  <input
                    type="text"
                    required minLength={2} maxLength={100}
                    id="inquiry-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={locale === 'bn' ? 'যেমন: তানভীর আহমেদ' : 'e.g. Tanvir Ahmed'}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#FAF9F5] text-[#162119] border border-[#E4E2DC] rounded-xl focus:outline-none focus:border-[var(--store-accent)]"
                  />
                </div>

                <div>
                  <label htmlFor="inquiry-phone" className="block font-semibold text-[#162119] mb-1">
                    {locale === 'bn' ? 'মোবাইল নম্বর *' : 'Phone Number *'}
                  </label>
                  <input
                    type="tel"
                    required
                    id="inquiry-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#FAF9F5] text-[#162119] border border-[#E4E2DC] rounded-xl focus:outline-none focus:border-[var(--store-accent)]"
                  />
                </div>

                <div>
                  <label htmlFor="inquiry-subject" className="block font-semibold text-[#162119] mb-1">
                    {locale === 'bn' ? 'বিষয়' : 'Subject'}
                  </label>
                  <input
                    type="text" maxLength={200}
                    id="inquiry-subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={locale === 'bn' ? 'যেমন: পণ্য সম্পর্কে জিজ্ঞাসা' : 'e.g. Product inquiry'}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#FAF9F5] text-[#162119] border border-[#E4E2DC] rounded-xl focus:outline-none focus:border-[var(--store-accent)]"
                  />
                </div>

                <div>
                  <label htmlFor="inquiry-message" className="block font-semibold text-[#162119] mb-1">
                    {locale === 'bn' ? 'আপনার বার্তা *' : 'Your Message *'}
                  </label>
                  <textarea
                    required minLength={5} maxLength={2000}
                    rows={4}
                    id="inquiry-message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={
                      locale === 'bn'
                        ? 'আপনার বার্তা বিস্তারিত লিখুন...'
                        : 'Write your message details here...'
                    }
                    className="w-full p-3.5 text-sm bg-[#FAF9F5] text-[#162119] border border-[#E4E2DC] rounded-xl focus:outline-none focus:border-[var(--store-accent)]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[var(--store-accent)] text-[#FAF9F5] hover:opacity-90 text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {isSubmitting
                      ? locale === 'bn'
                        ? 'পাঠানো হচ্ছে...'
                        : 'Sending...'
                      : locale === 'bn'
                      ? 'বার্তা পাঠান'
                      : 'Send Message'}
                  </span>
                </button>
              </form>
          </section>
        </div>}
      </div>
    </StorefrontShell>
  );
}
