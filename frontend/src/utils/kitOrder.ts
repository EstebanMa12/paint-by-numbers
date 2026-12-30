export const GIFT_MESSAGE_MAX = 300

export type KitOrderValues = {
  name: string
  email: string
  whatsapp: string
  city: string
  address: string
  recipientName: string
  recipientWhatsapp: string
  recipientCity: string
  recipientAddress: string
}

export type KitOrderField = keyof KitOrderValues | 'consent'
export type KitOrderErrors = Partial<Record<KitOrderField, string>>

export const EMPTY_KIT_ORDER: KitOrderValues = {
  name: '',
  email: '',
  whatsapp: '',
  city: '',
  address: '',
  recipientName: '',
  recipientWhatsapp: '',
  recipientCity: '',
  recipientAddress: '',
}

export type KitOrderDraft = {
  values: KitOrderValues
  giftMessage: string
  shipToRecipient: boolean
}

export const EMPTY_KIT_DRAFT: KitOrderDraft = {
  values: EMPTY_KIT_ORDER,
  giftMessage: '',
  shipToRecipient: false,
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/.test(value.trim())
}

/** Dígitos de un celular colombiano, sin el indicativo +57. */
export function whatsappDigits(value: string): string {
  const digits = value.replace(/\D/g, '')
  return digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits
}

export function isValidWhatsapp(value: string): boolean {
  return /^[\d\s()+-]+$/.test(value.trim()) && /^3\d{9}$/.test(whatsappDigits(value))
}

export function formatWhatsapp(value: string): string {
  const digits = whatsappDigits(value)
  return `+57 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`
}

const WHATSAPP_ERROR = 'Escribe un celular de 10 dígitos que empiece por 3, por ejemplo 300 123 4567.'

export function validateKitOrder(
  values: KitOrderValues,
  options: { shipToRecipient: boolean; consent: boolean },
): KitOrderErrors {
  const errors: KitOrderErrors = {}
  const filled = (field: keyof KitOrderValues) => values[field].trim().length > 0

  if (values.name.trim().length < 2) errors.name = 'Escribe tu nombre completo.'
  if (!filled('email')) errors.email = 'Escribe tu correo electrónico.'
  else if (!isValidEmail(values.email)) {
    errors.email = 'Revisa el correo. Debe verse como nombre@correo.com.'
  }
  if (!filled('whatsapp')) errors.whatsapp = 'Escribe tu número de WhatsApp.'
  else if (!isValidWhatsapp(values.whatsapp)) errors.whatsapp = WHATSAPP_ERROR
  if (!filled('city')) errors.city = 'Escribe tu ciudad.'
  if (!filled('address')) errors.address = 'Escribe tu dirección.'

  if (options.shipToRecipient) {
    if (values.recipientName.trim().length < 2) {
      errors.recipientName = 'Escribe el nombre de quien recibe el regalo.'
    }
    if (filled('recipientWhatsapp') && !isValidWhatsapp(values.recipientWhatsapp)) {
      errors.recipientWhatsapp = WHATSAPP_ERROR
    }
    if (!filled('recipientCity')) errors.recipientCity = 'Escribe la ciudad de entrega.'
    if (!filled('recipientAddress')) errors.recipientAddress = 'Escribe la dirección de entrega.'
  }

  if (!options.consent) {
    errors.consent = 'Debes autorizar el tratamiento de tus datos para enviar la solicitud.'
  }
  return errors
}
