import { QueryClient } from '@tanstack/react-query';

/** The app's single React Query cache. Cleared on sign-out so the next user never sees the previous user's data. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});
