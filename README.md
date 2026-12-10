# Staleness Explorer

An interactive companion to *When to Pay the Ransom?* Explore how backup age and recovery assumptions affect the choice between pay-first and direct restoration under the paper’s risk-neutral and risk-averse rules.

[Türkçe kurulum](README.tr.md)

## Run on Windows

1. Install [Node.js](https://nodejs.org/en/download) 22.12 or later. The installer includes npm.
2. On GitHub, select **Code → Download ZIP** and extract the ZIP.
3. Open the extracted folder and double-click `start.cmd`. The app opens at [localhost:4173](http://127.0.0.1:4173).

The first launch downloads the locked dependencies and builds the app. Later launches reuse the local build. The running app uses local assets and does not require an account or a connection to an external service. Press **Ctrl+C** in the terminal window to stop it.

To install and start it from PowerShell in the project folder:

```powershell
npm.cmd ci
npm.cmd start
```

On macOS or Linux, use `npm ci` followed by `npm start` and open [localhost:4173](http://127.0.0.1:4173) in your browser.

## Try the default example

Open the default risk-neutral graph with `q` on the horizontal axis, `p_d` on the vertical axis, and target age `τ₀ = 0.12`. The curve passes through `(0.80, 0.80)`. To compare policies under other assumptions, select a risk rule, open **Fixed parameters**, and select **Add scenario** after setting the inputs.

A target age of `0.12` means 12% of the backup interval has passed. The monetary inputs use a common unit. For example, when one unit represents 1 million euros, `R = 0.35` represents €350,000.

## Verify the installation

```powershell
npm.cmd test
npm.cmd run build
```

For the optional browser tests, run `npx.cmd playwright install chromium` once and then `npm.cmd run test:ui`. Use `npm` and `npx` in macOS or Linux terminals.

## Optional paper reference

The app runs without a local PDF. `unavailable` means the reference PDF was not found. To check a PDF you already have, place it at `reference/main.pdf` or set `SOURCE_PDF` to its path before starting the app. The status reports whether it matches the SHA-256 recorded in `source-reference.json`.

The optional `audit:math` command reads the PDF path from `PDF_PATH`. See the [Turkish technical notes](README.tr.md) for model inputs, their domains, and the verification commands.

