// src/components/client/ClientPortal.tsx
import React, { useState, useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import {
  Palette, Check, Lock, Clock, CheckCircle, X, Upload, Send,
  Camera, AlertCircle, FileText, ExternalLink, Download,
  ChevronLeft, ChevronRight, Play, Image as ImageIcon,
  CheckCircle2, ArrowRight, Loader2, ChevronDown, ChevronUp,
  Package, Sparkles, ShoppingBag, ZoomIn, ZoomOut, Mic, Pencil, Eye, FolderArchive,
} from 'lucide-react'
import JSZip from 'jszip'
import * as pdfjsLib from 'pdfjs-dist'
import { clientService, ClientPortalData } from '../../lib/services'
import { businessDaysUntil } from '../../lib/deadlineCalculator'
import { supabase } from '../../lib/supabase'
import { driveStorage } from '../../lib/driveStorage'
import { GeminiChat } from './GeminiChat'
import { LanguageProvider, useTranslation, useLanguage } from '../../lib/i18n'
import { getCountryOptions } from '../../lib/i18n/countries'
import { LanguageSwitcher } from './LanguageSwitcher'
import { clientThemeVars } from '../../lib/clientTheme'
import { useBatchUpload } from './UploadProgressModal'
import { fileId, compressForUpload } from '../../lib/photoUpload'

// pdf.js precisa de um worker rodando em background pra decodificar o PDF.
// Aponta pro worker no CDN, usando a MESMA versão instalada localmente —
// versões diferentes de worker/lib dão erro. A extensão do arquivo do
// worker muda conforme a major version do pacote: v3 e anteriores usam
// `.js`, v4+ passou a distribuir só `.mjs` (ESM). Detecta sozinho pra não
// depender de qual versão do pdfjs-dist está instalada no projeto (o admin
// já usa essa lib em outra feature — não force uma versão fixa aqui).
const PDFJS_WORKER_EXT = parseInt(pdfjsLib.version.split('.')[0], 10) >= 4 ? 'mjs' : 'js'
pdfjsLib.GlobalWorkerOptions.workerSrc =
  `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.${PDFJS_WORKER_EXT}`

// ── Tiny UI ──────────────────────────────────────────────────────────────────

const Btn = ({
  children, onClick, variant = 'primary', size = 'md',
  loading = false, disabled = false, className = '',
}: any) => {
  const v: any = {
    primary: 'bg-[var(--client-accent)] text-white hover:bg-[var(--client-accent-dark)]',
    outline: 'border border-gray-300 text-gray-700 hover:bg-gray-50',
    ghost: 'text-gray-600 hover:bg-gray-100',
  }
  const s: any = { sm: 'px-3 py-1.5 text-sm', md: 'px-5 py-2.5 text-sm', lg: 'px-6 py-3' }
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      className={`inline-flex items-center gap-2 rounded-xl font-medium transition-all
        disabled:opacity-50 disabled:cursor-not-allowed ${v[variant]} ${s[size]} ${className}`}
    >
      {loading && <div className="animate-spin h-4 w-4 border-2 border-current border-t-transparent rounded-full" />}
      {children}
    </button>
  )
}

// ── Portal root ──────────────────────────────────────────────────────────────

export function ClientPortal() {
  const { token } = useParams<{ token: string }>()
  const [data, setData] = useState<ClientPortalData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) { setError('invalid-token'); setLoading(false); return }
    let cancelled = false
    ;(async () => {
      // Checa o prazo ANTES de carregar o resto do portal — se venceu, nem
      // vale a pena buscar contrato/formulário/fotos. Se a checagem falhar
      // por qualquer motivo, segue o fluxo normal (não trava a cliente).
      const expiration = await clientService.checkExpiration(token)
      if (cancelled) return
      if (expiration?.expired) {
        setError('expired')
        setLoading(false)
        return
      }
      const d = await clientService.getPortalData(token)
      if (cancelled) return
      if (!d) setError('invalid-link')
      else setData(d)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [token])

  const reload = async () => {
    if (!token) return
    const d = await clientService.getPortalData(token)
    if (d) setData(d)
  }

  // idioma: prioriza o já salvo pro cliente (data.client.language), senão o
  // padrão do admin (data.admin_default_language) — ambos só existem depois
  // que o portal carrega, então o LanguageProvider fica por fora do
  // loading/error state também, pra já mostrar esses textos no idioma certo
  // assim que possível (localStorage resolve isso mesmo antes do fetch).
  return (
    <LanguageProvider
      persistKey={token}
      initialLanguage={data?.client?.language}
      fallbackLanguage={(data as any)?.admin_default_language}
      onLanguageChange={lang => token && clientService.updateClientLanguage(token, lang)}
    >
      <ClientPortalInner
        token={token}
        data={data}
        loading={loading}
        error={error}
        reload={reload}
      />
    </LanguageProvider>
  )
}

function ClientPortalInner({
  token, data, loading, error, reload,
}: {
  token?: string
  data: ClientPortalData | null
  loading: boolean
  error: string
  reload: () => Promise<void>
}) {
  const { t, language } = useTranslation()

  // Nota: a sincronização de "idioma resolvido -> banco" (pra cliente que
  // nunca clicou no seletor manualmente) agora é feita centralmente dentro
  // do próprio LanguageProvider — ver LanguageContext.tsx. Não precisa de
  // um efeito duplicado aqui.

  if (loading) return (
    <div className="min-h-screen bg-[var(--client-accent-soft)] flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[var(--client-accent)] mx-auto mb-3" />
        <p className="text-[var(--client-accent-dark)] text-sm">{t('portal.root.loading')}</p>
      </div>
    </div>
  )

  if (error === 'expired') {
    return (
      <div className="min-h-screen bg-[var(--client-accent-soft)] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-sm p-8 max-w-sm w-full text-center">
          <Clock className="h-12 w-12 text-amber-400 mx-auto mb-4" />
          <h2 className="font-semibold text-gray-900 mb-2">Prazo expirado</h2>
          <p className="text-sm text-gray-500">
            O prazo para realizar a análise expirou conforme o contrato.
            Entre em contato com a consultora para adquirir novamente a análise.
          </p>
        </div>
      </div>
    )
  }

  if (error || !data) {
    const errorMessage =
      error === 'invalid-token' ? t('portal.root.invalidTokenError')
      : error === 'invalid-link' ? t('portal.root.invalidLinkError')
      : t('portal.root.invalidLinkFallback')

    return (
      <div className="min-h-screen bg-[var(--client-accent-soft)] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-sm p-8 max-w-sm w-full text-center">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="font-semibold text-gray-900 mb-2">{t('portal.root.accessNotFoundTitle')}</h2>
          <p className="text-sm text-gray-500">{errorMessage}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[var(--client-bg)] via-[var(--client-bg-soft)] to-white" style={clientThemeVars(data.admin_theme) as React.CSSProperties}>
      {/* Header */}
      <header className="bg-white/80 backdrop-blur-sm border-b border-[var(--client-accent-border)] sticky top-0 z-30">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 bg-gradient-to-br from-[var(--client-accent-light)] to-[var(--client-accent)] rounded-lg flex items-center justify-center">
              <Palette className="h-4 w-4 text-white" />
            </div>
            <span className="font-semibold text-gray-800">IA Color</span>
          </div>
          <div className="flex items-center gap-3">
            <LanguageSwitcher variant="minimal" />
            <div className="text-right">
              <p className="text-sm font-medium text-gray-800">{data.client.full_name.split(' ')[0]}</p>
              {data.plan && <p className="text-xs text-gray-400">{data.plan.name}</p>}
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {data.client.status === 'awaiting_contract' && (
          <ContractStep token={token!} data={data} onDone={reload} />
        )}
        {data.client.status === 'awaiting_form' && (
          <FormAndPhotoFlow token={token!} data={data} onDone={reload} />
        )}
        {data.client.status === 'awaiting_photos' && (
          <PhotoStep token={token!} data={data} onDone={reload} />
        )}
        {data.client.status === 'photos_submitted' && (
          <ReviewScreen token={token!} data={data} onDone={reload} />
        )}
        {data.client.status === 'in_analysis' && (
          <AnalysisScreen data={data} />
        )}
        {/* Etapas internas anteriores ao parcial — cliente vê "Análise em andamento". */}
        {['preparing_materials', 'validating_materials', 'sending_dossier'].includes(data.client.status) && (
          <AnalysisScreen data={data} materialsBeingPrepared />
        )}
        {/* AGUARDANDO FOTO IA — etapa condicional. Aqui o resultado parcial
            já foi liberado pela admin e a cliente precisa enviar a foto pra
            simulação. Após enviar, vê tela de "verificando". */}
        {data.client.status === 'awaiting_ai_photo' && (
          <AiPhotoStep token={token!} data={data} onDone={reload} />
        )}
        {/* Etapas internas pós-foto-IA — cliente vê "Simulações em andamento"
            com o parcial liberado. O resultado FINAL só é liberado em
            'completed'. */}
        {['simulating', 'making_capillary_dossier', 'validating_capillary_dossier', 'sending_capillary_dossier'].includes(data.client.status) && (
          !!data.result
            ? <ResultScreen token={token!} data={data} simulatingMode />
            : <AnalysisScreen data={data} materialsBeingPrepared />
        )}
        {data.client.status === 'completed' && (
          <ResultScreen token={token!} data={data} />
        )}
      </div>
    </div>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Classifica um arquivo de resultado pelo nome (extensão). Usado pra separar
 *  PDFs, áudios e fotos em seções distintas na tela de Resultado. */
function getResultFileKind(fileName: string): 'pdf' | 'audio' | 'image' | 'other' {
  const ext = (fileName.split('.').pop() || '').toLowerCase()
  if (ext === 'pdf') return 'pdf'
  if (['mp3','wav','ogg','webm','m4a','aac','opus','oga','flac','mpga','mpeg'].includes(ext)) return 'audio'
  if (['jpg','jpeg','png','webp','heic','heif','gif','bmp'].includes(ext)) return 'image'
  return 'other'
}

/** Deriva um MIME de áudio específico a partir da extensão do arquivo.
 *  Necessário porque o /audio-proxy às vezes devolve Content-Type genérico
 *  (application/octet-stream) e o Chrome não toca um blob: URL sem um tipo
 *  de mídia reconhecido — o Safari "fareja" os bytes e toca mesmo assim. */
function audioMimeFromName(fileName: string): string {
  const ext = (fileName.split('.').pop() || '').toLowerCase()
  switch (ext) {
    case 'webm':            return 'audio/webm'
    case 'm4a':
    case 'mp4':             return 'audio/mp4'
    case 'aac':             return 'audio/aac'
    case 'mp3':
    case 'mpga':
    case 'mpeg':            return 'audio/mpeg'
    case 'ogg':
    case 'oga':
    case 'opus':            return 'audio/ogg'
    case 'wav':             return 'audio/wav'
    case 'flac':            return 'audio/flac'
    default:                return 'audio/mpeg'
  }
}

// ── Portal Audio Player ───────────────────────────────────────────────────────
//
// Faz fetch do áudio via proxy (Edge Function) e cria um blob: URL local antes
// de passar pro <audio>. Isso contorna dois problemas críticos no mobile:
//
//  1. iOS Safari e Chrome mobile não conseguem reproduzir áudio via URLs de
//     proxy customizadas que não suportam range requests (HTTP 206). A Edge
//     Function responde com 200, o que trava o player nativo no mobile.
//
//  2. Arquivos .webm gravados pelo admin não tocam no Safari em hipótese alguma
//     (o Safari não suporta o codec WebM/Opus). Com blob: URL o browser ainda
//     tenta decodificar, mas ao menos arquivos .m4a gravados no Safari admin
//     chegam com o tipo correto.
//
// Ao fazer fetch aqui e expor um blob: URL, o <audio> lê bytes locais — sem
// restrições de range request nem de CORS — e funciona em qualquer browser.

function PortalAudioPlayer({ audioSrc, fileName, className }: { audioSrc: string; fileName?: string; className?: string }) {
  const { t } = useTranslation()
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [loadErr, setLoadErr] = useState(false)
  // Fallback: se o fetch()+blob falhar (extensão/bloqueador, cache corrompido do
  // Chrome desktop, rede), deixamos o próprio <audio> streamar a URL do proxy.
  const [direct, setDirect] = useState(false)

  useEffect(() => {
    let cancelled = false
    let created: string | null = null
    setBlobUrl(null); setLoadErr(false); setDirect(false)

    const fetchBlob = async (attempt: number): Promise<Blob> => {
      // 1ª tentativa ignora o cache HTTP; as seguintes ainda mudam a URL
      // (cache-bust) pra descartar qualquer entrada ruim já gravada no Chrome.
      const sep = audioSrc.includes('?') ? '&' : '?'
      const url = attempt === 0 ? audioSrc : `${audioSrc}${sep}_t=${Date.now()}`
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.blob()
    }

    ;(async () => {
      let raw: Blob | null = null
      for (let attempt = 0; attempt < 2 && !raw; attempt++) {
        try { raw = await fetchBlob(attempt) } catch { /* tenta de novo / cai no fallback */ }
        if (cancelled) return
      }
      if (!raw) { setDirect(true); return }
      // Reembrulha os bytes forçando um MIME de áudio derivado da extensão.
      // Sem isso, quando o proxy devolve Content-Type genérico, o Chrome se
      // recusa a tocar o blob: URL (erro de decode); o Safari toca mesmo assim.
      const mime = fileName ? audioMimeFromName(fileName) : (raw.type || 'audio/mpeg')
      const typed = raw.type === mime ? raw : new Blob([raw], { type: mime })
      created = URL.createObjectURL(typed)
      setBlobUrl(created)
    })()

    return () => {
      cancelled = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [audioSrc, fileName])

  if (loadErr) return (
    <p className="text-xs text-red-400 py-2 flex items-center gap-1.5">
      <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" /> {t('portal.result.audioLoadError')}
    </p>
  )
  if (direct) return (
    <audio
      src={audioSrc}
      controls
      preload="metadata"
      onError={() => setLoadErr(true)}
      className={className ?? 'w-full rounded-xl'}
      style={{ colorScheme: 'light' }}
    />
  )
  if (!blobUrl) return (
    <div className="flex items-center gap-2 py-2">
      <div className="animate-spin h-3.5 w-3.5 border-2 border-violet-300 border-t-transparent rounded-full flex-shrink-0" />
      <span className="text-xs text-violet-400">{t('portal.result.audioLoading')}</span>
    </div>
  )
  return (
    <audio
      src={blobUrl}
      controls
      preload="metadata"
      className={className ?? 'w-full rounded-xl'}
      style={{ colorScheme: 'light' }}
    />
  )
}

// ── Step Header ──────────────────────────────────────────────────────────────

function StepHeader({ current, total, label }: { current: number; total: number; label: string }) {
  const { t } = useTranslation()
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm px-4 sm:px-6 py-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-medium text-gray-900">{label}</span>
        <span className="text-xs text-gray-400">{t('portal.common.stepOf', { current: String(current), total: String(total) })}</span>
      </div>
      <div className="flex gap-1.5">
        {Array.from({ length: total }).map((_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              i < current ? 'bg-[var(--client-accent-light)]' : i === current - 1 ? 'bg-[var(--client-accent-light)]' : 'bg-gray-200'
            }`}
          />
        ))}
      </div>
    </div>
  )
}

// ── Step 1: Contract ─────────────────────────────────────────────────────────

function ContractStep({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t, language } = useTranslation()
  const countryOptions = React.useMemo(() => getCountryOptions(language), [language])

  const [read, setRead] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [signing, setSigning] = useState(false)
  const [countryCode, setCountryCode] = useState(countryOptions[0]?.code || 'BR')
  const [clientIp, setClientIp] = useState<string>(t('portal.contract.fetchingIp'))
  const [signTime] = useState(() => new Date())
  const [scrollProgress, setScrollProgress] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Busca o IP real do cliente ao montar o componente
  useEffect(() => {
    fetch('https://api.ipify.org?format=json')
      .then(r => r.json())
      .then(d => setClientIp(d.ip || t('portal.contract.ipUnavailable')))
      .catch(() => setClientIp(t('portal.contract.ipUnavailable')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Verifica se o contrato é curto o suficiente para não precisar de scroll
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    // Se não há scroll (conteúdo cabe na área), marca como lido automaticamente
    if (el.scrollHeight <= el.clientHeight + 10) {
      setRead(true)
      setScrollProgress(100)
    }
  }, [data.contract])

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    const total = el.scrollHeight - el.clientHeight
    if (total <= 0) { setRead(true); setScrollProgress(100); return }
    const pct = Math.round((el.scrollTop / total) * 100)
    setScrollProgress(pct)
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 50) setRead(true)
  }

  // Guardamos o NOME do país (não o código) no cadastro do cliente e no PDF
  // do contrato — mesmo formato que já era usado antes, só que agora o nome
  // é resolvido no idioma que a cliente está usando no momento da assinatura.
  const countryName = countryOptions.find(c => c.code === countryCode)?.name || countryCode

  const handleSign = async () => {
    if (!agreed) return
    setSigning(true)
    try {
      await clientService.signContract(token, {
        country: countryName,
        ip: clientIp,
        signedAt: new Date().toISOString(),
      })
      onDone()
    } catch (e: any) { alert(e.message) } finally { setSigning(false) }
  }

  const contract = data.contract

  const formattedDate = signTime.toLocaleDateString(language, {
    day: '2-digit', month: '2-digit', year: 'numeric',
  })
  const formattedTime = signTime.toLocaleTimeString(language, {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })

  return (
    <div className="space-y-4">
      <StepHeader current={1} total={3} label={t('portal.contract.stepLabel')} />

      {/* ── Banner de metadados (IP / Data / Hora) ── */}
      <div className="bg-gray-50 border border-gray-200 rounded-2xl px-4 py-3 space-y-1.5">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
          {t('portal.contract.accessLog')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-xs text-gray-700">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--client-accent-light)] flex-shrink-0" />
            <span><strong>{t('portal.contract.ip')}:</strong> {clientIp}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--client-accent-light)] flex-shrink-0" />
            <span><strong>{t('portal.contract.date')}:</strong> {formattedDate}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--client-accent-light)] flex-shrink-0" />
            <span><strong>{t('portal.contract.time')}:</strong> {formattedTime}</span>
          </span>
        </div>
        <p className="text-[10px] text-gray-400 pt-0.5">
          {t('portal.contract.recordNote')}
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Header com barra de progresso de leitura */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-gray-100">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold text-gray-900">{t('portal.contract.readContract')}</h2>
            {!read && (
              <span className="text-xs font-bold text-amber-700 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-full">
                {t('portal.contract.percentRead', { percent: scrollProgress })}
              </span>
            )}
            {read && (
              <span className="text-xs font-semibold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                <Check className="h-3 w-3" /> {t('portal.contract.readDone')}
              </span>
            )}
          </div>
          {/* Barra de progresso de leitura — mais alta pra ficar visível */}
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${read ? 'bg-green-400' : 'bg-amber-400'}`}
              style={{ width: `${scrollProgress}%` }}
            />
          </div>
          {/* Aviso prominente — só aparece enquanto não terminou de ler */}
          {!read && (
            <div className="mt-3 flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
              <AlertCircle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-900 leading-snug">
                <span className="font-semibold">{t('portal.contract.scrollWarningBold')}</span> {t('portal.contract.scrollWarningRest')}
              </p>
            </div>
          )}
        </div>

        {/* Área de conteúdo do contrato */}
        <div className="relative">
          <div
            ref={scrollRef}
            className="px-4 sm:px-6 py-4 sm:py-5 max-h-72 overflow-y-auto text-sm text-gray-700 space-y-4 leading-relaxed"
            onScroll={handleScroll}
          >
            <h3 className="font-bold text-base text-gray-800">{contract?.title || t('portal.contract.defaultTitle')}</h3>
            {contract?.sections?.length === 0 && (
              <p className="text-gray-400 text-center py-8">{t('portal.contract.noClauses')}</p>
            )}
            {contract?.sections?.map(s => (
              <div key={s.id}>
                <h4 className="font-semibold text-gray-800 mb-1.5">{s.title}</h4>
                <p className="whitespace-pre-wrap">{s.content}</p>
              </div>
            ))}
          </div>

          {/* Overlay gradiente quando não leu até o final */}
          {!read && scrollProgress < 80 && (
            <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-white to-transparent" />
          )}
        </div>

        {/* Indicador de "continue rolando" flutuante */}
        {!read && (
          <div className="flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-50 border-t border-amber-100">
            <div className="flex flex-col items-center animate-bounce">
              <ChevronDown className="h-3.5 w-3.5 text-amber-500" />
              <ChevronDown className="h-3.5 w-3.5 text-amber-300 -mt-2" />
            </div>
            <p className="text-xs font-semibold text-amber-700">
              {t('portal.contract.continueScrolling')}
            </p>
            <div className="flex flex-col items-center animate-bounce">
              <ChevronDown className="h-3.5 w-3.5 text-amber-500" />
              <ChevronDown className="h-3.5 w-3.5 text-amber-300 -mt-2" />
            </div>
          </div>
        )}

        <div className="px-4 sm:px-6 py-4 sm:py-5 border-t border-gray-100 space-y-4">
          {/* Campo de País */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              {t('portal.contract.countryLabel')}
            </label>
            <select
              value={countryCode}
              onChange={e => setCountryCode(e.target.value)}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[var(--client-accent-light)] focus:border-transparent bg-white"
            >
              {countryOptions.map(c => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
          </div>

          {/* Checkbox — bloqueado até ler */}
          <label className={`flex items-start gap-2.5 ${read ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}>
            <input
              type="checkbox"
              checked={agreed}
              onChange={e => read && setAgreed(e.target.checked)}
              disabled={!read}
              className="mt-0.5 w-4 h-4 accent-[var(--client-accent)]"
            />
            <span className="text-sm text-gray-700">{t('portal.contract.agreeLabel')}</span>
          </label>

          {/* Botão de assinar — estado visual claro */}
          {!read ? (
            <div className="w-full flex flex-col items-center justify-center gap-1 py-3.5 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-800 cursor-not-allowed select-none">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4" />
                <span className="font-semibold text-sm">{t('portal.contract.lockedTitle')}</span>
              </div>
              <p className="text-xs text-amber-700">
                {t('portal.contract.lockedNote', { percent: scrollProgress })}
              </p>
            </div>
          ) : (
            <Btn onClick={handleSign} disabled={!agreed} loading={signing} className="w-full">
              <Check className="h-4 w-4" /> {t('portal.contract.signButton')}
            </Btn>
          )}

          {read && !agreed && (
            <p className="text-xs text-gray-400 text-center">
              {t('portal.contract.confirmNote')}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

// ── NOVO: Fluxo combinado Form + Photos quando ambos são rejeitados ─────────

function FormAndPhotoFlow({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t } = useTranslation()
  const hasFormRejection   = !!data.client.form_rejection_reason
  const hasPhotosRejection = !!data.client.photos_rejection_reason
  const hasExistingPhotos  = (data.photos || []).length > 0

  // Mostra abas quando:
  // 1. Já há fotos (cliente precisa ver/gerenciar)
  // 2. OU o formulário foi rejeitado (cliente já estava além desta etapa e
  //    pode precisar adicionar/editar fotos mesmo que ainda não apareçam)
  const showTabLayout = hasExistingPhotos || hasFormRejection

  const [activeTab, setActiveTab] = useState<'form' | 'photos'>('form')

  if (!showTabLayout) {
    // Primeira vez, sem rejeição → apenas o formulário
    return <FormStep token={token} data={data} onDone={onDone} />
  }

  // Tem fotos → formulário + aba de fotos editável
  // submitForm já move para photos_submitted quando há fotos (ver services.ts)
  // então ao confirmar o form chamamos onDone direto
  return (
    <div className="space-y-4">
      <StepHeader current={2} total={3} label={hasFormRejection ? t('portal.formPhotoFlow.adjustmentsTitle') : t('portal.form.stepLabel')} />

      {(hasFormRejection || hasPhotosRejection) && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
          <div className="flex gap-3 items-start">
            <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-amber-800">{t('portal.formPhotoFlow.adjustmentsRequested')}</p>
              {hasFormRejection && hasPhotosRejection ? (
                <div className="mt-1 space-y-2">
                  <p className="text-sm text-amber-700">
                    <span className="font-medium">{t('portal.form.stepLabel')}:</span>{' '}
                    <span className="whitespace-pre-wrap">{data.client.form_rejection_reason}</span>
                  </p>
                  <p className="text-sm text-amber-700">
                    <span className="font-medium">{t('portal.photoStep.stepLabel') || 'Fotos'}:</span>{' '}
                    <span className="whitespace-pre-wrap">{data.client.photos_rejection_reason}</span>
                  </p>
                </div>
              ) : (
                <p className="text-sm text-amber-700 mt-0.5 whitespace-pre-wrap">
                  {hasFormRejection ? data.client.form_rejection_reason : data.client.photos_rejection_reason}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Tabs */}
        <div className="flex border-b border-gray-200">
          <button
            onClick={() => setActiveTab('form')}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              activeTab === 'form'
                ? 'text-[var(--client-accent-dark)] border-b-2 border-[var(--client-accent)] bg-[var(--client-accent-soft)]/40'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <FileText className="h-4 w-4" />
              {t('portal.formPhotoFlow.formTab')}
              {hasFormRejection && <div className="w-2 h-2 bg-amber-400 rounded-full" />}
            </div>
          </button>
          <button
            onClick={() => setActiveTab('photos')}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              activeTab === 'photos'
                ? 'text-[var(--client-accent-dark)] border-b-2 border-[var(--client-accent)] bg-[var(--client-accent-soft)]/40'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <Camera className="h-4 w-4" />
              {t('portal.formPhotoFlow.photosTab')}
              {hasPhotosRejection && <div className="w-2 h-2 bg-amber-400 rounded-full" />}
            </div>
          </button>
        </div>

        {activeTab === 'form' ? (
          <FormStepContent token={token} data={data} onDone={onDone} />
        ) : (
          <PhotoStepContent
            token={token}
            data={data}
            onDone={onDone}
            showBackButton
            onBack={() => setActiveTab('form')}
          />
        )}
      </div>
    </div>
  )
}

// ── Step 2: Form (conteúdo reutilizável) ─────────────────────────────────────

function FormStep({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="space-y-4">
      <StepHeader current={2} total={3} label={t('portal.form.stepLabel')} />

      {data.client.form_rejection_reason && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex gap-3 items-start">
          <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-semibold text-amber-800">{t('portal.form.adjustmentRequested')}</p>
            <p className="text-sm text-amber-700 mt-0.5 whitespace-pre-wrap">{data.client.form_rejection_reason}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <FormStepContent token={token} data={data} onDone={onDone} />
      </div>
    </div>
  )
}

function FormStepContent({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t } = useTranslation()
  const form = data.form
  const fields = form?.fields || []
  const savedData = data.form_submission?.form_data || {}
  const [formData, setFormData] = useState<Record<string, any>>(savedData)
  const [submitting, setSubmitting] = useState(false)

  const handleChange = (id: string, value: any) => setFormData(prev => ({ ...prev, [id]: value }))

  const handleSubmit = async () => {
    const missing = fields.filter(f => {
      if (!f.required) return false
      if (f.type === 'image') return !(Array.isArray(formData[f.id]) && formData[f.id].length > 0)
      return !formData[f.id]
    }).map(f => f.label)

    // Valida campos de observação condicional obrigatórios
    fields.forEach(f => {
      if (
        (f as any).conditionalTrigger &&
        (f as any).conditionalRequired &&
        formData[f.id] === (f as any).conditionalTrigger &&
        !String(formData[`${f.id}__obs`] || '').trim()
      ) {
        missing.push((f as any).conditionalLabel || t('portal.form.observationLabel'))
      }
    })

    if (missing.length > 0) {
      alert(t('portal.form.missingFieldsAlert', { list: missing.join('\n• ') }))
      return
    }
    setSubmitting(true)
    try {
      await clientService.submitForm(token, formData)
      onDone()
    } catch (e: any) { alert(e.message) } finally { setSubmitting(false) }
  }

  return (
    <>
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-gray-100">
        <h2 className="font-semibold text-gray-900">{form?.title || t('portal.form.defaultTitle')}</h2>
        {form?.description && <p className="text-sm text-gray-500 mt-0.5">{form.description}</p>}
      </div>

      <div className="px-4 sm:px-6 py-4 sm:py-5 space-y-5">
        {fields.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-8">{t('portal.form.noFields')}</p>
        ) : (
          fields.map(f => (
            <div key={f.id}>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                {f.label} {f.required && <span className="text-red-500">*</span>}
              </label>
              {f.type === 'text' && (
                <input value={formData[f.id] || ''} onChange={e => handleChange(f.id, e.target.value)} placeholder={f.placeholder} className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--client-accent-light)]" />
              )}
              {f.type === 'textarea' && (
                <textarea value={formData[f.id] || ''} onChange={e => handleChange(f.id, e.target.value)} placeholder={f.placeholder} rows={4} className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--client-accent-light)] resize-none" />
              )}
              {f.type === 'select' && (
                <select value={formData[f.id] || ''} onChange={e => handleChange(f.id, e.target.value)} className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--client-accent-light)]">
                  <option value="">{t('portal.form.selectPlaceholder')}</option>
                  {(f.options || []).map((opt, i) => <option key={i} value={opt}>{opt}</option>)}
                </select>
              )}
              {f.type === 'radio' && (
                <div className="space-y-2">
                  {(f.options || []).map((opt, i) => (
                    <label key={i} className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name={f.id} value={opt} checked={formData[f.id] === opt} onChange={e => handleChange(f.id, e.target.value)} className="w-4 h-4 accent-[var(--client-accent)]" />
                      <span className="text-sm text-gray-700">{opt}</span>
                    </label>
                  ))}
                  {/* Campo condicional de observação */}
                  {(f as any).conditionalTrigger && formData[f.id] === (f as any).conditionalTrigger && (
                    <div className="mt-2 pl-5 border-l-2 border-[var(--client-accent-light)]">
                      <label className="block text-sm font-medium text-gray-700 mb-1.5">
                        {(f as any).conditionalLabel || t('portal.form.observationLabel')}
                        {(f as any).conditionalRequired && <span className="text-red-500 ml-1">*</span>}
                      </label>
                      <textarea
                        value={formData[`${f.id}__obs`] || ''}
                        onChange={e => handleChange(`${f.id}__obs`, e.target.value)}
                        placeholder={t('portal.form.observationPlaceholder')}
                        rows={3}
                        className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--client-accent-light)] resize-none"
                      />
                    </div>
                  )}
                </div>
              )}
              {f.type === 'checkbox' && (
                <div className="space-y-2">
                  {(f.options || []).map((opt, i) => (
                    <label key={i} className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={(formData[f.id] || []).includes(opt)} onChange={e => {
                        const arr = formData[f.id] || []
                        handleChange(f.id, e.target.checked ? [...arr, opt] : arr.filter((x: string) => x !== opt))
                      }} className="w-4 h-4 accent-[var(--client-accent)]" />
                      <span className="text-sm text-gray-700">{opt}</span>
                    </label>
                  ))}
                </div>
              )}
              {f.type === 'image' && (
                <ImageUploadFormField
                  field={f}
                  token={token}
                  clientId={data.client.id}
                  value={formData[f.id] || []}
                  onChange={imgs => setFormData(prev => ({
                    ...prev,
                    [f.id]: typeof imgs === 'function' ? imgs(prev[f.id] || []) : imgs,
                  }))}
                />
              )}
            </div>
          ))
        )}
      </div>

      <div className="px-4 sm:px-6 py-4 sm:py-5 border-t border-gray-100">
        <Btn onClick={handleSubmit} loading={submitting} className="w-full">
          <Send className="h-4 w-4" /> {t('portal.form.submit')}
        </Btn>
      </div>
    </>
  )
}

// ── Image upload field (inside form) ────────────────────────────────────────

interface FormImage {
  storagePath: string
  url: string
}

function ImageUploadFormField({
  field,
  token,
  clientId,
  value,
  onChange,
}: {
  field: any
  token: string
  clientId: string
  value: FormImage[]
  // Aceita updater funcional (prev => next) além do valor direto — necessário
  // pra que remover + adicionar em sequência não sofra com closure stale
  // (a segunda ação enxergar o `value` antigo e desfazer a primeira).
  onChange: (imgs: FormImage[] | ((prev: FormImage[]) => FormImage[])) => void
}) {
  const { t } = useTranslation()
  const maxImages: number = field.maxImages ?? 1
  const [uploading, setUploading] = useState(false)
  const [removing, setRemoving] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')

  const isFull = value.length >= maxImages

  const handleAdd = async (files: FileList | null) => {
    if (!files) return
    const toAdd = Array.from(files).slice(0, maxImages - value.length)
    if (toAdd.length === 0) {
      setError(t('portal.imageUpload.limitReached', { count: maxImages, max: maxImages }))
      return
    }
    setError('')
    setUploading(true)
    try {
      const uploaded: FormImage[] = []
      for (const file of toAdd) {
        const processed = await processImage(file)
        // Upload via Edge Function drive/upload → arquivo vai pro Drive da admin
        const result = await driveStorage.uploadPhoto({
          portalToken: token,
          file: processed,
          categoryId: null,
          kind: 'form_image',
        })
        // Reaproveitamos `storagePath` pra guardar o drive_file_id
        // (mantém o tipo intacto e o resto do código continua funcionando)
        uploaded.push({ storagePath: result.driveFileId, url: result.url })
      }
      onChange(prev => [...prev, ...uploaded])
    } catch (e: any) {
      setError(t('portal.imageUpload.uploadError', { error: e.message }))
    } finally {
      setUploading(false)
    }
  }

  const handleRemove = async (idx: number) => {
    const img = value[idx]
    setRemoving(s => new Set([...s, img.storagePath]))
    // Drive: o cleanup automático apaga junto com a pasta do cliente em 21d
    //        (após análise entregue). Não removemos imediatamente do Drive.
    // Legado: se o storagePath é caminho do bucket antigo (contém '/'), remove
    if (img.storagePath.includes('/')) {
      try { await supabase.storage.from('client-photos').remove([img.storagePath]) } catch {}
    }
    onChange(prev => prev.filter((_, i) => i !== idx))
    setRemoving(s => { const n = new Set(s); n.delete(img.storagePath); return n })
  }

  return (
    <div className="space-y-3">
      {field.imageInstructions && (
        <p className="text-xs text-gray-500 leading-relaxed">{field.imageInstructions}</p>
      )}

      {/* Grid of already-uploaded images + add-more slot */}
      {value.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {value.map((img, idx) => (
            <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
              <img src={img.url} alt="" className="w-full h-full object-cover" />
              <button
                onClick={() => handleRemove(idx)}
                disabled={removing.has(img.storagePath)}
                className="absolute top-1 right-1 w-6 h-6 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow-sm transition-colors disabled:opacity-50"
              >
                {removing.has(img.storagePath)
                  ? <div className="animate-spin h-3 w-3 border border-white border-t-transparent rounded-full" />
                  : <X className="h-3 w-3" />}
              </button>
            </div>
          ))}

          {/* Slot para adicionar mais fotos */}
          {!isFull && !uploading && (
            <label className="aspect-square rounded-xl border-2 border-dashed border-gray-200 hover:border-[var(--client-accent-light)] hover:bg-[var(--client-accent-soft)]/40 flex flex-col items-center justify-center cursor-pointer transition-colors gap-1">
              <input
                type="file" multiple accept="image/*,image/heic,image/heif" className="hidden"
                onChange={e => handleAdd(e.target.files)}
              />
              <Camera className="h-5 w-5 text-gray-300" />
              <span className="text-[10px] text-gray-400">
                {t('portal.imageUpload.remaining', { count: maxImages - value.length })}
              </span>
            </label>
          )}

          {/* Spinner inline quando está enviando e já tem fotos */}
          {uploading && (
            <div className="aspect-square rounded-xl border-2 border-dashed border-[var(--client-accent-soft2)] bg-[var(--client-accent-soft)]/60 flex items-center justify-center">
              <div className="animate-spin h-5 w-5 border-2 border-[var(--client-accent-light)] border-t-transparent rounded-full" />
            </div>
          )}
        </div>
      )}

      {/* Drop zone — só aparece quando não há nenhuma foto ainda */}
      {value.length === 0 && (
        <label className={`block rounded-2xl cursor-pointer transition-all ${
          uploading
            ? 'bg-[var(--client-accent-soft)]/60 border-2 border-[var(--client-accent-soft2)] pointer-events-none'
            : 'border-2 border-dashed border-gray-200 hover:border-[var(--client-accent-light)] hover:bg-[var(--client-accent-soft)]/40 active:scale-[0.99]'
        }`}>
          <input
            type="file" multiple accept="image/*,image/heic,image/heif" className="hidden"
            onChange={e => handleAdd(e.target.files)} disabled={uploading}
          />
          <div className="px-6 py-8 text-center">
            {uploading ? (
              <div className="animate-spin h-8 w-8 border-2 border-[var(--client-accent-light)] border-t-transparent rounded-full mx-auto" />
            ) : (
              <>
                <div className="w-10 h-10 bg-[var(--client-accent-soft)] rounded-full flex items-center justify-center mx-auto mb-2">
                  <Camera className="h-5 w-5 text-[var(--client-accent-light)]" />
                </div>
                <p className="text-sm font-medium text-gray-700 mb-0.5">{t('portal.imageUpload.tapToAddPhotos')}</p>
                <p className="text-xs text-gray-400">
                  {t('portal.imageUpload.formatsHint', { count: maxImages, max: maxImages })}
                </p>
              </>
            )}
          </div>
        </label>
      )}

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 rounded-xl px-3 py-2">
          <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
          {error}
        </div>
      )}

      {value.length > 0 && (
        <div className="flex items-center gap-2 bg-green-50 rounded-xl px-3 py-2 border border-green-100">
          <CheckCircle2 className="h-4 w-4 text-green-500 flex-shrink-0" />
          <p className="text-sm text-green-700">
            {t('portal.imageUpload.photosAdded', { count: value.length })}
          </p>
        </div>
      )}
    </div>
  )
}

// ── Step 3: Photos ───────────────────────────────────────────────────────────

interface InstructionItem {
  id: string
  type: 'text' | 'video' | 'image' | 'pdf' | 'link' | 'example' | 'checklist_i18n'
  content: string
  /** Só em type 'checklist_i18n': traduções do checklist por idioma base (en, es, fr, it, de), alinhadas por posição. */
  translations?: Record<string, string[]>
  imageUrl?: string
  storagePath?: string
  fileName?: string
  linkLabel?: string
}

interface PhotoCategory {
  id: string
  title: string
  description?: string
  max_photos: number
  instruction_items?: InstructionItem[]
  /** Checklist do carrossel exibido ANTES da cliente escolher a foto (opcional). */
  checklist_items?: string[] | null
  is_ai_simulation?: boolean
  // legacy fields
  video_url?: string
  instructions?: string[]
}

interface ExistingPhoto {
  id: string
  url: string
  photo_name: string
  category_id: string | null
}

/** Normalise legacy video_url + instructions[] to unified InstructionItem[] */
function normalizeInstructions(cat: PhotoCategory): InstructionItem[] {
  if (cat.instruction_items && cat.instruction_items.length > 0) return cat.instruction_items
  const result: InstructionItem[] = []
  if (cat.video_url) result.push({ id: 'v0', type: 'video', content: cat.video_url })
  if (cat.instructions) {
    cat.instructions.forEach((text, i) => {
      if (text?.trim()) result.push({ id: `t${i}`, type: 'text', content: text })
    })
  }
  return result
}

function getYouTubeEmbed(url: string): string | null {
  const match = url.match(/(?:youtu\.be\/|watch\?v=|embed\/)([^#&?]{11})/)
  return match ? `https://www.youtube.com/embed/${match[1]}?rel=0&modestbranding=1` : null
}

async function processImage(file: File): Promise<File> {
  // Só arquivos grandes (≥10MB) são reduzidos aqui, ao adicionar. O restante
  // é otimizado na hora do envio (photoUpload.compressForUpload). Usa
  // createImageBitmap (bem mais leve na memória do celular que FileReader+Image).
  return compressForUpload(file, { maxDim: 3000, quality: 0.85, skipBelowBytes: 10 * 1024 * 1024 })
}

// ── PDF instruction (visualizador + tela cheia) ──────────────────────────────

function PdfInstruction({ item }: { item: InstructionItem }) {
  const { t } = useTranslation()
  const [fullscreen, setFullscreen] = useState(false)
  const src = item.imageUrl || item.content
  if (!src) return null
  const label = item.fileName || 'PDF'
  // Google Docs Viewer: renderiza o PDF AJUSTADO À LARGURA, inclusive no mobile
  // (o visualizador nativo via <object> não ajusta o tamanho no celular).
  // Requer URL pública — PDFs enviados ficam em bucket público; links colados
  // precisam ser de acesso público.
  const viewerUrl = `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(src)}`

  return (
    <>
      <div className="rounded-xl overflow-hidden border border-[var(--client-accent-soft2)] shadow-sm bg-white">
        <div className="flex items-center gap-2 px-3 py-2.5 bg-gradient-to-r from-[var(--client-accent)] to-[var(--client-accent)]">
          <FileText className="h-4 w-4 text-white flex-shrink-0" />
          <span className="text-sm font-semibold text-white flex-1 truncate">{label}</span>
        </div>

        {/* Prévia clicável */}
        <button
          type="button"
          onClick={() => setFullscreen(true)}
          className="relative w-full block group"
          title={t('portal.pdfInstruction.openFullscreen')}
        >
          <iframe src={viewerUrl} className="w-full pointer-events-none bg-gray-50" style={{ height: 260 }} title={label} />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/5 transition-colors flex items-end justify-center pb-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 rounded-full shadow text-xs font-medium text-[var(--client-accent-dark)]">
              <ZoomIn className="h-3.5 w-3.5" /> {t('portal.pdfInstruction.tapToEnlarge')}
            </span>
          </div>
        </button>

        {/* Ações claras */}
        <div className="flex items-stretch border-t border-[var(--client-accent-soft2)]">
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium text-[var(--client-accent-dark)] hover:bg-[var(--client-accent-soft)] transition-colors"
          >
            <ZoomIn className="h-4 w-4" /> {t('portal.pdfInstruction.viewFullscreen')}
          </button>
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors border-l border-[var(--client-accent-soft2)]"
          >
            <Download className="h-4 w-4" /> {t('portal.pdfInstruction.downloadOpen')}
          </a>
        </div>
      </div>

      {/* Modal tela cheia */}
      {fullscreen && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex flex-col" onClick={() => setFullscreen(false)}>
          <div className="flex items-center justify-between px-4 py-3 bg-white shadow" onClick={e => e.stopPropagation()}>
            <span className="text-sm font-semibold text-gray-800 flex items-center gap-2 min-w-0">
              <FileText className="h-4 w-4 text-[var(--client-accent)] flex-shrink-0" />
              <span className="truncate">{label}</span>
            </span>
            <div className="flex items-center gap-2 flex-shrink-0">
              <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900 px-2 py-1">
                <ExternalLink className="h-3.5 w-3.5" /> {t('portal.common.open')}
              </a>
              <button onClick={() => setFullscreen(false)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-hidden bg-gray-100" onClick={e => e.stopPropagation()}>
            <iframe src={viewerUrl} className="w-full h-full" title={label} />
          </div>
        </div>
      )}
    </>
  )
}

// ── Media item (video or image instruction) ──────────────────────────────────

function MediaItem({ item }: { item: InstructionItem }) {
  const { t } = useTranslation()
  const embedUrl = item.type === 'video' ? getYouTubeEmbed(item.content) : null
  // Precisa ficar no topo (incondicional) — regra de Hooks do React, já que
  // este componente tem vários `return` antecipados por tipo de item abaixo.
  const [zoomOpen, setZoomOpen] = useState(false)

  if (item.type === 'video' && embedUrl) {
    return (
      <div className="rounded-xl overflow-hidden border border-[var(--client-accent-soft2)] shadow-sm bg-black" style={{ aspectRatio: '16/9' }}>
        <iframe
          src={embedUrl}
          className="w-full h-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          title={t('portal.instructions.videoTitle')}
        />
      </div>
    )
  }

  if (item.type === 'image') {
    const src = item.imageUrl || item.content
    if (!src) return null
    return (
      <>
        <button
          type="button"
          onClick={() => setZoomOpen(true)}
          className="relative block w-full rounded-xl overflow-hidden border border-[var(--client-accent-soft2)] shadow-sm cursor-zoom-in group"
        >
          <img src={src} alt={t('portal.instructions.imageAlt')} className="w-full object-contain max-h-80 bg-gray-50" />
          <div className="absolute bottom-2 right-2 flex items-center gap-1 px-2 py-1 rounded-lg bg-black/60 text-white text-[11px] font-medium opacity-90 group-hover:opacity-100 transition-opacity">
            <ZoomIn className="h-3 w-3" /> {t('portal.pdfInstruction.tapToEnlarge')}
          </div>
        </button>
        {zoomOpen && (
          <PhotoZoomLightbox
            photos={[{ id: 'instruction-image', url: src, file_name: t('portal.instructions.imageAlt') }]}
            initialIndex={0}
            onClose={() => setZoomOpen(false)}
          />
        )}
      </>
    )
  }

  if (item.type === 'pdf') {
    return <PdfInstruction item={item} />
  }

  if (item.type === 'link') {
    if (!item.content) return null
    return (
      <a href={item.content} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 transition-colors">
        <ExternalLink className="h-4 w-4 text-emerald-600 flex-shrink-0" />
        <span className="text-sm font-medium text-emerald-700 flex-1 truncate">{item.linkLabel || item.content}</span>
        <ArrowRight className="h-4 w-4 text-emerald-500 flex-shrink-0" />
      </a>
    )
  }

  return null
}

// ── Instructions panel (collapsible) ────────────────────────────────────────

function InstructionsPanel({ items, defaultOpen = true }: { items: InstructionItem[]; defaultOpen?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(defaultOpen)
  const [exampleZoom, setExampleZoom] = useState(false)

  // A foto de exemplo (type 'example') aparece AO LADO da imagem/PDF de instrução.
  const exampleItem  = items.find(i => i.type === 'example') ?? null
  const exampleSrc   = exampleItem ? (exampleItem.imageUrl || exampleItem.content) : ''
  const mediaItems   = items.filter(i => i.type !== 'text' && i.type !== 'example' && i.type !== 'checklist_i18n')
  const textItems    = items.filter(i => i.type === 'text')

  if (items.every(i => i.type === 'checklist_i18n')) return null

  // Lado a lado quando há instrução visual (imagem/PDF) + exemplo.
  // Imagem: 2 colunas também no celular (tap pra ampliar). PDF: empilha no celular.
  const visualMedia  = mediaItems.filter(i => i.type === 'image' || i.type === 'pdf')
  const otherMedia   = mediaItems.filter(i => i.type !== 'image' && i.type !== 'pdf')
  const sideBySide   = !!exampleSrc && visualMedia.length > 0
  const hasPdf       = visualMedia.some(i => i.type === 'pdf')

  const exampleBlock = exampleSrc ? (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
        {t('portal.imageUpload.compareModalExampleLabel')}
      </p>
      <button
        type="button"
        onClick={() => setExampleZoom(true)}
        className="relative block w-full rounded-xl overflow-hidden border border-[var(--client-accent-soft2)] shadow-sm cursor-zoom-in group bg-gray-50"
      >
        <img src={exampleSrc} alt={t('portal.imageUpload.compareModalExampleLabel')} className="w-full object-contain max-h-80" />
        <div className="absolute bottom-2 right-2 flex items-center gap-1 px-2 py-1 rounded-lg bg-black/60 text-white text-[11px] font-medium opacity-90 group-hover:opacity-100 transition-opacity">
          <ZoomIn className="h-3 w-3" />
        </div>
      </button>
      {exampleZoom && (
        <PhotoZoomLightbox
          photos={[{ id: 'example-photo', url: exampleSrc, file_name: t('portal.imageUpload.compareModalExampleLabel') }]}
          initialIndex={0}
          onClose={() => setExampleZoom(false)}
        />
      )}
    </div>
  ) : null

  return (
    <div className="rounded-xl border border-[var(--client-accent-soft2)] bg-[var(--client-accent-soft)]/50 overflow-hidden">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[var(--client-accent-soft)]/80 transition-colors"
      >
        <span className="text-xs font-semibold text-[var(--client-accent-dark)] uppercase tracking-wide flex items-center gap-2">
          <FileText className="h-3.5 w-3.5" />
          {t('portal.instructions.panelTitle')}
        </span>
        {open
          ? <ChevronUp className="h-4 w-4 text-[var(--client-accent-light)] flex-shrink-0" />
          : <ChevronDown className="h-4 w-4 text-[var(--client-accent-light)] flex-shrink-0" />
        }
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3">
          {otherMedia.map(item => <MediaItem key={item.id} item={item} />)}

          {sideBySide ? (
            <div className={`grid gap-3 items-start ${hasPdf ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2'}`}>
              <div className="min-w-0 space-y-3">
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                  {t('portal.instructions.imageAlt')}
                </p>
                {visualMedia.map(item => <MediaItem key={item.id} item={item} />)}
              </div>
              {exampleBlock}
            </div>
          ) : (
            <>
              {visualMedia.map(item => <MediaItem key={item.id} item={item} />)}
              {exampleBlock}
            </>
          )}

          {textItems.length > 0 && (
            <ol className="space-y-2.5">
              {textItems.map((item, i) => (
                <li key={item.id} className="flex items-start gap-2.5">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-[var(--client-accent)] text-white flex items-center justify-center text-[10px] font-bold mt-0.5">
                    {i + 1}
                  </span>
                  <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{item.content}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}

// ── Carrossel simples de imagens (usado no modal de revisão) ────────────────
//
// Mostra uma imagem por vez; se houver mais de uma, dá pra trocar deslizando,
// pelas setas ou pelos pontinhos. Tocar na imagem chama onZoom (se passado).
function ImageMiniCarousel({
  urls, onZoom,
}: {
  urls: string[]
  onZoom?: (index: number) => void
}) {
  const [index, setIndex] = useState(0)
  const touchStartX = useRef<number | null>(null)
  const total = urls.length
  const goTo = (i: number) => setIndex(Math.max(0, Math.min(total - 1, i)))

  const onTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return
    const dx = e.changedTouches[0].clientX - touchStartX.current
    touchStartX.current = null
    if (Math.abs(dx) < 50) return
    goTo(dx < 0 ? index + 1 : index - 1)
  }

  return (
    <div>
      <div
        className="relative rounded-xl overflow-hidden border border-[var(--client-accent-soft2)] bg-gray-50"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div
          className="flex transition-transform duration-300 ease-out"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {urls.map((url, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onZoom?.(i)}
              className={`w-full flex-shrink-0 aspect-[3/4] flex items-center justify-center ${onZoom ? 'cursor-zoom-in' : 'cursor-default'}`}
            >
              <img src={url} alt="" className="w-full h-full object-contain" />
            </button>
          ))}
        </div>

        {total > 1 && (
          <>
            <button
              type="button"
              onClick={() => goTo(index - 1)}
              disabled={index === 0}
              className="absolute left-1 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full bg-white/90 shadow border border-gray-200 text-gray-600 disabled:opacity-0"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => goTo(index + 1)}
              disabled={index === total - 1}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full bg-white/90 shadow border border-gray-200 text-gray-600 disabled:opacity-0"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-medium">
              {index + 1}/{total}
            </span>
          </>
        )}
      </div>

      {total > 1 && (
        <div className="flex items-center justify-center gap-1.5 pt-2">
          {urls.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`${i + 1}/${total}`}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-4 bg-[var(--client-accent)]' : 'w-1.5 bg-gray-300'}`}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Modal de revisão: aparece DEPOIS que a cliente escolhe a(s) foto(s) ─────
//
// Lado a lado: a imagem de instrução (categoria) à ESQUERDA e a(s) foto(s)
// que ela acabou de escolher à DIREITA (carrossel se forem várias). Abaixo,
// o checklist da categoria (se houver) — todos os itens precisam ser
// confirmados antes de "Confirmar e enviar". Sem checklist cadastrado, cai
// numa única confirmação genérica. Cancelar descarta as fotos escolhidas.
function PhotoReviewModal({
  exampleImages, checklistItems, files, onConfirm, onCancel,
}: {
  exampleImages: InstructionItem[]
  checklistItems: string[]
  files: File[]
  onConfirm: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const hasChecklist = checklistItems.length > 0
  const hasExample = exampleImages.length > 0

  const [confirmed, setConfirmed] = useState<boolean[]>(() => checklistItems.map(() => false))
  const [singleChecked, setSingleChecked] = useState(false)
  const doneCount = confirmed.filter(Boolean).length
  const allDone = hasChecklist ? doneCount === checklistItems.length : singleChecked

  // Zoom (exemplo ou foto da cliente). O lightbox é filho do overlay z-70,
  // então aparece acima do modal.
  const [zoom, setZoom] = useState<{ kind: 'example' | 'photo'; index: number } | null>(null)
  const exampleUrls = exampleImages.map(img => img.imageUrl || img.content)

  // Object URLs das fotos escolhidas. Criadas DENTRO do effect (e revogadas no
  // cleanup do mesmo effect) pra funcionar com o React StrictMode do dev, que
  // monta → desmonta → monta de novo: se a URL fosse criada no useState, o
  // cleanup do 1º ciclo a revogaria e a imagem quebraria só em localhost.
  const [previewUrls, setPreviewUrls] = useState<string[]>([])
  useEffect(() => {
    const urls = files.map(f => URL.createObjectURL(f))
    setPreviewUrls(urls)
    return () => urls.forEach(u => URL.revokeObjectURL(u))
  }, [files])

  // O modal só fecha pelo X ou pelo botão "Tirar outra" — clicar fora ou
  // apertar Esc NÃO fecha (evita perder a foto/checklist sem querer, principalmente no celular).

  const zoomPhotos = zoom?.kind === 'example'
    ? exampleImages.map(img => ({ id: img.id, url: img.imageUrl || img.content, file_name: t('portal.instructions.imageAlt') }))
    : files.map((f, i) => ({ id: `pick-${i}`, url: previewUrls[i], file_name: f.name }))

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-3 sm:p-4">
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">{t('portal.imageUpload.checklistModalTitle')}</h3>
            <p className="text-xs text-gray-500 mt-0.5">{t('portal.imageUpload.reviewModalBody')}</p>
          </div>
          <button
            onClick={onCancel}
            aria-label={t('portal.imageUpload.checklistModalCancel')}
            className="p-1.5 -mr-1.5 rounded-lg hover:bg-gray-100 text-gray-400 flex-shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body — rola se o conteúdo for maior que a tela */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {/* Instrução (esquerda) × foto(s) da cliente (direita) */}
          <div className={`grid gap-3 ${hasExample ? 'grid-cols-2' : 'grid-cols-1 max-w-[60%] mx-auto w-full'}`}>
            {hasExample && (
              <div>
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                  {t('portal.imageUpload.compareModalExampleLabel')}
                </p>
                <ImageMiniCarousel urls={exampleUrls} onZoom={i => setZoom({ kind: 'example', index: i })} />
              </div>
            )}
            <div>
              <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                {t('portal.imageUpload.compareModalYourPhotoLabel', { count: files.length })}
              </p>
              <ImageMiniCarousel urls={previewUrls} onZoom={i => setZoom({ kind: 'photo', index: i })} />
            </div>
          </div>

          {/* Checklist (todos os itens precisam ser confirmados) */}
          {hasChecklist ? (
            <div className="space-y-2">
              {checklistItems.map((item, i) => (
                <label
                  key={i}
                  className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 cursor-pointer select-none transition-colors ${
                    confirmed[i]
                      ? 'bg-[var(--client-accent-soft)] border-[var(--client-accent-light)]'
                      : 'bg-[var(--client-accent-soft)]/40 border-[var(--client-accent-soft2)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={confirmed[i] || false}
                    onChange={() => setConfirmed(prev => prev.map((c, idx) => idx === i ? !c : c))}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 accent-[var(--client-accent)]"
                  />
                  <span className="text-sm text-gray-800 leading-snug">{item}</span>
                </label>
              ))}
              <p className="text-[11px] text-gray-400 text-center pt-0.5">
                {t('portal.imageUpload.checklistModalProgress', { done: doneCount, total: checklistItems.length })}
              </p>
            </div>
          ) : (
            <label className="flex items-start gap-2.5 bg-[var(--client-accent-soft)]/60 rounded-xl px-3.5 py-3 cursor-pointer">
              <input
                type="checkbox"
                checked={singleChecked}
                onChange={e => setSingleChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 accent-[var(--client-accent)]"
              />
              <span className="text-xs text-gray-700 leading-relaxed">
                {t('portal.imageUpload.compareModalConfirmLabel')}
              </span>
            </label>
          )}
        </div>

        {/* Footer: botões + aviso */}
        <div className="px-5 pt-3 pb-4 space-y-2.5 border-t border-gray-100 flex-shrink-0">
          <div className="flex gap-2">
            <button
              onClick={onCancel}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-100 transition-colors"
            >
              {t('portal.imageUpload.compareModalRetake')}
            </button>
            <button
              onClick={onConfirm}
              disabled={!allDone}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-[var(--client-accent)] hover:bg-[var(--client-accent-dark)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {t('portal.imageUpload.compareModalSend')}
            </button>
          </div>

          {/* Aviso: fotos diferentes do pedido, embaçadas ou ruins podem ser refeitas */}
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
            <AlertCircle className="h-4 w-4 text-amber-500 flex-shrink-0 mt-0.5" />
            <p className="text-[11px] text-amber-800 leading-relaxed">
              {t('portal.imageUpload.checklistModalFooterWarning')}
            </p>
          </div>
        </div>
      </div>

      {zoom && (
        <PhotoZoomLightbox
          photos={zoomPhotos}
          initialIndex={zoom.index}
          onClose={() => setZoom(null)}
        />
      )}
    </div>
  )
}

// ── Category card ────────────────────────────────────────────────────────────

interface CategoryCardProps {
  cat: PhotoCategory
  index: number
  uploads: File[]
  existingPhotos: ExistingPhoto[]
  processing: boolean
  error: string
  onAdd: (files: File[]) => void
  onRemove: (idx: number) => void
  onRemoveExisting: (photoId: string) => void
  removingExisting: Set<string>
}

function CategoryCard({ cat, index, uploads, existingPhotos, processing, error, onAdd, onRemove, onRemoveExisting, removingExisting }: CategoryCardProps) {
  const { t, language } = useTranslation()
  const instructions = normalizeInstructions(cat)
  const totalCount = existingPhotos.length + uploads.length
  const isFull = totalCount >= cat.max_photos
  const isDone = totalCount > 0

  // Comparação (modal de revisão depois que a cliente escolhe a foto):
  //   1) se a categoria tem FOTO DE EXEMPLO (instruction_items type 'example'),
  //      é ela que vai pra comparação;
  //   2) senão, cai nas imagens de instrução (type 'image'), como antes.
  const exampleItem = instructions.find(i => i.type === 'example' && (i.imageUrl || i.content))
  const exampleImages = exampleItem
    ? [exampleItem]
    : instructions.filter(i => i.type === 'image')
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null)

  // Fluxo ao adicionar foto:
  //   1) seletor de arquivo nativo (a cliente sobe a foto livremente)
  //   2) se a categoria tem imagem de exemplo e/ou checklist, abre o modal
  //      de revisão: instrução à esquerda, foto(s) escolhida(s) à direita
  //      e, abaixo, a confirmação do checklist
  //   3) ao confirmar, a foto entra na lista
  // Um único <input type="file"> escondido atende os dois botões de "adicionar"
  // (vazio e "+" ao lado das fotos).
  // Checklist no idioma da cliente: usa a tradução (mesma posição) se o admin
  // cadastrou; senão cai no texto base (português).
  const baseLang = (language || 'pt-BR').split('-')[0]
  const checklistI18n = instructions.find(i => i.type === 'checklist_i18n')?.translations?.[baseLang]
  const checklistItems = (cat.checklist_items || [])
    .map((s, i) => (baseLang !== 'pt' && checklistI18n?.[i]?.trim()) || s.trim())
    .filter(Boolean)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleAddClick = () => {
    if (processing || isFull) return
    fileInputRef.current?.click()
  }

  const handlePick = (files: File[]) => {
    if (files.length === 0) return
    if (exampleImages.length > 0 || checklistItems.length > 0) setPendingFiles(files)
    else onAdd(files)
  }

  // Índice aberto no lightbox de zoom (dentro da lista combinada
  // existingPhotos + uploads, nessa ordem — ver lightboxPhotos abaixo).
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  // Lista unificada pro lightbox: fotos já enviadas + as que ela acabou de
  // adicionar nesta sessão (ainda não confirmadas). Object URLs dos uploads
  // são recriadas a cada render (mesmo padrão já usado abaixo pros
  // thumbnails) — aceitável pro volume baixo de fotos por categoria.
  const lightboxPhotos = [
    ...existingPhotos.map(p => ({ id: p.id, url: p.url, file_name: p.photo_name })),
    ...uploads.map((f, i) => ({ id: `upload-${i}`, url: URL.createObjectURL(f), file_name: f.name })),
  ]

  return (
    <div
      id={`photo-cat-${cat.id}`}
      className={`rounded-2xl border shadow-sm overflow-hidden transition-colors ${
        isDone ? 'border-green-200 bg-green-50/20' : 'border-gray-200 bg-white'
      }`}
    >
      {/* Header */}
      <div className={`px-4 sm:px-5 py-4 border-b ${isDone ? 'border-green-100 bg-green-50/40' : 'border-gray-100'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold flex-shrink-0 ${
                isDone
                  ? 'bg-green-500 text-white'
                  : 'bg-gray-200 text-gray-600'
              }`}>
                {isDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <h3 className="font-semibold text-gray-900">{cat.title}</h3>
            </div>
            {cat.description && <p className="text-xs text-gray-500 ml-8">{cat.description}</p>}
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-xs font-medium text-gray-500">
              {t('portal.categoryCard.photoCountOf', { count: cat.max_photos, current: totalCount, max: cat.max_photos })}
            </p>
          </div>
        </div>
      </div>

      {/* Instructions */}
      {instructions.some(i => i.type !== 'checklist_i18n') && (
        <div className="px-4 sm:px-5 py-3 border-b border-gray-100">
          <InstructionsPanel items={instructions} defaultOpen={!isDone} />
        </div>
      )}

      {/* Photo grid */}
      <div className="px-4 sm:px-5 py-4 space-y-3">
        {(existingPhotos.length > 0 || uploads.length > 0) && (
          <div className="grid grid-cols-3 gap-2">
            {/* Existing photos */}
            {existingPhotos.map((photo, i) => (
              <div
                key={photo.id}
                className="relative aspect-square rounded-xl overflow-hidden border border-gray-200 bg-gray-50 cursor-zoom-in"
                onClick={() => setLightboxIndex(i)}
              >
                <img src={photo.url} alt={photo.photo_name} className="w-full h-full object-cover" />
                <button
                  onClick={e => { e.stopPropagation(); onRemoveExisting(photo.id) }}
                  disabled={removingExisting.has(photo.id)}
                  className="absolute top-1 right-1 w-6 h-6 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow-sm transition-colors disabled:opacity-50"
                >
                  {removingExisting.has(photo.id) ? (
                    <div className="animate-spin h-3 w-3 border border-white border-t-transparent rounded-full" />
                  ) : (
                    <X className="h-3 w-3" />
                  )}
                </button>
              </div>
            ))}

            {/* New uploads */}
            {uploads.map((file, idx) => {
              const url = URL.createObjectURL(file)
              return (
                <div
                  key={idx}
                  className="relative aspect-square rounded-xl overflow-hidden border-2 border-[var(--client-accent-light)] bg-[var(--client-accent-soft)] cursor-zoom-in"
                  onClick={() => setLightboxIndex(existingPhotos.length + idx)}
                >
                  <img src={url} alt={file.name} className="w-full h-full object-cover" />
                  <button
                    onClick={e => { e.stopPropagation(); onRemove(idx) }}
                    className="absolute top-1 right-1 w-6 h-6 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow-sm transition-colors"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div className="absolute bottom-1 left-1 bg-[var(--client-accent)] text-white text-[9px] px-1.5 py-0.5 rounded font-medium">
                    {t('portal.categoryCard.newBadge')}
                  </div>
                </div>
              )
            })}

            {/* Add-more slot inline with photos */}
            {!isFull && !processing && (
              <button
                type="button"
                onClick={handleAddClick}
                className="aspect-square rounded-xl border-2 border-dashed border-gray-200 hover:border-[var(--client-accent-light)]
                hover:bg-[var(--client-accent-soft)]/40 flex flex-col items-center justify-center cursor-pointer transition-colors gap-1"
              >
                <Camera className="h-5 w-5 text-gray-300" />
                <span className="text-[10px] text-gray-400">
                  {t('portal.imageUpload.remaining', { count: cat.max_photos - totalCount })}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Drop zone — only when no photos yet (neither existing nor new) */}
        {existingPhotos.length === 0 && uploads.length === 0 && (
          <button
            type="button"
            onClick={handleAddClick}
            disabled={processing}
            className={`block w-full relative rounded-2xl cursor-pointer transition-all ${
            processing
              ? 'bg-[var(--client-accent-soft)]/60 border-2 border-[var(--client-accent-soft2)] pointer-events-none'
              : 'border-2 border-dashed border-gray-200 hover:border-[var(--client-accent-light)] hover:bg-[var(--client-accent-soft)]/40 active:scale-[0.99]'
          }`}>
            <div className="px-6 py-10 text-center">
              {processing ? (
                <div className="animate-spin h-8 w-8 border-3 border-[var(--client-accent-light)] border-t-transparent rounded-full mx-auto" />
              ) : (
                <>
                  <div className="w-12 h-12 bg-[var(--client-accent-soft)] rounded-full flex items-center justify-center mx-auto mb-3">
                    <Camera className="h-6 w-6 text-[var(--client-accent-light)]" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-700 mb-0.5">
                      {t('portal.imageUpload.tapToAddPhotos')}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {t('portal.imageUpload.formatsHint', { count: cat.max_photos, max: cat.max_photos })}
                    </p>
                  </div>
                </>
              )}
            </div>
          </button>
        )}

        {/* Error message */}
        {error && (
          <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 rounded-xl px-3 py-2">
            <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
            {error}
          </div>
        )}

        {/* Done confirmation */}
        {isDone && (
          <div className="flex items-center gap-2 bg-green-50 rounded-xl px-4 py-2.5 border border-green-100">
            <CheckCircle2 className="h-4 w-4 text-green-500 flex-shrink-0" />
            <p className="text-sm text-green-700 font-medium">
              {t('portal.imageUpload.photosAdded', { count: totalCount })}
            </p>
          </div>
        )}
      </div>

      {/* Zoom com pinça/pan/+−, mesmo componente usado nas fotos de Resultado */}
      {lightboxIndex !== null && (
        <PhotoZoomLightbox
          photos={lightboxPhotos}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* Input único (escondido) — aberto por handleAddClick */}
      <input
        ref={fileInputRef}
        type="file" multiple accept="image/*,image/heic,image/heif" className="hidden"
        onChange={e => {
          const picked = e.target.files ? Array.from(e.target.files) : []
          // Zera o valor pra poder escolher o MESMO arquivo de novo depois de cancelar
          e.target.value = ''
          handlePick(picked)
        }}
      />

      {/* Revisão pós-escolha: instrução × foto(s) + checklist, antes de aceitar de vez */}
      {pendingFiles && (
        <PhotoReviewModal
          exampleImages={exampleImages}
          checklistItems={checklistItems}
          files={pendingFiles}
          onConfirm={() => { onAdd(pendingFiles); setPendingFiles(null) }}
          onCancel={() => setPendingFiles(null)}
        />
      )}
    </div>
  )
}

// ── PhotoStep ────────────────────────────────────────────────────────────────

function PhotoStep({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t } = useTranslation()
  // Fluxo: mostra as FOTOS por padrão. Se a cliente quiser mexer no
  // formulário, um botão a leva pra uma tela SEPARADA do formulário
  // (regride) — ao enviar o formulário lá, ela volta automaticamente pras
  // fotos. Sem abas / navegação livre entre os dois ao mesmo tempo (isso
  // causava perda de estado e confusão de "qual versão está valendo").
  const [view, setView] = useState<'photos' | 'form'>('photos')

  if (view === 'form') {
    return (
      <div className="space-y-4">
        <StepHeader current={2} total={3} label={t('portal.form.stepLabel')} />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          {/* onDone aqui = formulário enviado → volta pras fotos */}
          <FormStepContent token={token} data={data} onDone={() => setView('photos')} />
        </div>
        <button
          type="button"
          onClick={() => setView('photos')}
          className="w-full text-center text-sm font-medium text-gray-400 hover:text-gray-600 underline underline-offset-2 py-1 transition-colors"
        >
          {t('portal.photoStep.backToPhotosLink')}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <StepHeader current={3} total={3} label={t('portal.photoStep.stepLabel')} />

      {data.client.photos_rejection_reason && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex gap-3 items-start">
          <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-semibold text-amber-800">{t('portal.photoStep.adjustmentRequested')}</p>
            <p className="text-sm text-amber-700 mt-0.5 whitespace-pre-wrap">{data.client.photos_rejection_reason}</p>
          </div>
        </div>
      )}

      <PhotoStepContent
        token={token}
        data={data}
        onDone={onDone}
        showBackButton
        onBack={() => setView('form')}
        secondaryLabel={t('portal.photoStep.adjustFormShort')}
      />
    </div>
  )
}

function PhotoStepContent({ 
  token, 
  data, 
  onDone, 
  showBackButton = false, 
  onBack,
  secondaryLabel,
}: { 
  token: string
  data: ClientPortalData
  onDone: () => void
  showBackButton?: boolean
  onBack?: () => void
  /** Texto do botão secundário. Se omitido, usa "Voltar" (portal.photoStep.backButton). */
  secondaryLabel?: string
}) {
  const { t } = useTranslation()
  // Filtra a categoria de Foto IA — ela é enviada em outra etapa do fluxo
  // (status 'awaiting_ai_photo'), pelo componente AiPhotoStep. Não deve
  // aparecer junto das fotos iniciais.
  const categories: PhotoCategory[] = (data.photo_categories || []).filter(c => !c.is_ai_simulation)
  const [uploads, setUploads]       = useState<Record<string, File[]>>({})
  const [existingByCat, setExistingByCat] = useState<Record<string, ExistingPhoto[]>>({})
  const [removingExisting, setRemovingExisting] = useState<Set<string>>(new Set())
  const [processing, setProcessing] = useState<Record<string, boolean>>({})
  const [finalizing, setFinalizing] = useState(false)
  const batch = useBatchUpload(token, 'photo')
  const [errors, setErrors]         = useState<Record<string, string>>({})

  // Load existing photos from portal data (populated after rejection)
  useEffect(() => {
    const byCat: Record<string, ExistingPhoto[]> = {}
    for (const p of (data.photos || [])) {
      if (!p.url) continue
      const catId = p.category_id || '__none__'
      if (!byCat[catId]) byCat[catId] = []
      byCat[catId].push({ id: p.id, url: p.url, photo_name: p.photo_name, category_id: p.category_id })
    }
    setExistingByCat(byCat)
  }, [data.photos])

  const addFiles = async (catId: string, files: File[], maxPhotos: number) => {
    const currentExisting = (existingByCat[catId] || []).length
    const current   = uploads[catId] || []
    const remaining = maxPhotos - currentExisting - current.length
    const toAdd     = Array.from(files).slice(0, remaining)
    if (toAdd.length === 0) {
      setErrors(e => ({ ...e, [catId]: t('portal.imageUpload.limitReached', { count: maxPhotos, max: maxPhotos }) }))
      return
    }
    setErrors(e => ({ ...e, [catId]: '' }))
    setProcessing(p => ({ ...p, [catId]: true }))
    const processed = await Promise.all(toAdd.map(f => processImage(f)))
    setUploads(u => ({ ...u, [catId]: [...(u[catId] || []), ...(processed.filter(Boolean) as File[])] }))
    setProcessing(p => ({ ...p, [catId]: false }))
  }

  const removeFile = (catId: string, idx: number) => {
    setUploads(u => ({ ...u, [catId]: (u[catId] || []).filter((_, i) => i !== idx) }))
  }

  const removeExistingPhoto = async (catId: string, photoId: string) => {
    setRemovingExisting(s => new Set([...s, photoId]))
    try {
      await clientService.deletePhoto(token, photoId)
      setExistingByCat(prev => ({
        ...prev,
        [catId]: (prev[catId] || []).filter(p => p.id !== photoId),
      }))
    } catch (e: any) {
      alert(t('portal.imageUpload.removeError', { error: e.message }))
    } finally {
      setRemovingExisting(s => { const n = new Set(s); n.delete(photoId); return n })
    }
  }

  const totalByCategory = (catId: string) =>
    (existingByCat[catId] || []).length + (uploads[catId] || []).length

  const allFilled   = categories.every(c => totalByCategory(c.id) > 0)
  const doneCount   = categories.filter(c => totalByCategory(c.id) > 0).length
  const totalPhotos = categories.reduce((s, c) => s + totalByCategory(c.id), 0)

  const handleFinalize = async () => {
    if (!allFilled) return
    setFinalizing(true)
    try {
      // Só sobe arquivos novos — as fotos existentes já estão no banco.
      // Upload paralelo (3 por vez) com compressão e modal de progresso.
      const items = categories.flatMap(cat =>
        (uploads[cat.id] || []).map(file => ({
          id: fileId(file),
          file,
          categoryId: cat.id,
        })),
      )
      await batch.run(items, async () => {
        await clientService.finalizePhotos(token)
        onDone()
      })
    } catch (e: any) {
      alert(t('portal.photoStep.uploadPhotosError', { error: e.message }))
    } finally {
      setFinalizing(false)
    }
  }

  const scrollToCat = (catId: string) => {
    document.getElementById(`photo-cat-${catId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (categories.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-10 text-center">
        <Camera className="h-10 w-10 text-gray-300 mx-auto mb-3" />
        <p className="text-sm text-gray-400">{t('portal.photoStep.noCategoriesConfigured')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* ── Sticky overview bar ── */}
      <div className="bg-white/90 backdrop-blur-sm rounded-2xl border border-gray-100 shadow-sm px-4 sm:px-5 py-3 sticky top-[3.75rem] z-10">
        {/* Progress bar + label */}
        <div className="flex items-center gap-3 mb-2.5">
          <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[var(--client-accent-light)] to-[var(--client-accent)] rounded-full transition-all duration-500"
              style={{ width: `${(doneCount / categories.length) * 100}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-gray-600 whitespace-nowrap">
            {doneCount}/{categories.length}
            {doneCount === categories.length
              ? ` ${t('portal.photoStep.completeSuffix')}`
              : ` ${t('portal.photoStep.categoriesSuffix')}`}
          </span>
        </div>

        {/* Quick-jump pills */}
        {categories.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-0.5" style={{ scrollbarWidth: 'none' }}>
            {categories.map((cat, idx) => {
              const done = totalByCategory(cat.id) > 0
              return (
                <button
                  key={cat.id}
                  onClick={() => scrollToCat(cat.id)}
                  className={`flex-shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all ${
                    done
                      ? 'bg-green-50 text-green-700 border border-green-200'
                      : 'bg-gray-100 text-gray-500 border border-gray-200 hover:border-[var(--client-accent-soft2)] hover:text-[var(--client-accent-dark)]'
                  }`}
                >
                  {done
                    ? <CheckCircle2 className="h-3 w-3 flex-shrink-0" />
                    : <span className="w-3.5 h-3.5 rounded-full bg-gray-300 text-[9px] text-white flex items-center justify-center font-bold flex-shrink-0">
                        {idx + 1}
                      </span>
                  }
                  <span className="max-w-[84px] truncate">{cat.title}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* ── One card per category — all visible on the same page ── */}
      {categories.map((cat, idx) => (
        <CategoryCard
          key={cat.id}
          cat={cat}
          index={idx}
          uploads={uploads[cat.id] || []}
          existingPhotos={existingByCat[cat.id] || []}
          processing={!!processing[cat.id]}
          error={errors[cat.id] || ''}
          onAdd={files => addFiles(cat.id, files, cat.max_photos)}
          onRemove={i => removeFile(cat.id, i)}
          onRemoveExisting={photoId => removeExistingPhoto(cat.id, photoId)}
          removingExisting={removingExisting}
        />
      ))}

      {/* ── Submit card ── */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 sm:px-5 py-4 space-y-3">

        {/* Pending shortcuts */}
        {categories
          .filter(c => totalByCategory(c.id) === 0)
          .map(cat => {
            const idx = categories.findIndex(c => c.id === cat.id)
            return (
              <button
                key={cat.id}
                onClick={() => scrollToCat(cat.id)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 transition-colors text-left"
              >
                <span className="w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
                  {idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-amber-800 truncate">{cat.title}</p>
                  <p className="text-xs text-amber-600">{t('portal.photoStep.noPhotoSent')}</p>
                </div>
                <ArrowRight className="h-4 w-4 text-amber-500 flex-shrink-0" />
              </button>
            )
          })}

        {/* Summary */}
        {allFilled && (
          <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl p-4 border border-green-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 bg-green-500 rounded-full flex items-center justify-center flex-shrink-0">
                <CheckCircle className="h-5 w-5 text-white" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-green-800">{t('portal.photoStep.allReadyTitle')}</p>
                <p className="text-xs text-green-700 mt-0.5">
                  {t('portal.photoStep.photoCount', { count: totalPhotos })} {t('portal.common.inLabel')} {t('portal.photoStep.categoryCount', { count: categories.length })}
                </p>
              </div>
            </div>
          </div>
        )}

        {batch.modal}

        {/* Buttons — enviar é o principal (maior); ajustar é secundário (menor) */}
        <div className="flex gap-2">
          {showBackButton && onBack && (
            <Btn onClick={onBack} variant="outline" className="flex-1">
              {secondaryLabel ? (
                <><FileText className="h-4 w-4" /> {secondaryLabel}</>
              ) : (
                <><ChevronLeft className="h-4 w-4" /> {t('portal.photoStep.backButton')}</>
              )}
            </Btn>
          )}
          <Btn
            onClick={handleFinalize}
            disabled={!allFilled}
            loading={finalizing}
            className={showBackButton ? "flex-[2]" : "w-full"}
          >
            {finalizing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> {t('portal.photoStep.finalizing')}
              </>
            ) : (
              <>
                <CheckCircle className="h-4 w-4" /> {t('portal.photoStep.finalizeSubmit')}
              </>
            )}
          </Btn>
        </div>

        {!allFilled && (
          <p className="text-xs text-gray-400 text-center">
            {t('portal.photoStep.fillAllCategoriesNote')}
          </p>
        )}
      </div>
    </div>
  )
}

// ── Review screen ────────────────────────────────────────────────────────────

function ReviewScreen({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t } = useTranslation()
  // Estados de ajuste:
  //  - null      → tela de espera (revisão)
  //  - 'choose'  → perguntando o que ajustar
  //  - 'photos'  → ajustando só as fotos (sem acesso ao formulário)
  //  - 'both'    → ajustando formulário; dali também dá pra ir pras fotos
  // Nada muda no banco até a cliente enviar de fato em alguma sub-tela — se
  // ela só abre e fecha sem alterar, volta pra espera sem efeito nenhum.
  const [mode, setMode] = useState<null | 'choose' | 'photos' | 'both'>(null)
  // Dentro de 'both': em qual das duas sub-telas ela está.
  const [bothView, setBothView] = useState<'form' | 'photos'>('form')

  // ── Passo 1: escolher o que ajustar ────────────────────────────────
  if (mode === 'choose') {
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-1 text-center">{t('portal.review.adjustChooseTitle')}</h2>
          <p className="text-sm text-gray-500 text-center mb-6">{t('portal.review.adjustChooseBody')}</p>
          <div className="space-y-3 max-w-sm mx-auto">
            <button
              type="button"
              onClick={() => setMode('photos')}
              className="w-full flex items-center gap-3 px-4 py-3.5 rounded-xl border border-gray-200 hover:border-[var(--client-accent-light)] hover:bg-[var(--client-accent-soft)]/40 transition-colors text-left"
            >
              <div className="w-9 h-9 rounded-lg bg-[var(--client-accent-soft)] flex items-center justify-center flex-shrink-0">
                <Camera className="h-4 w-4 text-[var(--client-accent)]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-800">{t('portal.review.adjustPhotosOnly')}</p>
                <p className="text-xs text-gray-500">{t('portal.review.adjustPhotosOnlyHint')}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setBothView('form'); setMode('both') }}
              className="w-full flex items-center gap-3 px-4 py-3.5 rounded-xl border border-gray-200 hover:border-[var(--client-accent-light)] hover:bg-[var(--client-accent-soft)]/40 transition-colors text-left"
            >
              <div className="w-9 h-9 rounded-lg bg-[var(--client-accent-soft)] flex items-center justify-center flex-shrink-0">
                <FileText className="h-4 w-4 text-[var(--client-accent)]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-800">{t('portal.review.adjustFormAndPhotos')}</p>
                <p className="text-xs text-gray-500">{t('portal.review.adjustFormAndPhotosHint')}</p>
              </div>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setMode(null)}
            className="w-full text-center text-sm font-medium text-gray-400 hover:text-gray-600 underline underline-offset-2 py-1 mt-5 transition-colors"
          >
            {t('portal.review.cancelAdjustLink')}
          </button>
        </div>
      </div>
    )
  }

  // ── Ajuste: SÓ fotos ───────────────────────────────────────────────
  if (mode === 'photos') {
    return (
      <div className="space-y-4">
        <StepHeader current={3} total={3} label={t('portal.review.adjustingLabel')} />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <PhotoStepContent token={token} data={data} onDone={() => { setMode(null); onDone() }} />
        </div>
        <button
          type="button"
          onClick={() => setMode(null)}
          className="w-full text-center text-sm font-medium text-gray-400 hover:text-gray-600 underline underline-offset-2 py-1 transition-colors"
        >
          {t('portal.review.cancelAdjustLink')}
        </button>
      </div>
    )
  }

  // ── Ajuste: formulário + fotos ─────────────────────────────────────
  if (mode === 'both') {
    return (
      <div className="space-y-4">
        <StepHeader current={3} total={3} label={t('portal.review.adjustingLabel')} />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          {bothView === 'form' ? (
            // Enviar o formulário → passa pras fotos (não fecha o ajuste ainda)
            <FormStepContent token={token} data={data} onDone={() => setBothView('photos')} />
          ) : (
            <PhotoStepContent token={token} data={data} onDone={() => { setMode(null); onDone() }} />
          )}
        </div>
        {/* Navegação entre as duas sub-telas do modo 'both' */}
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => setBothView('form')}
            className={`text-sm font-medium underline underline-offset-2 transition-colors ${
              bothView === 'form' ? 'text-[var(--client-accent)]' : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            {t('portal.formPhotoFlow.formTab')}
          </button>
          <span className="text-gray-300">·</span>
          <button
            type="button"
            onClick={() => setBothView('photos')}
            className={`text-sm font-medium underline underline-offset-2 transition-colors ${
              bothView === 'photos' ? 'text-[var(--client-accent)]' : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            {t('portal.formPhotoFlow.photosTab')}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setMode(null)}
          className="w-full text-center text-sm font-medium text-gray-400 hover:text-gray-600 underline underline-offset-2 py-1 transition-colors"
        >
          {t('portal.review.cancelAdjustLink')}
        </button>
      </div>
    )
  }

  // ── Tela de espera (padrão) ────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-10 text-center">
        <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-50 rounded-2xl mb-4">
          <Clock className="h-8 w-8 text-blue-400" />
        </div>
        <h2 className="text-xl font-semibold text-gray-900 mb-2">{t('portal.review.title')}</h2>
        <p className="text-sm text-gray-500 leading-relaxed max-w-md mx-auto">
          {t('portal.review.body')}
        </p>
      </div>

      {/* Aviso de prazo de revisão */}
      <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-200 p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm">
            <Clock className="h-5 w-5 text-blue-500" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-gray-900 mb-1">{t('portal.review.deadlineTitle')}</h3>
            <p className="text-sm text-gray-600 leading-relaxed">
              {t('portal.review.deadlineBodyPre')} <strong className="text-gray-900">{t('portal.review.oneBusinessDay')}</strong>{t('portal.review.deadlineBodyPost')}
            </p>
          </div>
        </div>
      </div>

      {/* Enviou algo errado? Abre o passo de escolha do que ajustar. */}
      <button
        type="button"
        onClick={() => setMode('choose')}
        className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[var(--client-accent-soft2)] bg-[var(--client-accent-soft)]/50 text-[var(--client-accent-dark)] text-sm font-semibold hover:bg-[var(--client-accent-soft)] transition-colors"
      >
        <Pencil className="h-4 w-4" />
        {t('portal.review.wantToAdjustLink')}
      </button>
    </div>
  )
}

// ── Analysis screen ──────────────────────────────────────────────────────────
//
// Usada para os status: in_analysis, preparing_materials, validating_materials.
// Quando `materialsBeingPrepared` é true, mostra um aviso discreto abaixo do
// prazo informando que os materiais estão sendo preparados.
// Visualmente o cliente continua vendo "Análise em andamento" (mantém o prazo
// de entrega original) — apenas ganha uma linha extra de status.

function AnalysisScreen({
  data,
  materialsBeingPrepared = false,
}: {
  data: ClientPortalData
  materialsBeingPrepared?: boolean
}) {
  const { t, language } = useTranslation()
  const deadline = data.deadline

  if (!deadline?.deadline_date) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-10 text-center">
        <Clock className="h-12 w-12 text-gray-300 mx-auto mb-4" />
        <h2 className="font-semibold text-gray-900 mb-2">{t('portal.analysis.approvedTitle')}</h2>
        <p className="text-sm text-gray-500">{t('portal.analysis.waitingDeadline')}</p>
      </div>
    )
  }

  const daysLeft = businessDaysUntil(deadline.deadline_date)
  const formatted = new Date(deadline.deadline_date + 'T12:00:00').toLocaleDateString(language, {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  })

  return (
    <div className="space-y-4">
      {/* Status banner */}
      <div className="bg-gradient-to-br from-blue-500 via-indigo-500 to-blue-600 rounded-2xl p-7 text-white text-center relative overflow-hidden shadow-lg">
        <div
          className="absolute inset-0 opacity-10"
          style={{ backgroundImage: 'radial-gradient(circle at 20% 80%, white 0%, transparent 50%), radial-gradient(circle at 80% 20%, white 0%, transparent 50%)' }}
        />
        <div className="relative">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-white/20 rounded-2xl mb-4 backdrop-blur-sm">
            <Palette className="h-9 w-9 text-white" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight mb-1">{t('portal.analysis.inProgressTitle')}</h2>
          <p className="text-blue-100 text-sm">{t('portal.analysis.inProgressSubtitle')}</p>
        </div>
      </div>

      {/* Deadline card */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-gradient-to-br from-blue-400 to-indigo-500 rounded-2xl flex items-center justify-center flex-shrink-0">
            <Clock className="h-7 w-7 text-white" />
          </div>
          <div className="flex-1">
            <p className="text-sm text-gray-500 mb-0.5">{t('portal.analysis.deliveryForecast')}</p>
            <p className="text-lg font-bold text-gray-900">{formatted}</p>
            <p className="text-xs text-gray-400 mt-1">
              {daysLeft > 0
                ? t('portal.analysis.daysLeft', { count: daysLeft })
                : daysLeft === 0
                  ? t('portal.analysis.dueToday')
                  : t('portal.analysis.overdue', { count: Math.abs(daysLeft) })
              }
            </p>
          </div>
        </div>
      </div>

      {/* Aviso discreto: materiais sendo preparados */}
      {materialsBeingPrepared && (
        <div className="bg-gradient-to-br from-teal-50 to-cyan-50 rounded-2xl border border-teal-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-white rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm">
              <Package className="h-5 w-5 text-teal-500" />
            </div>
            <p className="text-sm text-gray-700 leading-snug">
              <strong className="text-gray-900">{t('portal.analysis.materialsPreparedBold')}</strong>{' '}
              {t('portal.analysis.materialsPreparedRest')}
            </p>
          </div>
        </div>
      )}

      <div className="text-center py-2">
        <p className="text-xs text-gray-400">
          {t('portal.analysis.emailNotice')}
        </p>
      </div>
    </div>
  )
}

// ── AI photo step ─────────────────────────────────────────────────────────────
// Etapa "Aguardando Foto IA". Aqui o resultado parcial JÁ foi liberado pela
// admin e a cliente precisa enviar a foto adicional para a simulação.
// Após enviar, vê tela de "consultora verificando".
function AiPhotoStep({ token, data, onDone }: { token: string; data: ClientPortalData; onDone: () => void }) {
  const { t } = useTranslation()
  const aiCat = (data.photo_categories || []).find(c => (c as any).is_ai_simulation) as PhotoCategory | undefined

  // Foto já enviada nessa categoria? (status "verificando")
  const aiPhotoSent = !!aiCat && (data.photos || []).some(p => p.category_id === aiCat.id)

  // upload local (apenas durante o envio, não persiste após reload)
  const [uploads, setUploads] = useState<File[]>([])
  const [processing, setProcessing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const aiBatch = useBatchUpload(token, 'ai_photo')
  const [error, setError] = useState('')
  // Enviou a foto errada / quer trocar antes da consultora revisar? Mesma
  // ideia do ReviewScreen: reabre o formulário de upload por cima do estado
  // "verificando" — a foto antiga só é substituída de fato quando ela
  // reenviar (o próprio submitAiPhoto já limpa a anterior no 1º arquivo do
  // lote). É um toggle só local, sem custo até ela realmente reenviar.
  const [adjusting, setAdjusting] = useState(false)

  // Defesa: o plano da cliente NÃO tem categoria de Foto IA, mas a admin
  // mandou pra esta etapa (provavelmente via "Mover para…"). Sem categoria
  // IA não dá pra fazer upload, então o portal mostra:
  //   - Se result já foi liberado: ResultScreen com aiPhotoMode (banner pedindo
  //     a foto adicional). A admin vai coletar a foto fora do sistema (chat
  //     interno, WhatsApp, e-mail).
  //   - Se result NÃO foi liberado: mensagem amigável "aguardando consultora"
  //     pra evitar que a cliente fique sem feedback.
  if (!aiCat) {
    if (data.result) {
      return <ResultScreen token={token} data={data} aiPhotoMode />
    }
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center">
        <AlertCircle className="h-10 w-10 text-amber-500 mx-auto mb-3" />
        <h2 className="font-semibold text-amber-900">{t('portal.aiPhoto.waitingConsultantTitle')}</h2>
        <p className="text-sm text-amber-700 mt-2">
          {t('portal.aiPhoto.waitingConsultantBody')}
        </p>
      </div>
    )
  }

  const addFiles = async (files: File[]) => {
    const remaining = aiCat.max_photos - uploads.length - (aiPhotoSent ? 1 : 0)
    const toAdd = Array.from(files).slice(0, remaining)
    if (toAdd.length === 0) {
      setError(t('portal.imageUpload.limitReached', { count: aiCat.max_photos, max: aiCat.max_photos }))
      return
    }
    setError('')
    setProcessing(true)
    try {
      const processed = await Promise.all(toAdd.map(f => processImage(f)))
      setUploads(u => [...u, ...(processed.filter(Boolean) as File[])])
    } finally {
      setProcessing(false)
    }
  }

  const removeFile = (idx: number) => setUploads(u => u.filter((_, i) => i !== idx))

  // Enquanto ela clicou "ajustar", trata como se a foto ainda não tivesse
  // sido enviada pra fins de EXIBIÇÃO — mas addFiles acima continua usando
  // `aiPhotoSent` puro (dado real do banco) pro cálculo de vagas restantes,
  // já que a foto antiga só é substituída de fato no reenvio.
  const effectiveSent = aiPhotoSent && !adjusting

  const handleSubmit = async () => {
    if (uploads.length === 0) return
    setSubmitting(true)
    setError('')
    try {
      // Só a PRIMEIRA foto do lote limpa as antigas da categoria
      // (clearPrevious=true) — cobre o reenvio pós-rejeição. As demais
      // acumulam. A 1ª sobe sozinha; o resto em paralelo, com progresso.
      const items = uploads.map((file, i) => ({
        id: fileId(file),
        file,
        categoryId: aiCat.id,
        clearPrevious: i === 0,
      }))
      await aiBatch.run(items, async () => {
        // Notificação ÚNICA pra consultora, só depois que TODAS subiram.
        await clientService.notifyAiPhotosSubmitted(token)
        setUploads([])
        setAdjusting(false)
        onDone()
      })
    } catch (e: any) {
      setError(e?.message || t('portal.aiPhoto.genericSendError'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      {aiBatch.modal}
      {/* 1. Resultado parcial com banner adaptado para esta etapa.
            Quando a foto JÁ FOI enviada, troca o banner para "verificando". */}
      {data.result ? (
        effectiveSent
          ? <ResultScreen token={token} data={data} simulatingMode />
          : <ResultScreen token={token} data={data} aiPhotoMode />
      ) : (
        // Caso raro: admin moveu pra ai_photo sem liberar parcial.
        <div className="bg-gradient-to-br from-violet-500 via-purple-500 to-violet-600 rounded-2xl p-6 text-white shadow-lg">
          <div className="inline-flex items-center justify-center w-12 h-12 bg-white/20 rounded-xl mb-3 backdrop-blur-sm">
            <Camera className="h-6 w-6 text-white" />
          </div>
          <h2 className="text-xl font-bold">{t('portal.aiPhoto.sendPhotoTitle')}</h2>
          <p className="text-violet-100 text-sm mt-1">
            {t('portal.aiPhoto.sendPhotoBody')}
          </p>
        </div>
      )}

      {/* 2. Card da etapa de foto IA */}
      {effectiveSent ? (
        // ── Foto já enviada — aguardando validação da consultora ──────────
        <div className="bg-white rounded-2xl border border-violet-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-violet-50 to-purple-50 px-5 py-4 border-b border-violet-100">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-violet-500 text-white flex-shrink-0">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
              <div>
                <h3 className="font-semibold text-gray-900">{t('portal.aiPhoto.photoReceivedTitle')}</h3>
                <p className="text-xs text-gray-600 mt-0.5">{t('portal.aiPhoto.photoReceivedBody')}</p>
              </div>
            </div>
          </div>
          <div className="px-5 py-4 flex items-center gap-3 text-sm text-gray-700">
            <CheckCircle2 className="h-4 w-4 text-green-500 flex-shrink-0" />
            <span>{t('portal.aiPhoto.nothingElseToDo')}</span>
          </div>
          <div className="px-5 pb-4">
            <button
              type="button"
              onClick={() => setAdjusting(true)}
              className="text-sm font-medium text-gray-400 hover:text-gray-600 underline underline-offset-2 transition-colors"
            >
              {t('portal.aiPhoto.wantToAdjustLink')}
            </button>
          </div>
        </div>
      ) : (
        // ── Tela de upload — banner já está acima, sem card intermediário
        <>
          {/* Reaproveita o CategoryCard com o estado local */}
          <CategoryCard
            cat={aiCat}
            index={0}
            uploads={uploads}
            existingPhotos={[]}
            processing={processing}
            error={error}
            onAdd={addFiles}
            onRemove={removeFile}
            onRemoveExisting={() => {}}
            removingExisting={new Set()}
          />

          <button
            onClick={handleSubmit}
            disabled={uploads.length === 0 || submitting || processing}
            className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 to-purple-600 text-white font-semibold py-3.5 px-6 rounded-2xl shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('portal.aiPhoto.sending')}
              </>
            ) : (
              <>
                {t('portal.aiPhoto.sendPhotoBtn')}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>

          {/* Só faz sentido "cancelar" se já existia uma foto enviada antes —
              no primeiro envio (aiPhotoSent=false) não há pra onde voltar. */}
          {aiPhotoSent && adjusting && (
            <button
              type="button"
              onClick={() => { setAdjusting(false); setUploads([]); setError('') }}
              disabled={submitting}
              className="w-full text-center text-sm font-medium text-gray-400 hover:text-gray-600 underline underline-offset-2 py-1 transition-colors disabled:opacity-50"
            >
              {t('portal.aiPhoto.cancelAdjustLink')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

// ── Result screen ────────────────────────────────────────────────────────────

interface RefPhoto {
  type: string
  label: string
  storagePath: string
  url: string
}

// ── Lightbox de zoom pra fotos (Resultado + Etapa de Fotos) ──────────────────
//
// Modal fullscreen com zoom + pan + download. Usado tanto nas fotos da tela
// de Resultado quanto nas fotos já enviadas/adicionadas na etapa de Fotos.
//
//  • Zoom: botões +/−, pinça com 2 dedos no mobile (zoom ancorado no ponto
//    entre os dedos, de 1x a 5x) e duplo toque (alterna 1x ↔ 2.5x).
//    Sempre abre no tamanho normal (ajustado à tela).
//  • Pan: arrastar com 1 dedo/mouse quando zoom > 1, limitado às bordas da imagem.
//  • Download: usa fetch + blob URL pra forçar download (em vez de window.open).
//    Drive precisa estar com permission anyone:reader (patch da Edge Function).
//  • Navegação: setas ← →, ChevronLeft/Right quando há múltiplas fotos.
function PhotoZoomLightbox({ photos, initialIndex, onClose }: {
  photos: Array<{ id: string; url: string; file_name: string; drive_file_id?: string | null }>
  initialIndex: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(initialIndex)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const photo = photos[index]
  const [downloading, setDownloading] = useState(false)

  // ── Gestos de toque (pinça / arrastar / duplo toque) ──────────────────────
  // zoom/pan ficam também em refs pra os handlers de pointer sempre lerem o
  // valor mais recente (sem closure velha durante o gesto).
  const MIN_ZOOM = 1
  const MAX_ZOOM = 5
  const zoomRef = useRef(1)
  const panRef = useRef({ x: 0, y: 0 })
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const gestureRef = useRef<
    | { type: 'pinch'; d: number; mx: number; my: number; zoom: number; pan: { x: number; y: number } }
    | { type: 'pan'; x: number; y: number; pan: { x: number; y: number } }
    | null
  >(null)
  const movedRef = useRef(false)
  const lastTapRef = useRef(0)
  const wrapRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [gesturing, setGesturing] = useState(false)

  // Aplica zoom+pan respeitando limites (não deixa a imagem "fugir" da tela).
  const applyView = (z: number, p: { x: number; y: number }) => {
    const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
    let np = { x: 0, y: 0 }
    if (nz > 1) {
      const wrap = wrapRef.current
      const img = imgRef.current
      const maxX = wrap && img ? Math.max(0, (img.offsetWidth * nz - wrap.clientWidth) / 2) : Infinity
      const maxY = wrap && img ? Math.max(0, (img.offsetHeight * nz - wrap.clientHeight) / 2) : Infinity
      np = { x: Math.max(-maxX, Math.min(maxX, p.x)), y: Math.max(-maxY, Math.min(maxY, p.y)) }
    }
    zoomRef.current = nz
    panRef.current = np
    setZoom(nz)
    setPan(np)
  }

  // Reseta zoom/pan ao trocar de foto — sempre abre no tamanho normal (ajustado à tela)
  useEffect(() => { applyView(1, { x: 0, y: 0 }) }, [index])

  // Navegação por teclado
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && photos.length > 1) setIndex(i => (i - 1 + photos.length) % photos.length)
      if (e.key === 'ArrowRight' && photos.length > 1) setIndex(i => (i + 1) % photos.length)
      if (e.key === '+' || e.key === '=') applyView(zoomRef.current * 1.5, panRef.current)
      if (e.key === '-') applyView(zoomRef.current / 1.5, panRef.current)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [photos.length, onClose])

  const handleDownload = async () => {
    if (!photo) return
    setDownloading(true)
    try {
      const url = photo.drive_file_id
        ? `https://drive.google.com/uc?export=download&id=${photo.drive_file_id}`
        : photo.url
      // Tenta fetch+blob pra forçar download com nome certo. Pode falhar
      // se o Drive servir página de scan antivírus pra arquivos grandes —
      // nesse caso cai pra window.open.
      try {
        const r = await fetch(url)
        if (!r.ok) throw new Error('fetch failed')
        const blob = await r.blob()
        if (blob.size < 1024 && blob.type.startsWith('text/html')) throw new Error('drive html page')
        const blobUrl = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = blobUrl
        a.download = photo.file_name
        document.body.appendChild(a); a.click(); document.body.removeChild(a)
        URL.revokeObjectURL(blobUrl)
      } catch {
        window.open(url, '_blank')
      }
    } finally {
      setDownloading(false)
    }
  }

  const getMid = () => {
    const pts = [...pointersRef.current.values()]
    return {
      x: (pts[0].x + pts[1].x) / 2,
      y: (pts[0].y + pts[1].y) / 2,
      d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
    }
  }

  // (Re)inicia o gesto conforme quantos dedos estão na tela.
  const startGesture = () => {
    const n = pointersRef.current.size
    if (n >= 2) {
      const m = getMid()
      gestureRef.current = { type: 'pinch', d: m.d || 1, mx: m.x, my: m.y, zoom: zoomRef.current, pan: { ...panRef.current } }
    } else if (n === 1) {
      const p = [...pointersRef.current.values()][0]
      gestureRef.current = { type: 'pan', x: p.x, y: p.y, pan: { ...panRef.current } }
    } else {
      gestureRef.current = null
    }
  }

  // Zoom mantendo o ponto (px,py) da tela fixo debaixo dos dedos.
  const zoomAround = (newZoom: number, px: number, py: number, fromZoom: number, fromPan: { x: number; y: number }, anchorX: number, anchorY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect) return applyView(newZoom, fromPan)
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const ratio = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoom)) / fromZoom
    applyView(newZoom, {
      x: (px - cx) - ((anchorX - cx) - fromPan.x) * ratio,
      y: (py - cy) - ((anchorY - cy) - fromPan.y) * ratio,
    })
  }

  // Scroll do mouse (e pinça no trackpad) = zoom ancorado no cursor.
  // Listener nativo com passive:false — o onWheel do React é passivo e não
  // deixaria dar preventDefault (a página de trás rolaria junto).
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const speed = e.ctrlKey ? 0.01 : 0.0015 // ctrlKey = pinça do trackpad
      const next = zoomRef.current * Math.exp(-delta * speed)
      zoomAround(next, e.clientX, e.clientY, zoomRef.current, panRef.current, e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [index, photos.length])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    ;(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointersRef.current.size === 1) movedRef.current = false
    else movedRef.current = true // 2+ dedos nunca conta como "toque"
    setGesturing(true)
    startGesture()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gestureRef.current
    if (!g) return

    if (g.type === 'pinch' && pointersRef.current.size >= 2) {
      const m = getMid()
      zoomAround(g.zoom * (m.d / g.d), m.x, m.y, g.zoom, g.pan, g.mx, g.my)
    } else if (g.type === 'pan') {
      const dx = e.clientX - g.x
      const dy = e.clientY - g.y
      if (Math.hypot(dx, dy) > 8) movedRef.current = true
      if (zoomRef.current > 1) applyView(zoomRef.current, { x: g.pan.x + dx, y: g.pan.y + dy })
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return
    pointersRef.current.delete(e.pointerId)

    if (pointersRef.current.size > 0) {
      // Soltou um dedo da pinça: o que sobrou continua como arrastar
      startGesture()
      return
    }

    gestureRef.current = null
    setGesturing(false)

    // Toque simples (sem arrastar e sem pinça)
    if (e.type === 'pointerup' && !movedRef.current) {
      const now = Date.now()
      if (now - lastTapRef.current < 300) {
        // Duplo toque: alterna entre tamanho normal e 2.5x no ponto tocado
        lastTapRef.current = 0
        if (zoomRef.current > 1) applyView(1, { x: 0, y: 0 })
        else zoomAround(2.5, e.clientX, e.clientY, 1, { x: 0, y: 0 }, e.clientX, e.clientY)
      } else {
        lastTapRef.current = now
        // Toque na área escura (fora da imagem) com zoom normal fecha
        const r = imgRef.current?.getBoundingClientRect()
        const outside = !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        if (outside && zoomRef.current <= 1) onClose()
      }
    }
  }

  if (!photo) return null

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center"
      style={{ touchAction: 'none' }}
    >
      {/* Top bar: download + close */}
      <div className="absolute top-4 right-4 flex gap-2 z-10" onClick={e => e.stopPropagation()}>
        <button
          onClick={handleDownload}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-white bg-white/10 hover:bg-white/20 disabled:opacity-40 rounded-lg backdrop-blur-sm transition-colors"
          title={t('portal.result.downloadPhoto')}
        >
          {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          <span className="hidden sm:inline">{t('portal.common.download')}</span>
        </button>
        <button
          onClick={onClose}
          className="p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
          title={t('portal.common.close')}
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      {/* Zoom controls (canto inferior) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1 z-10 bg-white/10 backdrop-blur-sm rounded-lg p-1" onClick={e => e.stopPropagation()}>
        <button onClick={() => applyView(zoomRef.current / 1.5, panRef.current)} className="p-2 text-white hover:bg-white/20 rounded" title={t('portal.common.decrease')}><ZoomOut className="h-4 w-4" /></button>
        <button onClick={() => applyView(1, { x: 0, y: 0 })} className="px-3 py-2 text-xs text-white hover:bg-white/20 rounded font-medium" title={t('portal.common.fitToScreen')}>{Math.round(zoom * 100)}%</button>
        <button onClick={() => applyView(zoomRef.current * 1.5, panRef.current)} className="p-2 text-white hover:bg-white/20 rounded" title={t('portal.common.increase')}><ZoomIn className="h-4 w-4" /></button>
      </div>

      {/* Prev/Next quando há mais de uma foto */}
      {photos.length > 1 && (
        <>
          <button
            onClick={e => { e.stopPropagation(); setIndex(i => (i - 1 + photos.length) % photos.length) }}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-10 p-2 text-white bg-white/10 hover:bg-white/20 rounded-full backdrop-blur-sm transition-colors"
            title={t('portal.common.previous')}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            onClick={e => { e.stopPropagation(); setIndex(i => (i + 1) % photos.length) }}
            className="absolute right-4 top-1/2 -translate-y-1/2 z-10 p-2 text-white bg-white/10 hover:bg-white/20 rounded-full backdrop-blur-sm transition-colors"
            title={t('portal.common.next')}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </>
      )}

      {/* Container da imagem com pan via pointer events */}
      <div
        ref={wrapRef}
        className="w-full h-full flex items-center justify-center overflow-hidden select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ cursor: zoom > 1 ? (gesturing ? 'grabbing' : 'grab') : 'default', touchAction: 'none' }}
      >
        <img
          ref={imgRef}
          src={photo.url}
          alt={photo.file_name}
          className="max-w-full max-h-full object-contain"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            // Sem transição durante o gesto (senão a pinça fica "borrachuda")
            transition: gesturing ? 'none' : 'transform 0.2s',
            touchAction: 'none',
            pointerEvents: 'none', // os gestos ficam no container
          }}
          draggable={false}
        />
      </div>

      {/* Contador */}
      {photos.length > 1 && (
        <div className="absolute top-4 left-4 z-10 px-3 py-1.5 bg-white/10 backdrop-blur-sm rounded-lg text-white text-sm">
          {index + 1} / {photos.length}
        </div>
      )}
    </div>
  )
}

// ── Visualizador de PDF página-a-página (mobile-friendly) ───────────────────
//
// A maioria dos navegadores mobile (Chrome/Safari Android e iOS) não tem
// visualizador de PDF nativo dentro de um <iframe> — só quando o PDF é a
// própria página. Por isso, em vez de <iframe src={blobUrl}>, renderizamos
// cada página como um <canvas> (via pdf.js) dentro de um container comum
// com overflow-y: auto — aí o scroll com o dedo funciona igual em qualquer
// navegador, porque é scroll de DOM normal, não do plugin de PDF do browser.
function PdfPageViewer({ fileBlob, zoom, onReady }: { fileBlob: Blob; zoom: number; onReady?: () => void }) {
  const { language } = useTranslation()
  const isPt = language.startsWith('pt')
  const containerRef = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null)
  const [error, setError] = useState(false)
  // Incrementado pelo botão "Tentar novamente" pra forçar o efeito a rodar de novo.
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    let pdfDoc: any = null
    const imgUrls: string[] = [] // object URLs das imagens já criadas — revogados no cleanup
    setProgress(null)
    setError(false)

    ;(async () => {
      try {
        // Passa os BYTES crus (`data`) em vez de uma URL `blob:` — evita
        // qualquer ambiguidade de como o pdf.js resolve URLs de blob (foi
        // isso que causava "expected either data, range, or url parameter"
        // mesmo com uma blob: URL recém-criada e válida).
        const arrayBuffer = await fileBlob.arrayBuffer()
        if (cancelled) return
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) })
        pdfDoc = await loadingTask.promise
        if (cancelled) return

        const container = containerRef.current
        if (!container) return
        container.innerHTML = ''

        const total = pdfDoc.numPages
        setProgress({ current: 0, total })

        // Largura disponível determina a escala de renderização de cada
        // página — assim cada página já nasce ajustada à tela (sem precisar
        // de zoom pra ler), igual ao comportamento do PdfInstruction.
        const containerWidth = Math.max(container.clientWidth - 16, 280)

        for (let pageNum = 1; pageNum <= total; pageNum++) {
          if (cancelled) break
          const page = await pdfDoc.getPage(pageNum)
          const baseViewport = page.getViewport({ scale: 1 })
          // 2x pra ficar nítido em telas retina, mesmo exibindo em containerWidth
          const scale = (containerWidth / baseViewport.width)
          const viewport = page.getViewport({ scale: scale * 2 })

          // Renderiza num <canvas> OFFSCREEN (nunca entra no DOM) e converte
          // pra imagem estática logo em seguida. Manter dezenas de <canvas>
          // "vivos" no DOM estoura o limite de memória de canvas do Safari/
          // iOS — aí ele apaga canvases silenciosamente (sem erro nenhum),
          // exatamente o "pisca e volta pro cinza ao rolar". Imagem estática
          // não tem esse limite.
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          const ctx = canvas.getContext('2d')!
          await page.render({ canvasContext: ctx, viewport }).promise
          if (cancelled) break

          const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
          if (cancelled) break

          const img = document.createElement('img')
          if (blob) {
            const imgUrl = URL.createObjectURL(blob)
            imgUrls.push(imgUrl)
            img.src = imgUrl
          } else {
            // Fallback raro (toBlob falhou) — usa data URL mesmo sendo mais pesado.
            img.src = canvas.toDataURL('image/jpeg', 0.85)
          }
          img.alt = `${isPt ? 'Página' : 'Page'} ${pageNum}`
          img.style.width = `${containerWidth}px`
          img.style.display = 'block'
          img.style.margin = '0 auto 10px auto'
          img.style.borderRadius = '4px'
          img.style.boxShadow = '0 1px 6px rgba(0,0,0,0.35)'

          container.appendChild(img)
          setProgress({ current: pageNum, total })
          if (pageNum === 1) onReady?.()
        }
      } catch (e) {
        console.error('Erro ao renderizar PDF:', e)
        if (!cancelled) setError(true)
      }
    })()

    return () => {
      cancelled = true
      if (pdfDoc) pdfDoc.destroy?.()
      imgUrls.forEach(u => URL.revokeObjectURL(u))
    }
  }, [fileBlob, retryKey])

  if (error) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-white text-sm px-6 text-center">
        <AlertCircle className="h-8 w-8" />
        <p>{isPt ? 'Não foi possível abrir a prévia deste PDF.' : 'Could not open a preview for this PDF.'}</p>
        <button
          onClick={() => setRetryKey(k => k + 1)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg"
        >
          {isPt ? 'Tentar novamente' : 'Try again'}
        </button>
      </div>
    )
  }

  const firstPageReady = !!progress && progress.current >= 1
  const pct = progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : null

  return (
    <div
      className="w-full h-full overflow-auto bg-gray-300"
      style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y pinch-zoom' }}
    >
      {!firstPageReady && (
        <div className="flex flex-col items-center justify-center gap-2 py-16">
          <ProgressRing pct={pct} barColor="white" trackColor="rgba(255,255,255,0.3)" textColor="#ffffff" />
          {progress && progress.total > 1 && (
            <p className="text-xs text-white/80">
              {isPt ? `Página ${progress.current} de ${progress.total}` : `Page ${progress.current} of ${progress.total}`}
            </p>
          )}
        </div>
      )}
      {/* `zoom` (não `transform: scale`) porque reflui o layout de verdade —
          assim o overflow:auto acima consegue rolar até as bordas do
          conteúdo ampliado, coisa que um transform sozinho não permite. */}
      <div ref={containerRef} className="px-2 pt-3 pb-6" style={{ zoom }} />
    </div>
  )
}

// ── Anel de progresso circular com porcentagem no meio ───────────────────────
// Usado tanto durante o download do arquivo quanto durante a preparação
// das páginas do PDF — substitui o spinner genérico por um número real,
// já que os arquivos de simulação chegam a 20-30MB e demoram mesmo.
function ProgressRing({ pct, size = 56, trackColor = '#e5e7eb', barColor, textColor = '#374151' }: {
  pct: number | null
  size?: number
  trackColor?: string
  barColor?: string
  textColor?: string
}) {
  const r = 16
  const circumference = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(100, pct ?? 0))
  return (
    <div className="relative" style={{ height: size, width: size }}>
      <svg viewBox="0 0 36 36" style={{ height: size, width: size }} className="-rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke={trackColor} strokeWidth="3" />
        <circle
          cx="18" cy="18" r={r} fill="none"
          stroke={barColor || 'var(--client-accent, #ec4899)'}
          strokeWidth="3"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center text-xs font-semibold"
        style={{ color: textColor }}
      >
        {pct !== null ? `${clamped}%` : ''}
      </span>
    </div>
  )
}

// ── Preview modal para documentos do Resultado (PDF / outros) ────────────────
//
// Busca o arquivo (via file-proxy quando é do Drive, senão a URL pública),
// gera um blob: URL local e renderiza num <iframe> em tela cheia — mesmo
// mecanismo do PortalAudioPlayer/handleDownload, então funciona mesmo quando
// o arquivo não é publicamente acessível. Tem botão de baixar dentro do
// próprio visualizador, além do "Baixar" que já existe na lista de arquivos.
//
// O download é feito em streaming (não `res.blob()` direto) pra dar pra
// mostrar % de bytes recebidos — essencial pros PDFs de simulação, que
// chegam a 20-30MB e demoram mesmo pra baixar em rede móvel.
function FilePreviewModal({
  file, token, onClose, onDownload, downloading,
}: {
  file: any
  token?: string
  onClose: () => void
  onDownload: (file: any) => void
  downloading: boolean
}) {
  const { language } = useTranslation()
  const isPt = language.startsWith('pt')
  const [fileBlob, setFileBlob] = useState<Blob | null>(null)
  const [loadErr, setLoadErr] = useState(false)
  // null = sem info de tamanho total (não dá pra calcular %); 0-100 = % real de bytes já baixados
  const [fetchPct, setFetchPct] = useState<number | null>(null)
  // Zoom do PDF fica aqui (não dentro do PdfPageViewer) pra poder mostrar os
  // botões no CABEÇALHO — um controle flutuante sobre o conteúdo pode ficar
  // escondido atrás da barra de endereço/abas do navegador no celular.
  const [zoom, setZoom] = useState(1)
  const [pdfReady, setPdfReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setFileBlob(null)
    setLoadErr(false)
    setFetchPct(null)
    setZoom(1)
    setPdfReady(false)
    ;(async () => {
      try {
        const url = file.drive_file_id && token
          ? driveStorage.filePortalProxyUrl(file.drive_file_id, token)
          : clientService.getResultFileUrl(file)
        const res = await fetch(url, { signal: controller.signal })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)

        const contentLength = Number(res.headers.get('content-length') || 0)
        let raw: Blob

        if (res.body && contentLength > 0) {
          const reader = res.body.getReader()
          const chunks: Uint8Array[] = []
          let received = 0
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (cancelled) return
            if (value) {
              chunks.push(value)
              received += value.byteLength
              setFetchPct(Math.min(99, Math.round((received / contentLength) * 100)))
            }
          }
          raw = new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') || undefined })
        } else {
          // Proxy não devolveu content-length — sem como calcular %, fica
          // indeterminado (o anel mostra sem número) até terminar.
          raw = await res.blob()
        }

        if (cancelled) return
        setFetchPct(100)
        const kind = getResultFileKind(file.file_name)
        const mime = kind === 'pdf' ? 'application/pdf' : (raw.type || undefined)
        const typed = mime && raw.type !== mime ? new Blob([raw], { type: mime }) : raw
        setFileBlob(typed)
      } catch (e: any) {
        // AbortError acontece quando o efeito é cancelado de propósito
        // (troca de arquivo, fechou o modal, ou o duplo-mount do React em
        // desenvolvimento) — não é uma falha real, não mostra erro pra cliente.
        if (!cancelled && e?.name !== 'AbortError') setLoadErr(true)
      }
    })()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [file, token])

  const label = file.file_name || (isPt ? 'Arquivo' : 'File')
  const isPdf = getResultFileKind(file.file_name) === 'pdf'

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-white shadow" onClick={e => e.stopPropagation()}>
        <span className="text-sm font-semibold text-gray-800 flex items-center gap-2 min-w-0">
          <FileText className="h-4 w-4 text-[var(--client-accent)] flex-shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <div className="flex items-center gap-1 flex-shrink-0">
          {/* Zoom no cabeçalho (não flutuando sobre o conteúdo) — assim
              nunca fica escondido atrás da barra do navegador no celular. */}
          {isPdf && pdfReady && (
            <div className="flex items-center gap-0.5 mr-1 border-r border-gray-200 pr-1.5">
              <button
                onClick={() => setZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg"
                title={isPt ? 'Diminuir' : 'Zoom out'}
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                onClick={() => setZoom(1)}
                className="px-1.5 py-1 text-xs text-gray-600 hover:bg-gray-100 rounded-lg font-medium min-w-[3ch] text-center"
                title={isPt ? 'Ajustar à tela' : 'Fit to screen'}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                onClick={() => setZoom(z => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg"
                title={isPt ? 'Aumentar' : 'Zoom in'}
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          )}
          <button
            onClick={() => onDownload(file)}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 text-xs text-gray-600 hover:text-gray-900 px-2 py-1 disabled:opacity-50"
          >
            {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {isPt ? 'Baixar' : 'Download'}
          </button>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-hidden bg-gray-100" onClick={e => e.stopPropagation()}>
        {!fileBlob && !loadErr && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3">
            <ProgressRing pct={fetchPct} />
            <p className="text-xs text-gray-500">
              {isPt ? 'Abrindo documento...' : 'Opening document...'}
            </p>
          </div>
        )}
        {loadErr && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-white text-sm px-6 text-center">
            <AlertCircle className="h-8 w-8" />
            <p>{isPt ? 'Não foi possível carregar a prévia deste arquivo.' : 'Could not load a preview for this file.'}</p>
            <button
              onClick={() => onDownload(file)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg"
            >
              <Download className="h-4 w-4" /> {isPt ? 'Baixar arquivo' : 'Download file'}
            </button>
          </div>
        )}
        {/* PDF: renderiza página-a-página com os bytes crus (scroll de DOM
            normal, funciona no mobile). Outros tipos: cai pro <iframe> com
            uma blob: URL local (funciona bem pra texto/imagem; formatos
            binários como .docx/.xlsx normalmente só oferecem baixar mesmo). */}
        {fileBlob && isPdf && (
          <PdfPageViewer fileBlob={fileBlob} zoom={zoom} onReady={() => setPdfReady(true)} />
        )}
        {fileBlob && !isPdf && <IframeFileViewer fileBlob={fileBlob} label={label} />}
      </div>
    </div>
  )
}

// ── <iframe> com blob: URL local, só pra arquivos que não são PDF ───────────
// Isolado num componente próprio pra criar/revogar a URL certinho (um único
// URL.createObjectURL por Blob, revogado quando o Blob muda ou desmonta).
function IframeFileViewer({ fileBlob, label }: { fileBlob: Blob; label: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const created = URL.createObjectURL(fileBlob)
    setUrl(created)
    return () => URL.revokeObjectURL(created)
  }, [fileBlob])
  if (!url) return null
  return <iframe src={url} className="w-full h-full" title={label} />
}

function ResultScreen({
  token, data,
  simulatingMode = false,
  aiPhotoMode = false,
}: {
  token: string
  data: ClientPortalData
  simulatingMode?: boolean
  aiPhotoMode?: boolean
}) {
  const { t, language } = useTranslation()
  const result = data.result

  const [aiPrompt, setAiPrompt] = useState<string | null>(null)
  const [aiRefPhotoUrl, setAiRefPhotoUrl] = useState<string | null>(null)
  const [aiRefPhotos, setAiRefPhotos] = useState<RefPhoto[]>([])
  const [aiFolderConfig, setAiFolderConfig] = useState<any>(null)
  const [loadingPrompt, setLoadingPrompt] = useState(true)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  // Role do admin dono do cliente. Buscado via RPC `get_client_owner_role` que
  // roda como SECURITY DEFINER (o ClientPortal não tem auth, acesso via token).
  // Começa null e fica hidratado depois — default é "esconder folder_url",
  // garantindo que não pisca a pasta pra cliente de admin comum durante o load.
  const [ownerRole, setOwnerRole] = useState<string | null>(null)

  // Preview (visualizar) de um arquivo da lista de Documentos — abre em
  // modal fullscreen (FilePreviewModal). Download continua disponível ali
  // dentro também.
  const [previewFile, setPreviewFile] = useState<any | null>(null)

  // "Baixar tudo" — empacota todos os arquivos do resultado (documentos,
  // áudios e fotos) num .zip só, gerado no navegador da cliente (JSZip).
  const [zipping, setZipping] = useState(false)
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    ;(async () => {
      try {
        const { data: role, error } = await supabase.rpc('get_client_owner_role', { p_token: token })
        if (cancelled) return
        if (error) console.warn('[ClientPortal] get_client_owner_role:', error)
        setOwnerRole(typeof role === 'string' ? role : null)
      } catch (e) {
        if (!cancelled) console.warn('[ClientPortal] owner_role fetch falhou:', e)
      }
    })()
    return () => { cancelled = true }
  }, [token])

  // Prazo de retenção dos arquivos (dias após liberação até a limpeza
  // automática apagar tudo do Drive). Vem de admin_content.settings, via
  // RPC pública (token da cliente, sem auth) — mesmo padrão do
  // get_client_owner_role acima. null = limpeza automática desligada
  // pra essa consultora (não mostra aviso nenhum).
  // extendedUntil: quando a admin dá prazo extra (ex: +15 dias) pra baixar
  // depois que a cliente perdeu o prazo padrão, vira a data-limite real —
  // sempre que for MAIOR que a data calculada por released_at + days.
  const [fileRetention, setFileRetention] = useState<{ enabled: boolean; days: number; extendedUntil: string | null } | null>(null)
  useEffect(() => {
    if (!token) return
    let cancelled = false
    ;(async () => {
      try {
        const { data, error } = await supabase.rpc('get_client_file_retention', { p_token: token })
        if (cancelled) return
        if (error) { console.warn('[ClientPortal] get_client_file_retention:', error); return }
        if (data) setFileRetention({ enabled: data.enabled ?? true, days: data.days ?? 90, extendedUntil: data.extendedUntil ?? null })
      } catch (e) {
        if (!cancelled) console.warn('[ClientPortal] file_retention fetch falhou:', e)
      }
    })()
    return () => { cancelled = true }
  }, [token])

  // Botão da loja / descontos — configurado pela admin (enabled + nome + link),
  // vale pra todas as clientes dela. RPC pública por token (sem auth).
  const [storeLink, setStoreLink] = useState<{ title: string; subtitle: string; cta: string; stores: string[]; image: string; layout: 'banner' | 'square'; url: string; enabled: boolean } | null>(null)
  useEffect(() => {
    if (!token) return
    let cancelled = false
    ;(async () => {
      try {
        const { data, error } = await supabase.rpc('get_client_store_link', { p_token: token })
        if (cancelled || error || !data) return
        if (data.enabled && data.url) setStoreLink({
          enabled: true,
          title: data.label || '',
          subtitle: data.subtitle || '',
          cta: data.cta || '',
          stores: String(data.stores || '').split(',').map((x: string) => x.trim()).filter(Boolean),
          image: data.image || '',
          layout: data.layout === 'square' ? 'square' : 'banner',
          url: data.url,
        })
      } catch (e) {
        if (!cancelled) console.warn('[ClientPortal] get_client_store_link falhou:', e)
      }
    })()
    return () => { cancelled = true }
  }, [token])

  const handleDownload = async (file: any) => {
    if (downloadingId) return
    setDownloadingId(file.id)
    try {
      // Arquivos do Drive: usa o proxy da Edge Function (/file-proxy), que
      // já devolve os bytes com Content-Disposition setado com o nome
      // certo (file.file_name), servido pelo nosso próprio domínio — sem
      // depender do CORS instável do drive.google.com (que às vezes libera
      // fetch() cross-origin e às vezes não, causando o nome errado e a
      // aba que fica só carregando no celular).
      const url = file.drive_file_id
        ? driveStorage.filePortalProxyUrl(file.drive_file_id, token)
        : clientService.getResultFileUrl(file)

      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const rawBlob = await res.blob()

      // Garante content-type correto independente do header devolvido pelo storage
      const blob = (!file.drive_file_id && rawBlob.type !== 'application/pdf')
        ? new Blob([rawBlob], { type: 'application/pdf' })
        : rawBlob

      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = file.file_name
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)

      // ✅ NÃO revogar imediatamente: o browser ainda lê os bytes do blob
      // de forma assíncrona após o click. Revogar na mesma tick trunca
      // PDFs grandes (10–30 MB), resultando em arquivo corrompido no disco.
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000)
    } catch (err) {
      console.error('Erro ao baixar arquivo:', err)
      // fallback: abre na aba mesmo (só chega aqui se o proxy falhar de
      // verdade, ex: admin desconectou o Drive)
      window.open(clientService.getResultFileUrl(file), '_blank')
    } finally {
      setDownloadingId(null)
    }
  }

  // Baixa TODOS os arquivos do resultado (documentos + áudios + fotos) e
  // empacota num único .zip pra cliente salvar de uma vez. Usa a mesma
  // origem de bytes que handleDownload (file-proxy do Drive, ou URL pública
  // pra arquivos legados) — não depende de nenhum acesso público novo.
  const handleDownloadAllZip = async (allFiles: any[]) => {
    if (zipping || allFiles.length === 0) return
    setZipping(true)
    setZipProgress({ done: 0, total: allFiles.length })
    try {
      const zip = new JSZip()
      const usedNames = new Set<string>()
      const uniqueName = (name: string) => {
        let finalName = name || 'arquivo'
        let i = 1
        while (usedNames.has(finalName)) {
          const dot = name.lastIndexOf('.')
          finalName = dot > 0 ? `${name.slice(0, dot)} (${i})${name.slice(dot)}` : `${name} (${i})`
          i++
        }
        usedNames.add(finalName)
        return finalName
      }

      for (const file of allFiles) {
        try {
          const url = file.drive_file_id
            ? driveStorage.filePortalProxyUrl(file.drive_file_id, token)
            : clientService.getResultFileUrl(file)
          const res = await fetch(url)
          if (res.ok) {
            const blob = await res.blob()
            zip.file(uniqueName(file.file_name), blob)
          }
        } catch {
          // Um arquivo falhando não deve travar o zip inteiro — segue pros outros.
        } finally {
          setZipProgress(p => p ? { ...p, done: p.done + 1 } : p)
        }
      }

      const content = await zip.generateAsync({ type: 'blob' })
      const blobUrl = URL.createObjectURL(content)
      const anchor = document.createElement('a')
      anchor.href = blobUrl
      const baseName = (data.client.full_name || 'arquivos').trim()
      anchor.download = `${baseName} - Arquivos.zip`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000)
    } catch (err) {
      console.error('Erro ao gerar zip:', err)
      alert(language.startsWith('pt')
        ? 'Não foi possível gerar o arquivo .zip. Tente baixar os arquivos individualmente.'
        : 'Could not generate the .zip file. Please try downloading the files individually.')
    } finally {
      setZipping(false)
      setZipProgress(null)
    }
  }

  useEffect(() => {
    // Usa RPC com SECURITY DEFINER para buscar dados de IA sem necessitar
    // de sessão autenticada. Evita o erro "Invalid Refresh Token" que ocorria
    // ao fazer queries diretas em `clients` e `ai_folders` sem auth no portal.
    ;(async () => {
      try {
        const { data: row, error } = await supabase.rpc('get_client_ai_config', { p_token: token })
        if (error || !row) {
          setLoadingPrompt(false)
          return
        }

        setAiPrompt(row.ai_prompt || null)

        if (row.ai_reference_photos && Array.isArray(row.ai_reference_photos) && row.ai_reference_photos.length > 0) {
          const photos: RefPhoto[] = row.ai_reference_photos.map((p: any) => {
            const driveId = p.driveFileId || p.drive_file_id
            const url = driveId
              ? driveStorage.viewUrl(driveId)
              : supabase.storage.from('client-photos').getPublicUrl(p.storagePath).data.publicUrl
            return {
              type: (p.typeId || p.type || 'geral') as string,
              label: p.typeName || p.label || p.typeId || p.type || 'Geral',
              storagePath: p.storagePath || driveId || '',
              url,
            }
          })
          setAiRefPhotos(photos)
          const geral = photos.find(p => p.type === 'geral')
          if (geral) setAiRefPhotoUrl(geral.url)
          else if (photos.length > 0) setAiRefPhotoUrl(photos[0].url)
        } else if (row.ai_reference_photo_path) {
          // Legado: campo único string (caminho do bucket antigo)
          const { data: urlData } = supabase.storage.from('client-photos').getPublicUrl(row.ai_reference_photo_path)
          setAiRefPhotoUrl(urlData.publicUrl)
          setAiRefPhotos([{
            type: 'geral',
            label: 'Foto Geral/Rosto',
            storagePath: row.ai_reference_photo_path,
            url: urlData.publicUrl,
          }])
        }

        if (row.folder_config) {
          setAiFolderConfig(typeof row.folder_config === 'string' ? JSON.parse(row.folder_config) : row.folder_config)
        }
      } catch {}
      setLoadingPrompt(false)
    })()
  }, [token])

  if (!result) return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center">
      <Lock className="h-12 w-12 text-gray-300 mx-auto mb-4" />
      <h2 className="font-semibold text-gray-900">{t('portal.result.prepStateTitle')}</h2>
      <p className="text-sm text-gray-500 mt-2">{t('portal.result.prepStateBody')}</p>
    </div>
  )

  const files: typeof result.files = result.files ?? []

  // Separa os arquivos do resultado por tipo pra renderizar em seções
  // distintas (Documentos / Áudios / Fotos). Tipo é detectado pela extensão
  // do nome — não temos coluna mime_type em client_result_files.
  const pdfs   = files.filter((f: any) => getResultFileKind(f.file_name) === 'pdf')
  const audios = files.filter((f: any) => getResultFileKind(f.file_name) === 'audio')
  const images = files.filter((f: any) => getResultFileKind(f.file_name) === 'image')
  const others = files.filter((f: any) => getResultFileKind(f.file_name) === 'other')

  // Lightbox de foto (state local — abre quando a cliente clica numa miniatura)
  const [photoLightbox, setPhotoLightbox] = useState<{ photos: any[]; index: number } | null>(null)

  // Visibilidade do `folder_url` (link da pasta vinda do FoldersManager).
  // Regra de produto: SÓ aparece pra clientes pertencentes a um super_admin.
  // Pra clientes de admin comum o link da pasta nunca é mostrado, mesmo que
  // o campo esteja preenchido no banco.
  const canSeeFolderUrl = ownerRole === 'super_admin'
  const folderUrl = canSeeFolderUrl ? result.folder_url : null

  // Link manual extra colocado pelo admin na aba Resultado. Sempre aparece
  // pra cliente (independente do role do admin dono).
  const customLinkUrl = (result as any).custom_link_url as string | undefined
  const hasContent = folderUrl || customLinkUrl || files.length > 0 || result.observations

  return (
    <div className="space-y-4">
      {/* Banner — muda conforme o modo */}
      {aiPhotoMode ? (
        <>
          <div className="bg-gradient-to-br from-violet-500 via-purple-500 to-violet-600 rounded-2xl p-7 text-white text-center relative overflow-hidden shadow-lg">
            <div
              className="absolute inset-0 opacity-10"
              style={{ backgroundImage: 'radial-gradient(circle at 20% 80%, white 0%, transparent 50%), radial-gradient(circle at 80% 20%, white 0%, transparent 50%)' }}
            />
            <div className="relative">
              <div className="inline-flex items-center justify-center w-16 h-16 bg-white/20 rounded-2xl mb-4 backdrop-blur-sm">
                <Camera className="h-9 w-9 text-white" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">{t('portal.aiPhoto.sendPhotoTitle')}</h2>
              <p className="text-violet-100 text-sm mt-1.5">
                {t('portal.result.aiPhotoBannerBody')}
              </p>
            </div>
          </div>
        </>
      ) : simulatingMode ? (
        <>
          <div className="bg-gradient-to-br from-violet-500 via-purple-500 to-violet-600 rounded-2xl p-7 text-white text-center relative overflow-hidden shadow-lg">
            <div
              className="absolute inset-0 opacity-10"
              style={{ backgroundImage: 'radial-gradient(circle at 20% 80%, white 0%, transparent 50%), radial-gradient(circle at 80% 20%, white 0%, transparent 50%)' }}
            />
            <div className="relative">
              <div className="inline-flex items-center justify-center w-16 h-16 bg-white/20 rounded-2xl mb-4 backdrop-blur-sm">
                <Sparkles className="h-9 w-9 text-white" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">{t('portal.result.simulatingTitle')}</h2>
              <p className="text-violet-100 text-sm mt-1.5">
                {t('portal.result.simulatingBody')}
              </p>
            </div>
          </div>

          {/* Card de prazo final */}
          {data.deadline?.deadline_date && (() => {
            const daysLeft = businessDaysUntil(data.deadline.deadline_date)
            const formatted = new Date(data.deadline.deadline_date + 'T12:00:00').toLocaleDateString(language, {
              weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
            })
            return (
              <div className="bg-white rounded-2xl border border-violet-200 shadow-sm p-5">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-gradient-to-br from-violet-400 to-purple-500 rounded-2xl flex items-center justify-center flex-shrink-0">
                    <Clock className="h-6 w-6 text-white" />
                  </div>
                  <div className="flex-1">
                    <p className="text-xs text-gray-500 mb-0.5">{t('portal.result.finalDeliveryForecast')}</p>
                    <p className="text-base font-bold text-gray-900">{formatted}</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {daysLeft > 0
                        ? t('portal.analysis.daysLeft', { count: daysLeft })
                        : daysLeft === 0
                          ? t('portal.analysis.dueToday')
                          : t('portal.analysis.overdue', { count: Math.abs(daysLeft) })
                      }
                    </p>
                  </div>
                </div>
              </div>
            )
          })()}
        </>
      ) : (
        <div className="bg-gradient-to-br from-[var(--client-accent)] via-[var(--client-accent)] to-[var(--client-accent-dark)] rounded-2xl p-7 text-white text-center relative overflow-hidden shadow-lg">
          <div
            className="absolute inset-0 opacity-10"
            style={{ backgroundImage: 'radial-gradient(circle at 20% 80%, white 0%, transparent 50%), radial-gradient(circle at 80% 20%, white 0%, transparent 50%)' }}
          />
          <div className="relative">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-white/20 rounded-2xl mb-4 backdrop-blur-sm">
              <CheckCircle className="h-9 w-9 text-white" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">{t('portal.result.readyTitle')}</h2>
            <p className="text-[var(--client-accent-soft2)] text-sm mt-1.5">{t('portal.result.readySubtitle')}</p>
          </div>
        </div>
      )}

      {/* Aviso de prazo de retenção — só no resultado FINAL (não em preview/
          simulação) e só quando a consultora não desligou a limpeza automática
          em Configurações. O mesmo prazo já foi avisado por e-mail. */}
      {!simulatingMode && !aiPhotoMode && fileRetention?.enabled && result.released_at && (() => {
        const isPt = language.startsWith('pt')
        const releasedAt = new Date(result.released_at)
        const computedDeleteAt = new Date(releasedAt.getTime() + fileRetention.days * 24 * 60 * 60 * 1000)
        // Se a admin deu prazo extra e ele for depois do prazo padrão, vale o extra.
        const extendedUntil = fileRetention.extendedUntil ? new Date(fileRetention.extendedUntil) : null
        const deleteAt = extendedUntil && extendedUntil.getTime() > computedDeleteAt.getTime() ? extendedUntil : computedDeleteAt
        const daysLeft = Math.ceil((deleteAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000))
        const expired = daysLeft <= 0
        const formattedDeleteDate = deleteAt.toLocaleDateString(language, {
          day: '2-digit', month: 'long', year: 'numeric',
        })

        return (
          <div className={`bg-white rounded-2xl border shadow-sm p-5 ${expired ? 'border-red-200' : 'border-amber-200'}`}>
            <div className="flex items-start gap-4">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 bg-gradient-to-br ${expired ? 'from-red-400 to-[var(--client-accent)]' : 'from-amber-400 to-orange-500'}`}>
                <Clock className="h-6 w-6 text-white" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-gray-900">
                  {expired
                    ? (isPt ? 'Prazo de download encerrado' : 'Download window closed')
                    : (isPt ? `Baixe seus arquivos em até ${daysLeft} dia${daysLeft === 1 ? '' : 's'}` : `Download your files within ${daysLeft} day${daysLeft === 1 ? '' : 's'}`)}
                </p>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  {expired
                    ? (isPt
                        ? 'O prazo para download já passou e os arquivos foram excluídos permanentemente do nosso sistema. Não é possível fornecê-los novamente.'
                        : 'The download window has passed and the files have been permanently deleted from our system. We are unable to provide them again.')
                    : (isPt
                        ? `Por questão de espaço, fotos e arquivos deste resultado são excluídos permanentemente em ${formattedDeleteDate}. Depois desse prazo não é possível recuperá-los.`
                        : `For storage reasons, the photos and files for this result will be permanently deleted on ${formattedDeleteDate}. After that date they cannot be recovered.`)}
                </p>
              </div>
            </div>
          </div>
        )
      })()}

      {!hasContent && (
        <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-8 text-center">
          <Clock className="h-12 w-12 text-amber-300 mx-auto mb-4" />
          <h2 className="font-semibold text-gray-900">{t('portal.result.materialsPreparingTitle')}</h2>
          <p className="text-sm text-gray-500 mt-2 leading-relaxed">
            {t('portal.result.materialsPreparingBody')}
          </p>
        </div>
      )}

      {folderUrl && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <ExternalLink className="h-5 w-5 text-[var(--client-accent-light)]" /> {t('portal.result.folderTitle')}
          </h3>
          <a
            href={folderUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 p-4 bg-gradient-to-r from-[var(--client-accent-soft)] to-[var(--client-accent-soft)] rounded-xl border border-[var(--client-accent-soft2)] hover:from-[var(--client-accent-soft2)] hover:to-[var(--client-accent-soft2)] transition-all group"
          >
            <div className="w-11 h-11 bg-gradient-to-br from-[var(--client-accent-light)] to-[var(--client-accent)] rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
              <ExternalLink className="h-5 w-5 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[var(--client-accent-dark)]">{t('portal.result.folderCta')}</p>
              <p className="text-xs text-[var(--client-accent-light)] mt-0.5">{t('portal.result.folderCtaNote')}</p>
            </div>
            <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[var(--client-accent-soft2)] group-hover:bg-[var(--client-accent-soft2)] flex items-center justify-center transition-colors">
              <ExternalLink className="h-3.5 w-3.5 text-[var(--client-accent)]" />
            </div>
          </a>
        </div>
      )}

      {/* Link manual da consultora — vem do campo custom_link_url do client_results,
          editado em ClientsManager → aba Resultado → "Link de acesso". Aparece pra
          QUALQUER cliente (independente do role do admin dono), diferente do
          folderUrl acima que é só pra cliente de super_admin. */}
      {customLinkUrl && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <ExternalLink className="h-5 w-5 text-[var(--client-accent-light)]" /> {t('portal.result.linkTitle')}
          </h3>
          <a
            href={customLinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 p-4 bg-gradient-to-r from-[var(--client-accent-soft)] to-[var(--client-accent-soft)] rounded-xl border border-[var(--client-accent-soft2)] hover:from-[var(--client-accent-soft2)] hover:to-[var(--client-accent-soft2)] transition-all group"
          >
            <div className="w-11 h-11 bg-gradient-to-br from-[var(--client-accent-light)] to-[var(--client-accent)] rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
              <ExternalLink className="h-5 w-5 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[var(--client-accent-dark)]">{t('portal.result.linkCta')}</p>
              <p className="text-xs text-[var(--client-accent-light)] mt-0.5">{t('portal.result.linkCtaNote')}</p>
            </div>
            <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[var(--client-accent-soft2)] group-hover:bg-[var(--client-accent-soft2)] flex items-center justify-center transition-colors">
              <ExternalLink className="h-3.5 w-3.5 text-[var(--client-accent)]" />
            </div>
          </a>
        </div>
      )}

      {(pdfs.length > 0 || others.length > 0) && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <FileText className="h-5 w-5 text-[var(--client-accent-light)]" /> {t('portal.result.documentsTitle')}
          </h3>
          <div className="space-y-2">
            {[...pdfs, ...others].map((file: any) => (
              <div
                key={file.id}
                className="flex items-center gap-2 p-3.5 bg-gray-50 hover:bg-[var(--client-accent-soft)] rounded-xl border border-transparent hover:border-[var(--client-accent-soft2)] transition-all group"
              >
                <div className="w-10 h-10 bg-gradient-to-br from-red-400 to-[var(--client-accent)] rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm">
                  <FileText className="h-4 w-4 text-white" />
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewFile(file)}
                  className="flex-1 min-w-0 text-left"
                >
                  <p className="text-sm font-medium text-gray-800 truncate">{file.file_name}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{(file.file_size / 1024).toFixed(0)} KB</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFile(file)}
                  className="p-2 text-gray-400 hover:text-[var(--client-accent)] hover:bg-white rounded-lg transition-colors flex-shrink-0"
                  title={language.startsWith('pt') ? 'Visualizar' : 'View'}
                >
                  <Eye className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(file)}
                  disabled={downloadingId === file.id}
                  className="p-2 text-gray-400 hover:text-[var(--client-accent)] hover:bg-white rounded-lg transition-colors disabled:opacity-50 flex-shrink-0"
                  title={t('portal.common.download')}
                >
                  {downloadingId === file.id
                    ? <div className="animate-spin h-4 w-4 border-2 border-[var(--client-accent-light)] border-t-transparent rounded-full" />
                    : <Download className="h-4 w-4" />
                  }
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Mensagens em áudio do consultor(a) ──────────────────────────
          Player via /audio-proxy (portal_token) — sem auth JWT, sem CORS.
          Não exibe nome/extensão do arquivo: mostra só "Mensagem do
          consultor(a)" com contador quando há mais de um áudio. */}
      {audios.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
            <Mic className="h-5 w-5 text-[var(--client-accent-light)]" />
            {t('portal.result.audioMessage', { count: audios.length })}
          </h3>
          <div className="space-y-4">
            {audios.map((file: any, idx: number) => {
              // Usa o proxy da Edge Function pra evitar bloqueio de CORS/auth do Drive
              const supabaseUrl = (supabase as any).supabaseUrl as string ?? ''
              const audioSrc = file.drive_file_id && token
                ? `${supabaseUrl}/functions/v1/drive/audio-proxy?token=${encodeURIComponent(token)}&id=${encodeURIComponent(file.drive_file_id)}`
                : clientService.getResultFileUrl(file)

              return (
                <div
                  key={file.id}
                  className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-violet-50 via-purple-50 to-[var(--client-accent-soft)] border border-violet-100 p-4"
                >
                  {/* Detalhe decorativo de fundo */}
                  <div className="absolute -top-4 -right-4 w-24 h-24 bg-gradient-to-br from-violet-200/40 to-purple-200/40 rounded-full pointer-events-none" />

                  <div className="relative flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-violet-500 to-purple-600 rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm">
                      <Mic className="h-5 w-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-violet-900">
                        {audios.length > 1 ? t('portal.result.audioMessageNumbered', { index: idx + 1 }) : t('portal.result.audioMessage', { count: 1 })}
                      </p>
                      <p className="text-xs text-violet-400 mt-0.5">{t('portal.result.tapToListen')}</p>
                    </div>
                    <button
                      onClick={() => handleDownload(file)}
                      disabled={downloadingId === file.id}
                      className="p-2 text-violet-300 hover:text-violet-600 hover:bg-violet-100 rounded-lg transition-colors disabled:opacity-50 flex-shrink-0"
                      title={t('portal.result.downloadAudio')}
                    >
                      {downloadingId === file.id
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <Download className="h-4 w-4" />}
                    </button>
                  </div>

                  <PortalAudioPlayer
                    audioSrc={audioSrc}
                    fileName={file.file_name}
                    className="w-full rounded-xl"
                  />
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Fotos ───────────────────────────────────────────────────────
          Grid de miniaturas. Clica → abre o lightbox com zoom + download. */}
      {images.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <ImageIcon className="h-5 w-5 text-[var(--client-accent-light)]" /> {t('portal.result.photosTitle')}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3">
            {images.map((file: any, idx: number) => {
              // Lista pro lightbox precisa ter `url` (high-res) e `file_name`
              const lightboxPhotos = images.map((f: any) => ({
                id: f.id,
                file_name: f.file_name,
                drive_file_id: f.drive_file_id,
                url: f.drive_file_id
                  ? `https://drive.google.com/thumbnail?id=${f.drive_file_id}&sz=w2000`
                  : clientService.getResultFileUrl(f),
              }))
              // Thumbnail menor pra grid
              const thumbUrl = file.drive_file_id
                ? `https://drive.google.com/thumbnail?id=${file.drive_file_id}&sz=w400`
                : clientService.getResultFileUrl(file)
              return (
                <button
                  key={file.id}
                  onClick={() => setPhotoLightbox({ photos: lightboxPhotos, index: idx })}
                  className="relative aspect-square rounded-xl overflow-hidden bg-gray-100 group focus:outline-none focus:ring-2 focus:ring-[var(--client-accent-light)]"
                  title={file.file_name}
                >
                  <img
                    src={thumbUrl}
                    alt={file.file_name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                    <ZoomIn className="h-6 w-6 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-lg" />
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Banner de cupons / lojas — logo abaixo das fotos ── */}
      {!simulatingMode && !aiPhotoMode && storeLink?.enabled && (() => {
        const hasImage = !!storeLink.image
        const pt = language.startsWith('pt')
        const badge = (
          <span className="inline-flex max-w-full items-center text-[10px] font-bold uppercase tracking-wide leading-none text-[var(--client-accent-dark)] bg-[var(--client-accent-soft)] rounded-full px-2.5 py-1.5">
            <span className="truncate">{pt ? 'Descontos exclusivos para você' : 'Exclusive discounts for you'}</span>
          </span>
        )
        const titleBlock = (
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-bold text-gray-900 leading-snug break-words">{storeLink.title}</h3>
            {storeLink.subtitle && <p className="text-[13px] sm:text-sm text-gray-500 mt-1 break-words">{storeLink.subtitle}</p>}
          </div>
        )
        const chips = storeLink.stores.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {storeLink.stores.map(name => (
              <span key={name} className="max-w-full truncate text-xs font-semibold text-[var(--client-accent-dark)] bg-[var(--client-accent-soft)] border border-[var(--client-accent-soft2)] rounded-full px-3 py-1">
                {name}
              </span>
            ))}
          </div>
        )
        return (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden mb-6">
            <div className="p-4 sm:p-5">
              {hasImage ? (
                /* Mobile: selo em cima (largura toda) → [imagem | título+subtítulo] → lojas (largura toda).
                   ≥sm: imagem quadrada à esquerda e tudo o mais empilhado à direita. */
                <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] min-[420px]:grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[7rem_minmax(0,1fr)] gap-x-3 sm:gap-x-4">
                  <div className="col-span-2 row-start-1 mb-3 sm:col-span-1 sm:col-start-2 sm:mb-2 min-w-0">{badge}</div>
                  <img src={storeLink.image} alt="" loading="lazy"
                    className="col-start-1 row-start-2 sm:row-start-1 sm:row-span-3 w-full aspect-square self-start rounded-xl object-cover border border-gray-100" />
                  <div className="col-start-2 row-start-2 min-w-0">{titleBlock}</div>
                  {chips && <div className="col-span-2 row-start-3 mt-3 sm:col-span-1 sm:col-start-2 min-w-0">{chips}</div>}
                </div>
              ) : (
                <div className="min-w-0">
                  <div className="mb-3">{badge}</div>
                  {titleBlock}
                  {chips && <div className="mt-3">{chips}</div>}
                </div>
              )}
              <a
                href={storeLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 flex items-center justify-center gap-2 w-full min-h-[44px] px-4 py-3 rounded-xl text-white font-semibold text-sm sm:text-base shadow-md hover:shadow-lg hover:brightness-105 transition-all bg-gradient-to-r from-[var(--client-accent-light)] to-[var(--client-accent)] group"
              >
                <ShoppingBag className="h-4 w-4 flex-shrink-0" />
                <span className="truncate">{storeLink.cta || (pt ? 'Ver cupons' : 'See coupons')}</span>
                <ArrowRight className="h-4 w-4 flex-shrink-0 group-hover:translate-x-1 transition-transform" />
              </a>
            </div>
          </div>
        )
      })()}

      {result.observations && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <span className="text-[var(--client-accent-light)]">✦</span> {t('portal.result.observationsTitle')}
          </h3>
          <div className="bg-gradient-to-br from-[var(--client-accent-soft)] to-[var(--client-accent-soft)] rounded-xl p-4 border border-[var(--client-accent-soft2)]">
            <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">{result.observations}</p>
          </div>
        </div>
      )}

      {/* ── Baixar tudo — empacota documentos + áudios + fotos num .zip ── */}
      {files.length > 1 && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
          <button
            type="button"
            onClick={() => handleDownloadAllZip(files)}
            disabled={zipping}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[var(--client-accent)] text-white font-semibold hover:bg-[var(--client-accent-dark)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {zipping ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {language.startsWith('pt')
                  ? `Preparando arquivo${zipProgress ? ` (${zipProgress.done}/${zipProgress.total})` : ''}...`
                  : `Preparing file${zipProgress ? ` (${zipProgress.done}/${zipProgress.total})` : ''}...`}
              </>
            ) : (
              <>
                <FolderArchive className="h-4 w-4" />
                {language.startsWith('pt') ? 'Baixar tudo (.zip)' : 'Download all (.zip)'}
              </>
            )}
          </button>
          <p className="text-xs text-gray-400 text-center mt-2">
            {language.startsWith('pt')
              ? 'Baixa todos os documentos, áudios e fotos num único arquivo compactado.'
              : 'Downloads all documents, audio and photos in a single compressed file.'}
          </p>
        </div>
      )}

      <div className="rounded-2xl px-5 py-3 text-center">
        <p className="text-xs text-gray-400">
          {t('portal.result.releasedOn', {
            date: new Date(result.released_at).toLocaleDateString(language, { day: '2-digit', month: 'long', year: 'numeric' }),
          })}
        </p>
      </div>

      {!loadingPrompt && aiPrompt && result.chat_enabled !== false && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 px-1">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent to-violet-200" />
            <span className="text-xs font-medium text-violet-500 px-2">{t('portal.result.consultantMessage')}</span>
            <div className="h-px flex-1 bg-gradient-to-l from-transparent to-violet-200" />
          </div>
          <GeminiChat
            clientName={data.client.full_name}
            systemPrompt={aiPrompt}
            referencePhotoUrl={aiRefPhotoUrl}
            referencePhotos={aiRefPhotos}
            folderConfig={aiFolderConfig}
            clientId={data.client.id}
            portalToken={token}
            resultFileUrls={files.map((f: any) => ({
              url: clientService.getResultFileUrl(f),
              name: f.file_name,
            }))}
            resultObservations={result.observations || ''}
          />
        </div>
      )}

      {/* Lightbox de foto — abre quando a cliente clica numa miniatura na
          seção Fotos acima. Renderiza no fim do JSX pra ficar acima de tudo. */}
      {photoLightbox && (
        <PhotoZoomLightbox
          photos={photoLightbox.photos}
          initialIndex={photoLightbox.index}
          onClose={() => setPhotoLightbox(null)}
        />
      )}

      {/* Preview (visualizar) de documento — aberto pelo botão de olho na
          lista de Documentos acima. */}
      {previewFile && (
        <FilePreviewModal
          file={previewFile}
          token={token}
          downloading={downloadingId === previewFile.id}
          onDownload={handleDownload}
          onClose={() => setPreviewFile(null)}
        />
      )}
    </div>
  )
}