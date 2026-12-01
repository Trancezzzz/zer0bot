import { lazy, StrictMode, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { useAppearance } from './appearance';
import { LockGate } from './LockScreen';
import { ErrorBoundary } from './ErrorBoundary';

// One renderer bundle, three windows: main app, Quick Ask (#quick) and the capture overlay (#capture).
const view = location.hash.slice(1);
// Each window loads only its own view's code (Quick Ask stays light while pre-warmed in the background).
const View = lazy(() =>
  view === 'quick'
    ? import('./QuickAsk').then((m) => ({ default: m.QuickAsk }))
    : view === 'capture'
      ? import('./Capture').then((m) => ({ default: m.Capture }))
      : import('./App').then((m) => ({ default: m.App })),
);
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
    <ErrorBoundary>
      <LockGate>
        <Suspense fallback={null}>
          <View />
        </Suspense>
      </LockGate>
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
