import { Link } from 'react-router-dom'
import { BrandMark } from '../components/Icon'

export function NotFoundPage() {
  return (
    <main className="not-found-page">
      <BrandMark />
      <p className="not-found-kicker">Error 404</p>
      <h1>Página no encontrada</h1>
      <p className="muted">
        Esta dirección no existe o ya no está disponible.
      </p>
      <Link className="btn btn-primary" to="/">
        Volver al estudio
      </Link>
    </main>
  )
}
