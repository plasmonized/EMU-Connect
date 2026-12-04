import { createRoot } from 'react-dom/client';

import App from './App';
import { setBaseUrl } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

// Same routing pattern as the user's Blauberg app: keep API calls inside
// Home Assistant's authenticated Ingress prefix instead of escaping to /api.
const ingressBase = document.querySelector<HTMLMetaElement>('meta[name="emu-base"]')?.content || '';
setBaseUrl(ingressBase || null);

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
