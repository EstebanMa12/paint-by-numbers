import exampleImage from '../../assets/ejemplo-proceso.jpg'
import { BrandMark, Icon } from '../Icon'
import { ImageDropzone } from './ImageDropzone'

type StudioHomeProps = {
  error: string | null
  busy: boolean
  onChoose: () => void
  onFile: (file: File) => void
}

const PHOTO_TIPS = [
  'Buena luz',
  'Sujeto claro y enfocado',
  'Rostros u objetos no muy pequeños',
  'Sin filtros fuertes',
  'Foto original en buena resolución',
]

const KIT_ORDERING_ENABLED = !import.meta.env.PROD

const STEPS = [
  { title: 'Sube tu foto', text: 'Elige una foto de tu familia, tu pareja o tu mascota.' },
  { title: 'Revisa cómo queda', text: 'Mira la simulación y ajusta el estilo, el tamaño y el detalle.' },
  KIT_ORDERING_ENABLED
    ? { title: 'Descarga o pide tu kit', text: 'Imprime la plantilla en PDF o solicita el kit físico en lienzo.' }
    : { title: 'Descarga tu plantilla', text: 'Imprime el PDF y pinta con el asistente en tu celular.' },
]

export function StudioHome({ error, busy, onChoose, onFile }: StudioHomeProps) {
  return (
    <div className="home">
      <header className="home-header">
        <div className="home-header-inner">
          <div className="brand">
            <BrandMark />
            <span className="home-brand">Paint by Numbers</span>
          </div>
          <a className="home-link" href="#como-funciona">
            ¿Cómo funciona?
          </a>
        </div>
      </header>

      <main className="home-main">
        <section className="home-hero">
          <div className="home-intro">
            <p className="home-badge">
              <span aria-hidden="true" />
              Regalo creativo en minutos
            </p>
            <h1>Convierte tu foto favorita en un cuadro para pintar</h1>
            <p className="home-lead">
              {KIT_ORDERING_ENABLED
                ? 'Sube una foto de tu familia, pareja o mascota. En segundos ves cómo quedaría pintada y eliges plantilla digital o kit físico en lienzo.'
                : 'Sube una foto de tu familia, pareja o mascota. En segundos ves cómo quedaría pintada, eliges papel o lienzo y descargas tu plantilla.'}
            </p>
          </div>

          <figure className="home-example">
            <div className="home-example-frame">
              <img
                src={exampleImage}
                width={1200}
                height={896}
                alt="Ejemplo: la foto de una pareja con su perro, luego la plantilla numerada y al final el cuadro pintado"
              />
              <span className="home-example-line is-middle" aria-hidden="true" />
              <span className="home-example-line is-last" aria-hidden="true" />
              <span className="home-example-handle" aria-hidden="true">
                <Icon name="compare" size={18} />
              </span>
              <span className="home-example-tag is-photo" aria-hidden="true">Tu foto</span>
              <span className="home-example-tag is-template" aria-hidden="true">Plantilla</span>
              <span className="home-example-tag is-painted" aria-hidden="true">
                <span className="home-long">Cuadro pintado</span>
                <span className="home-short">Pintado</span>
              </span>
            </div>
            <figcaption>
              Así se ve el proceso: tu foto, la plantilla numerada y el cuadro pintado.
            </figcaption>
          </figure>

          <div className="home-upload">
            <ImageDropzone error={error} busy={busy} onChoose={onChoose} onFile={onFile} />

            <section className="home-guide" aria-labelledby="home-guide-title">
              <h2 id="home-guide-title">Para un mejor resultado:</h2>
              <ul>
                {PHOTO_TIPS.map((tip) => (
                  <li key={tip}>
                    <Icon name="checkCircle" size={15} />
                    {tip}
                  </li>
                ))}
              </ul>
            </section>

            <p className="home-privacy">
              <Icon name="lock" size={16} />
              <span>
                {KIT_ORDERING_ENABLED
                  ? 'Tu foto solo se usa para crear tu plantilla o preparar tu kit.'
                  : 'Tu foto solo se usa para crear tu plantilla.'}
              </span>
            </p>
          </div>
        </section>

        <section className="home-section" id="como-funciona" aria-labelledby="home-steps-title">
          <h2 id="home-steps-title">Así de fácil</h2>
          <ol className="home-steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="home-step-number tabular" aria-hidden="true">
                  {index + 1}
                </span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="home-section" aria-labelledby="home-receive-title">
          <h2 id="home-receive-title">¿Qué recibes?</h2>
          <div className="home-offers">
            <article className="home-offer">
              <span className="home-offer-icon">
                <Icon name="file" size={22} />
              </span>
              <div>
                <h3>Plantilla digital PDF</h3>
                <p>
                  Imprímela en casa o en una papelería, en papel o lienzo. Incluye un código QR
                  para abrir el asistente de pintura en tu celular.
                </p>
              </div>
            </article>
            {KIT_ORDERING_ENABLED ? (
              <article className="home-offer">
                <span className="home-offer-icon is-accent">
                  <Icon name="palette" size={22} />
                </span>
                <div>
                  <h3>Kit físico en lienzo</h3>
                  <p>
                    Lienzo de 40 × 50 o 60 × 75 cm listo para pintar, enrollado o en bastidor, con
                    empaque neutro.
                  </p>
                </div>
              </article>
            ) : (
              <article className="home-offer">
                <span className="home-offer-icon is-accent">
                  <Icon name="palette" size={22} />
                </span>
                <div>
                  <h3>Plantilla para lienzo</h3>
                  <p>
                    Arma tu plantilla digital en 40 × 50 o 60 × 75 cm, imprímela a tamaño real y
                    pinta con el asistente en tu celular.
                  </p>
                </div>
              </article>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}
