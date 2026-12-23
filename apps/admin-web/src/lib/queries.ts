/** Reading and saving through TanStack Query, with the choices every screen shares. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

type Query = Record<string, string | number | boolean | undefined>;

/** One record or a fixed list. */
export const useGet = <T>(path: string, query: Query = {}) =>
  useQuery({ queryKey: [path, query], queryFn: () => api<T>(path, { query }) });

/** A filtered, paged list: the old page stays visible while the next one loads. */
export const useList = <T>(path: string, query: Query) =>
  useQuery({
    queryKey: [path, query],
    queryFn: () => api<T>(path, { query }),
    placeholderData: keepPreviousData,
  });

/** A save. One stock change touches many screens, so everything is read again afterwards. */
export function useSave<Input, Output>(save: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}
