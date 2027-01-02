import Link from 'next/link'

export const metadata = { title: 'Kebijakan Privasi - BudTrack' }

export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-6 py-12 text-gray-800">
      <h1 className="text-3xl font-bold mb-2">Kebijakan Privasi</h1>
      <p className="text-sm text-gray-500 mb-8">Terakhir diperbarui: 2 Januari 2027</p>

      <p className="mb-4">
        BudTrack adalah aplikasi pencatat keuangan pribadi yang di-hosting di{' '}
        <strong>https://budtrack.iqbalarif.me</strong>. Kebijakan ini menjelaskan data apa yang
        dikumpulkan saat Anda masuk dengan Google dan bagaimana data tersebut digunakan.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Data yang dikumpulkan</h2>
      <ul className="list-disc pl-6 space-y-1 mb-4">
        <li>Nama, alamat email, dan foto profil yang diberikan oleh akun Google Anda saat mendaftar/masuk.</li>
        <li>Data keuangan yang Anda masukkan sendiri: transaksi, dompet, kategori, anggaran, target, dan catatan lain.</li>
        <li>Cookie sesi (HttpOnly) untuk menjaga Anda tetap masuk.</li>
      </ul>

      <h2 className="text-xl font-semibold mt-6 mb-2">Penggunaan data</h2>
      <ul className="list-disc pl-6 space-y-1 mb-4">
        <li>Menyediakan fungsi aplikasi: menampilkan dan mengolah data keuangan Anda.</li>
        <li>Mengaitkan akun Google Anda dengan akun BudTrack yang sudah ada berdasarkan alamat email.</li>
        <li>Mengirim notifikasi/ringkasan yang Anda aktifkan sendiri (misalnya melalui bot Telegram milik pribadi Anda).</li>
      </ul>
      <p className="mb-4">
        BudTrack tidak menjual, menyewakan, atau membagikan data Anda kepada pihak ketiga untuk
        keperluan iklan. BudTrack tidak menggunakan data Anda untuk melatih model.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">AI, pemindaian, dan ekspor</h2>
      <p className="mb-4">
        Saat Anda memakai chatbot atau analisis AI, penyedia AI dapat menerima pertanyaan dan data
        keuangan yang relevan. RapidOCR membaca struk dan timbangan di server BudTrack terlebih dahulu. Jika hasilnya tidak lengkap dan Anda memberi izin, gambar dapat dikirim ke
        penyedia OCR atau AI melalui layanan perantara. Gambar laporan bisa berisi data kesehatan.
        Pangkas informasi pribadi sebelum memindai, atau masukkan data secara manual.
      </p>
      <p className="mb-4">
        Izin kategori, chatbot, struk, pemindaian dan analisis kesehatan terpisah dan nonaktif
        secara default. Ubah di Settings → Security. Riwayat chatbot baru hanya ada di memori halaman.
        Hapus data situs di browser untuk membersihkan riwayat versi lama.
      </p>
      <p className="mb-4">
        Setiap hari server membersihkan salinan respons yang selesai, teks log Telegram yang terkait
        akun dan muatan mentah kesehatan setelah 30 hari. Anda dapat membersihkannya lebih awal di
        Settings → Security. Bukti pencegah transaksi ganda, transaksi dan pengukuran tetap tersimpan.
        Salinan cadangan tidak berubah sampai rotasi. Hapus pesan Telegram dan Gmail di layanan asal.
        Hasil pengukuran disimpan di akun Anda. Masa simpan di layanan pihak ketiga mengikuti
        kebijakan masing-masing penyedia. Salinan ekspor di perangkat Anda perlu dihapus secara terpisah.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Penyimpanan dan keamanan</h2>
      <p className="mb-4">
        Data disimpan dalam database yang dikelola sendiri oleh pemilik aplikasi di server miliknya.
        Akses ke data hanya melalui akun yang terautentikasi. Kami berusaha melindungi data dengan
        langkah teknis yang wajar, namun tidak ada sistem yang 100% bebas risiko.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Penghapusan data</h2>
      <p className="mb-4">
        Anda dapat meminta penghapusan akun beserta seluruh datanya kapan saja dengan menghubungi
        kontak di bawah. Permintaan diproses paling lambat 7 hari kerja. Anda juga dapat mencabut akses
        aplikasi ini dari Google Account Anda kapan saja di{' '}
        <span className="break-all">https://myaccount.google.com/permissions</span>.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Perubahan kebijakan</h2>
      <p className="mb-4">
        Kebijakan ini dapat diperbarui sewaktu-waktu. Perubahan akan diumumkan di halaman ini beserta
        tanggal pembaruannya.
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Kontak</h2>
      <p className="mb-8">
        Pertanyaan tentang privasi: <strong>muhamad.iqbal70@gmail.com</strong>
      </p>

      <div className="flex gap-4 text-sm text-blue-600">
        <Link href="/terms" className="hover:underline">Syarat &amp; Ketentuan</Link>
        <Link href="/auth/signin" className="hover:underline">Masuk</Link>
      </div>
    </div>
  )
}
