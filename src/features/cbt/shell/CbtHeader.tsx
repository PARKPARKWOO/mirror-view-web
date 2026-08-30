import { Link } from 'react-router-dom';

export function CbtHeader() {
  return (
    <header className="cbt-header">
      <Link className="cbt-brand" to="/cbt">
        Mirror-View CBT
      </Link>
      <nav className="cbt-primary-actions" aria-label="CBT 주요 메뉴">
        <Link to="/cbt/print-builder">인쇄 구성</Link>
      </nav>
    </header>
  );
}
