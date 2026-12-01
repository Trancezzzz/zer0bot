import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { App } from './App';
import { useAppearance } from './appearance';
import { Capture } from './Capture';
import { QuickAsk } from './QuickAsk';
import { LockGate } from './LockScreen';

// One renderer bundle, three windows: main app, Quick Ask (#quick) and the capture overlay (#capture).
const view = location.hash.slice(1);
const View = view === 'quick' ? QuickAsk : view === 'capture' ? Capture : App;
if (view) document.documentElement.classList.add(`${view}-window`);

/** Applies appearance (theme, text size, motion…) in every window, then retires the boot splash. */
function Root() {
  useAppearance();
  useEffect(() => {
    const splash = document.getElementById('splash');
    if (!splash) return;
    requestAnimationFrame(() => splash.classList.add('z-gone'));
    const t = setTimeout(() => splash.remove(), 400);
    return () => clearTimeout(t);
  }, []);
  return (
    <LockGate>
      <View />
    </LockGate>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
