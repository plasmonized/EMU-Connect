import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { Shell } from '@/components/shell';
import Overview from '@/pages/overview';
import MeterDetail from '@/pages/meter-detail';
import Mqtt from '@/pages/mqtt';
import Registers from '@/pages/registers';
import ActivityPage from '@/pages/activity';
import Help from '@/pages/help';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={Overview} />
          <Route path="/meters/:id" component={MeterDetail} />
          <Route path="/mqtt" component={Mqtt} />
          <Route path="/registers" component={Registers} />
          <Route path="/activity" component={ActivityPage} />
          <Route path="/help" component={Help} />
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
    </Shell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={document.querySelector<HTMLMetaElement>('meta[name="emu-base"]')?.content || (import.meta.env.BASE_URL === './' ? '' : import.meta.env.BASE_URL.replace(/\/$/, ''))}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
