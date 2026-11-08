import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { AppearanceProvider, initializeAppearance } from './Appearance';
import './styles.css';
import './readability.css';
import './onboarding.css';
import './workspace.css';
import './code-reader.css';
import './theme.css';
initializeAppearance();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: true } } });
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={queryClient}><AppearanceProvider><BrowserRouter><App /></BrowserRouter></AppearanceProvider></QueryClientProvider></React.StrictMode>,
);
