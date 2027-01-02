'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { signIn, signOut } from 'next-auth/react'
import { FiMonitor, FiSmartphone, FiRefreshCw, FiCheck } from 'react-icons/fi'

type Login = { id: string; current: boolean; device: string; started: string; expires: string }
type Access = { sessions: Login[]; linked: boolean }
const endpoint = '/api/account/sessions'
const date = (value: string) => new Date(value).toLocaleString('id-ID', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
})
const primary = 'rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50'
const link = 'py-2 font-medium text-blue-700 hover:underline disabled:opacity-50'

export default function SessionPanel({ email }: { email: string }) {
  const [access, setAccess] = useState<Access>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<Login | 'all' | 'google' | null>(null)

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(endpoint + '?view=security', { cache: 'no-store' })
      if (response.status === 401) return window.location.replace('/auth/signin')
      if (!response.ok) throw new Error()
      setAccess(await response.json())
    } catch {
      setAccess(undefined)
      setError('Sesi belum bisa dimuat. Coba muat ulang.')
    } finally { setBusy(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  function choose(target: typeof confirm) {
    setConfirm(target)
    setNotice('')
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!confirm || busy) return
    const payload = confirm === 'google'
      ? { action: 'confirm-google', confirm: true, password: new FormData(event.currentTarget).get('password') }
      : confirm === 'all' ? { action: 'revoke-all' } : { action: 'revoke', id: confirm.id }
    event.currentTarget.reset()
    setBusy(true)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      })
      if (response.status === 401) return window.location.replace('/auth/signin')
      if (response.status === 429) return setError('Terlalu banyak percobaan. Coba lagi dalam beberapa menit.')
      if (response.status === 403 && confirm === 'google') return setError('Konfirmasi gagal. Periksa password BudTrack.')
      if (!response.ok) throw new Error()
      if (confirm === 'google') {
        await signIn('google', { callbackUrl: '/settings#security' }, { prompt: 'select_account' })
        return
      }
      if (confirm === 'all' || confirm.current) {
        await signOut({ callbackUrl: '/auth/signin' })
        return
      }
      choose(null)
      setNotice('Sesi sudah diakhiri.')
      await load()
    } catch { setError('Permintaan gagal. Muat ulang untuk memeriksa status sesi.') }
    finally { setBusy(false) }
  }

  function confirmation() {
    if (!confirm) return null
    const google = confirm === 'google'
    return <form onSubmit={submit} className="my-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
      {google ? <>
        <p className="mb-3 break-words">Masukkan password BudTrack, lalu pilih akun Google <strong>{email}</strong> dalam 5 menit.</p>
        <label className="block font-medium">Password BudTrack
          <input name="password" type="password" autoComplete="current-password" required
            className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2" />
        </label>
      </> : <p>{confirm === 'all' ? 'Keluar dari semua sesi, termasuk perangkat ini?'
        : confirm.current ? 'Keluar dari perangkat ini?' : `Akhiri sesi ${confirm.device} yang dimulai ${date(confirm.started)} WIB?`}</p>}
      <div className="mt-3 flex flex-wrap gap-4">
        <button disabled={busy} className={google ? primary : 'rounded-lg bg-red-700 px-4 py-2.5 text-white disabled:opacity-50'}>
          {google ? 'Lanjut ke Google' : 'Ya, keluar'}
        </button>
        <button type="button" disabled={busy} className={link} onClick={() => choose(null)}>Batal</button>
      </div>
    </form>
  }

  return <section aria-label="Manajemen sesi" className="text-sm text-gray-800">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-base font-semibold">Sesi aktif</h3>
      <button className={link + ' flex items-center gap-2'} disabled={busy} onClick={() => { choose(null); void load() }}>
        <FiRefreshCw aria-hidden /> Muat ulang
      </button>
    </div>
    <p role="status" className="text-green-800">{notice}</p>
    {!access && !error && <p>Memuat sesi…</p>}
    {access && <>
      <ul className="divide-y divide-gray-200 border-y border-gray-200">
        {access.sessions.map(row => <li key={row.id} className="py-3">
          <div className="flex items-start gap-3">
            <span className="mt-1 text-xl text-gray-500" aria-hidden>
              {/iPhone|iPad|Android/.test(row.device) ? <FiSmartphone /> : <FiMonitor />}
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2 font-medium">{row.device}
                {row.current && <span className="rounded bg-blue-50 px-2 py-1 text-xs text-blue-800">Sesi ini</span>}
              </div>
              <p className="mt-1 text-xs leading-5 text-gray-600">Masuk {date(row.started)} WIB<br />Berakhir {date(row.expires)} WIB</p>
            </div>
            <button className="py-2 font-medium text-red-700 hover:underline disabled:opacity-50" disabled={busy}
              onClick={() => choose(row)}>Keluar</button>
          </div>
          {typeof confirm === 'object' && confirm?.id === row.id && confirmation()}
        </li>)}
      </ul>
      <button onClick={() => choose('all')} disabled={busy} className="py-3 font-medium text-red-700 hover:underline">Keluar dari semua sesi</button>
      {confirm === 'all' && confirmation()}
      <div className="mt-2 border-t border-gray-200 pt-4">
        <h3 className="mb-1 text-base font-semibold">Login Google</h3>
        {access.linked ? <p className="flex items-center gap-2 text-green-800"><FiCheck /> Akun Google sudah tertaut</p>
          : <><p className="text-gray-600">Gunakan akun Google dengan email yang sama untuk masuk ke akun BudTrack ini.</p>
            {confirm === 'google' ? confirmation() : <button className={link} disabled={busy} onClick={() => choose('google')}>Tautkan Google</button>}
          </>}
      </div>
    </>}
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
  </section>
}
