import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './shared/api/queryClient';
import { ThemeProvider } from './shared/theme/ThemeProvider';
import { AppRoutes } from './app/AppRoutes';
import { Toaster } from './shared/ui/Toaster';
import { PwaPrompts } from './shared/pwa/PwaPrompts';

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrowserRouter>
          <AppRoutes />
          <Toaster />
          <PwaPrompts />
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
