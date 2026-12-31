import { DEFAULT_STUDIO_PARAMS } from '../types/api'
import type {
  CropBox,
  DetailLevel,
  KitFinish,
  Orientation,
  PaletteStyle,
  PaperFormat,
  StudioParams,
} from '../types/api'

export type StudioOutput = 'digital' | 'kit'
export type DigitalSupport = 'paper' | 'canvas'
export type StudioModeId = 'digital-paper' | 'digital-canvas' | 'kit'
export type StudioIntention = 'self' | 'gift'

export type DetailPreset = {
  detail_level: DetailLevel
  num_colors: number
}

export const PAPER_DETAIL_PRESETS: DetailPreset[] = [
  { detail_level: 'amplio', num_colors: 12 },
  { detail_level: 'medio', num_colors: 18 },
  { detail_level: 'fino', num_colors: 24 },
]

export const CANVAS_DETAIL_PRESETS: DetailPreset[] = [
  { detail_level: 'amplio', num_colors: 24 },
  { detail_level: 'medio', num_colors: 36 },
  { detail_level: 'fino', num_colors: 48 },
]

export type ModeMemory = {
  paper_format: PaperFormat
  orientation: Orientation
  num_colors: number
  detail_level: DetailLevel
  min_region_mm2: number | null
  crop: CropBox | null
}

export type StudioSession = {
  output: StudioOutput
  digitalSupport: DigitalSupport
  kitFinish: KitFinish
  intention: StudioIntention
  digitalPaper: ModeMemory
  digitalCanvas: ModeMemory
  kit: ModeMemory
  palette_style: PaletteStyle
  enhance_faces: boolean
}

export const DEFAULT_PAPER_MEMORY: ModeMemory = {
  paper_format: 'A4',
  orientation: 'auto',
  num_colors: 18,
  detail_level: 'medio',
  min_region_mm2: null,
  crop: null,
}

export const DEFAULT_CANVAS_MEMORY: ModeMemory = {
  paper_format: '40x50',
  orientation: 'auto',
  num_colors: 24,
  detail_level: 'amplio',
  min_region_mm2: null,
  crop: null,
}

export const DEFAULT_STUDIO_SESSION: StudioSession = {
  output: 'digital',
  digitalSupport: 'paper',
  kitFinish: 'enrollado',
  intention: 'self',
  digitalPaper: { ...DEFAULT_PAPER_MEMORY },
  digitalCanvas: { ...DEFAULT_CANVAS_MEMORY },
  kit: { ...DEFAULT_CANVAS_MEMORY },
  palette_style: DEFAULT_STUDIO_PARAMS.palette_style,
  enhance_faces: DEFAULT_STUDIO_PARAMS.enhance_faces,
}

export function detailPresets(format: PaperFormat): DetailPreset[] {
  return isCanvasFormat(format) ? CANVAS_DETAIL_PRESETS : PAPER_DETAIL_PRESETS
}

export function isCanvasFormat(format: PaperFormat): format is '40x50' | '60x75' {
  return format === '40x50' || format === '60x75'
}

export function activeModeId(session: StudioSession): StudioModeId {
  if (session.output === 'kit') {
    return 'kit'
  }
  switch (session.digitalSupport) {
    case 'paper':
      return 'digital-paper'
    case 'canvas':
      return 'digital-canvas'
    default: {
      const exhaustive: never = session.digitalSupport
      return exhaustive
    }
  }
}

export function modeMemory(session: StudioSession, mode: StudioModeId): ModeMemory {
  switch (mode) {
    case 'digital-paper':
      return session.digitalPaper
    case 'digital-canvas':
      return session.digitalCanvas
    case 'kit':
      return session.kit
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

export function activeMemory(session: StudioSession): ModeMemory {
  return modeMemory(session, activeModeId(session))
}

function sameCrop(a: CropBox | null, b: CropBox | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

export function studioParamsEqual(a: StudioParams, b: StudioParams): boolean {
  return (
    a.paper_format === b.paper_format &&
    a.orientation === b.orientation &&
    a.num_colors === b.num_colors &&
    a.detail_level === b.detail_level &&
    a.min_region_mm2 === b.min_region_mm2 &&
    a.palette_style === b.palette_style &&
    a.enhance_faces === b.enhance_faces &&
    sameCrop(a.crop, b.crop)
  )
}

export function deriveStudioParams(session: StudioSession): StudioParams {
  const memory = activeMemory(session)
  const kit = session.output === 'kit'
  return {
    paper_format: memory.paper_format,
    orientation: memory.orientation,
    num_colors: memory.num_colors,
    detail_level: memory.detail_level,
    // El pedido del kit no guarda este ajuste.
    min_region_mm2: kit ? null : memory.min_region_mm2,
    palette_style: kit ? DEFAULT_STUDIO_PARAMS.palette_style : session.palette_style,
    enhance_faces: session.enhance_faces,
    crop: memory.crop,
  }
}

export function withModeMemory(
  session: StudioSession,
  mode: StudioModeId,
  memory: ModeMemory,
): StudioSession {
  switch (mode) {
    case 'digital-paper':
      return { ...session, digitalPaper: memory }
    case 'digital-canvas':
      return { ...session, digitalCanvas: memory }
    case 'kit':
      return { ...session, kit: memory }
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

export function patchActiveMemory(
  session: StudioSession,
  partial: Partial<ModeMemory>,
): StudioSession {
  const mode = activeModeId(session)
  const current = modeMemory(session, mode)
  return withModeMemory(session, mode, { ...current, ...partial })
}

export function clearAllCrops(session: StudioSession): StudioSession {
  return {
    ...session,
    digitalPaper: session.digitalPaper.crop
      ? { ...session.digitalPaper, crop: null }
      : session.digitalPaper,
    digitalCanvas: session.digitalCanvas.crop
      ? { ...session.digitalCanvas, crop: null }
      : session.digitalCanvas,
    kit: session.kit.crop ? { ...session.kit, crop: null } : session.kit,
  }
}

export function allowedKitFinish(format: PaperFormat, finish: KitFinish): KitFinish {
  if (format === '60x75') {
    return 'enrollado'
  }
  return finish
}
