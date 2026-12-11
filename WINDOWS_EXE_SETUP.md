# BAPASITARAM ENTERPRISE — Windows Desktop `.exe` Build Guide

This project is configured with **Electron** + **electron-builder** to package the full **BAPASITARAM ENTERPRISE Transport ERP** as two Windows 10/11 x64 executables:
1. **`Bapasitaram-ERP-Setup-1.0.0.exe`** — Standard Windows installer (creates Desktop & Start Menu shortcuts).
2. **`Bapasitaram-ERP-Portable-1.0.0.exe`** — Standalone portable `.exe` (double-click to run directly with no installation).

> **Note:** Because this cloud workspace runs on Linux (without Windows/Wine packaging tools), the `.exe` binary is compiled either via the included **GitHub Actions `windows-latest` workflow** (free, no local setup) or directly on a **Windows PC**.

---

## Option 1: Build `.exe` in the Cloud (GitHub Actions — Recommended)

1. Push the repository changes to your **Private** GitHub repository.
2. Open GitHub → **Actions** tab → select **Windows Desktop EXE (Installer & Portable)**.
3. Click **Run workflow** → **Run workflow** and wait ~3–5 minutes.
4. Open the completed run → scroll to **Artifacts** → download **`bapasitaram-erp-windows-exe-<run_number>`**.
5. Extract the ZIP and run either `Bapasitaram-ERP-Setup-*.exe` (installer) or `Bapasitaram-ERP-Portable-*.exe` (portable).

---

## Option 2: Build `.exe` Directly on a Windows 10/11 PC

1. Install **Node.js 22 LTS** on your Windows PC.
2. Open PowerShell in the project folder and run:
   ```powershell
   npm ci
   npm run build:exe
   ```
3. Your compiled executables will be created inside `dist-exe\`:
   - `dist-exe\Bapasitaram-ERP-Setup-*.exe`
   - `dist-exe\Bapasitaram-ERP-Portable-*.exe`

---

## Security & Firebase Notes

- Reuses your **existing** Firebase project (`project-bb532c5d-caa8-4900-a11`) and Firestore database (`ai-studio-914e08fc-768d-4fdb-a892-abe3b764cf48`) with zero changes to business data or security rules.
- Runs the bundled ERP on a local loopback server (`http://localhost:<port>`, bound strictly to `127.0.0.1`) so **Google Sign-In (`signInWithPopup`)**, **Firestore offline cache**, **A4 PDF billing**, and **WhatsApp sharing** work reliably on Windows.
- Because the executable is unsigned (no paid EV code-signing certificate), Windows Defender SmartScreen may show a one-time warning on first launch — click **More info → Run anyway**.
