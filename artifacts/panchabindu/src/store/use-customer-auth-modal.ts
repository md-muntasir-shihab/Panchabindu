'use client';

import * as React from 'react';
import { create } from 'zustand';

export type CustomerAuthMode = 'login' | 'register';
export type CustomerAuthTargetTab = 'orders' | 'addresses' | null;

export interface OpenCustomerAuthModalOptions {
  mode?: CustomerAuthMode;
  targetTab?: CustomerAuthTargetTab;
  onSuccess?: () => void;
}

export interface CustomerAuthModalState {
  isOpen: boolean;
  mode: CustomerAuthMode;
  targetTab: CustomerAuthTargetTab;
  onSuccess: (() => void) | null;
  sessionVersion: number;
  openAuthModal: (options?: OpenCustomerAuthModalOptions) => void;
  closeAuthModal: () => void;
  setMode: (mode: CustomerAuthMode) => void;
  notifySessionChanged: () => void;
}

export const useCustomerAuthModalBase = create<CustomerAuthModalState>()((set) => ({
  isOpen: false,
  mode: 'login',
  targetTab: null,
  onSuccess: null,
  sessionVersion: 0,
  openAuthModal: (options) =>
    set({
      isOpen: true,
      mode: options?.mode ?? 'login',
      targetTab: options?.targetTab ?? null,
      onSuccess: options?.onSuccess ?? null,
    }),
  closeAuthModal: () =>
    set({
      isOpen: false,
      targetTab: null,
      onSuccess: null,
    }),
  setMode: (mode) => set({ mode }),
  notifySessionChanged: () =>
    set((state) => ({
      sessionVersion: state.sessionVersion + 1,
    })),
}));

const serverCustomerAuthModalState: CustomerAuthModalState = {
  isOpen: false,
  mode: 'login',
  targetTab: null,
  onSuccess: null,
  sessionVersion: 0,
  openAuthModal: (options) => useCustomerAuthModalBase.getState().openAuthModal(options),
  closeAuthModal: () => useCustomerAuthModalBase.getState().closeAuthModal(),
  setMode: (mode) => useCustomerAuthModalBase.getState().setMode(mode),
  notifySessionChanged: () => useCustomerAuthModalBase.getState().notifySessionChanged(),
};

export function useCustomerAuthModal<T>(selector: (state: CustomerAuthModalState) => T): T {
  return React.useSyncExternalStore(
    useCustomerAuthModalBase.subscribe,
    () => selector(useCustomerAuthModalBase.getState()),
    () => selector(serverCustomerAuthModalState),
  );
}
