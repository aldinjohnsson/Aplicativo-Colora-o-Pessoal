// src/components/admin/PendingImages.tsx
// Imagens anexadas a uma pendência: até 3 miniaturas + "Ver todas" que abre
// um modal com zoom, arrastar, navegação e download (mesma ideia da aba Fotos).
//
// Armazenamento: Google Drive (Drive > "MS Color IA" > "Pendências"), privado.
// Exibição via /photo-proxy autenticado (blob), como as fotos de referência.

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Paperclip, X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut,
  Download, Loader2, AlertCircle, Image as ImageIcon,
} from 'lucide-react'
import { adminService, PendingImage } from '../../lib/services'
import { driveStorage } from '../../lib/driveStorage'
import type { Theme } from '../../lib/theme'

const MAX_IMAGES = 12
const MAX_DIM = 2000
const COMPRESS_ABOVE = 1.5 * 1024 * 1024

// ─── Preparação do arquivo antes do upload ────────────────────────────────
// HEIC (iPhone) → JPEG, e redimensiona imagens grandes pra economizar espaço.
async function prepareFile(file: File): Promise<File> {
  let f = file
  const isHeic = /\.(heic|heif)$/i.test(f.name) || /image\/hei[cf]/i.test(f.type)
  if (isHeic) {
    const heic2any = (await import('heic2any')).default
    const out = await heic2any({ blob: f, toType: 'image/jpeg', quality: 0.85 })
    const blob = Array.isArray(out) ? out[0] : out
    f = new File([blob], (f.name.replace(/\.[a-zA-Z0-9]+$/, '') || 'foto') + '.jpg', { type: 'image/jpeg' })
  }
  if (f.size <= COMPRESS_ABOVE || f.type === 'image/gif' || !f.type.startsWith('image/')) return f
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_DIM / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * scale))
    const h = Math.max(1, Math.round(bmp.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return f
    ctx.drawImage(bmp, 0, 0, w, h)
    bmp.close?.()
    const blob: Blob | null = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85))
    if (!blob || blob.size >= f.size) return f
    return new File([blob], (f.name.replace(/\.[a-zA-Z0-9]+$/, '') || 'imagem') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return f
  }
}

// ─── Imagem privada do Drive → blob URL (com cache) ───────────────────────
const blobCache = new Map<string, string>()
const blobInflight = new Map<string, Promise<string>>()

function loadDriveBlobUrl(id: string): Promise<string> {
  const cached = blobCache.get(id)
  if (cached) return Promise.resolve(cached)
  let p = blobInflight.get(id)
  if (!p) {
    p = driveStorage.fetchPhotoBlob(id)
      .then(b => {
        const u = URL.createObjectURL(b)
        blobCache.set(id, u)
        return u
      })
      .finally(() => { blobInflight.delete(id) })
    blobInflight.set(id, p)
  }
  return p
}

function forgetBlobUrl(id: string) {
  const u = blobCache.get(id)
  if (u) { URL.revokeObjectURL(u); blobCache.delete(id) }
}

function useDriveImage(id: string | undefined) {
  const [state, setState] = useState<{ src?: string; error: boolean }>(
    () => ({ src: id ? blobCache.get(id) : undefined, error: false })
  )
  useEffect(() => {
    if (!id) { setState({ src: undefined, error: false }); return }
    const cached = blobCache.get(id)
    if (cached) { setState({ src: cached, error: false }); return }
    let alive = true
    setState({ src: undefined, error: false })
    loadDriveBlobUrl(id)
      .then(src => { if (alive) setState({ src, error: false }) })
      .catch(() => { if (alive) setState({ src: undefined, error: true }) })
    return () => { alive = false }
  }, [id])
  return state
}

function DriveThumb({ id, alt, className, draggable = false }: {
  id: string
  alt?: string
  className?: string
  draggable?: boolean
}) {
  const { src, error } = useDriveImage(id)
  if (src) return <img src={src} alt={alt || ''} draggable={draggable} className={className} />
  return (
    <div className={`${className || ''} flex items-center justify-center`} style={{ background: 'rgba(128,128,128,0.15)' }}>
      {error
        ? <AlertCircle className="h-4 w-4 opacity-60" />
        : <Loader2 className="h-4 w-4 animate-spin opacity-60" />}
    </div>
  )
}

// ─── Modal (lightbox) ─────────────────────────────────────────────────────
function PendingLightbox({ images, startIndex, onClose }: {
  images: PendingImage[]
  startIndex: number
  onClose: () => void
}) {
  const [index, setIndex] = useState(Math.min(startIndex, images.length - 1))
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ sx: number; sy: number; px: number; py: number; moved: boolean } | null>(null)
  const justDragged = useRef(false)

  const current = images[Math.min(index, images.length - 1)]
  const { src, error } = useDriveImage(current?.driveFileId)
  const loading = !src && !error

  const go = useCallback((d: number) => {
    setIndex(i => (i + d + images.length) % images.length)
  }, [images.length])

  const changeZoom = useCallback((fn: (z: number) => number) => {
    setZoom(z => Math.min(5, Math.max(1, +fn(z).toFixed(2))))
  }, [])

  // Troca de imagem: reseta zoom/posição
  useEffect(() => { setZoom(1); setPos({ x: 0, y: 0 }) }, [index])

  // Voltou pra 100%: centraliza
  useEffect(() => { if (zoom === 1) setPos({ x: 0, y: 0 }) }, [zoom])

  // Trava o scroll da página enquanto o modal está aberto
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // Atalhos de teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === '+' || e.key === '=') changeZoom(z => z + 0.5)
      else if (e.key === '-') changeZoom(z => z - 0.5)
      else if (e.key === '0') setZoom(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onClose, changeZoom])

  if (!current) return null

  const handleDownload = async () => {
    if (!src) return
    try {
      const b = await (await fetch(src)).blob()
      const href = URL.createObjectURL(b)
      const a = document.createElement('a')
      a.href = href
      a.download = current.name || 'imagem'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch {
      window.open(src, '_blank')
    }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    drag.current = { sx: e.clientX, sy: e.clientY, px: pos.x, py: pos.y, moved: false }
    setDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true
    if (zoom > 1) setPos({ x: d.px + dx, y: d.py + dy })
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    setDragging(false)
    if (!d) return
    if (d.moved) {
      justDragged.current = true
      setTimeout(() => { justDragged.current = false }, 0)
    }
    // Swipe horizontal (sem zoom) navega entre as imagens
    if (zoom === 1 && images.length > 1) {
      const dx = e.clientX - d.sx
      const dy = e.clientY - d.sy
      if (Math.abs(dx) > 60 && Math.abs(dy) < 80) go(dx < 0 ? 1 : -1)
    }
  }

  const btn = 'p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40'

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/95 flex flex-col select-none" role="dialog" aria-modal="true">
      {/* Barra superior */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-2 flex-shrink-0">
        <span className="text-sm text-white/80 font-medium min-w-[3rem]">{index + 1} / {images.length}</span>
        <div className="flex items-center gap-1">
          <button className={btn} onClick={() => changeZoom(z => z - 0.5)} disabled={zoom <= 1} title="Diminuir zoom (−)">
            <ZoomOut className="h-5 w-5" />
          </button>
          <button className="px-2 text-xs text-white/80 hover:text-white tabular-nums min-w-[3rem]" onClick={() => setZoom(1)} title="Voltar a 100% (0)">
            {Math.round(zoom * 100)}%
          </button>
          <button className={btn} onClick={() => changeZoom(z => z + 0.5)} disabled={zoom >= 5} title="Aumentar zoom (+)">
            <ZoomIn className="h-5 w-5" />
          </button>
          <button className={btn} onClick={handleDownload} disabled={!src} title="Baixar imagem">
            <Download className="h-5 w-5" />
          </button>
          <button className={btn} onClick={onClose} title="Fechar (Esc)">
            <X className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/* Área da imagem */}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden"
        style={{ touchAction: 'none', cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'default' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={e => changeZoom(z => z + (e.deltaY < 0 ? 0.25 : -0.25))}
        onClick={e => { if (e.target === e.currentTarget && !justDragged.current) onClose() }}
      >
        {loading && <Loader2 className="absolute h-10 w-10 text-white/70 animate-spin" />}
        {error && <p className="text-white/80 text-sm">Não foi possível carregar a imagem</p>}
        {src && (
          <img
            key={current.driveFileId}
            src={src}
            alt={current.name}
            draggable={false}
            onDoubleClick={() => (zoom > 1 ? setZoom(1) : setZoom(2.5))}
            className="max-w-full max-h-full object-contain"
            style={{
              transform: `translate(${pos.x}px, ${pos.y}px) scale(${zoom})`,
              transition: dragging ? 'none' : 'transform 0.15s ease-out',
            }}
          />
        )}

        {images.length > 1 && (
          <>
            <button
              className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/50 hover:bg-black/70 text-white"
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); go(-1) }}
              title="Anterior (←)"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/50 hover:bg-black/70 text-white"
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); go(1) }}
              title="Próxima (→)"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      {/* Tira de miniaturas */}
      {images.length > 1 && (
        <div className="flex gap-2 justify-center px-3 py-3 overflow-x-auto flex-shrink-0">
          {images.map((img, i) => (
            <button
              key={img.driveFileId}
              onClick={() => setIndex(i)}
              className="flex-shrink-0 rounded-md overflow-hidden"
              style={{
                width: 52, height: 52,
                outline: i === index ? '2px solid #f59e0b' : '2px solid transparent',
                opacity: i === index ? 1 : 0.6,
              }}
            >
              <DriveThumb id={img.driveFileId} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body
  )
}

// ─── Bloco de imagens da pendência ────────────────────────────────────────
export function PendingImages({ clientId, images, onChange, theme: t }: {
  clientId: string
  images: PendingImage[]
  onChange: (images: PendingImage[]) => void
  theme: Theme
}) {
  const [busy, setBusy] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const imagesRef = useRef(images)
  imagesRef.current = images
  const busyRef = useRef(false)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const addFiles = useCallback(async (files: File[]) => {
    if (busyRef.current) return
    const valid = files.filter(f => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    if (valid.length === 0) return
    const room = MAX_IMAGES - imagesRef.current.length
    if (room <= 0) { alert(`Limite de ${MAX_IMAGES} imagens por pendência.`); return }
    if (valid.length > room) alert(`Limite de ${MAX_IMAGES} imagens. Só as primeiras ${room} serão anexadas.`)

    busyRef.current = true
    setBusy(true)
    const uploaded: PendingImage[] = []
    try {
      for (const f of valid.slice(0, room)) {
        const prepared = await prepareFile(f)
        const res = await driveStorage.uploadPendingImage({ clientId, file: prepared })
        uploaded.push({
          driveFileId: res.driveFileId,
          name: f.name || prepared.name,
          size: prepared.size,
          type: prepared.type,
          added_at: new Date().toISOString(),
        })
      }
      const next = [...imagesRef.current, ...uploaded]
      await adminService.savePendingImages(clientId, next)
      onChangeRef.current(next)
    } catch (e: any) {
      // Desfaz o que já subiu pro Drive nesta rodada (best-effort)
      uploaded.forEach(u => driveStorage.deletePendingImage({ clientId, driveFileId: u.driveFileId }).catch(() => {}))
      alert('Não foi possível anexar a imagem: ' + (e?.message || 'erro desconhecido'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [clientId])

  const handleRemove = async (idx: number) => {
    if (busyRef.current) return
    const target = imagesRef.current[idx]
    if (!target || !window.confirm('Remover esta imagem da pendência?')) return
    busyRef.current = true
    setBusy(true)
    try {
      const next = imagesRef.current.filter((_, i) => i !== idx)
      await adminService.savePendingImages(clientId, next)
      onChangeRef.current(next)
      driveStorage.deletePendingImage({ clientId, driveFileId: target.driveFileId }).catch(() => {})
      forgetBlobUrl(target.driveFileId)
    } catch (e: any) {
      alert('Não foi possível remover: ' + (e?.message || 'erro desconhecido'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  // Colar print (Ctrl+V) em qualquer lugar do card da pendência
  useEffect(() => {
    const host = (rootRef.current?.closest('[data-pending-card]') as HTMLElement | null) ?? rootRef.current
    if (!host) return
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'))
      if (files.length === 0) return // texto: deixa colar normalmente
      e.preventDefault()
      addFiles(files)
    }
    host.addEventListener('paste', onPaste)
    return () => host.removeEventListener('paste', onPaste)
  }, [addFiles])

  const visible = images.slice(0, 3)
  const extra = images.length - 3

  return (
    <div
      ref={rootRef}
      className="mt-3"
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={e => {
        if (e.dataTransfer.files.length === 0) return
        e.preventDefault()
        addFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        className="hidden"
        onChange={e => {
          const files = Array.from(e.target.files || [])
          e.target.value = ''
          addFiles(files)
        }}
      />

      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: t.text3 }}>
          <ImageIcon className="h-3.5 w-3.5" /> Imagens{images.length > 0 ? ` (${images.length})` : ''}
        </span>
        <div className="flex items-center gap-3">
          {images.length > 3 && (
            <button
              type="button"
              onClick={() => setLightboxIndex(0)}
              className="text-xs font-semibold hover:underline"
              style={{ color: '#d97706' }}
            >
              Ver todas ({images.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy || images.length >= MAX_IMAGES}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-50"
            style={{ background: t.surface2, border: `1px solid ${t.border}`, color: t.text }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
            Anexar
          </button>
        </div>
      </div>

      {images.length === 0 ? (
        <p className="text-xs" style={{ color: t.text3 }}>
          Clique em Anexar, arraste ou cole um print (Ctrl+V).
        </p>
      ) : (
        <div className="flex gap-2 flex-wrap">
          {visible.map((img, i) => (
            <div key={img.driveFileId} className="relative group" style={{ width: 72, height: 72 }}>
              <button
                type="button"
                onClick={() => setLightboxIndex(i)}
                className="relative w-full h-full rounded-lg overflow-hidden block"
                style={{ border: `1px solid ${t.border}`, background: t.surface2 }}
                title={img.name}
              >
                <DriveThumb id={img.driveFileId} alt={img.name} className="w-full h-full object-cover" />
                {i === 2 && extra > 0 && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white text-sm font-bold">
                    +{extra}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleRemove(i)}
                disabled={busy}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity disabled:opacity-40"
                title="Remover imagem"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {lightboxIndex !== null && (
        <PendingLightbox
          images={images}
          startIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  )
}