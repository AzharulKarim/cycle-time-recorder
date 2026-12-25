# Cycle Time Recorder

**English** | [Bahasa Indonesia](README.id.md)

A mobile time study recorder that installs to the home screen as a Progressive Web App, works without signal, and sends observations to Google Sheets through Google Apps Script.

> This app was built for one specific production process. The observation points, line names, and spreadsheet layout follow that process. To use it elsewhere, adapt them to the real conditions of your own plant before collecting data.

## What you need

- A GitHub account (for GitHub Pages hosting)
- A Google account (for Google Sheets and Apps Script)
- An Android phone with Chrome, or an iPhone with Safari

## Setup

### 1. Google Sheets backend

1. Prepare a Google Sheet with an input sheet whose columns match the data the app sends.
2. Open **Extensions, Apps Script**, paste the receiver from [`apps-script/Code.gs`](apps-script/Code.gs), and replace `GANTI_DENGAN_KODE_RAHASIA_KAMU` with your own secret code.
3. The calculation sheets are created by the `pasangRincian` function in `Code.gs`. Select it in the editor, press **Run** once, and grant access. It refuses to run if the sheet layout does not match or the calculation sheets already exist. If the calculation sheets were set up by an earlier version, run `pasangKg` once to add the per P/N weight and weighing time columns, then `pasangTidakDihitung` for the exclusion column. `pasangHasil` builds the Hasil sheet with an automatic list of lines and types. To record a second process with its own sheets, run `pasangMasterbatch` once; it only adds new sheets. If those sheets were made with version 1.16.0, run `pasangMBMulaiPotong` once to add one breakdown column.
4. Deploy as a **Web app**: execute as **Me**, access **Anyone**. Copy the URL ending in `/exec`.

Access "Anyone" lets the phone send data without a Google login. Writes are only accepted with the secret code. After changing the script, deploy a **New version** so the change takes effect. The URL stays the same.

### 2. Hosting

1. Upload the app files to a GitHub repository.
2. Open **Settings, Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`.

### 3. Phone

1. Open the GitHub Pages address in Chrome (Android) or Safari (iPhone).
2. Choose **Install app** (Android) or **Add to Home Screen** (iPhone).
3. Open the app from the home screen, go to **Pengaturan**, enter the Web App URL and secret code, then tap **Simpan dan tes**.
4. Tap **Minta simpan permanen** so the browser keeps local data.

The Web App URL and secret code are stored only on the phone, never in this repository. The `Code.gs` here is a template: the secret code is a placeholder and it holds no link to any spreadsheet.

## Tests

The `tests` folder checks the app in a real browser against a fake Apps Script server, and checks `Code.gs` against mock sheets. No Google account is needed.

```
cd tests
npm install
npx playwright install chromium
npm test
```

Run them before pushing a change. They take about one minute.

## Updating

Bump `VERSION` in `sw.js` and `VER` in `index.html`, then push. After changing `apps-script/Code.gs`, paste it into the Apps Script editor again and deploy a **New version**. Phones pick up the new version after the app is opened once, closed, and opened again.
