# Staleness Explorer

Yedek yaşının fidye ödeme ve yedekten geri yükleme kararını nasıl etkilediğini gör.

[English](README.md)

## Windows PowerShell

### 1. Projeyi indir ve klasörü aç

**Code → Download ZIP** ile indir ve ZIP’i çıkar. `package.json` dosyasının bulunduğu klasörü aç. Dosya Gezgini’nin adres çubuğuna `powershell` yazıp Enter’a bas.

### 2. Node.js sürümünü kontrol et

```powershell
node --version
```

Node.js kurulu değilse veya sürümü 22.12’den eskiyse aşağıdaki komutu çalıştır. Kurulum bitince PowerShell’i proje klasöründe yeniden aç. WinGet yoksa [Node.js LTS kurulum dosyasını](https://nodejs.org/en/download) kullan.

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
```

### 3. Bağımlılıkları indir

```powershell
npm.cmd ci
```

### 4. Uygulamayı başlat

```powershell
npm.cmd start
```

Derleme bitince uygulama [localhost:4173](http://127.0.0.1:4173) adresinde açılır. Durdurmak için PowerShell’de **Ctrl+C** tuşlarına bas.

## macOS veya Linux

[Node.js](https://nodejs.org/en/download) 22.12 veya üzerini kur. ZIP’ten çıkardığın `package.json` dosyasının bulunduğu klasörde terminali aç ve komutları sırayla çalıştır.

```bash
npm ci
```

```bash
npm start
```

Tarayıcıda [localhost:4173](http://127.0.0.1:4173) adresini aç.
