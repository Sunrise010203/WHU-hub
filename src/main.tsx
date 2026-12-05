import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { TRIAL_SITE } from './environment';
import { PagePending } from './PagePending';
import { AppLoadBoundary } from './AppLoadBoundary';
const App = lazy(() => import('./App'));
const TestingRoot = lazy(() => import('./Testing'));
import './retest.css';
import { AppearanceProvider, initializeAppearance } from './Appearance';
import './styles.css';
import './readability.css';
import './onboarding.css';
import './workspace.css';
import './code-reader.css';
import './theme.css';
import './elastic-motion.css';
import './control-polish.css';
initializeAppearance();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: true } } });
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={queryClient}><AppearanceProvider><BrowserRouter><AppLoadBoundary><Suspense fallback={<PagePending />}>{TRIAL_SITE ? <TestingRoot><App /></TestingRoot> : <App />}</Suspense></AppLoadBoundary></BrowserRouter></AppearanceProvider></QueryClientProvider></React.StrictMode>,
);
