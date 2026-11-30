import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { App } from './App';
import { Capture } from './Capture';
import { QuickAsk } from './QuickAsk';

// One renderer bundle, three windows: main app, Quick Ask (#quick) and the capture overlay (#capture).
const view = location.hash.slice(1);
const Root = view === 'quick' ? QuickAsk : view === 'capture' ? Capture : App;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
