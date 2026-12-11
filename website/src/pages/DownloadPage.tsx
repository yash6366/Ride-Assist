import { useEffect, useState } from 'react'
import { Download, Info, Smartphone } from 'lucide-react'
import { installSteps } from '../data/features'
import { errorMessage, isApiConfigured } from '../services/api'
import { getReleaseMetadata } from '../services/download.service'
import type { ReleaseMetadata } from '../services/download.service'

type LoadState = { release?: ReleaseMetadata; error?: string }

function safeDownloadUrl(url: string | undefined) {
  if (!url) return null
  try {
    const parsed = new URL(url, window.location.origin)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  } catch {
    return null
  }
}

export function DownloadPage() {
  const configured = isApiConfigured()
  const [state, setState] = useState<LoadState | null>(null)

  useEffect(() => {
    if (!configured) return
    const controller = new AbortController()
    getReleaseMetadata(controller.signal)
      .then((release) => setState({ release }))
      .catch((caught) => {
        if (!controller.signal.aborted) setState({ error: errorMessage(caught, 'Release details could not be loaded.') })
      })
    return () => controller.abort()
  }, [configured])

  const release = state?.release
  const downloadUrl = safeDownloadUrl(release?.downloadUrl)
  const details = release ? [
    ['Version', release.version],
    ['Released', release.releaseDate],
    ['File size', release.fileSize],
    ['Requires', release.minAndroidVersion && `Android ${release.minAndroidVersion}+`],
  ].filter((entry): entry is [string, string] => Boolean(entry[1])) : []

  let notice: { title: string; text: string } | null = null
  if (!configured) notice = { title: 'Release details unavailable', text: 'Set VITE_API_BASE_URL to show the latest APK version and download.' }
  else if (state?.error) notice = { title: 'Release details unavailable', text: state.error }
  else if (!state) notice = { title: 'Loading release details…', text: 'Fetching the latest RideAssist version.' }
  else if (!downloadUrl) notice = { title: 'Download not published yet', text: 'The latest release does not have a download link yet. Please check back soon.' }

  return (
    <main className="page">
      <section className="page-hero"><div className="container"><span className="eyebrow">Android application</span><h1>Download RideAssist</h1><p>Get the latest RideAssist APK for your Android device.</p></div></section>
      <div className="container download-grid">
        <div className="download-card">
          <div className="download-icon"><Smartphone size={28} /></div><h2>RideAssist for Android</h2>
          {details.length > 0 && (
            <div className="success-details">
              {details.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
            </div>
          )}
          {notice && <div className="release-unavailable" role="status"><Info size={18} /><div><b>{notice.title}</b><p>{notice.text}</p></div></div>}
          {downloadUrl ? (
            <a className="button button-primary" href={downloadUrl} rel="noopener" download><Download size={18} /> Download APK{release?.version ? ` v${release.version}` : ''}</a>
          ) : (
            <button className="button button-primary" type="button" disabled><Download size={18} /> APK Download Unavailable</button>
          )}
          {release?.checksum && <p className="release-checksum">SHA-256: <code>{release.checksum}</code></p>}
        </div>
        <div className="install-card"><span className="eyebrow">Installation guide</span><h2>Install in a few steps</h2>
          {installSteps.map((text, index) => (
            <div className="install-step" key={text}><span>{index + 1}</span><p>{text}</p></div>
          ))}
        </div>
      </div>
    </main>
  )
}
