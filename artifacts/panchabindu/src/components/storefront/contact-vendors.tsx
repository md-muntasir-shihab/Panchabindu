'use client';

import * as React from 'react';
import { Award, MapPin, Store } from 'lucide-react';
import type { StorefrontConfig } from '@/lib/storefront/storefront-config';

export type ContactVendorItem = StorefrontConfig['contactVendors'][number];

export function ContactVendors({
  items,
  locale,
}: {
  items: ContactVendorItem[];
  locale: 'bn' | 'en';
}) {
  const vendors = items.filter(
    (vendor) =>
      vendor.enabled &&
      (vendor.nameBn.trim() ||
        vendor.nameEn.trim() ||
        vendor.descriptionBn.trim() ||
        vendor.descriptionEn.trim())
  );
  if (!vendors.length) return null;

  return (
    <section
      aria-labelledby="contact-vendors-heading"
      className="min-w-0 p-5 sm:p-8 rounded-3xl border border-[#e2e9df] bg-[#fffdf8] shadow-[0_14px_40px_rgba(27,67,50,0.05)] space-y-5"
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-[var(--store-accent)] tracking-wide">
          {locale === 'bn' ? 'আমাদের কারিগর ও পার্টনার' : 'Our Artisans & Partners'}
        </p>
        <h2 id="contact-vendors-heading" className="text-lg sm:text-2xl font-bold text-[#162119]">
          {locale === 'bn' ? 'আমাদের ভেন্ডর পরিচিতি' : 'Meet Our Vendors'}
        </h2>
      </div>

      <div className="space-y-4">
        {vendors.map((vendor) => {
          const name = (
            locale === 'bn' ? vendor.nameBn || vendor.nameEn : vendor.nameEn || vendor.nameBn
          ).trim();
          const role = (
            locale === 'bn' ? vendor.titleBn || vendor.titleEn : vendor.titleEn || vendor.titleBn
          ).trim();
          const location = (
            locale === 'bn'
              ? vendor.locationBn || vendor.locationEn
              : vendor.locationEn || vendor.locationBn
          )?.trim();
          const specialty = (
            locale === 'bn'
              ? vendor.specialtyBn || vendor.specialtyEn
              : vendor.specialtyEn || vendor.specialtyBn
          )?.trim();
          const bio = (
            locale === 'bn'
              ? vendor.descriptionBn || vendor.descriptionEn
              : vendor.descriptionEn || vendor.descriptionBn
          ).trim();

          return (
            <article
              key={vendor.id}
              className="rounded-2xl border border-[#e5e8e1] bg-[#FAF9F5] p-4 flex flex-col sm:flex-row gap-4 items-start"
            >
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden border border-[#dce4db] bg-[#f0eee8] shrink-0 flex items-center justify-center">
                {vendor.imageUrl ? (
                  <img
                    src={vendor.imageUrl}
                    alt={name || (locale === 'bn' ? 'ভেন্ডর' : 'Vendor')}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <Store className="w-7 h-7 text-[#5A655D]" aria-hidden="true" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                {name && (
                  <h3 className="text-base font-bold text-[#162119] leading-snug [overflow-wrap:anywhere]">
                    {name}
                  </h3>
                )}
                {role && (
                  <p className="text-xs font-semibold text-[var(--store-accent)] [overflow-wrap:anywhere]">
                    {role}
                  </p>
                )}
                {(location || specialty) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-[#5A655D]">
                    {location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--store-accent)]" aria-hidden="true" />
                        <span>{location}</span>
                      </span>
                    )}
                    {specialty && (
                      <span className="inline-flex items-center gap-1">
                        <Award className="w-3.5 h-3.5 shrink-0 text-[var(--store-accent)]" aria-hidden="true" />
                        <span>{specialty}</span>
                      </span>
                    )}
                  </div>
                )}
                {bio && (
                  <p className="text-xs sm:text-[13px] text-[#5A655D] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] pt-1">
                    {bio}
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
