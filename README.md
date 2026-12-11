# Staleness Explorer

See how backup age affects the choice between paying a ransom and restoring from backup.

[Türkçe](README.tr.md)

## Windows PowerShell

### 1. Download and open the project

Select **Code → Download ZIP** and extract the ZIP. Open the extracted folder containing `package.json`. Type `powershell` in the File Explorer address bar and press Enter.

### 2. Check Node.js

```powershell
node --version
```

If Node.js is missing or older than 22.12, install it with the command below, then reopen PowerShell in the project folder. If WinGet is unavailable, use the [Node.js LTS installer](https://nodejs.org/en/download).

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
```

### 3. Install the dependencies

```powershell
npm.cmd ci
```

### 4. Start the app

```powershell
npm.cmd start
```

Wait for the build to finish. The app opens at [localhost:4173](http://127.0.0.1:4173). Press **Ctrl+C** in PowerShell to stop it.

## macOS or Linux

Install [Node.js](https://nodejs.org/en/download) 22.12 or later and open a terminal in the extracted folder containing `package.json`. Run the commands in order.

```bash
npm ci
```

```bash
npm start
```

Open [localhost:4173](http://127.0.0.1:4173) in your browser.
