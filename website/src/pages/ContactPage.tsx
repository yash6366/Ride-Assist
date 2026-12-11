import { useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Info, Mail } from 'lucide-react'
import { errorMessage } from '../services/api'
import { submitSupportRequest } from '../services/support.service'
import type { SupportRequest, SupportTopic } from '../services/support.service'

const topics: SupportTopic[] = ['Subscription support', 'Installation support', 'Account support']
const supportEmail = (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim()
const emptyForm: SupportRequest = { name: '', email: '', topic: topics[0], message: '' }

export function ContactPage() {
  const [form, setForm] = useState<SupportRequest>(emptyForm)
  const [status, setStatus] = useState<{ kind: 'sent' | 'error'; text: string } | null>(null)
  const [sending, setSending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setStatus(null)
    const request = { ...form, name: form.name.trim(), email: form.email.trim(), message: form.message.trim() }
    if (!request.name || !/^\S+@\S+\.\S+$/.test(request.email) || request.message.length < 10) {
      setStatus({ kind: 'error', text: 'Enter your name, a valid email address and a message of at least 10 characters.' })
      return
    }
    setSending(true)
    try {
      const result = await submitSupportRequest(request)
      setForm(emptyForm)
      setStatus({ kind: 'sent', text: result?.ticketId ? `Request sent. Your reference is ${result.ticketId}.` : 'Request sent. We will reply by email.' })
    } catch (caught) {
      setStatus({ kind: 'error', text: errorMessage(caught, 'Your request could not be sent. Please try again.') })
    } finally {
      setSending(false)
    }
  }

  return (
    <main className="page">
      <section className="page-hero"><div className="container"><span className="eyebrow">Support</span><h1>How can we help?</h1><p>Get installation or subscription support.</p></div></section>
      <div className="container contact-grid">
        <div className="contact-copy">
          <h2>RideAssist support</h2>
          <p>Send us a message and the RideAssist team will get back to you by email.</p>
          {supportEmail && <div className="contact-option"><Mail size={20} /><div><span>Email</span><a href={`mailto:${supportEmail}`}><b>{supportEmail}</b></a></div></div>}
        </div>
        <form className="contact-form" onSubmit={submit} noValidate>
          <label>Your name<input value={form.name} autoComplete="name" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Email address<input type="email" value={form.email} autoComplete="email" onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label>How can we help?<select value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value as SupportTopic })}>{topics.map((topic) => <option key={topic}>{topic}</option>)}</select></label>
          <label>Message<textarea rows={5} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
          <button className="button button-primary" type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send Support Request'}</button>
          {status?.kind === 'sent' && <div className="success-inline" role="status"><Check size={17} /> {status.text}</div>}
          {status?.kind === 'error' && <div className="form-error" role="alert"><Info size={17} /> {status.text}</div>}
        </form>
      </div>
    </main>
  )
}
