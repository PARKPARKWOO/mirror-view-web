import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { catalogQuestionPreviewContract } from '../../../test/fixtures/cbtFixtures';
import { CbtContractError, requireControlledAsset, type ControlledAsset } from '../api/contracts';
import { ControlledAssetImage } from './ControlledAssetImage';

const exactAsset = catalogQuestionPreviewContract.data.items[0]!.assets[0]!;

describe('ControlledAssetImage', () => {
  it('renders the exact relative controlled asset without adding an absolute origin', () => {
    render(<ControlledAssetImage asset={exactAsset} />);

    const image = screen.getByRole('img', { name: 'Reference diagram' });
    expect(image).toHaveAttribute('src', '/api/v1/cbt/assets/81');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');
    expect(image.outerHTML).not.toContain(window.location.origin);
  });

  it.each([
    ['external https URL', { url: 'https://evil.example/asset.png' }],
    ['protocol-relative URL', { url: '//evil.example/asset.png' }],
    ['data URL', { url: 'data:image/png;base64,AAAA' }],
    ['javascript URL', { url: 'javascript:alert(1)' }],
    ['mismatched asset path ID', { url: '/api/v1/cbt/assets/82' }],
    ['query string', { url: '/api/v1/cbt/assets/81?download=1' }],
    ['fragment', { url: '/api/v1/cbt/assets/81#preview' }],
    ['forbidden MIME', { mimeType: 'image/svg+xml' }],
    ['private object key', { objectKey: 'cbt/assets/private.png' }],
    ['private digest', { digest: 'secret-digest' }],
    ['private scope', { scope: 'private-bucket' }],
  ])('rejects %s before an image is committed', (_name, mutation) => {
    const asset = { ...exactAsset, ...mutation } as unknown as ControlledAsset;

    expect(() => requireControlledAsset(asset)).toThrowError(
      expect.objectContaining<CbtContractError>({ message: 'CBT_ASSET_INVALID' }),
    );
    expect(() => render(<ControlledAssetImage asset={asset} />)).toThrow('CBT_ASSET_INVALID');
    expect(document.querySelector('img')).toBeNull();
  });
});
