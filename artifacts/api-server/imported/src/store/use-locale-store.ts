// src/store/use-locale-store.ts
// Server-side zero-dependency locale store compatible with localized-fetch and unit tests.

import { DICTIONARIES, type Dictionary, type Locale } from '../lib/i18n/dictionaries';

export interface LocaleState {
  locale: Locale;
  adminLocale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setAdminLocale: (adminLocale: Locale) => void;
  toggleAdminLocale: () => void;
  t: () => Dictionary;
}

type Listener = (state: LocaleState, prevState: LocaleState) => void;
const listeners = new Set<Listener>();

let currentState: LocaleState = {
  locale: 'bn',
  adminLocale: 'en',
  setLocale: (locale: Locale) => {
    const prev = currentState;
    currentState = { ...currentState, locale };
    listeners.forEach((l) => l(currentState, prev));
  },
  toggleLocale: () => {
    currentState.setLocale(currentState.locale === 'bn' ? 'en' : 'bn');
  },
  setAdminLocale: (adminLocale: Locale) => {
    const prev = currentState;
    currentState = { ...currentState, adminLocale };
    listeners.forEach((l) => l(currentState, prev));
  },
  toggleAdminLocale: () => {
    currentState.setAdminLocale(currentState.adminLocale === 'bn' ? 'en' : 'bn');
  },
  t: () => DICTIONARIES[currentState.locale],
};

export const useLocaleStoreBase = {
  getState: (): LocaleState => currentState,
  setState: (partial: Partial<LocaleState> | ((state: LocaleState) => Partial<LocaleState>)): void => {
    const prev = currentState;
    const nextPartial = typeof partial === 'function' ? partial(currentState) : partial;
    currentState = { ...currentState, ...nextPartial };
    listeners.forEach((l) => l(currentState, prev));
  },
  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useLocaleStore<T>(selector: (state: LocaleState) => T): T {
  return selector(currentState);
}