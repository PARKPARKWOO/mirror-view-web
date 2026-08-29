import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderAppAt, waitForRouterIdle } from '../../../test/render';
import { catalogPaperDetailContract } from '../../../test/fixtures/cbtFixtures';
import { cbtApi } from '../api/cbtApi';
import { parsePaperDetail } from '../api/contracts';
import { PaperDetailPage } from './PaperDetailPage';
import { StartAttemptForm } from './StartAttemptForm';

const paperFixture = parsePaperDetail(catalogPaperDetailContract.data);

function renderPaper(rawPaperId: string) {
  return render(
    <MemoryRouter initialEntries={[`/cbt/papers/${rawPaperId}`]}>
      <Routes>
        <Route path="/cbt/papers/:paperId" element={<PaperDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('public paper detail', () => {
  it.each(['0', '1.5', '01', '9007199254740992'])(
    'rejects invalid paper id %s locally with zero HTTP calls',
    async (rawPaperId) => {
      const getPaper = vi.spyOn(cbtApi, 'getPaper');

      renderPaper(rawPaperId);

      expect(await screen.findByRole('alert')).toHaveTextContent('잘못된 시험지 주소입니다.');
      expect(getPaper).not.toHaveBeenCalled();
    },
  );

  it('loads the lazy public route and renders every detail from the API fixture', async () => {
    const getPaper = vi.spyOn(cbtApi, 'getPaper').mockResolvedValue(paperFixture);

    const { router } = renderAppAt('/cbt/papers/41');
    await waitForRouterIdle(router);

    expect(await screen.findByRole('heading', { name: 'WRITTEN' })).toBeVisible();
    expect(getPaper).toHaveBeenCalledTimes(1);
    expect(getPaper.mock.calls[0]?.[0]).toBe(41);
    expect(screen.getByText('41')).toBeVisible();
    expect(screen.getByText('example-cert')).toBeVisible();
    expect(screen.getByText('2026')).toBeVisible();
    expect(screen.getByText('2026-05-17')).toBeVisible();
    expect(screen.getByText('120')).toBeVisible();
    expect(screen.getAllByText('1')).toHaveLength(3);
    expect(screen.getByText('Core')).toBeVisible();
    expect(screen.getByText('Example Authority archive')).toBeVisible();
    expect(screen.getByRole('radio', { name: '연습 모드' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: '시험 모드' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /인쇄/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('printAllowed');
  });

  it('keeps the public page independent from login and attempt creation', async () => {
    vi.spyOn(cbtApi, 'getPaper').mockResolvedValue(paperFixture);
    const createAttempt = vi.spyOn(cbtApi, 'createAttempt');

    renderPaper('41');

    expect(await screen.findByRole('button', { name: '선택한 모드로 시작' })).toBeEnabled();
    expect(screen.queryByText('로그인이 필요합니다.')).not.toBeInTheDocument();
    expect(createAttempt).not.toHaveBeenCalled();
  });
});

describe('StartAttemptForm', () => {
  it.each([
    {
      practiceAvailable: true,
      examAvailable: false,
      visible: ['연습 모드'],
      hidden: '시험 모드',
      mode: 'PRACTICE' as const,
    },
    {
      practiceAvailable: false,
      examAvailable: true,
      visible: ['시험 모드'],
      hidden: '연습 모드',
      mode: 'EXAM' as const,
    },
  ])('exposes only server-enabled modes and emits only paperId and mode', async (testCase) => {
    const onStart = vi.fn();
    const createAttempt = vi.spyOn(cbtApi, 'createAttempt');

    render(
      <StartAttemptForm
        paperId={987}
        practiceAvailable={testCase.practiceAvailable}
        examAvailable={testCase.examAvailable}
        onStart={onStart}
      />,
    );

    for (const label of testCase.visible) {
      expect(screen.getByRole('radio', { name: label })).toBeEnabled();
    }
    expect(screen.queryByRole('radio', { name: testCase.hidden })).not.toBeInTheDocument();

    fireEvent.submit(screen.getByRole('form', { name: '풀이 모드 선택' }));

    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith({ paperId: 987, mode: testCase.mode }),
    );
    expect(Object.keys(onStart.mock.calls[0]?.[0] ?? {}).sort()).toEqual(['mode', 'paperId']);
    expect(createAttempt).not.toHaveBeenCalled();
    expect(screen.queryByText('로그인이 필요합니다.')).not.toBeInTheDocument();
  });

  it('renders both modes as a keyboard-accessible radio group when both flags are true', () => {
    render(
      <StartAttemptForm
        paperId={41}
        practiceAvailable
        examAvailable
        onStart={() => undefined}
      />,
    );

    const group = screen.getByRole('group', { name: '풀이 모드' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByRole('button', { name: '선택한 모드로 시작' })).toHaveAttribute(
      'type',
      'submit',
    );
  });
});
