import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../../../app/api/apiError';
import { cbtApi, type ExamFilters } from '../api/cbtApi';
import type { ExamCategory as CbtCategory, ExamSummary } from '../api/contracts';

const CATALOG_PAGE_SIZE = 20;
const QUERY_DEBOUNCE_MS = 250;

export interface CatalogSearchState {
  query: string;
  category: CbtCategory | 'ALL';
  exams: ExamSummary[];
  nextCursor: string | null;
  status: 'idle' | 'loading' | 'success' | 'error';
  error: ApiError | null;
  setQuery(value: string): void;
  setCategory(value: CbtCategory | 'ALL'): void;
  loadNext(): Promise<void>;
}

interface CatalogGeneration {
  id: number;
  query: string;
  category: CbtCategory | 'ALL';
  controller: AbortController;
  loading: boolean;
  requestedCursors: Set<string>;
}

function buildFilters(generation: CatalogGeneration, cursor?: string): ExamFilters {
  const filters: ExamFilters = { size: CATALOG_PAGE_SIZE };

  if (generation.query !== '') {
    filters.q = generation.query;
  }
  if (generation.category !== 'ALL') {
    filters.category = generation.category;
  }
  if (cursor !== undefined) {
    filters.cursor = cursor;
  }

  return filters;
}

function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  return new ApiError(0, 'NETWORK_ERROR', '시험 목록을 불러오지 못했습니다.');
}

export function useCatalogSearch(): CatalogSearchState {
  const [query, setQueryValue] = useState('');
  const [category, setCategoryValue] = useState<CbtCategory | 'ALL'>('ALL');
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<CatalogSearchState['status']>('idle');
  const [error, setError] = useState<ApiError | null>(null);
  const mountedRef = useRef(false);
  const generationIdRef = useRef(0);
  const activeGenerationRef = useRef<CatalogGeneration | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const queryRef = useRef('');
  const categoryRef = useRef<CbtCategory | 'ALL'>('ALL');
  const nextCursorRef = useRef<string | null>(null);

  const isCurrentGeneration = useCallback((generation: CatalogGeneration): boolean => {
    return (
      mountedRef.current &&
      activeGenerationRef.current === generation &&
      !generation.controller.signal.aborted
    );
  }, []);

  const requestPage = useCallback(
    async (generation: CatalogGeneration, cursor: string | undefined, append: boolean) => {
      generation.loading = true;
      setStatus('loading');
      setError(null);

      try {
        const page = await cbtApi.listExams(
          buildFilters(generation, cursor),
          generation.controller.signal,
        );

        if (!isCurrentGeneration(generation)) {
          return;
        }

        setExams((current) => (append ? [...current, ...page.items] : [...page.items]));
        nextCursorRef.current = page.nextCursor;
        setNextCursor(page.nextCursor);
        setStatus('success');
      } catch (requestError) {
        if (!isCurrentGeneration(generation)) {
          return;
        }

        nextCursorRef.current = null;
        setNextCursor(null);
        setError(asApiError(requestError));
        setStatus('error');
      } finally {
        generation.loading = false;
      }
    },
    [isCurrentGeneration],
  );

  const startGeneration = useCallback(
    (snapshotQuery: string, snapshotCategory: CbtCategory | 'ALL', delayMs: number) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      activeGenerationRef.current?.controller.abort();

      const generation: CatalogGeneration = {
        id: generationIdRef.current + 1,
        query: snapshotQuery,
        category: snapshotCategory,
        controller: new AbortController(),
        loading: false,
        requestedCursors: new Set<string>(),
      };
      generationIdRef.current = generation.id;
      activeGenerationRef.current = generation;
      nextCursorRef.current = null;
      setExams([]);
      setNextCursor(null);
      setError(null);
      setStatus(delayMs === 0 ? 'loading' : 'idle');

      const execute = () => {
        debounceTimerRef.current = null;
        if (isCurrentGeneration(generation)) {
          void requestPage(generation, undefined, false);
        }
      };

      if (delayMs === 0) {
        execute();
      } else {
        debounceTimerRef.current = window.setTimeout(execute, delayMs);
      }
    },
    [isCurrentGeneration, requestPage],
  );

  useEffect(() => {
    mountedRef.current = true;
    startGeneration(queryRef.current, categoryRef.current, 0);

    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      activeGenerationRef.current?.controller.abort();
    };
  }, [startGeneration]);

  const setQuery = useCallback(
    (value: string) => {
      if (queryRef.current === value) {
        return;
      }

      queryRef.current = value;
      setQueryValue(value);
      startGeneration(value, categoryRef.current, QUERY_DEBOUNCE_MS);
    },
    [startGeneration],
  );

  const setCategory = useCallback(
    (value: CbtCategory | 'ALL') => {
      if (categoryRef.current === value) {
        return;
      }

      categoryRef.current = value;
      setCategoryValue(value);
      startGeneration(queryRef.current, value, 0);
    },
    [startGeneration],
  );

  const loadNext = useCallback(async () => {
    const generation = activeGenerationRef.current;
    const cursor = nextCursorRef.current;

    if (
      generation === null ||
      cursor === null ||
      generation.loading ||
      generation.requestedCursors.has(cursor) ||
      !isCurrentGeneration(generation)
    ) {
      return;
    }

    generation.requestedCursors.add(cursor);
    await requestPage(generation, cursor, true);
  }, [isCurrentGeneration, requestPage]);

  return {
    query,
    category,
    exams,
    nextCursor,
    status,
    error,
    setQuery,
    setCategory,
    loadNext,
  };
}
