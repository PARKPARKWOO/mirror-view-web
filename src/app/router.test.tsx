import { screen } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogExamsContract } from '../test/fixtures/cbtFixtures';
import { renderAppAt, testServer, waitForRouterIdle } from '../test/render';

const CBT_EXAMS_URL = 'http://localhost:10000/api/v1/cbt/exams';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CBT entry router', () => {
  it('redirects the root to the public CBT catalog', async () => {
    const consoleError = vi.spyOn(console, 'error');
    testServer.use(
      http.get(CBT_EXAMS_URL, () => HttpResponse.json(catalogExamsContract)),
    );
    const { router } = renderAppAt('/');
    await waitForRouterIdle(router);

    expect(screen.getByRole('heading', { name: '시험 찾기' })).toBeVisible();
    expect(await screen.findByRole('link', { name: /Example Certification/ })).toBeVisible();
    expect(router.state.location.pathname).toBe('/cbt');
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('does not expose Career routes while the feature is disabled', async () => {
    renderAppAt('/interview');

    expect(await screen.findByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeVisible();
  });
});
