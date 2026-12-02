import { useEffect, useState } from 'react';
import { DEFAULT_APPEARANCE, type Appearance } from '@zer0bot/core';
import { api, useEvent } from './api';
import { luminance, readableAccent } from './colors';

/** Applies appearance settings to <html>: theme preset, accent, text size, density, contrast, motion, sidebar width. */
export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  root.dataset['preset'] = a.preset;
  root.dataset['density'] = a.density;
  root.dataset['contrast'] = a.contrast;
  if (a.reduceMotion === 'system') delete root.dataset['motion'];
  else root.dataset['motion'] = a.reduceMotion === 'on' ? 'reduce' : 'full';
  // Text size: the chat text is 15/16 of the root size, so the setting reads as "message size".
  root.style.fontSize = `${a.fontSize + 1}px`;
  root.style.setProperty('--z-sidebar-w', `${a.sidebarWidth}px`);
  root.style.setProperty('--z-chat-w', { narrow: '40rem', default: '48rem', wide: '64rem', full: '100%' }[a.chatWidth]);
  root.dataset['messages'] = a.messageStyle;
  root.dataset['sendKey'] = a.sendKey;
  root.dataset['details'] = a.messageDetails ? 'on' : 'off';
  root.dataset['codewrap'] = a.codeWrap ? 'on' : 'off';
  root.dataset['follow'] = a.followReplies ? 'on' : 'off';

  if (a.accent) {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const surface = getComputedStyle(root).getPropertyValue('--z-surface').trim() || (dark ? '#1e1e1e' : '#ffffff');
    const accent = readableAccent(a.accent, surface, dark);
    root.style.setProperty('--z-accent-custom', accent);
    root.style.setProperty('--z-on-accent-custom', luminance(accent) > 0.35 ? '#0a0a0b' : '#ffffff');
  } else {
    root.style.removeProperty('--z-accent-custom');
    root.style.removeProperty('--z-on-accent-custom');
  }
}

/** Current appearance for any window; re-applies live when it changes or the OS theme flips. */
export function useAppearance() {
  const [a, setA] = useState<Appearance>(DEFAULT_APPEARANCE);
  useEffect(() => {
    void api.invoke('appearance:get').then((x) => {
      setA(x);
      applyAppearance(x);
    });
  }, []);
  useEvent('appearance:changed', (x) => {
    setA(x);
    applyAppearance(x);
  });
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyAppearance(a);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [a]);
  return a;
}

/** Saves part of the appearance; every window updates via 'appearance:changed'. */
export const setAppearance = (patch: Partial<Appearance>) => api.invoke('appearance:set', patch);
