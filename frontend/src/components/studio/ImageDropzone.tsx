import { useState } from 'react'
import type { DragEvent } from 'react'
import { Icon } from '../Icon'

type ImageDropzoneProps = {
  error: string | null
  busy: boolean
  onChoose: () => void
  onFile: (file: File) => void
}

export function ImageDropzone({ error, busy, onChoose, onFile }: ImageDropzoneProps) {
  const [dragging, setDragging] = useState(false)

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files[0]
    if (file) {
      onFile(file)
    }
  }

  return (
    <div className="studio-dropzone-card">
      <div
        className={`studio-dropzone${dragging ? ' is-dragging' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <button
          type="button"
          className="btn btn-primary studio-choose-photo"
          aria-describedby="studio-dropzone-hint"
          disabled={busy}
          onClick={onChoose}
        >
          <Icon name="upload" size={18} />
          {busy ? 'Abriendo tu foto…' : 'Elegir foto'}
        </button>
        <p id="studio-dropzone-hint" className="studio-dropzone-hint">
          <span className="studio-dropzone-drag">o arrastra tu foto aquí · </span>
          JPG o PNG
        </p>
      </div>
      {error ? <p className="error-banner" role="alert">{error}</p> : null}
    </div>
  )
}
