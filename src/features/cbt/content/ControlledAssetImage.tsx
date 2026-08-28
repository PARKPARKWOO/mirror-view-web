import { requireControlledAsset, type ControlledAsset } from '../api/contracts';

export function ControlledAssetImage({ asset }: { asset: ControlledAsset }) {
  const safeAsset = requireControlledAsset(asset);
  return <img src={safeAsset.url} alt={safeAsset.alt} loading="lazy" decoding="async" />;
}
