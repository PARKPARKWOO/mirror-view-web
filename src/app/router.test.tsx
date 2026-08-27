import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderAppAt, waitForRouterIdle } from '../test/render';

describe('CBT entry router', () => {
  it('redirects the root to the public CBT catalog', async () => {
    const { router } = renderAppAt('/');
    await waitForRouterIdle(router);

    expect(screen.getByRole('heading', { name: '시험 찾기' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/cbt');
  });

  it('does not expose Career routes while the feature is disabled', async () => {
    renderAppAt('/interview');

    expect(await screen.findByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeVisible();
  });
});
