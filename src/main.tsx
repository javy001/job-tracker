import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import './index.css'
import App from './App.tsx'
import { AuthGate } from './components/AuthGate';
import { AvailabilityPage } from './pages/AvailabilityPage';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <BrowserRouter>
          <Routes>
            {/* Shared with recruiters: no sign-in, only the link's token */}
            <Route path="/availability/:token" element={<AvailabilityPage />} />
            <Route
              path="*"
              element={
                <AuthGate>
                  <App />
                </AuthGate>
              }
            />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
