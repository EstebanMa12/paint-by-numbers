import { describe, expect, it } from 'vitest'
import { canShowAssistantUrl, visibleAssistantUrl } from './publicAppUrl'

const PATH = '/p/UcDCHfE0'

describe('visibleAssistantUrl', () => {
  it('en desarrollo usa VITE_PUBLIC_APP_URL si está definida', () => {
    expect(
      visibleAssistantUrl(PATH, 'http://localhost:5173/p/UcDCHfE0', {
        production: false,
        publicBaseUrl: 'http://192.168.1.20:5173',
      }),
    ).toBe('http://192.168.1.20:5173/p/UcDCHfE0')
  })

  it('en desarrollo usa la URL del backend si no hay URL pública', () => {
    expect(
      visibleAssistantUrl(PATH, 'http://192.168.1.20:5173/p/UcDCHfE0', {
        production: false,
        publicBaseUrl: null,
      }),
    ).toBe('http://192.168.1.20:5173/p/UcDCHfE0')
  })

  it('nunca muestra localhost', () => {
    expect(
      visibleAssistantUrl(PATH, 'http://localhost:5173/p/UcDCHfE0', {
        production: false,
        publicBaseUrl: null,
      }),
    ).toBeNull()
    expect(
      visibleAssistantUrl(PATH, 'http://localhost:8000/p/UcDCHfE0', {
        production: true,
        origin: 'http://127.0.0.1:4173',
        publicBaseUrl: 'https://pintar.ejemplo.com',
      }),
    ).toBeNull()
  })

  it('en producción ignora VITE_PUBLIC_APP_URL y usa la URL del backend', () => {
    expect(
      visibleAssistantUrl(PATH, 'https://pintar.ejemplo.com/p/UcDCHfE0', {
        production: true,
        origin: 'https://otra.ejemplo.com',
        publicBaseUrl: 'https://build-time.ejemplo.com',
      }),
    ).toBe('https://pintar.ejemplo.com/p/UcDCHfE0')
  })

  it('en producción usa el origen actual si la URL del backend no se puede mostrar', () => {
    expect(
      visibleAssistantUrl(PATH, 'http://192.168.1.20:8000/p/UcDCHfE0', {
        production: true,
        origin: 'https://pintar.ejemplo.com',
        publicBaseUrl: 'https://build-time.ejemplo.com',
      }),
    ).toBe('https://pintar.ejemplo.com/p/UcDCHfE0')
  })

  it('en producción oculta direcciones IP', () => {
    expect(canShowAssistantUrl('http://192.168.1.20:5173/p/UcDCHfE0', true)).toBe(false)
    expect(
      visibleAssistantUrl(PATH, 'http://192.168.1.20:8000/p/UcDCHfE0', {
        production: true,
        origin: 'http://192.168.1.20:4173',
      }),
    ).toBeNull()
  })
})
