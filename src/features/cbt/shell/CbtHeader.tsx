import { Link } from 'react-router-dom';

export function CbtHeader() {
  return (
    <header className="cbt-header">
      <Link className="cbt-brand" to="/cbt">
        Mirror-View CBT
      </Link>
    </header>
  );
}
