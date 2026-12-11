# Cycle Time Recorder

**English** | [Bahasa Indonesia](README.id.md)

A mobile time study recorder for rubber compound lines. It installs to the home screen as a Progressive Web App, keeps working without signal on the production floor, and sends observations to Google Sheets through Google Apps Script.

**Live app:** https://azharulkarim.github.io/cycle-time-recorder/

## Features

- **One tab per kneader batch.** Batches that overlap (the next batch loads before the previous one finishes packing) are recorded side by side.
- **One tap per observation point.** Each point is stamped with the phone clock to the second, from Sirine Open Mill and Loading through Packing Selesai.
- **Stage groups with live durations.** Points are grouped into Kneader, Open Mill, and Callender to Packing. A summary at the top of each batch shows Kneader, Transfer, Open Mill, Callender, and Batch Off to Packing durations, the gap between batches, the Sirine to Loading difference, and the number of consecutive batches of the same type.
- **Line 3 with and without callender.** Injection types follow the callender route. Non injection types slit at the open mill, so they record Mulai Potong Sleeting and Ujung Belakang Keluar Open Mill instead of the roll and callender points, and get a Sleeting duration in place of the Callender duration.
- **Field friendly input.** Optional points (Tipisin), free order points (Sirine), manual time entry for a missed tap (flagged as manual), notes per point, an order check, and a flag for a skipped batch.
- **Offline first.** Data is stored on the phone and queued until the connection returns.
- **Google Sheets sync.** Each observation is written as one block of rows in the Input Data sheet of the time study template, in the same column order, so the template formulas calculate immediately.
- **Built in tools.** Time difference calculator, list of times to durations, and unit and capacity conversion.

## Tech stack

| Part | Technology |
| --- | --- |
| App | Single file HTML, CSS and JavaScript, no build step |
| Offline and install | Web App Manifest and Service Worker |
| Local storage | Browser localStorage with persistent storage request |
| Backend | Google Apps Script Web App |
| Database | Google Sheets (time study template) |
| Hosting | GitHub Pages |

## Repository contents

| File | Purpose |
| --- | --- |
| `index.html` | The app |
| `manifest.webmanifest` | Install metadata |
| `sw.js` | Offline cache |
| `icon-*.png`, `apple-touch-icon.png` | App icons |

The Apps Script backend (`Code.gs`) is kept outside this repository and pasted into the Google Sheet's script editor.

## Setup

### 1. Google Sheets backend

1. Upload the time study template to Google Drive and save it as a Google Sheet.
2. In the **Input Data** sheet, clear the sample values in the yellow cells of rows 5 to 7 (columns A to Y). Keep the gray formula columns.
3. Open **Extensions, Apps Script**, paste `Code.gs`, and replace the secret code with your own.
4. Deploy as a **Web app**: execute as **Me**, access **Anyone**. Copy the URL ending in `/exec`.

Access "Anyone" lets the phone send data without a Google login. Writes are only accepted with the secret code.

### 2. Hosting

GitHub Pages serves the app from the `main` branch root.

### 3. Phone

1. Open the live app in Chrome (Android) or Safari (iPhone) and choose **Install app** or **Add to Home Screen**.
2. In the **Pengaturan** tab, enter the Web App URL and the secret code, then tap **Simpan dan tes**.
3. Tap **Minta simpan permanen** so the browser does not clear local data.

The Web App URL and secret code are stored only on the phone, never in this repository.

## How data is written

- One observation becomes one block of rows, preceded by an empty separator row so the gap between batches never spans two observations.
- Column **AL (ID App)** identifies each row, so sending again overwrites the same block instead of duplicating it.
- A batch flagged as having a skipped batch before it gets an empty row in front of it.
- Deleting an observation in the app also clears its block in the sheet.
- The template has formulas down to row 204. When it is full, the app shows a message.

## Updating the app

Bump `VERSION` in `sw.js` and `VER` in `index.html`, then push. Phones pick up the new version after the app is closed and opened again.
