import type {
  CropBox,
  ImageDimensions,
  PreviewResponse,
  StudioParams,
} from '../../types/api'
import {
  adjustCropForResolution,
  bestSmallerPaper,
  effectiveCrop,
  printedScale,
  resolutionDpi,
} from '../../utils/recommendations'

type Action = {
  label: string
  run: () => void
}

type Notice = {
  id: string
  title: string
  text: string
  warning?: boolean
  actions?: Action[]
}

type RecommendationsProps = {
  dimensions: ImageDimensions | null
  preview: PreviewResponse | null
  params: StudioParams
  busy: boolean
  showFaces: boolean
  onToggleFaces: () => void
  onChange: (partial: Partial<StudioParams>) => void
}

function number(value: number): string {
  return Math.round(value).toLocaleString('es-ES')
}

function sameCrop(a: CropBox | null, b: CropBox | null): boolean {
  if (!a || !b) return false
  return (
    Math.abs(a.x - b.x) < 0.01 &&
    Math.abs(a.y - b.y) < 0.01 &&
    Math.abs(a.width - b.width) < 0.01 &&
    Math.abs(a.height - b.height) < 0.01
  )
}

export function Recommendations({
  dimensions,
  preview,
  params,
  busy,
  showFaces,
  onToggleFaces,
  onChange,
}: RecommendationsProps) {
  if (!dimensions) return null

  const { crop, widthMm, heightMm } = effectiveCrop(dimensions, params)
  const dpi = resolutionDpi(dimensions, crop, widthMm, heightMm)
  const cropW = Math.round(dimensions.width * crop.width)
  const cropH = Math.round(dimensions.height * crop.height)
  const analysis = preview?.analysis ?? null
  const notices: Notice[] = []

  const smaller = bestSmallerPaper(dimensions, params)
  if (dpi < 120) {
    const actions: Action[] = []
    if (smaller) {
      actions.push({
        label: `Usar ${smaller}`,
        run: () => onChange({ paper_format: smaller }),
      })
    }
    if (params.crop) {
      actions.push({
        label: 'Restaurar foto completa',
        run: () => onChange({ crop: null }),
      })
    }
    if (params.detail_level === 'fino') {
      actions.push({
        label: 'Usar detalle medio',
        run: () => onChange({ detail_level: 'medio' }),
      })
    }
    notices.push({
      id: 'resolution',
      title: dpi < 75 ? 'La resolución es baja para este tamaño' : 'La resolución es algo justa',
      text: `El encuadre tiene ${number(cropW)} × ${number(cropH)} px, unos ${number(dpi)} ppp al imprimir en ${params.paper_format}. Para conservar mejor los detalles, usa una foto de mayor resolución${params.crop ? ' o reduce el acercamiento' : ''}. Recomendamos al menos 120 ppp.`,
      warning: true,
      actions,
    })
  }

  if (analysis) {
    const faces = analysis.faces
    const scale = printedScale(widthMm, heightMm)

    if (!analysis.detection_available) {
      notices.push({
        id: 'detector',
        title: 'No se pudo detectar rostros',
        text: 'Puedes seguir creando la plantilla con el procesamiento general de la imagen.',
        warning: true,
      })
    }

    if (faces.length > 0) {
      const smallest = faces.reduce((a, b) => (a.width_mm <= b.width_mm ? a : b))
      const faceMm = smallest.width_mm * scale
      const facePx = smallest.width * crop.width * dimensions.width
      const count = faces.length
      const title = count === 1 ? 'Detectamos 1 rostro' : `Detectamos ${count} rostros`
      const parts: string[] = []
      const actions: Action[] = []

      if (faceMm < 25) {
        parts.push(
          count === 1
            ? `Medirá unos ${number(faceMm)} mm de ancho en ${params.paper_format}, por lo que algunos rasgos pueden perderse.`
            : `El más pequeño medirá unos ${number(faceMm)} mm de ancho en ${params.paper_format}, por lo que algunos rasgos pueden perderse.`,
        )
      }

      if (facePx < 60) {
        parts.push(
          `En la foto original solo ocupa unos ${number(facePx)} px de ancho. Una foto tomada más de cerca conservaría mejor los rasgos.`,
        )
      }

      const shadowed = faces.filter((f) => f.shadowed).length
      if (shadowed > 0) {
        parts.push(
          analysis.faces_enhanced
            ? 'Hay rostros en sombra; hemos aclarado suavemente esas zonas y realzado sus rasgos.'
            : 'Hay rostros en sombra. Activa la mejora de rostros para distinguir mejor sus rasgos.',
        )
      } else if (analysis.faces_enhanced) {
        parts.push('La mejora de rostros está activa para conservar mejor los rasgos y los tonos de piel.')
      } else {
        parts.push('Puedes activar la mejora de rostros para conservar mejor sus rasgos.')
      }

      if (analysis.suggested_crop && !sameCrop(analysis.suggested_crop, crop)) {
        const suggested = adjustCropForResolution(
          dimensions,
          analysis.suggested_crop,
          crop,
          widthMm,
          heightMm,
        )
        const suggestedDpi = resolutionDpi(dimensions, suggested, widthMm, heightMm)
        if (
          crop.width / suggested.width >= 1.2 &&
          (suggestedDpi >= 60 || suggestedDpi >= dpi)
        ) {
          actions.push({
            label: 'Acercar a los rostros',
            run: () => onChange({ crop: suggested }),
          })
        }
      }

      if (faceMm < 25 && params.paper_format !== 'A3') {
        const a3 = effectiveCrop(dimensions, { ...params, paper_format: 'A3' })
        const a3Dpi = resolutionDpi(dimensions, a3.crop, a3.widthMm, a3.heightMm)
        if (a3Dpi >= 100) {
          actions.push({
            label: 'Imprimir en A3',
            run: () => onChange({ paper_format: 'A3' }),
          })
        }
      }

      if (!params.enhance_faces) {
        actions.push({
          label: 'Mejorar rostros',
          run: () => onChange({ enhance_faces: true }),
        })
      }

      if (params.num_colors < 18 && faceMm < 40) {
        actions.push({
          label: 'Usar 18 colores',
          run: () => onChange({ num_colors: 18 }),
        })
      }

      actions.push({
        label: showFaces ? 'Ocultar rostros' : 'Mostrar rostros',
        run: onToggleFaces,
      })

      notices.push({ id: 'faces', title, text: parts.join(' '), actions })
    } else if (analysis.detection_available) {
      notices.push({
        id: 'no-faces',
        title: 'No detectamos rostros en este encuadre',
        text: 'La plantilla se creará con el procesamiento general de la imagen.',
      })
    }

    if (analysis.faces_outside_crop > 0) {
      const n = analysis.faces_outside_crop
      const actions: Action[] = []
      if (analysis.reframed_crop && !sameCrop(analysis.reframed_crop, crop)) {
        const reframed = analysis.reframed_crop
        actions.push({
          label: 'Ajustar encuadre',
          run: () => onChange({ crop: reframed }),
        })
      }
      notices.push({
        id: 'outside',
        title: n === 1 ? 'El encuadre corta un rostro' : `El encuadre corta ${n} rostros`,
        text: n === 1
          ? 'Al adaptar la foto al papel, ese rostro queda total o parcialmente fuera de la plantilla.'
          : 'Al adaptar la foto al papel, esos rostros quedan total o parcialmente fuera de la plantilla.',
        warning: true,
        actions,
      })
    }

    if (analysis.blurry) {
      notices.push({
        id: 'blur',
        title: 'La foto parece poco nítida',
        text: 'Una imagen más enfocada dará contornos más claros. También puedes usar un nivel de detalle amplio para obtener una plantilla más limpia.',
        warning: true,
        actions:
          params.detail_level !== 'amplio'
            ? [{ label: 'Usar detalle amplio', run: () => onChange({ detail_level: 'amplio' }) }]
            : [],
      })
    }

    if (analysis.dark_area_pct >= 18) {
      notices.push({
        id: 'dark',
        title: 'Hay muchas zonas oscuras',
        text: `Los tonos casi negros ocupan el ${number(analysis.dark_area_pct)} % de la plantilla y pueden unir detalles distintos. Una foto con mejor iluminación ayudará a separarlos.`,
      })
    }
  }

  const lost = 1 - crop.width * crop.height
  if (!params.crop && lost > 0.2) {
    const actions: Action[] = []
    let bestLoss = lost
    let bestAction: Action | null = null

    const orientations: Array<'portrait' | 'landscape'> = ['portrait', 'landscape']
    for (const orientation of orientations) {
      const next = effectiveCrop(dimensions, { ...params, orientation })
      const loss = 1 - next.crop.width * next.crop.height
      if (loss < bestLoss - 0.03) {
        bestLoss = loss
        bestAction = {
          label: orientation === 'portrait' ? 'Usar orientación vertical' : 'Usar orientación horizontal',
          run: () => onChange({ orientation }),
        }
      }
    }
    if (bestAction) actions.push(bestAction)

    for (const paper of ['A4', 'Carta', 'A3'] as const) {
      if (paper === params.paper_format) continue
      const next = effectiveCrop(dimensions, { ...params, paper_format: paper })
      const loss = 1 - next.crop.width * next.crop.height
      if (loss < lost - 0.05 && paper === 'Carta') {
        actions.push({
          label: 'Usar papel Carta',
          run: () => onChange({ paper_format: paper }),
        })
      }
    }

    notices.push({
      id: 'crop',
      title: `El encuadre elimina el ${number(lost * 100)} % de la foto`,
      text: 'La imagen se recorta por el centro para adaptarse a la proporción del papel.',
      actions,
    })
  }

  if (preview) {
    const { region_count, readable_labels_pct } = preview.stats
    if (region_count > 650 || readable_labels_pct < 65) {
      const actions: Action[] = []
      if (params.detail_level === 'fino') {
        actions.push({
          label: 'Usar detalle medio',
          run: () => onChange({ detail_level: 'medio' }),
        })
      } else if (params.detail_level === 'medio') {
        actions.push({
          label: 'Usar detalle amplio',
          run: () => onChange({ detail_level: 'amplio' }),
        })
      }
      if (params.num_colors > 12) {
        const nextColors = params.num_colors > 18 ? 18 : 12
        actions.push({
          label: `Reducir a ${nextColors} colores`,
          run: () => onChange({ num_colors: nextColors }),
        })
      }
      notices.push({
        id: 'complexity',
        title: region_count > 650 ? 'La plantilla tiene muchos detalles' : 'Hay números difíciles de leer',
        text: `Contiene ${number(region_count)} regiones y el ${number(readable_labels_pct)} % de los números se leen con comodidad. Simplificarla hará que sea más fácil de pintar.`,
        actions,
      })
    }
  }

  const primary = notices.filter((n) => n.id !== 'no-faces' && n.id !== 'dark')
  const secondary = notices.filter((n) => n.id === 'no-faces' || n.id === 'dark')

  function renderNotice(notice: Notice) {
    return (
      <li
        key={notice.id}
        className={`recommendation${notice.warning ? ' is-warning' : ''}`}
      >
        <strong>{notice.title}</strong>
        <p>{notice.text}</p>
        {notice.actions && notice.actions.length > 0 ? (
          <div className="recommendation-actions">
            {notice.actions.map((action) => (
              <button
                key={action.label}
                type="button"
                className="chip"
                disabled={busy}
                onClick={action.run}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
      </li>
    )
  }

  return (
    <section className="studio-card studio-recommendations" aria-label="Sugerencias para tu foto">
      <div className="recommendations-header">
        <h2>Sugerencias para tu foto</h2>
        {params.crop ? (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => onChange({ crop: null })}
          >
            Restaurar foto completa
          </button>
        ) : null}
      </div>

      <p className="recommendations-resolution">
        Foto original: {number(dimensions.width)} × {number(dimensions.height)} px
        {' · '}
        {dpi >= 120
          ? `Buena resolución para ${params.paper_format} (${number(dpi)} ppp)`
          : `${number(dpi)} ppp en ${params.paper_format}`}
      </p>

      {primary.length > 0 ? <ul className="recommendations-list">{primary.map(renderNotice)}</ul> : null}

      {secondary.length > 0 ? (
        <details className="recommendations-more">
          <summary>
            {secondary.length === 1 ? 'Ver 1 sugerencia más' : `Ver ${secondary.length} sugerencias más`}
          </summary>
          <ul className="recommendations-list">{secondary.map(renderNotice)}</ul>
        </details>
      ) : null}
    </section>
  )
}
