import { useState } from 'react'
import type {
  CropBox,
  ImageDimensions,
  PreviewResponse,
  StudioParams,
} from '../../types/api'
import { formatDetailLabel, formatNumber, formatPaperLabel } from '../../utils/format'
import {
  adjustCropForResolution,
  bestSmallerPaper,
  canvasTargetPixels,
  effectiveCrop,
  printedScale,
  resolutionDpi,
} from '../../utils/recommendations'
import { detailPresets, isCanvasFormat, type StudioModeId } from '../../utils/studioModes'
import { Icon } from '../Icon'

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
  onChangePhoto: () => void
  onChange: (partial: Partial<StudioParams>) => void
}

function number(value: number): string {
  return formatNumber(Math.round(value))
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
  onChangePhoto,
  onChange,
}: RecommendationsProps) {
  const [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState<string[]>([])
  if (!dimensions) return null

  const canvas = isCanvasFormat(params.paper_format)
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
    const resolutionDetail = debug
      ? ` ${number(cropW)} × ${number(cropH)} px, unos ${number(dpi)} ppp.${targetPx ? ` Mínimo sugerido: ${number(targetPx.width)} × ${number(targetPx.height)} px.` : ''}`
      : ''
    notices.push({
      id: 'resolution',
      title: dpi < 75 ? 'La foto tiene poca resolución para este tamaño' : 'La resolución de la foto es algo justa',
      text: `En ${formatLabel} algunos detalles pueden verse borrosos. Usa la foto original en mejor calidad${params.crop ? ' o aleja un poco el encuadre' : ''}.${resolutionDetail}`,
      warning: true,
      actions,
    })
  }

  if (analysis) {
    const faces = analysis.faces
    const scale = printedScale(widthMm, heightMm, params.paper_format)

    if (!analysis.detection_available && debug) {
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
      const parts: string[] = []
      const actions: Action[] = []
      const small = faceMm < 25 || facePx < 60

      if (small) {
        parts.push(
          count === 1
            ? `El rostro queda pequeño en ${formatLabel} y algunos rasgos pueden perderse. Recorta más cerca o usa una foto tomada de cerca.`
            : `Hay rostros que quedan pequeños en ${formatLabel} y algunos rasgos pueden perderse. Recorta más cerca o usa una foto tomada de cerca.`,
        )
        if (debug) {
          parts.push(`(${number(faceMm)} mm, ${number(facePx)} px)`)
        }
      }

      const shadowed = faces.filter((f) => f.shadowed).length
      if (shadowed > 0) {
        parts.push(
          analysis.faces_enhanced
            ? 'Hay rostros en sombra y los aclaramos un poco. Una foto con más luz dará un mejor resultado.'
            : 'Hay rostros en sombra. Activa la mejora de rostros o usa una foto con más luz.',
        )
      } else if (debug) {
        parts.push(count === 1 ? 'Detectamos 1 rostro.' : `Detectamos ${count} rostros.`)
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

      if (!params.enhance_faces) {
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

      if (debug) {
        actions.push({
          label: showFaces ? 'Ocultar rostros' : 'Mostrar rostros',
          run: onToggleFaces,
        })
      }

      if (parts.length > 0) {
        notices.push({
          id: 'faces',
          title: small ? 'Los rostros se ven pequeños' : shadowed > 0 ? 'Falta luz en los rostros' : 'Rostros detectados',
          text: parts.join(' '),
          warning: small || shadowed > 0,
          actions,
        })
      }
    } else if (analysis.detection_available && debug) {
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
        text: 'Con una foto más enfocada los contornos quedan más claros. También puedes simplificar el detalle.',
        warning: true,
        actions:
          params.detail_level !== 'amplio'
            ? [{ label: 'Usar zonas grandes', run: () => onChange({ detail_level: 'amplio' }) }]
            : [],
      })
    }

    if (analysis.dark_area_pct >= 18) {
      notices.push({
        id: 'dark',
        title: 'Hay muchas zonas oscuras',
        text: `Los detalles de las zonas oscuras pueden perderse. Prueba con una foto con más luz.${debug ? ` (${number(analysis.dark_area_pct)} % oscuro)` : ''}`,
        warning: true,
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
      title: 'Parte de la foto queda por fuera',
      text: `Para ajustarla a este tamaño recortamos cerca del ${number(lost * 100)} % de la foto. Revisa que lo importante quede dentro.${debug && canvas ? ' (proporción 4:5 o 5:4)' : ''}`,
      actions,
    })
  }

  if (preview) {
    const { region_count, readable_labels_pct } = preview.stats
    if (region_count > 650 || readable_labels_pct < 65) {
      const actions: Action[] = []
      const simpler = [...detailPresets(params.paper_format)]
        .reverse()
        .find((preset) => preset.num_colors < params.num_colors)
      if (simpler) {
        actions.push({
          label: `Usar nivel ${formatDetailLabel(simpler.detail_level).toLowerCase()}`,
          run: () => onChange({ ...simpler }),
        })
      } else if (params.detail_level !== 'amplio') {
        actions.push({
          label: 'Usar zonas grandes',
          run: () => onChange({ detail_level: 'amplio' }),
        })
      }
      notices.push({
        id: 'complexity',
        title: region_count > 650 ? 'La plantilla tiene muchos detalles' : 'Hay números difíciles de leer',
        text: `Simplificarla hará que sea más fácil de pintar.${debug ? ` ${number(region_count)} zonas, ${number(readable_labels_pct)} % legibles.` : ''}`,
        actions,
      })
    }
  }

  const visible = notices.filter((notice) => !dismissed.includes(notice.id))
  if (visible.length === 0) return null
  const current = Math.min(index, visible.length - 1)
  const notice = visible[current]

  return (
    <section className="studio-recommendations" aria-label="Avisos sobre tu foto">
      <div className="recommendations-header">
        <span className="recommendations-icon" aria-hidden="true">
          <Icon name="info" size={16} />
        </span>
        <h2>{notice.title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar este aviso"
          onClick={() => setDismissed((ids) => [...ids, notice.id])}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <p>{notice.text}</p>
      <div className="recommendation-actions">
        {(notice.actions ?? []).map((action) => (
          <button key={action.label} type="button" className="is-primary" disabled={busy} onClick={action.run}>
            {action.label}
          </button>
        ))}
        <button type="button" onClick={onChangePhoto}>
          Cambiar foto
        </button>
        <button type="button" disabled={busy} onClick={onAdjustCrop}>
          Ajustar encuadre
        </button>
      </div>
      {visible.length > 1 ? (
        <div className="recommendations-pager">
          <span className="tabular">
            Aviso {current + 1} de {visible.length}
          </span>
          <button type="button" onClick={() => setIndex((current + 1) % visible.length)}>
            Siguiente aviso
          </button>
        </div>
      ) : null}
    </section>
  )
}
