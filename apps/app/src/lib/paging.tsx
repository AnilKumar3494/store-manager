// Lists that load a page at a time: Production, Raw material intake, Sales, Stock history (apps/api/src/paging.ts).
// The first page comes with the screen; "Load More" under the list fetches the next one. Saving a record refreshes
// the pages already loaded (the query key starts like the list's other queries, so invalidating ['sales'] covers it).
import React from 'react';
import { View } from 'react-native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from './api';
import { styles } from './theme';
import { Btn, Txt, fmt } from './ui';

export const PAGE_SIZE = 50;

/** One page as the API sends it. Stock history adds its own fields (item, opening, closing) on the first page. */
export interface Page<T = any> { rows: T[]; next: string | null; total: number | null; [extra: string]: any }

/**
 * A list loaded a page at a time. `path` is the route with its filters ("/sales?from=&to="); `key` its query key.
 * Gives every row loaded so far, the first page (for what comes with it), the total and loadMore.
 */
export function usePaged<T = any>(key: readonly unknown[], path: string, pageSize = PAGE_SIZE) {
  const join = path.includes('?') ? '&' : '?';
  const q = useInfiniteQuery({
    queryKey: [...key, 'paged', pageSize],
    queryFn: ({ pageParam }) =>
      api<Page<T>>(`${path}${join}limit=${pageSize}${pageParam ? `&after=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const pages = q.data?.pages;
  return {
    rows: pages ? pages.flatMap((p) => p.rows) : undefined,
    first: pages?.[0],
    total: pages?.[0]?.total ?? null,
    error: q.error,
    more: !!q.hasNextPage,
    loading: q.isFetchingNextPage,
    loadMore: () => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); },
  };
}

/** Under a paged list: "Showing 50 of 732" and Load More while there are more. Nothing once everything is shown. */
export function MoreRows({ shown, total, more, loading, onMore, step = PAGE_SIZE }: {
  shown: number; total?: number | null; more: boolean; loading?: boolean; onMore: () => void; step?: number;
}) {
  if (!more) return null;
  return (
    <View style={styles.moreRows}>
      <Txt muted>{total != null ? `Showing ${fmt(shown)} of ${fmt(total)}` : `Showing ${fmt(shown)}`}</Txt>
      <Btn kind="ghost" label={`Load ${fmt(total != null ? Math.min(step, total - shown) : step)} More`} loading={loading} onPress={onMore} />
    </View>
  );
}

/**
 * For a long list that is already loaded in full (report cards): show `step` at a time with a Show More button,
 * so hundreds of cards are not drawn at once. Starts again from `step` when `reset` changes (a new filter).
 */
export function useShowMore<T>(items: T[] | undefined, reset: unknown, step = PAGE_SIZE) {
  const [count, setCount] = React.useState(step);
  React.useEffect(() => setCount(step), [reset, step]);
  const shown = items ? items.slice(0, count) : undefined;
  const footer = items && items.length > count ? (
    <View style={styles.moreRows}>
      <Txt muted>{`Showing ${fmt(count)} of ${fmt(items.length)}`}</Txt>
      <Btn kind="ghost" label={`Show ${fmt(Math.min(step, items.length - count))} More`} onPress={() => setCount((c) => c + step)} />
    </View>
  ) : null;
  return [shown, footer] as const;
}
