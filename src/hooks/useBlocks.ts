import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

// Time blocked off by hand; it shows as busy on the shared availability page
export interface BusyBlock {
  id: string;
  starts_at: string; // ISO instant
  ends_at: string; // ISO instant
  title: string;
  created_at: string;
}

export type BusyBlockInput = Pick<BusyBlock, 'starts_at' | 'ends_at' | 'title'>;

const getJson = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? 'Request failed');
  return body;
};

const sendJson = <T,>(url: string, method: string, body?: unknown) =>
  getJson<T>(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

export const useBlocks = () =>
  useQuery({
    queryKey: ['blocks'],
    queryFn: () => getJson<BusyBlock[]>('/api/blocks'),
    staleTime: 60 * 1000,
  });

// Create a block, or update one when an id is given
export const useSaveBlock = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...block }: BusyBlockInput & { id?: string }) =>
      id ? sendJson<BusyBlock>(`/api/blocks/${id}`, 'PUT', block) : sendJson<BusyBlock>('/api/blocks', 'POST', block),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['blocks'] }),
  });
};

export const useDeleteBlock = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => sendJson(`/api/blocks/${id}`, 'DELETE'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['blocks'] }),
  });
};
