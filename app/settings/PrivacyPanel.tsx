"use client"

import { useEffect, useState } from 'react'
import { privacyOptions, purposes, type Choices, type Purpose } from '@/lib/privacy-options'

const url = '/api/settings/privacy'
export default function PrivacyPanel() {
  const [choices, setChoices] = useState<Choices | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('Memuat izin…')
  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { cache: 'no-store', signal: controller.signal }).then(async res => {
      if (!res.ok) throw new Error()
      setChoices(await res.json())
      setMessage('')
    }).catch(() => { if (!controller.signal.aborted) setMessage('Gagal memuat izin. Muat ulang halaman.') })
    return () => controller.abort()
  }, [])

  async function change(purpose: Purpose, enabled: boolean) {
    setBusy(true)
    setMessage('Menyimpan…')
    try {
      const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose, enabled }) })
      if (!res.ok) throw new Error()
      setChoices(await res.json())
      setMessage(`${privacyOptions[purpose][0]} ${enabled ? 'diizinkan' : 'dinonaktifkan'}.`)
    } catch {
      setMessage('Perubahan belum terkonfirmasi. Muat ulang untuk memeriksa izin.')
    } finally { setBusy(false) }
  }
  async function clearCopies() {
    if (!window.confirm('Hapus salinan mentah dan respons lama? Retry lama tidak dapat menampilkan detail lagi. Transaksi dan pengukuran tetap ada.')) return
    setBusy(true)
    try {
      const res = await fetch(url, { method: 'DELETE' })
      if (!res.ok) throw new Error()
      setMessage('Salinan di server sudah dibersihkan.')
    } catch { setMessage('Gagal membersihkan salinan.') }
    finally { setBusy(false) }
  }
  return <fieldset className="rounded-lg border p-4" disabled={busy || !choices}>
    <legend className="px-1 font-semibold">Izin AI dan pemindaian</legend>
    <p className="text-sm">Pilih data yang boleh dikirim ke penyedia AI atau OCR. Mengubah penyedia atau alamat AI akan mereset izin. Perubahan langsung tersimpan. Mencabut izin menghentikan pengiriman berikutnya, bukan menghapus data lama.</p>
    {purposes.map(key => <label className="flex items-start gap-3 border-b py-3 cursor-pointer" key={key}>
      <input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={choices?.[key] ?? false}
        onChange={e => change(key, e.target.checked)} />
      <span><strong>{privacyOptions[key][0]}</strong><span className="block text-sm">{privacyOptions[key][1]}</span></span>
    </label>)}
    <p className="my-3 text-sm">Salinan respons transaksi dan data mentah lama dibersihkan setelah 30 hari. Transaksi dan pengukuran tetap tersimpan.</p>
    <button type="button" className="rounded-lg border px-3 py-2 text-sm font-medium" onClick={clearCopies}>Hapus salinan di server</button>
    <p role="status" className="mt-2 text-sm">{message}</p>
  </fieldset>
}
