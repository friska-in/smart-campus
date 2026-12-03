# Smart Campus Dashboard

Dashboard web untuk proposal Proyek Akhir **Implementasi Teknologi IoT untuk Mendukung Sistem Smart Campus** (MK IOT107, 4 TRPL A, Polman Babel).
Memantau dan mengontrol 4 subsistem: **Smart Parking, Smart Trash Bin, Smart Irrigation, Smart Environment**.

Fitur (sesuai kebutuhan Kelompok 1): login/logout dengan password ter-hash, monitoring sensor & status perangkat, kontrol manual ON/OFF, mode AUTO/MANUAL, ambang batas yang bisa diubah, riwayat (grafik), notifikasi kondisi tidak normal, status online/offline ESP32.

## Menjalankan
```bash
npm install
npm start            # buka http://localhost:3000  (login awal: admin / admin123)
```
Secara default berjalan dengan **simulator** agar bisa didemokan tanpa alat. Untuk perangkat asli:
```bash
SIMULATE=0 DEVICE_KEY=ganti-kunci-rahasia ADMIN_PASSWORD=ganti-password npm start
```

## Kontrak data untuk ESP32 (Tim 2-5)
ESP32 mengirim `POST http://<ip-server>:3000/api/ingest/<id>` dengan header `x-device-key: <DEVICE_KEY>` dan body JSON. Balasannya berisi `commands` (perintah dari dashboard), `mode`, dan `cfg` (ambang batas terbaru).

| id | field JSON | command yang dikirim balik |
|---|---|---|
| `parking` | `vehicles` (int), `gate` (OPEN/CLOSED), `stall` (bool) | `gate`: OPEN/CLOSED |
| `trash` | `fillPct`, `emptyCm`, `objectCm`, `lid` (OPEN/CLOSED) | `lid`: OPEN/CLOSED |
| `irrigation` | `soil`, `tempC`, `flowLpm`, `volumeL`, `pump` (ON/OFF) | `pump`: ON/OFF, mode AUTO/MANUAL |
| `environment` | `tempC`, `hum`, `presence` (bool), `fan` (ON/OFF) | `fan`: ON/OFF, mode AUTO/MANUAL |

Contoh: `curl -X POST localhost:3000/api/ingest/trash -H "x-device-key: smartcampus-dev-key" -H "Content-Type: application/json" -d '{"fillPct":55,"emptyCm":18,"objectCm":40,"lid":"CLOSED"}'`

## Kerja tim di GitHub
1. Satu orang (mis. Kelompok 1) buat repo: GitHub → **New repository** → `smart-campus-dashboard`.
2. Di folder ini: `git init && git add . && git commit -m "Initial commit" && git branch -M main && git remote add origin <URL-repo> && git push -u origin main`
3. Undang anggota: repo → **Settings → Collaborators** (atau buat Organization untuk semua kelompok).
4. Aturan kerja: jangan push langsung ke `main`. Tiap orang buat branch (`git checkout -b fitur/nama-fitur`), push, lalu buka **Pull Request** untuk di-review. Aktifkan *branch protection* pada `main` bila perlu.
5. Sebelum mulai kerja: `git pull origin main`.

## Catatan pengembangan
- Penyimpanan data saat ini di memori (riwayat hilang saat server restart); user di `data/users.json`. Tim database dapat menggantinya dengan MySQL/PostgreSQL pada `server.js` (fungsi `push`).
- Aplikasi mobile belum termasuk; API (`/api/*`) dapat dipakai langsung oleh aplikasi mobile.
- Jangan commit `.env`/`data/`; ganti `DEVICE_KEY` dan password admin sebelum dipakai nyata.
