import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { setEventTimeZone } from '@/lib/time';

export interface Settings {
  timeZone: string; // home zone: working hours on the shared availability page
  eventTimeZone: string; // zone saved interview times are in
}

const getSettings = async (): Promise<Settings> => {
  const res = await fetch('/api/settings');
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? 'Request failed');
  setEventTimeZone(body.eventTimeZone);
  return body;
};

export const useSettings = () =>
  useQuery({ queryKey: ['settings'], queryFn: getSettings, staleTime: Infinity });

export const useSaveTimeZone = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (timeZone: string) => {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeZone }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Request failed');
      return body as Settings;
    },
    onSuccess: (settings) => queryClient.setQueryData(['settings'], settings),
  });
};
