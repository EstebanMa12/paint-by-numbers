import type {
  CropBox,
  ImageDimensions,
  PreviewResponse,
  StudioParams,
} from '../../types/api'
import { formatPaperLabel } from '../../utils/format'
import {
  adjustCropForResolution,
  bestSmallerPaper,
  canvasTargetPixels,
  effectiveCrop,
  printedScale,
  resolutionDpi,
} from '../../utils/recommendations'
import { isCanvasFormat, type StudioModeId } from '../../utils/studioModes'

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
  mode: StudioModeId
  busy: boolean
  showFaces: boolean
  debug: boolean
  onToggleFaces: () => void
  onAdjustCrop: () => void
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

function smallerCandidates(mode: StudioModeId): StudioParams['paper_format'][] {
  switch (mode) {
    case 'digital-paper':
      return ['Carta', 'A4']
    case 'digital-canvas':
    case 'kit':
      return ['40x50']
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

function cropLossFormats(mode: StudioModeId): StudioParams['paper_format'][] {
  switch (mode) {
    case 'digital-paper':
      return ['A4', 'Carta', 'A3']
    case 'digital-canvas':
    case 'kit':
      return ['40x50', '60x75']
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

function reducedColors(mode: StudioModeId, current: number): number | null {
  switch (mode) {
    case 'digital-paper':
      if (current > 18) return 18
      if (current > 12) return 12
      return null
    case 'digital-canvas':
    case 'kit':
      if (current > 36) return 36
      if (current > 24) return 24
      return null
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

export function Recommendations({
  dimensions,
  preview,
  params,
  mode,
  busy,
  showFaces,
  debug,
  onToggleFaces,
  onAdjustCrop,
  onChange,
}: RecommendationsProps) {
  if (!dimensions) return null

  const canvas = isCanvasFormat(params.paper_format)
  const kit = mode === 'kit'
  const formatLabel = formatPaperLabel(params.paper_format)
  const { crop, widthMm, heightMm } = effectiveCrop(dimensions, params)
  const dpi = resolutionDpi(dimensions, crop, widthMm, heightMm, params.paper_format)
  const cropW = Math.round(dimensions.width * crop.width)
  const cropH = Math.round(dimensions.height * crop.height)
  const analysis = preview?.analysis ?? null
  const notices: Notice[] = []
  const targetPx = canvasTargetPixels(params.paper_format, widthMm, heightMm)

  const smaller = bestSmallerPaper(dimensions, params, smallerCandidates(mode))
  const lowResolution = canvas
    ? dpi < 120 || (targetPx !== null && (cropW < targetPx.width || cropH < targetPx.height))
    : dpi < 120

  if (lowResolution) {
    const actions: Action[] = []
    if (smaller) {
      actions.push({
        label: `Usar ${formatPaperLabel(smaller)}`,
        run: () => onChange({ paper_format: smaller }),
      })
    }
    if (params.crop) {
      actions.push({
        label: 'Restaurar foto completa',
        run: () => onChange({ crop: null }),
      })
    }
    if (!kit && params.detail_level === 'fino') {
      actions.push({
        label: 'Usar detalle medio',
        run: () => onChange({ detail_level: 'medio' }),
      })
    }
    const canvasHint = targetPx
      ? ` Para este lienzo recomendamos al menos unos ${number(targetPx.width)} × ${number(targetPx.height)} px.`
      : debug
        ? ' Recomendamos al menos 120 ppp.'
        : ''
    const resolutionDetail = debug
      ? `El encuadre tiene ${number(cropW)} × ${number(cropH)} px, unos ${number(dpi)} ppp al imprimir en ${formatLabel}.`
      : `El encuadre tiene ${number(cropW)} × ${number(cropH)} px al imprimir en ${formatLabel}.`
    notices.push({
      id: 'resolution',
      title: dpi < 75 ? 'La resolución es baja para este tamaño' : 'La resolución es algo justa',
      text: `${resolutionDetail} Para conservar mejor los detalles, usa una foto de mayor resolución${params.crop ? ' o reduce el acercamiento' : ''}.${canvasHint}`,
      warning: true,
      actions,
    })
  }

  if (analysis) {
    const faces = analysis.faces
    const scale = printedScale(widthMm, heightMm, params.paper_format)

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
            ? `Medirá unos ${number(faceMm)} mm de ancho en ${formatLabel}, por lo que algunos rasgos pueden perderse.`
            : `El más pequeño medirá unos ${number(faceMm)} mm de ancho en ${formatLabel}, por lo que algunos rasgos pueden perderse.`,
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
            : kit
              ? 'Hay rostros en sombra en esta foto de referencia.'
              : 'Hay rostros en sombra. Activa la mejora de rostros para distinguir mejor sus rasgos.',
        )
      } else if (!kit && analysis.faces_enhanced) {
        parts.push('La mejora de rostros está activa para conservar mejor los rasgos y los tonos de piel.')
      } else if (!kit) {
        parts.push('Puedes activar la mejora de rostros para conservar mejor sus rasgos.')
      }

      if (analysis.suggested_crop && !sameCrop(analysis.suggested_crop, crop)) {
        const suggested = adjustCropForResolution(
          dimensions,
          analysis.suggested_crop,
          crop,
          widthMm,
          heightMm,
          params.paper_format,
        )
        const suggestedDpi = resolutionDpi(
          dimensions,
          suggested,
          widthMm,
          heightMm,
          params.paper_format,
        )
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

      if (mode === 'digital-paper' && faceMm < 25 && params.paper_format !== 'A3') {
        const a3 = effectiveCrop(dimensions, { ...params, paper_format: 'A3' })
        const a3Dpi = resolutionDpi(dimensions, a3.crop, a3.widthMm, a3.heightMm, 'A3')
        if (a3Dpi >= 100) {
          actions.push({
            label: 'Imprimir en A3',
            run: () => onChange({ paper_format: 'A3' }),
          })
        }
      }

      if (canvas && faceMm < 25 && params.paper_format === '40x50') {
        const larger = effectiveCrop(dimensions, { ...params, paper_format: '60x75' })
        const largerDpi = resolutionDpi(
          dimensions,
          larger.crop,
          larger.widthMm,
          larger.heightMm,
          '60x75',
        )
        if (largerDpi >= 100) {
          actions.push({
            label: 'Usar 60 × 75 cm',
            run: () => onChange({ paper_format: '60x75' }),
          })
        }
      }

      if (!kit && !params.enhance_faces) {
        actions.push({
          label: 'Mejorar rostros',
          run: () => onChange({ enhance_faces: true }),
        })
      }

      const faceColorTarget = mode === 'digital-paper' ? 18 : 24
      if (params.num_colors < faceColorTarget && faceMm < 40) {
        actions.push({
          label: `Usar ${faceColorTarget} colores`,
          run: () => onChange({ num_colors: faceColorTarget }),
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
          label: 'Incluir rostros',
          run: () => onChange({ crop: reframed }),
        })
      }
      notices.push({
        id: 'outside',
        title: n === 1 ? 'El encuadre corta un rostro' : `El encuadre corta ${n} rostros`,
        text: n === 1
          ? `Al adaptar la foto al ${canvas ? 'lienzo' : 'papel'}, ese rostro queda total o parcialmente fuera de la plantilla.`
          : `Al adaptar la foto al ${canvas ? 'lienzo' : 'papel'}, esos rostros quedan total o parcialmente fuera de la plantilla.`,
        warning: true,
        actions,
      })
    }

    if (analysis.blurry) {
      notices.push({
        id: 'blur',
        title: 'La foto parece poco nítida',
        text: kit
          ? 'Una imagen más enfocada dará un lienzo más limpio.'
          : 'Una imagen más enfocada dará contornos más claros. También puedes usar un nivel de detalle amplio para obtener una plantilla más limpia.',
        warning: true,
        actions:
          !kit && params.detail_level !== 'amplio'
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

    for (const paper of cropLossFormats(mode)) {
      if (paper === params.paper_format) continue
      const next = effectiveCrop(dimensions, { ...params, paper_format: paper })
      const loss = 1 - next.crop.width * next.crop.height
      if (mode === 'digital-paper' && loss < lost - 0.05 && paper === 'Carta') {
        actions.push({
          label: 'Usar papel Carta',
          run: () => onChange({ paper_format: paper }),
        })
      }
      if (mode !== 'digital-paper' && loss < lost - 0.05) {
        actions.push({
          label: `Usar ${formatPaperLabel(paper)}`,
          run: () => onChange({ paper_format: paper }),
        })
      }
    }

    notices.push({
      id: 'crop',
      title: `El encuadre elimina el ${number(lost * 100)} % de la foto`,
      text: canvas
        ? 'La imagen se recorta por el centro para adaptarse a la proporción 4:5 o 5:4 del lienzo.'
        : 'La imagen se recorta por el centro para adaptarse a la proporción del papel.',
      actions,
    })
  }

  if (preview) {
    const { region_count, readable_labels_pct } = preview.stats
    if (region_count > 650 || readable_labels_pct < 65) {
      const actions: Action[] = []
      if (!kit && params.detail_level === 'fino') {
        actions.push({
          label: 'Usar detalle medio',
          run: () => onChange({ detail_level: 'medio' }),
        })
      } else if (!kit && params.detail_level === 'medio') {
        actions.push({
          label: 'Usar detalle amplio',
          run: () => onChange({ detail_level: 'amplio' }),
        })
      }
      const nextColors = reducedColors(mode, params.num_colors)
      if (nextColors) {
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
        <div className="recommendations-header-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={onAdjustCrop}
          >
            Ajustar encuadre
          </button>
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
      </div>

      <p className="recommendations-resolution">
        Foto original: {number(dimensions.width)} × {number(dimensions.height)} px
        {' · '}
        {dpi >= 120
          ? debug
            ? `Buena resolución para ${formatLabel} (${number(dpi)} ppp)`
            : `Buena resolución para ${formatLabel}`
          : debug
            ? `${number(dpi)} ppp en ${formatLabel}`
            : `Resolución justa para ${formatLabel}`}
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
