import type { StudioIntention } from '../../utils/studioModes'
import { Icon } from '../Icon'

type IntentionSwitchProps = {
  value: StudioIntention
  onChange: (value: StudioIntention) => void
  labelledBy: string
}

export function IntentionSwitch({ value, onChange, labelledBy }: IntentionSwitchProps) {
  return (
    <div className="kit-intention" role="group" aria-labelledby={labelledBy}>
      <button type="button" aria-pressed={value === 'self'} onClick={() => onChange('self')}>
        <Icon name="user" size={15} />
        Para mí
      </button>
      <button type="button" aria-pressed={value === 'gift'} onClick={() => onChange('gift')}>
        <Icon name="gift" size={15} />
        Es un regalo
      </button>
    </div>
  )
}
