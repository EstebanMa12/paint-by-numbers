import { Link } from 'react-router-dom'
import { BrandMark, Icon } from '../components/Icon'

export function NotFoundPage() {
  return (
    <main className="not-found-page">
      <div className="not-found-card">
        <BrandMark />
        <p className="not-found-kicker">Error 404</p>
        <h1>No encontramos esta página</h1>
        <p className="muted">Puede que la dirección esté incompleta o que ya no esté disponible.</p>
        <Link className="btn btn-primary" to="/">
          <Icon name="arrowLeft" size={16} />
          Volver al estudio
        </Link>
      </div>
    </main>
  )
}
