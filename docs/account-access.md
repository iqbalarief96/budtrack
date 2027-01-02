# Kontrol akun dan sesi

| Operasi | Identitas dan izin |
| --- | --- |
| Daftar | Browser dengan Origin sama dengan NEXTAUTH_URL. Nama, email, password 12 karakter sampai 72 byte. Wallet dan kategori ikut dibuat dalam satu transaksi. |
| Login | Password akun lama atau sub Google dengan email terverifikasi. Email sama bukan izin menautkan akun. |
| Sesi web | JWT NextAuth dan entri Session aktif untuk user yang sama. Batas mutlak tujuh hari. Perubahan hash password membatalkan sesi lama. Logout mencabut sesi tersebut. |
| Daftar perangkat | GET /api/account/sessions lewat cookie sendiri, hanya id, started, expires, current dan device. Parameter view=security juga mengembalikan status penautan Google. |
| Cabut perangkat | POST /api/account/sessions dengan JSON action revoke dan id perangkat sendiri, atau action revoke-all. Periksa ulang dengan GET. |
| Tautkan Google | POST pada endpoint sesi dengan action confirm-google, confirm true dan password melalui HTTPS, kemudian signIn Google pada browser yang sama. Persetujuan berlaku sekali, lima menit, untuk email yang sama. Jangan kirim password ke URL/log. |
| Ekspor personal | Pemilik wallet saat permintaan diterima dan saat berkas dikirim. Hasil tidak boleh di-cache. |
| Telegram | OWNER/MEMBER yang terdaftar bukan sesi web. Koreksi dan pembatalan dibatasi ke chat, aktor, pengirim dan pemilik transaksi yang sama. |
| Otomasi | Shortcut, webhook dan pekerjaan latar belakang tetap memakai identitas mesin masing-masing; cookie web bukan pengganti otorisasi itu. |

Pembatas login: 60 per menit per proses dan 8 per lima menit per email; registrasi 10 per menit per proses; konfirmasi Google 5 per lima menit per akun; ekspor personal 10 per menit per akun, maksimal 4 MiB. Penghitung hilang saat restart. Untuk beberapa proses gunakan penyimpanan bersama; jangan percayai IP yang dikirim langsung oleh klien.

## Sebelum aktivasi

- Pastikan NEXTAUTH_URL sesuai origin HTTPS kanonik, tabel Session tersedia, dan akun pemilik punya jalur masuk teruji (password atau akun Google yang sudah tertaut). JWT sebelum perubahan tidak memiliki sesi server; semua perangkat harus masuk kembali. Jangan melakukan rollback ke build yang menerima token lama tanpa rencana invalidasi.
- Uji OAuth Google di staging menggunakan callback terdaftar. Akun password yang belum tertaut tetap bisa masuk dengan password. Buka Settings → Security untuk menautkan Google atau mengakhiri sesi. Label browser berasal dari jenis perangkat yang dilaporkan saat login, bukan identitas perangkat terverifikasi. Saat menautkan, konfirmasi password dan pilih akun Google dengan email yang sama dalam lima menit.
- Untuk owner, rencanakan MFA dengan passkey dan kode pemulihan. Tambahkan autentikasi ulang sebelum ekspor, ganti provider, hapus atau pulihkan akun. Belum diterapkan oleh kontrol sesi ini.
