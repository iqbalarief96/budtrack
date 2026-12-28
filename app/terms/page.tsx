import Link from 'next/link'

export const metadata = { title: 'Syarat & Ketentuan - BudTrack' }

export default function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto px-6 py-12 text-gray-800">
      <h1 className="text-3xl font-bold mb-2">Syarat &amp; Ketentuan</h1>
      <p className="text-sm text-gray-500 mb-8">Terakhir diperbarui: 28 Desember 2026</p>

      <p className="mb-4">
        Dengan menggunakan BudTrack di <strong>https://budtrack.iqbalarif.me</strong>, Anda menyetujui
        syarat-syarat berikut.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Layanan</h2>
      <p className="mb-4">
        BudTrack adalah alat pencatat keuangan pribadi: transaksi, dompet, anggaran, target tabungan,
        dan laporan. Layanan disediakan apa adanya (&quot;as is&quot;) untuk keperluan pribadi.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Bukan nasihat keuangan</h2>
      <p className="mb-4">
        Seluruh angka, perhitungan, proyeksi, dan masukan yang ditampilkan BudTrack bersifat
        informatif dan bukan nasihat keuangan, investasi, pajak, atau hukum. Keputusan keuangan
        sepenuhnya tanggung jawab Anda.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Akun Anda</h2>
      <ul className="list-disc pl-6 space-y-1 mb-4">
        <li>Anda bertanggung jawab menjaga keamanan akun Google dan akses ke perangkat Anda.</li>
        <li>Anda bertanggung jawab atas kebenaran data yang Anda masukkan.</li>
        <li>Jangan memakai layanan untuk aktivitas yang melanggar hukum.</li>
      </ul>

      <h2 className="text-xl font-semibold mt-6 mb-2">Ketersediaan dan perubahan</h2>
      <p className="mb-4">
        Layanan dapat diubah, dibatasi, atau dihentikan sewaktu-waktu tanpa pemberitahuan sebelumnya.
        Kami tidak menjamin layanan bebas gangguan atau kehilangan data; simpan cadangan data penting
        Anda sendiri.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Batasan tanggung jawab</h2>
      <p className="mb-4">
        Sepanjang diizinkan hukum, pemilik BudTrack tidak bertanggung jawab atas kerugian langsung
        maupun tidak langsung yang timbul dari penggunaan atau ketidakmampuan menggunakan layanan ini.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Hukum yang berlaku</h2>
      <p className="mb-4">Syarat ini tunduk pada hukum Republik Indonesia.</p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Kontak</h2>
      <p className="mb-8">
        Pertanyaan tentang syarat ini: <strong>muhamad.iqbal70@gmail.com</strong>
      </p>

      <div className="flex gap-4 text-sm text-blue-600">
        <Link href="/privacy" className="hover:underline">Kebijakan Privasi</Link>
        <Link href="/auth/signin" className="hover:underline">Masuk</Link>
      </div>
    </div>
  )
}
