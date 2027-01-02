export const privacyOptions = {
  classification: ['Kategori transaksi', 'Kirim potongan deskripsi, arah dan pilihan kategori untuk entri yang belum dikenali. Input suara juga mengirim transkripsi dan daftar dompet. Jika nonaktif, pencatatan teks memakai aturan lokal.'],
  chatbot: ['Chatbot keuangan', 'Kirim pertanyaan, riwayat percakapan dan ringkasan keuangan. Data pengukuran kesehatan tidak disertakan.'],
  receipt: ['Pemindaian struk', 'Izinkan layanan cadangan yang dipilih menerima foto jika RapidOCR lokal gagal membaca struk. Periksa hasilnya sebelum menyimpan transaksi.'],
  healthScan: ['Pemindaian timbangan', 'Jika hasil lokal tidak lengkap, otomatis kirim gambar ke AI akun, termasuk dari Shortcut. Berlaku untuk semua dompet akun ini.'],
  healthAnalysis: ['Analisis kesehatan', 'Bandingkan pengukuran kesehatan dan pengeluaran melalui AI. Izin ini terpisah dari pemindaian.'],
} as const
export type Purpose = keyof typeof privacyOptions
export const purposes = Object.keys(privacyOptions) as Purpose[]
export type Choices = Record<Purpose, boolean>
