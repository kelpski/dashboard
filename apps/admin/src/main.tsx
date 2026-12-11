import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/manrope';
import '@fontsource-variable/fraunces';
import './index.css';
import { ApiError } from '@/lib/api';
import { SessionProvider } from '@/lib/session';
import '@/lib/theme';
import { App } from './App';


const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Never retry auth/permission/validation errors; retry transient ones once.
      retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 1,
    },
  },
});

async function start() {
  let Bar: (() => JSX.Element | null) | null = null;
  if (import.meta.env.MODE === 'demo') {
    try {
      const [{ installDemo }, { DemoBar }] = await Promise.all([import('./demo/install'), import('./demo/DemoBar')]);
      await installDemo();
      Bar = DemoBar;
    } catch (e) {
      console.error(e);
      document.getElementById('root')!.innerHTML =
        '<p style="font:15px system-ui;max-width:32rem;margin:20vh auto;padding:0 1rem">The demo couldn’t start in this browser. It needs a recent Chrome, Edge, Firefox or Safari with site storage enabled (private windows may block it).</p>';
      return;
    }
  }
  const app = (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </BrowserRouter>
  );
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        {Bar ? (
          <div className="flex h-full flex-col">
            <Bar />
            <div className="min-h-0 flex-1">{app}</div>
          </div>
        ) : (
          app
        )}
      </QueryClientProvider>
    </StrictMode>,
  );
}

void start();
