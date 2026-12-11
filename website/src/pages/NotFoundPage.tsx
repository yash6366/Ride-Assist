import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <main className="page">
      <section className="page-hero not-found">
        <div className="container">
          <span className="eyebrow">Error 404</span>
          <h1>Page not found</h1>
          <p>The page you are looking for does not exist or has moved.</p>
          <div className="hero-actions centered"><Link className="button button-primary" to="/">Back to home</Link></div>
        </div>
      </section>
    </main>
  )
}
