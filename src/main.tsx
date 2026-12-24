import './errorGuard';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { serverSync } from './services/serverSync';
import './index.css';

// Global error guards are registered in ./errorGuard before modules load.

async function bootstrap() {
  const { serverHasData } = await serverSync.hydrateFromServer();

  const [{ default: App }, { LanguageProvider }, { ErrorBoundary }] = await Promise.all([
    import('./App.tsx'),
    import('./i18n'),
    import('./components/common/ErrorBoundary')
  ]);

  if (!serverHasData) {
    await serverSync.seedServerIfEmpty();
  }

  serverSync.startLiveSync();

  const rootEl = document.getElementById('root');
  if (!rootEl) return;

  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <LanguageProvider>
          <App />
        </LanguageProvider>
      </ErrorBoundary>
    </StrictMode>
  );
}

void bootstrap();
