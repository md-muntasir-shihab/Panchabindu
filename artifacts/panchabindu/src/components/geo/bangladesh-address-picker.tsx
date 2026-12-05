'use client';

import * as React from 'react';
import { MapPin, Search, X } from 'lucide-react';
import {
  BD_DISTRICTS,
  getDistrictById,
  getThanasByDistrict,
} from '@/lib/geo/bd-geocode';
import {
  BD_DIVISIONS,
  getAreasForGeo,
  getDistrictsByDivision,
  getDivisionForDistrict,
  getPostOfficesForGeo,
  lookupPostCode,
  normalizeDigitsForAddress,
  POST_CODE_INDEX,
  resolveDirectoryDefaultsForGeo,
  searchBangladeshAddresses,
  type AddressSearchResult,
} from '@/lib/geo/bd-address-directory';

export interface BangladeshAddressPatch {
  divisionId: number;
  districtId: number;
  upazilaId: number;
  area: string;
  postOffice: string;
  postCode: string;
  districtConfirmed?: boolean;
  thanaConfirmed?: boolean;
}

export interface BangladeshAddressPickerProps {
  variant: 'checkout' | 'account' | 'atelier' | 'admin';
  locale: 'bn' | 'en';
  idPrefix: string;
  disabled?: boolean;
  divisionId?: number;
  districtId: number;
  upazilaId: number;
  districtConfirmed?: boolean;
  thanaConfirmed?: boolean;
  requireConfirmed?: boolean;
  area: string;
  postOffice: string;
  postCode: string;
  onChange: (patch: BangladeshAddressPatch) => void;
}

const CUSTOM_OPTION_VALUE = '__custom__';

export function BangladeshAddressPicker({
  variant,
  locale,
  idPrefix,
  disabled = false,
  divisionId,
  districtId,
  upazilaId,
  districtConfirmed = true,
  thanaConfirmed = true,
  requireConfirmed = false,
  area,
  postOffice,
  postCode,
  onChange,
}: BangladeshAddressPickerProps) {
  const bn = locale === 'bn';

  const effectiveDivisionId =
    divisionId ?? getDivisionForDistrict(districtId)?.id ?? 6;

  const [divisionFilterId, setDivisionFilterId] = React.useState<number | ''>(
    districtConfirmed ? effectiveDivisionId : divisionId ?? ''
  );

  React.useEffect(() => {
    if (districtConfirmed) {
      const divForDist = getDivisionForDistrict(districtId)?.id;
      setDivisionFilterId(divisionId ?? divForDist ?? 6);
    }
  }, [districtConfirmed, districtId, divisionId]);

  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [activeResultIdx, setActiveResultIdx] = React.useState(-1);
  const [selectedSummary, setSelectedSummary] = React.useState<string | null>(null);
  const [customAreaMode, setCustomAreaMode] = React.useState(false);
  const [customPostOfficeMode, setCustomPostOfficeMode] = React.useState(false);

  const searchWrapperRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchWrapperRef.current &&
        !searchWrapperRef.current.contains(event.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const searchResults = React.useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return [];
    return searchBangladeshAddresses(trimmed, { limit: 12 });
  }, [searchQuery]);

  React.useEffect(() => {
    setActiveResultIdx(searchResults.length > 0 ? 0 : -1);
  }, [searchResults]);

  const visibleDistricts = React.useMemo(() => {
    if (!divisionFilterId) return BD_DISTRICTS;
    const byDiv = getDistrictsByDivision(divisionFilterId);
    const currentDist = getDistrictById(districtId);
    if (
      districtConfirmed &&
      currentDist &&
      !byDiv.some((d) => d.id === currentDist.id)
    ) {
      return [currentDist, ...byDiv];
    }
    return byDiv;
  }, [divisionFilterId, districtConfirmed, districtId]);

  const upazilasForDistrict = React.useMemo(
    () => getThanasByDistrict(districtId),
    [districtId]
  );

  const areaOptions = React.useMemo(() => {
    if (requireConfirmed && (!districtConfirmed || !thanaConfirmed)) return [];
    return getAreasForGeo({ districtId, upazilaId, postCode });
  }, [districtId, upazilaId, postCode, requireConfirmed, districtConfirmed, thanaConfirmed]);

  const postOfficeOptions = React.useMemo(() => {
    if (requireConfirmed && (!districtConfirmed || !thanaConfirmed)) return [];
    return getPostOfficesForGeo({ districtId, upazilaId, postCode });
  }, [districtId, upazilaId, postCode, requireConfirmed, districtConfirmed, thanaConfirmed]);

  const isCustomAreaValue =
    customAreaMode ||
    (Boolean(area.trim()) &&
      areaOptions.length > 0 &&
      !areaOptions.includes(area.trim()));

  const isCustomPostOfficeValue =
    customPostOfficeMode ||
    (Boolean(postOffice.trim()) &&
      postOfficeOptions.length > 0 &&
      !postOfficeOptions.includes(postOffice.trim()));

  // Variant Styling Tokens
  const isAtelier = variant === 'atelier';
  const isAccount = variant === 'account';
  const isAdmin = variant === 'admin';

  const containerClass = isAtelier
    ? 'space-y-4'
    : isAdmin
    ? 'space-y-3'
    : 'space-y-4';

  const labelClass = isAtelier
    ? 'block text-xs font-medium text-[var(--atelier-ink)]'
    : isAccount
    ? 'block text-[11px] uppercase font-semibold tracking-[0.06em] text-ink/80'
    : isAdmin
    ? 'block text-[11px] font-semibold text-ink'
    : 'block text-xs font-medium text-ink';

  const controlClass = isAtelier
    ? 'w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[var(--atelier-surface)] text-[var(--atelier-ink)] border border-[var(--atelier-border)] rounded-lg placeholder:text-[var(--atelier-muted)]/70 focus:outline-none focus:border-[var(--atelier-ink)] disabled:opacity-60 transition-colors'
    : isAccount
    ? 'w-full min-h-[44px] rounded-lg border border-border bg-bg px-3.5 py-2 text-base sm:text-sm text-ink placeholder:text-ink/40 focus:border-accent focus:bg-white focus:outline-none disabled:opacity-60 transition-colors'
    : isAdmin
    ? 'w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 text-base sm:text-xs bg-surface text-ink border border-border rounded-[var(--radius-sm)] placeholder:text-muted/70 focus:outline-none focus:border-ink disabled:opacity-60'
    : 'w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)] placeholder:text-muted/70 focus:outline-2 focus:outline-ink disabled:opacity-60';

  const dropdownPanelClass = isAtelier
    ? 'absolute z-30 left-0 right-0 mt-1.5 max-h-72 overflow-y-auto bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-lg shadow-lg divide-y divide-[var(--atelier-border)]'
    : 'absolute z-30 left-0 right-0 mt-1.5 max-h-72 overflow-y-auto bg-surface border border-border rounded-[var(--radius-md)] shadow-lg divide-y divide-border';

  const applySearchSelection = (item: AddressSearchResult) => {
    setDivisionFilterId(item.divisionId);
    setCustomAreaMode(false);
    setCustomPostOfficeMode(false);
    setSearchQuery('');
    setSearchOpen(false);
    setSelectedSummary(
      bn
        ? `${item.area ? `${item.area}, ` : ''}${item.upazilaNameBn}, ${item.districtNameBn} (${item.postCode})`
        : `${item.area ? `${item.area}, ` : ''}${item.upazilaNameEn}, ${item.districtNameEn} (${item.postCode})`
    );
    onChange({
      divisionId: item.divisionId,
      districtId: item.districtId,
      upazilaId: item.upazilaId,
      area: item.area,
      postOffice: item.postOffice,
      postCode: item.postCode,
      districtConfirmed: true,
      thanaConfirmed: true,
    });
  };

  const handleDivisionSelect = (rawVal: string) => {
    setSelectedSummary(null);
    if (!rawVal) {
      setDivisionFilterId('');
      if (requireConfirmed) {
        onChange({
          divisionId: effectiveDivisionId,
          districtId,
          upazilaId,
          area: '',
          postOffice: '',
          postCode: '',
          districtConfirmed: false,
          thanaConfirmed: false,
        });
      }
      return;
    }

    const nextDivId = Number(rawVal);
    setDivisionFilterId(nextDivId);
    const districtsInDiv = getDistrictsByDivision(nextDivId);
    const currentDistInDiv = districtsInDiv.find((d) => d.id === districtId);

    if (currentDistInDiv && districtConfirmed) {
      onChange({
        divisionId: nextDivId,
        districtId: currentDistInDiv.id,
        upazilaId,
        area,
        postOffice,
        postCode,
        districtConfirmed: true,
        thanaConfirmed,
      });
      return;
    }

    if (requireConfirmed && !districtConfirmed) {
      const nextDist = districtsInDiv[0];
      const nextUpz = nextDist ? getThanasByDistrict(nextDist.id)[0] : undefined;
      onChange({
        divisionId: nextDivId,
        districtId: nextDist?.id ?? districtId,
        upazilaId: nextUpz?.id ?? upazilaId,
        area: '',
        postOffice: '',
        postCode: '',
        districtConfirmed: false,
        thanaConfirmed: false,
      });
      return;
    }

    const firstDist = districtsInDiv[0];
    if (!firstDist) return;
    const firstUpz = getThanasByDistrict(firstDist.id)[0];
    const defaults = resolveDirectoryDefaultsForGeo({
      districtId: firstDist.id,
      upazilaId: firstUpz?.id ?? upazilaId,
    });
    setCustomAreaMode(false);
    setCustomPostOfficeMode(false);
    onChange({
      divisionId: nextDivId,
      districtId: firstDist.id,
      upazilaId: firstUpz?.id ?? upazilaId,
      area: defaults.area,
      postOffice: defaults.postOffice,
      postCode: defaults.postCode,
      districtConfirmed: true,
      thanaConfirmed: !requireConfirmed,
    });
  };

  const handleDistrictSelect = (rawVal: string) => {
    setSelectedSummary(null);
    if (!rawVal) {
      onChange({
        divisionId: typeof divisionFilterId === 'number' ? divisionFilterId : effectiveDivisionId,
        districtId,
        upazilaId,
        area: '',
        postOffice: '',
        postCode: '',
        districtConfirmed: false,
        thanaConfirmed: false,
      });
      return;
    }

    const nextDistId = Number(rawVal);
    const divInfo = getDivisionForDistrict(nextDistId);
    const nextDivId = divInfo?.id ?? effectiveDivisionId;
    setDivisionFilterId(nextDivId);

    const upzList = getThanasByDistrict(nextDistId);
    const nextUpzId = upzList[0]?.id ?? upazilaId;
    const defaults = resolveDirectoryDefaultsForGeo({
      districtId: nextDistId,
      upazilaId: nextUpzId,
    });
    setCustomAreaMode(false);
    setCustomPostOfficeMode(false);
    onChange({
      divisionId: nextDivId,
      districtId: nextDistId,
      upazilaId: nextUpzId,
      area: defaults.area,
      postOffice: defaults.postOffice,
      postCode: defaults.postCode,
      districtConfirmed: true,
      thanaConfirmed: !requireConfirmed,
    });
  };

  const handleUpazilaSelect = (rawVal: string) => {
    setSelectedSummary(null);
    if (!rawVal) {
      onChange({
        divisionId: effectiveDivisionId,
        districtId,
        upazilaId,
        area: '',
        postOffice: '',
        postCode: '',
        districtConfirmed: true,
        thanaConfirmed: false,
      });
      return;
    }

    const nextUpzId = Number(rawVal);
    const defaults = resolveDirectoryDefaultsForGeo({
      districtId,
      upazilaId: nextUpzId,
    });
    setCustomAreaMode(false);
    setCustomPostOfficeMode(false);
    onChange({
      divisionId: defaults.divisionId,
      districtId,
      upazilaId: nextUpzId,
      area: defaults.area,
      postOffice: defaults.postOffice,
      postCode: defaults.postCode,
      districtConfirmed: true,
      thanaConfirmed: true,
    });
  };

  const handleAreaSelect = (rawVal: string) => {
    if (rawVal === CUSTOM_OPTION_VALUE) {
      setCustomAreaMode(true);
      onChange({
        divisionId: effectiveDivisionId,
        districtId,
        upazilaId,
        area: '',
        postOffice,
        postCode,
        districtConfirmed,
        thanaConfirmed,
      });
      return;
    }

    setCustomAreaMode(false);
    const matchedPc = POST_CODE_INDEX.find(
      (pc) =>
        pc.districtId === districtId &&
        pc.areas.some((a) => a.toLowerCase() === rawVal.toLowerCase())
    );
    const nextPostCode = matchedPc?.postCode ?? postCode;
    const nextPostOffice =
      matchedPc && matchedPc.postOffices.length > 0
        ? matchedPc.postOffices[0]
        : postOffice;

    onChange({
      divisionId: effectiveDivisionId,
      districtId,
      upazilaId,
      area: rawVal,
      postOffice: nextPostOffice,
      postCode: nextPostCode,
      districtConfirmed,
      thanaConfirmed,
    });
  };

  const handlePostOfficeSelect = (rawVal: string) => {
    if (rawVal === CUSTOM_OPTION_VALUE) {
      setCustomPostOfficeMode(true);
      onChange({
        divisionId: effectiveDivisionId,
        districtId,
        upazilaId,
        area,
        postOffice: '',
        postCode,
        districtConfirmed,
        thanaConfirmed,
      });
      return;
    }

    setCustomPostOfficeMode(false);
    const matchedPc = POST_CODE_INDEX.find(
      (pc) =>
        pc.districtId === districtId &&
        pc.postOffices.some((po) => po.toLowerCase() === rawVal.toLowerCase())
    );
    onChange({
      divisionId: effectiveDivisionId,
      districtId,
      upazilaId,
      area,
      postOffice: rawVal,
      postCode: matchedPc?.postCode ?? postCode,
      districtConfirmed,
      thanaConfirmed,
    });
  };

  const handlePostCodeInput = (rawVal: string) => {
    const cleanDigits = normalizeDigitsForAddress(rawVal)
      .replace(/\D/g, '')
      .slice(0, 4);

    if (cleanDigits.length === 4) {
      const matched = lookupPostCode(cleanDigits);
      if (matched) {
        setDivisionFilterId(matched.divisionId);
        setCustomAreaMode(false);
        setCustomPostOfficeMode(false);
        setSelectedSummary(
          bn
            ? `পোস্ট কোড ${cleanDigits}: ${matched.primaryLocationNameBn || matched.primaryLocationNameEn}`
            : `Post code ${cleanDigits}: ${matched.primaryLocationNameEn}`
        );
        onChange({
          divisionId: matched.divisionId,
          districtId: matched.districtId,
          upazilaId: matched.primaryUpazilaId,
          area: matched.areas[0] ?? area,
          postOffice: matched.postOffices[0] ?? postOffice,
          postCode: matched.postCode,
          districtConfirmed: true,
          thanaConfirmed: true,
        });
        return;
      }
    }

    setSelectedSummary(null);
    onChange({
      divisionId: effectiveDivisionId,
      districtId,
      upazilaId,
      area,
      postOffice,
      postCode: cleanDigits,
      districtConfirmed,
      thanaConfirmed,
    });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSearchOpen(false);
      return;
    }
    if (!searchOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setSearchOpen(true);
      return;
    }
    if (searchResults.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveResultIdx((prev) =>
        prev < searchResults.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveResultIdx((prev) =>
        prev > 0 ? prev - 1 : searchResults.length - 1
      );
    } else if (e.key === 'Enter' && searchOpen && activeResultIdx >= 0) {
      e.preventDefault();
      const target = searchResults[activeResultIdx];
      if (target) applySearchSelection(target);
    }
  };

  const searchInputId = `${idPrefix}-address-search`;
  const searchListboxId = `${idPrefix}-address-listbox`;
  const divisionSelectId = `${idPrefix}-division`;
  const districtSelectId = `${idPrefix}-district`;
  const upazilaSelectId = `${idPrefix}-upazila`;
  const areaFieldId = `${idPrefix}-area`;
  const postOfficeFieldId = `${idPrefix}-post-office`;
  const postCodeFieldId = `${idPrefix}-post-code`;

  const subFieldsLocked =
    disabled || (requireConfirmed && (!districtConfirmed || !thanaConfirmed));

  return (
    <div className={containerClass}>
      {/* Global Address Search Combobox */}
      <div ref={searchWrapperRef} className="relative space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={searchInputId} className={labelClass}>
            {bn
              ? 'ঠিকানা খুঁজুন (এলাকা, থানা, জেলা, ডাকঘর বা পোস্ট কোড)'
              : 'Quick Address Search (Area, Thana, District, Post Office or Post Code)'}
          </label>
          {selectedSummary && (
            <span
              className={`text-[11px] font-medium tabular-nums ${
                isAtelier ? 'text-[var(--atelier-bronze)]' : 'text-muted'
              }`}
            >
              {selectedSummary}
            </span>
          )}
        </div>

        <div className="relative">
          <Search
            className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
              isAtelier ? 'text-[var(--atelier-muted)]' : 'text-muted'
            }`}
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={searchOpen && searchQuery.trim().length > 0}
            aria-controls={searchListboxId}
            aria-activedescendant={
              searchOpen && activeResultIdx >= 0 && searchResults[activeResultIdx]
                ? `${idPrefix}-opt-${activeResultIdx}`
                : undefined
            }
            disabled={disabled}
            value={searchQuery}
            onFocus={() => {
              if (searchQuery.trim()) setSearchOpen(true);
            }}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder={
              bn
                ? 'যেমন: উত্তরা, ১২২৯, মিরপুর, ধানমন্ডি, DU, চট্টগ্রাম...'
                : 'e.g. Uttara, 1229, Dhanmondi, Chattogram, DU...'
            }
            className={`${controlClass} pl-9 pr-10`}
          />
          {searchQuery && !disabled && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
              aria-label={bn ? 'সার্চ মুছুন' : 'Clear search'}
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded cursor-pointer ${
                isAtelier
                  ? 'text-[var(--atelier-muted)] hover:text-[var(--atelier-ink)]'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {searchOpen && searchQuery.trim().length > 0 && (
          <div id={searchListboxId} role="listbox" className={dropdownPanelClass}>
            {searchResults.length === 0 ? (
              <div
                className={`px-3.5 py-3 text-xs ${
                  isAtelier ? 'text-[var(--atelier-muted)]' : 'text-muted'
                }`}
              >
                {bn
                  ? 'সরাসরি কোনো ঠিকানা মেলেনি — নিচের বিভাগ, জেলা ও থানা ড্রপডাউন থেকে নির্বাচন করুন।'
                  : 'No direct match found — select Division, District, and Upazila/Thana below.'}
              </div>
            ) : (
              searchResults.map((item, idx) => {
                const isActive = idx === activeResultIdx;
                return (
                  <button
                    key={item.id}
                    id={`${idPrefix}-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveResultIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySearchSelection(item);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 min-h-[44px] flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                      isActive
                        ? isAtelier
                          ? 'bg-[var(--atelier-bg)] text-[var(--atelier-ink)]'
                          : 'bg-bg text-ink'
                        : isAtelier
                        ? 'text-[var(--atelier-ink)] hover:bg-[var(--atelier-bg)]'
                        : 'text-ink hover:bg-bg'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs sm:text-sm font-medium truncate">
                        {bn ? item.labelBn : item.labelEn}
                      </p>
                      <p
                        className={`text-[11px] truncate ${
                          isAtelier ? 'text-[var(--atelier-muted)]' : 'text-muted'
                        }`}
                      >
                        {bn ? item.contextBn : item.contextEn}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-mono tabular-nums pt-0.5 ${
                        isAtelier ? 'text-[var(--atelier-bronze)]' : 'text-muted'
                      }`}
                    >
                      {item.postCode}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Cascading Division -> District -> Upazila/Thana */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="space-y-1.5 min-w-0">
          <label htmlFor={divisionSelectId} className={labelClass}>
            {bn ? 'বিভাগ' : 'Division'}
          </label>
          <select
            id={divisionSelectId}
            disabled={disabled}
            value={divisionFilterId}
            onChange={(e) => handleDivisionSelect(e.target.value)}
            className={controlClass}
          >
            <option value="">
              {bn ? 'সকল বিভাগ (৮টি)' : 'All Divisions (8)'}
            </option>
            {BD_DIVISIONS.map((div) => (
              <option key={div.id} value={div.id}>
                {bn ? `${div.name_bn} (${div.name_en})` : div.name_en}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 min-w-0">
          <label htmlFor={districtSelectId} className={labelClass}>
            {bn ? 'জেলা *' : 'District *'}
          </label>
          <select
            id={districtSelectId}
            disabled={disabled}
            required={requireConfirmed}
            value={districtConfirmed ? districtId : ''}
            onChange={(e) => handleDistrictSelect(e.target.value)}
            className={controlClass}
          >
            <option value="">
              {bn ? 'জেলা নির্বাচন করুন' : 'Choose district'}
            </option>
            {visibleDistricts.map((dist) => (
              <option key={dist.id} value={dist.id}>
                {bn ? `${dist.name_bn} (${dist.name_en})` : dist.name_en}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 min-w-0">
          <label htmlFor={upazilaSelectId} className={labelClass}>
            {bn ? 'উপজেলা / থানা *' : 'Upazila / Thana *'}
          </label>
          <select
            id={upazilaSelectId}
            disabled={disabled || (requireConfirmed && !districtConfirmed)}
            required={requireConfirmed}
            value={
              (!requireConfirmed || (districtConfirmed && thanaConfirmed)) &&
              upazilasForDistrict.some((u) => u.id === upazilaId)
                ? upazilaId
                : ''
            }
            onChange={(e) => handleUpazilaSelect(e.target.value)}
            className={controlClass}
          >
            <option value="">
              {bn ? 'উপজেলা / থানা নির্বাচন করুন' : 'Choose upazila / thana'}
            </option>
            {upazilasForDistrict.map((u) => (
              <option key={u.id} value={u.id}>
                {bn
                  ? `${u.name_bn}${u.is_metropolitan_thana ? ' (মেট্রো)' : ''}`
                  : `${u.name_en}${u.is_metropolitan_thana ? ' (Metro)' : ''}`}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Area, Post Office & Post Code */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="space-y-1.5 min-w-0">
          <label htmlFor={areaFieldId} className={labelClass}>
            {bn ? 'এরিয়া / এলাকা' : 'Area / Locality'}
          </label>
          {areaOptions.length > 0 && !isCustomAreaValue ? (
            <select
              id={areaFieldId}
              disabled={subFieldsLocked}
              value={areaOptions.includes(area) ? area : ''}
              onChange={(e) => handleAreaSelect(e.target.value)}
              className={controlClass}
            >
              <option value="">
                {bn ? 'এলাকা নির্বাচন করুন' : 'Choose area'}
              </option>
              {areaOptions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
              <option value={CUSTOM_OPTION_VALUE}>
                {bn ? 'অন্যান্য এলাকা (নিজে লিখুন)...' : 'Other area (type manually)...'}
              </option>
            </select>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                id={areaFieldId}
                type="text"
                disabled={subFieldsLocked}
                value={area}
                onChange={(e) =>
                  onChange({
                    divisionId: effectiveDivisionId,
                    districtId,
                    upazilaId,
                    area: e.target.value,
                    postOffice,
                    postCode,
                    districtConfirmed,
                    thanaConfirmed,
                  })
                }
                placeholder={
                  bn ? 'এলাকা বা মহল্লার নাম লিখুন' : 'Enter area or locality'
                }
                className={controlClass}
              />
              {areaOptions.length > 0 && !subFieldsLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomAreaMode(false);
                    onChange({
                      divisionId: effectiveDivisionId,
                      districtId,
                      upazilaId,
                      area: areaOptions[0] ?? '',
                      postOffice,
                      postCode,
                      districtConfirmed,
                      thanaConfirmed,
                    });
                  }}
                  className={`shrink-0 min-h-[44px] sm:min-h-[38px] px-2.5 text-xs underline cursor-pointer ${
                    isAtelier ? 'text-[var(--atelier-muted)]' : 'text-muted'
                  }`}
                >
                  {bn ? 'তালিকা' : 'List'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <label htmlFor={postOfficeFieldId} className={labelClass}>
            {bn ? 'ডাকঘর / পোস্ট অফিস' : 'Post Office'}
          </label>
          {postOfficeOptions.length > 0 && !isCustomPostOfficeValue ? (
            <select
              id={postOfficeFieldId}
              disabled={subFieldsLocked}
              value={postOfficeOptions.includes(postOffice) ? postOffice : ''}
              onChange={(e) => handlePostOfficeSelect(e.target.value)}
              className={controlClass}
            >
              <option value="">
                {bn ? 'ডাকঘর নির্বাচন করুন' : 'Choose post office'}
              </option>
              {postOfficeOptions.map((po) => (
                <option key={po} value={po}>
                  {po}
                </option>
              ))}
              <option value={CUSTOM_OPTION_VALUE}>
                {bn ? 'অন্যান্য ডাকঘর (নিজে লিখুন)...' : 'Other post office...'}
              </option>
            </select>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                id={postOfficeFieldId}
                type="text"
                disabled={subFieldsLocked}
                value={postOffice}
                onChange={(e) =>
                  onChange({
                    divisionId: effectiveDivisionId,
                    districtId,
                    upazilaId,
                    area,
                    postOffice: e.target.value,
                    postCode,
                    districtConfirmed,
                    thanaConfirmed,
                  })
                }
                placeholder={bn ? 'ডাকঘরের নাম লিখুন' : 'Enter post office'}
                className={controlClass}
              />
              {postOfficeOptions.length > 0 && !subFieldsLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomPostOfficeMode(false);
                    onChange({
                      divisionId: effectiveDivisionId,
                      districtId,
                      upazilaId,
                      area,
                      postOffice: postOfficeOptions[0] ?? '',
                      postCode,
                      districtConfirmed,
                      thanaConfirmed,
                    });
                  }}
                  className={`shrink-0 min-h-[44px] sm:min-h-[38px] px-2.5 text-xs underline cursor-pointer ${
                    isAtelier ? 'text-[var(--atelier-muted)]' : 'text-muted'
                  }`}
                >
                  {bn ? 'তালিকা' : 'List'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <label htmlFor={postCodeFieldId} className={labelClass}>
            {bn ? 'পোস্ট কোড (৪ সংখ্যা)' : 'Post Code (4 digits)'}
          </label>
          <div className="relative">
            <MapPin
              className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isAtelier ? 'text-[var(--atelier-muted)]' : 'text-muted'
              }`}
              aria-hidden="true"
            />
            <input
              id={postCodeFieldId}
              type="text"
              inputMode="numeric"
              maxLength={4}
              autoComplete="postal-code"
              disabled={disabled}
              value={postCode}
              onChange={(e) => handlePostCodeInput(e.target.value)}
              placeholder="1209"
              className={`${controlClass} pl-8 font-mono tabular-nums`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
