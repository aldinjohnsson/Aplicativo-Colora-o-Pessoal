// src/components/admin/StoreLinkSettings.tsx
// Modal: configura o banner "cupons / lojas" exibido no resultado de TODAS as clientes.
import React, { useEffect, useRef, useState } from 'react'
import { X, Save, Loader2, ShoppingBag, ExternalLink, ImagePlus, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'

const BUCKET = 'store-link-images'

export function StoreLinkSettings({ onClose }: { onClose: () => void }) {
  const [enabled, setEnabled] = useState(false)
  const [title, setTitle] = useState('Cupons de desconto nas principais lojas')
  const [subtitle, setSubtitle] = useState('')
  const [cta, setCta] = useState('Ver cupons')
  const [stores, setStores] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const dirty = () => setSaved(false)

  useEffect(() => {
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data } = await supabase
          .from('store_link_settings')
          .select('enabled, label, subtitle, cta_label, stores, image_url, image_layout, url')
          .eq('admin_id', user.id)
          .maybeSingle()
        if (data) {
          setEnabled(!!data.enabled)
          setTitle(data.label || '')
          setSubtitle(data.subtitle || '')
          setCta(data.cta_label || 'Ver cupons')
          setStores(data.stores || '')
          setImageUrl(data.image_url || '')
          setUrl(data.url || '')
        }
      }
      setLoading(false)
    })()
  }, [])

  const handleUpload = async (file: File) => {
    setError('')
    if (!file.type.startsWith('image/')) { setError('Escolha um arquivo de imagem.'); return }
    if (file.size > 3 * 1024 * 1024) { setError('Imagem muito grande (máx. 3 MB).'); return }
    setUploading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setError('Sessão expirada.'); setUploading(false); return }
    const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `${user.id}/banner-${Date.now()}.${ext}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: file.type })
    if (upErr) { setError(upErr.message); setUploading(false); return }
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path)
    setImageUrl(data.publicUrl)
    setUploading(false); dirty()
  }

  const handleSave = async () => {
    setError(''); setSaved(false)
    let finalUrl = url.trim()
    if (finalUrl && !/^https?:\/\//i.test(finalUrl)) finalUrl = 'https://' + finalUrl
    if (enabled && !finalUrl) { setError('Informe o link para ativar o banner.'); return }
    if (enabled && !title.trim()) { setError('Informe o título.'); return }
    if (finalUrl) { try { new URL(finalUrl) } catch { setError('Link inválido.'); return } }
    setSaving(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setError('Sessão expirada. Faça login novamente.'); setSaving(false); return }
    const { error: err } = await supabase.from('store_link_settings').upsert({
      admin_id: user.id,
      enabled,
      label: title.trim(),
      subtitle: subtitle.trim(),
      cta_label: cta.trim() || 'Ver cupons',
      stores: stores.split(',').map(s => s.trim()).filter(Boolean).join(', '),
      image_url: imageUrl,
      image_layout: 'square',
      url: finalUrl,
      updated_at: new Date().toISOString(),
    })
    setSaving(false)
    if (err) { setError(err.message); return }
    setUrl(finalUrl); setSaved(true)
  }

  const input = 'w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-400 text-sm'

  return (
    <div className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-pink-500" /> Banner de cupons / lojas
          </h3>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X className="h-5 w-5" /></button>
        </div>
        <p className="text-sm text-gray-500 mb-4">
          Aparece no resultado de <b>todas</b> as clientes, logo abaixo do arquivo principal.
        </p>

        {loading ? (
          <div className="py-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
        ) : (
          <div className="space-y-4">
            <label className="flex items-center justify-between p-3 rounded-xl border border-gray-200 cursor-pointer">
              <span className="text-sm font-medium text-gray-800">{enabled ? 'Exibindo para todas as clientes' : 'Oculto para todas as clientes'}</span>
              <input type="checkbox" checked={enabled} onChange={e => { setEnabled(e.target.checked); dirty() }} className="h-5 w-5 accent-pink-500" />
            </label>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Título</label>
              <input value={title} onChange={e => { setTitle(e.target.value); dirty() }} maxLength={80} className={input}
                placeholder="Cupons de desconto nas principais lojas" />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Subtítulo</label>
              <textarea value={subtitle} onChange={e => { setSubtitle(e.target.value); dirty() }} maxLength={160} rows={2} className={input}
                placeholder="Conheça os cupons que a Marilia preparou para você economizar nas compras." />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Lojas <span className="text-gray-400 font-normal">(separe por vírgula)</span></label>
              <input value={stores} onChange={e => { setStores(e.target.value); dirty() }} className={input}
                placeholder="Renner, Riachuelo, C&A" />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Imagem quadrada <span className="text-gray-400 font-normal">(opcional)</span></label>
              <p className="text-xs text-gray-400 mb-2">
                Aparece pequena e quadrada, à esquerda do texto. Sugestão: 400 × 400 px.
              </p>
              {imageUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50 flex justify-center">
                  <img src={imageUrl} alt="" className="h-28 w-28 object-cover" />
                  <button onClick={() => { setImageUrl(''); dirty() }} title="Remover imagem"
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-white/90 text-red-600 shadow">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button onClick={() => fileRef.current?.click()} disabled={uploading}
                  className="w-full flex items-center justify-center gap-2 py-5 rounded-xl border-2 border-dashed border-gray-300 text-sm text-gray-500 hover:border-pink-400 hover:text-pink-600">
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                  {uploading ? 'Enviando…' : 'Enviar imagem (ex.: logos das lojas) — máx. 3 MB'}
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f); e.target.value = '' }} />
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Texto do botão</label>
                <input value={cta} onChange={e => { setCta(e.target.value); dirty() }} maxLength={30} className={input} placeholder="Ver cupons" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Link de destino</label>
                <div className="relative">
                  <ExternalLink className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input value={url} onChange={e => { setUrl(e.target.value); dirty() }} className={input + ' pl-9'}
                    placeholder="https://sualoja.com.br" />
                </div>
              </div>
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}
            {saved && <p className="text-sm text-green-600">Salvo! Já vale para todas as clientes.</p>}

            <button onClick={handleSave} disabled={saving || uploading}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-white font-semibold bg-gradient-to-r from-pink-500 to-rose-400 disabled:opacity-60">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar
            </button>
          </div>
        )}
      </div>
    </div>
  )
}