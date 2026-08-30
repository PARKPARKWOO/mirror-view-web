import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { CbtHeader } from './CbtHeader';

const cbtStyles = readFileSync('src/features/cbt/shell/cbt.css', 'utf8');

function CurrentRoute() {
  const location = useLocation();
  return <output aria-label="현재 경로">{location.pathname}{location.search}</output>;
}

afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
});

describe('CBT header printable-set entry', () => {
  it('keeps the internal action keyboard reachable at a 390px viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    window.dispatchEvent(new Event('resize'));
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/cbt']}>
        <CbtHeader />
        <CurrentRoute />
      </MemoryRouter>,
    );

    const entry = screen.getByRole('link', { name: '인쇄 구성' });
    expect(entry).toHaveAttribute('href', '/cbt/print-builder');
    expect(entry).not.toHaveAttribute('target');
    expect(entry.getAttribute('href')).not.toMatch(/^(?:https?:)?\/\//);

    await user.tab();
    expect(screen.getByRole('link', { name: 'Mirror-View CBT' })).toHaveFocus();
    await user.tab();
    expect(entry).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status', { name: '현재 경로' })).toHaveTextContent(
      '/cbt/print-builder',
    );
  });

  it('uses a wrapping header action layout and never hides the action at a breakpoint', () => {
    expect(cbtStyles).toMatch(/\.cbt-header\s*\{[^}]*display:\s*flex/s);
    expect(cbtStyles).toMatch(/\.cbt-header\s*\{[^}]*flex-wrap:\s*wrap/s);
    expect(cbtStyles).toMatch(/\.cbt-primary-actions\s*\{[^}]*flex-shrink:\s*0/s);
    expect(cbtStyles).not.toMatch(
      /@media[^}]*\{[\s\S]*?\.cbt-primary-actions\s*\{[^}]*display:\s*none/s,
    );
  });
});
