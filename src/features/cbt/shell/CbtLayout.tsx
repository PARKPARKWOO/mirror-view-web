import { Outlet } from 'react-router-dom';

import { CbtHeader } from './CbtHeader';
import './cbt.css';

export function CbtLayout() {
  return (
    <div className="cbt-shell">
      <CbtHeader />
      <Outlet />
    </div>
  );
}
