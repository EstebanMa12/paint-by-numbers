import { useId } from 'react'
import type { EditHistory } from '../../hooks/useEditHistory'
import { Icon, type IconName } from '../Icon'

export type RegionEditTool = 'merge' | 'split' | 'recolor'

const TOOLS: RegionEditTool[] = ['merge', 'split', 'recolor']

function toolInfo(tool: RegionEditTool): { label: string; icon: IconName } {
  switch (tool) {
    case 'merge':
      return { label: 'Unir zonas', icon: 'merge' }
    case 'split':
      return { label: 'Dividir zona', icon: 'split' }
    case 'recolor':
      return { label: 'Cambiar color', icon: 'bucket' }
    default: {
      const exhaustive: never = tool
      return exhaustive
    }
  }
}

type RegionEditToolbarProps = {
  history: Pick<EditHistory<unknown>, 'canUndo' | 'canRedo' | 'undo' | 'redo'>
}

export function RegionEditToolbar({ history }: RegionEditToolbarProps) {
  const id = useId()
  return (
    <div className="region-edit" role="group" aria-labelledby={`${id}-title`}>
      <div className="region-edit-heading">
        <span id={`${id}-title`} className="region-edit-title">
          <Icon name="pencil" size={15} />
          Editar zonas
        </span>
        <span id={`${id}-soon`} className="region-edit-soon">
          Próximamente
        </span>
      </div>
      <div className="region-edit-tools">
        {TOOLS.map((tool) => {
          const { label, icon } = toolInfo(tool)
          return (
            <span key={tool} className="region-edit-tool" title={`${label}: Próximamente`}>
              <button type="button" disabled aria-describedby={`${id}-soon`}>
                <Icon name={icon} size={16} />
                <span>{label}</span>
              </button>
            </span>
          )
        })}
      </div>
      <div className="region-edit-history">
        <button
          type="button"
          className="icon-btn"
          aria-label="Deshacer"
          title="Deshacer (Ctrl+Z)"
          aria-keyshortcuts="Control+Z Meta+Z"
          disabled={!history.canUndo}
          onClick={history.undo}
        >
          <Icon name="undo" size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Rehacer"
          title="Rehacer (Ctrl+Shift+Z)"
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
          disabled={!history.canRedo}
          onClick={history.redo}
        >
          <Icon name="redo" size={16} />
        </button>
      </div>
    </div>
  )
}
