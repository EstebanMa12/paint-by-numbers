import { useId, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { isAcceptedImage } from '../../utils/image'
import { Icon } from '../Icon'

type ImageDropzoneProps = {
  originalUrl: string | null
  fileName: string | null
  error: string | null
  preparing: boolean
  onFile: (file: File) => void
  onReject: (message: string) => void
}

const REJECT_MESSAGE = 'Solo se aceptan imágenes JPG o PNG.'

export function ImageDropzone({
  originalUrl,
  fileName,
  error,
  preparing,
  onFile,
  onReject,
}: ImageDropzoneProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [dimensions, setDimensions] = useState<{
    url: string
    width: number
    height: number
  } | null>(null)

  function takeFile(file: File | undefined) {
    if (!file) {
      return
    }
    if (!isAcceptedImage(file)) {
      onReject(REJECT_MESSAGE)
      return
    }
    onFile(file)
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    takeFile(event.target.files?.[0])
    event.target.value = ''
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    takeFile(event.dataTransfer.files[0])
  }

  return (
    <section className="studio-dropzone-card" aria-label="Tu foto">
      <div
        className={`studio-dropzone${dragging ? ' is-dragging' : ''}${originalUrl ? ' has-preview' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          id={inputId}
          className="studio-file-input"
          type="file"
          accept="image/jpeg,image/png"
          aria-label={originalUrl ? 'Cambiar foto' : 'Subir foto JPG o PNG'}
          onChange={handleInputChange}
        />
        {originalUrl ? (
          <>
            <img
              className="studio-dropzone-thumb"
              src={originalUrl}
              alt={fileName ? `Vista previa de ${fileName}` : 'Foto original'}
              onLoad={(event) => {
                setDimensions({
                  url: originalUrl,
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                })
              }}
            />
            <div className="studio-file-info">
              <p className="studio-file-name" title={fileName ?? undefined}>
                {fileName}
              </p>
              {dimensions?.url === originalUrl ? (
                <p className="studio-file-size tabular">
                  {dimensions.width} × {dimensions.height} px
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="studio-change-photo"
              onClick={() => inputRef.current?.click()}
            >
              Cambiar
            </button>
          </>
        ) : (
          <label htmlFor={inputId} className="studio-dropzone-empty">
            <span className="studio-upload-icon">
              <Icon name="upload" size={18} />
            </span>
            <strong>Elegir foto</strong>
            <span>JPG o PNG. También puedes arrastrarla aquí</span>
          </label>
        )}
      </div>
      {preparing ? (
        <p className="muted studio-small">Preparando una copia ligera para la vista previa…</p>
      ) : null}
      {error ? <p className="error-banner" role="alert">{error}</p> : null}
    </section>
  )
}
