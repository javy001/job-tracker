import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

// A meeting a recruiter booked from the shared availability page
export interface Booking {
  id: string;
  starts_at: string; // ISO instant
  duration: number; // minutes
  name: string;
  email: string;
  company: string;
  notes: string;
  meet_url: string | null; // Google Meet link, when the calendar invite was created
  created_at: string;
}

const getJson = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? 'Request failed');
  return body;
};

export const useBookings = () =>
  useQuery({
    queryKey: ['bookings'],
    queryFn: () => getJson<Booking[]>('/api/bookings'),
    staleTime: 60 * 1000,
  });

export const useCancelBooking = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => getJson(`/api/bookings/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['bookings'] }),
  });
};

// Path of the shared availability page, or null while AVAILABILITY_SHARE_TOKEN is unset
export const useShareLink = () =>
  useQuery({
    queryKey: ['availability-share'],
    queryFn: () => getJson<{ enabled: boolean; path: string | null }>('/api/availability/share'),
    staleTime: Infinity,
  });
