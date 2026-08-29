import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import * as authApi from '../../../app/session/authApi';
import { renderAppAt, waitForRouterIdle } from '../../../test/render';
import {
  catalogExamDetailContract,
  catalogExamsContract,
  catalogPapersContract,
} from '../../../test/fixtures/cbtFixtures';
import { cbtApi } from '../api/cbtApi';
import {
  parseExamDetail,
  parseExamPage,
  parsePaperPage,
  type CursorPage,
  type ExamSummary,
  type PaperSummary,
} from '../api/contracts';
import { CatalogPage } from './CatalogPage';
import { ExamDetailPage } from './ExamDetailPage';

const examPageFixture = parseExamPage(catalogExamsContract.data);
const examDetailFixture = parseExamDetail(catalogExamDetailContract.data);
const paperPageFixture = parsePaperPage(catalogPapersContract.data);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

function renderCatalog() {
  return render(
    <MemoryRouter>
      <CatalogPage />
    </MemoryRouter>,
  );
}

function renderExam(slug = 'example-cert') {
  return render(
    <MemoryRouter initialEntries={[`/cbt/exams/${slug}`]}>
      <Routes>
        <Route path="/cbt/exams/:examSlug" element={<ExamDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('public CBT catalog', () => {
  it('renders and searches while authentication discovery is still pending', async () => {
    const consoleWarn = vi.spyOn(console, 'warn');
    vi.spyOn(authApi, 'getCurrentSession').mockReturnValue(new Promise(() => undefined));
    vi.spyOn(cbtApi, 'listExams').mockResolvedValue(examPageFixture);

    const { router } = renderAppAt('/cbt');
    await waitForRouterIdle(router);

    expect(await screen.findByRole('heading', { name: '시험 찾기' })).toBeVisible();
    expect(screen.getByRole('searchbox', { name: '시험명 검색' })).toBeEnabled();
    expect(await screen.findByRole('link', { name: /Example Certification/ })).toBeVisible();
    expect(screen.queryByText('로그인이 필요합니다.')).not.toBeInTheDocument();
    expect(consoleWarn.mock.calls.flat().join(' ')).not.toContain(
      'No `HydrateFallback` element provided',
    );
  });

  it('debounces text by exactly 250 ms, aborts prior work, and ignores stale generations', async () => {
    vi.useFakeTimers();
    const initial = deferred<CursorPage<ExamSummary>>();
    const firstSearch = deferred<CursorPage<ExamSummary>>();
    const currentSearch = deferred<CursorPage<ExamSummary>>();
    const listExams = vi
      .spyOn(cbtApi, 'listExams')
      .mockImplementationOnce(() => initial.promise)
      .mockImplementationOnce(() => firstSearch.promise)
      .mockImplementationOnce(() => currentSearch.promise);

    renderCatalog();
    expect(listExams).toHaveBeenCalledTimes(1);
    const initialSignal = listExams.mock.calls[0]?.[1];

    fireEvent.change(screen.getByRole('searchbox', { name: '시험명 검색' }), {
      target: { value: 'first' },
    });
    expect(initialSignal?.aborted).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(249);
    });
    expect(listExams).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(listExams).toHaveBeenCalledTimes(2);
    expect(listExams.mock.calls[1]?.[0]).toEqual({ q: 'first', size: 20 });
    const firstSignal = listExams.mock.calls[1]?.[1];

    fireEvent.change(screen.getByRole('searchbox', { name: '시험명 검색' }), {
      target: { value: 'current' },
    });
    expect(firstSignal?.aborted).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(listExams).toHaveBeenCalledTimes(3);

    const currentExam = { ...examPageFixture.items[0]!, slug: 'current', name: 'Current exam' };
    const staleExam = { ...examPageFixture.items[0]!, slug: 'stale', name: 'Stale exam' };
    await act(async () => {
      currentSearch.resolve({ items: [currentExam], nextCursor: null });
    });
    expect(screen.getByRole('link', { name: /Current exam/ })).toBeVisible();

    await act(async () => {
      firstSearch.resolve({ items: [staleExam], nextCursor: null });
      initial.resolve(examPageFixture);
    });
    expect(screen.queryByText('Stale exam')).not.toBeInTheDocument();
    expect(screen.queryByText('Example Certification')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Current exam/ })).toBeVisible();
  });

  it('aborts the active catalog request when the public route unmounts', () => {
    vi.spyOn(cbtApi, 'listExams').mockReturnValue(new Promise(() => undefined));

    const { unmount } = renderCatalog();
    const activeSignal = vi.mocked(cbtApi.listExams).mock.calls[0]?.[1];

    expect(activeSignal?.aborted).toBe(false);
    unmount();
    expect(activeSignal?.aborted).toBe(true);
  });

  it('passes opaque cursors unchanged, appends only server items, and resets on category change', async () => {
    const firstCursor = 'exam:+/== opaque cursor';
    const secondCursor = 'exam:%2F/next==';
    const firstExam = examPageFixture.items[0]!;
    const secondExam = { ...firstExam, slug: 'second-exam', name: 'Second exam' };
    const staleExam = { ...firstExam, slug: 'stale-exam', name: 'Stale page' };
    const categoryExam = { ...firstExam, slug: 'public-exam', name: 'Public exam' };
    const stalePage = deferred<CursorPage<ExamSummary>>();
    const categoryPage = deferred<CursorPage<ExamSummary>>();
    const listExams = vi
      .spyOn(cbtApi, 'listExams')
      .mockResolvedValueOnce({ items: [firstExam], nextCursor: firstCursor })
      .mockResolvedValueOnce({ items: [secondExam], nextCursor: secondCursor })
      .mockImplementationOnce(() => stalePage.promise)
      .mockImplementationOnce(() => categoryPage.promise);

    renderCatalog();
    expect(await screen.findByRole('link', { name: /Example Certification/ })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '시험 더 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '시험 더 보기' }));
    await waitFor(() => expect(listExams).toHaveBeenCalledTimes(2));
    expect(listExams.mock.calls[1]?.[0]).toEqual({ cursor: firstCursor, size: 20 });
    expect(await screen.findByRole('link', { name: /Second exam/ })).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '시험 더 보기' }));
    await waitFor(() => expect(listExams).toHaveBeenCalledTimes(3));
    expect(listExams.mock.calls[2]?.[0]).toEqual({ cursor: secondCursor, size: 20 });
    const staleSignal = listExams.mock.calls[2]?.[1];

    fireEvent.change(screen.getByRole('combobox', { name: '시험 분류' }), {
      target: { value: 'PUBLIC_SERVICE' },
    });
    expect(staleSignal?.aborted).toBe(true);
    expect(screen.queryByText('Example Certification')).not.toBeInTheDocument();
    expect(screen.queryByText('Second exam')).not.toBeInTheDocument();
    await waitFor(() => expect(listExams).toHaveBeenCalledTimes(4));
    expect(listExams.mock.calls[3]?.[0]).toEqual({ category: 'PUBLIC_SERVICE', size: 20 });

    await act(async () => {
      categoryPage.resolve({ items: [categoryExam], nextCursor: null });
      stalePage.resolve({ items: [staleExam], nextCursor: null });
    });
    expect(screen.getByRole('link', { name: /Public exam/ })).toBeVisible();
    expect(screen.queryByText('Stale page')).not.toBeInTheDocument();
  });

  it('renders a semantic empty-result state without inventing catalog data or print permission', async () => {
    vi.spyOn(cbtApi, 'listExams').mockResolvedValue({ items: [], nextCursor: null });

    renderCatalog();

    expect(await screen.findByText('검색 결과가 없습니다.')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button', { name: /인쇄/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('printAllowed');
  });
});

describe('public exam discovery', () => {
  it('preserves API ordering and renders only API-provided exam and paper values', async () => {
    const exam = {
      ...examDetailFixture,
      publishedPaperCount: 8,
      years: [2026, 2024],
      subjects: [
        { id: 32, name: 'Second API subject', order: 2 },
        { id: 31, name: 'First API subject', order: 1 },
      ],
    };
    const firstPaper = {
      ...paperPageFixture.items[0]!,
      id: 42,
      title: 'API SECOND ROUND',
      year: 2026,
      round: '2',
      durationMinutes: 77,
      questionCount: 33,
    };
    const secondPaper = {
      ...paperPageFixture.items[0]!,
      id: 43,
      title: 'API FIRST ROUND',
      year: 2024,
      round: '1',
      durationMinutes: 55,
      questionCount: 22,
    };
    vi.spyOn(cbtApi, 'getExam').mockResolvedValue(exam);
    const listPapers = vi
      .spyOn(cbtApi, 'listPapers')
      .mockResolvedValue({ items: [firstPaper, secondPaper], nextCursor: null });

    const { router } = renderAppAt('/cbt/exams/example-cert');
    await waitForRouterIdle(router);

    expect(await screen.findByRole('heading', { name: 'Example Certification' })).toBeVisible();
    expect(screen.getByText('Example Authority')).toBeVisible();
    expect(screen.getByText('8')).toBeVisible();
    expect(listPapers.mock.calls[0]?.[0]).toBe('example-cert');
    expect(listPapers.mock.calls[0]?.[1]).toEqual({ size: 20 });

    expect(
      within(screen.getByRole('combobox', { name: '연도' }))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['전체 연도', '2026', '2024']);
    expect(
      within(screen.getByRole('combobox', { name: '과목' }))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['전체 과목', 'Second API subject', 'First API subject']);

    const paperItems = await screen.findAllByRole('listitem');
    expect(paperItems).toHaveLength(2);
    expect(paperItems[0]).toHaveTextContent('API SECOND ROUND');
    expect(paperItems[0]).toHaveTextContent('2026');
    expect(paperItems[0]).toHaveTextContent('2');
    expect(paperItems[0]).toHaveTextContent('77');
    expect(paperItems[0]).toHaveTextContent('33');
    expect(paperItems[1]).toHaveTextContent('API FIRST ROUND');
    expect(screen.queryByRole('button', { name: /인쇄/ })).not.toBeInTheDocument();
  });

  it('appends only the next paper page using the opaque server cursor unchanged', async () => {
    const opaqueCursor = 'paper:+/%2F== append';
    const firstPaper = { ...paperPageFixture.items[0]!, id: 61, title: 'First paper page' };
    const secondPaper = { ...paperPageFixture.items[0]!, id: 62, title: 'Second paper page' };
    vi.spyOn(cbtApi, 'getExam').mockResolvedValue(examDetailFixture);
    const listPapers = vi
      .spyOn(cbtApi, 'listPapers')
      .mockResolvedValueOnce({ items: [firstPaper], nextCursor: opaqueCursor })
      .mockResolvedValueOnce({ items: [secondPaper], nextCursor: null });

    renderExam();

    expect(await screen.findByRole('link', { name: /First paper page/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '시험지 더 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '시험지 더 보기' }));

    await waitFor(() => expect(listPapers).toHaveBeenCalledTimes(2));
    expect(listPapers.mock.calls[1]?.[1]).toEqual({
      cursor: opaqueCursor,
      size: 20,
    });
    expect(await screen.findByRole('link', { name: /Second paper page/ })).toBeVisible();
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining('First paper page'),
      expect.stringContaining('Second paper page'),
    ]);
  });

  it('uses exact optional paper filters, prevents duplicate pages, and resets stale filtered data', async () => {
    const firstFiltered = deferred<CursorPage<PaperSummary>>();
    const secondFiltered = deferred<CursorPage<PaperSummary>>();
    const thirdFiltered = deferred<CursorPage<PaperSummary>>();
    const staleNext = deferred<CursorPage<PaperSummary>>();
    const currentFiltered = deferred<CursorPage<PaperSummary>>();
    const opaqueCursor = 'paper:+/%2F== opaque';
    const firstPaper = { ...paperPageFixture.items[0]!, id: 51, title: 'Filtered first' };
    const stalePaper = { ...paperPageFixture.items[0]!, id: 52, title: 'Stale next page' };
    const currentPaper = { ...paperPageFixture.items[0]!, id: 53, title: 'Current filter page' };
    vi.spyOn(cbtApi, 'getExam').mockResolvedValue(examDetailFixture);
    const listPapers = vi
      .spyOn(cbtApi, 'listPapers')
      .mockResolvedValueOnce({ items: [], nextCursor: null })
      .mockImplementationOnce(() => firstFiltered.promise)
      .mockImplementationOnce(() => secondFiltered.promise)
      .mockImplementationOnce(() => thirdFiltered.promise)
      .mockImplementationOnce(() => staleNext.promise)
      .mockImplementationOnce(() => currentFiltered.promise);

    renderExam();
    expect(await screen.findByRole('status')).toHaveTextContent('등록된 시험지가 없습니다.');

    fireEvent.change(screen.getByRole('combobox', { name: '연도' }), {
      target: { value: '2026' },
    });
    await waitFor(() => expect(listPapers).toHaveBeenCalledTimes(2));
    expect(listPapers.mock.calls[1]?.[1]).toEqual({ year: 2026, size: 20 });
    const yearSignal = listPapers.mock.calls[1]?.[2];

    fireEvent.change(screen.getByRole('textbox', { name: '회차' }), {
      target: { value: '2' },
    });
    expect(yearSignal?.aborted).toBe(true);
    await waitFor(() => expect(listPapers).toHaveBeenCalledTimes(3));
    expect(listPapers.mock.calls[2]?.[1]).toEqual({ year: 2026, round: '2', size: 20 });
    const roundSignal = listPapers.mock.calls[2]?.[2];

    fireEvent.change(screen.getByRole('combobox', { name: '과목' }), {
      target: { value: '31' },
    });
    expect(roundSignal?.aborted).toBe(true);
    await waitFor(() => expect(listPapers).toHaveBeenCalledTimes(4));
    expect(listPapers.mock.calls[3]?.[1]).toEqual({
      year: 2026,
      round: '2',
      subjectId: 31,
      size: 20,
    });

    await act(async () => {
      thirdFiltered.resolve({ items: [firstPaper], nextCursor: opaqueCursor });
    });
    expect(screen.getByRole('link', { name: /Filtered first/ })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '시험지 더 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '시험지 더 보기' }));
    await waitFor(() => expect(listPapers).toHaveBeenCalledTimes(5));
    expect(listPapers.mock.calls[4]?.[1]).toEqual({
      year: 2026,
      round: '2',
      subjectId: 31,
      cursor: opaqueCursor,
      size: 20,
    });
    const staleSignal = listPapers.mock.calls[4]?.[2];

    fireEvent.change(screen.getByRole('textbox', { name: '회차' }), {
      target: { value: '3' },
    });
    expect(staleSignal?.aborted).toBe(true);
    expect(screen.queryByText('Filtered first')).not.toBeInTheDocument();
    await waitFor(() => expect(listPapers).toHaveBeenCalledTimes(6));
    expect(listPapers.mock.calls[5]?.[1]).toEqual({
      year: 2026,
      round: '3',
      subjectId: 31,
      size: 20,
    });

    await act(async () => {
      currentFiltered.resolve({ items: [currentPaper], nextCursor: null });
      staleNext.resolve({ items: [stalePaper], nextCursor: null });
      firstFiltered.resolve({ items: [], nextCursor: null });
      secondFiltered.resolve({ items: [], nextCursor: null });
    });
    expect(screen.getByRole('link', { name: /Current filter page/ })).toBeVisible();
    expect(screen.queryByText('Stale next page')).not.toBeInTheDocument();
  });

  it('distinguishes an empty paper list from CBT_EXAM_NOT_FOUND', async () => {
    vi.spyOn(cbtApi, 'getExam').mockResolvedValueOnce(examDetailFixture);
    vi.spyOn(cbtApi, 'listPapers').mockResolvedValue({ items: [], nextCursor: null });
    const { unmount } = renderExam();

    expect(await screen.findByRole('status')).toHaveTextContent('등록된 시험지가 없습니다.');
    expect(screen.queryByText('시험을 찾을 수 없습니다.')).not.toBeInTheDocument();
    unmount();

    vi.spyOn(cbtApi, 'getExam').mockRejectedValueOnce(
      new ApiError(404, 'CBT_EXAM_NOT_FOUND', 'fixture-specific server message'),
    );
    renderExam('missing-exam');

    expect(await screen.findByRole('alert')).toHaveTextContent('시험을 찾을 수 없습니다.');
    expect(screen.queryByText('fixture-specific server message')).not.toBeInTheDocument();
  });
});
