# Edytor wideo (local-first)

Montaż wideo w przeglądarce i w aplikacji na Androida. Pliki nie opuszczają urządzenia.

## Uruchomienie

Wymaga Node 22.12 lub nowszego.

```bash
npm install
npm run dev        # serwer deweloperski
npm test           # testy jednostkowe
npm run build      # kontrola typów i build produkcyjny w dist/
```

Serwer produkcyjny powinien wysyłać nagłówki `Cross-Origin-Opener-Policy: same-origin`
i `Cross-Origin-Embedder-Policy: require-corp` (plik `public/_headers` robi to na Netlify
i Cloudflare Pages). Bez nich FFmpeg używa wersji jednowątkowej.

## APK

**GitHub:** po wysłaniu kodu na gałąź `main` workflow `APK` buduje plik. Pobierz go z zakładki
Actions → ostatnie uruchomienie → Artifacts → `edytor-wideo-apk`.

**Android Studio:** uruchom `npm run build:android`, otwórz katalog `android` i wybierz
Build → Build APK(s).

Aplikacja działa od Androida 10 i nie ma dostępu do internetu. Workflow podpisuje APK kluczem
testowym, który za każdym razem jest inny. Nowszą wersję można więc zainstalować dopiero po
odinstalowaniu starej, a to usuwa projekty. Przed stałym używaniem skonfiguruj własny klucz.

## Muzyka

Utwory w `public/music` są oryginalne. Komponuje je skrypt `tools/make_music.py`, bez cudzych
nagrań, sampli i melodii.

## Architektura

- `src/types` – model danych, `src/store` – stan, Undo/Redo i operacje montażowe
- `src/engine` – renderer WebGL2, dźwięk, odtwarzanie, import i eksport
- `src/workers` – miniatury, waveformy, analiza drgań kamery
- `src/db` – projekty i kopie mediów w IndexedDB
- `android` – aplikacja, która pokazuje build z `dist-android` w WebView

Podgląd i eksport używają tego samego renderera i tego samego miksera dźwięku, więc film
wygląda i brzmi tak jak w edytorze. Koder (WebCodecs lub FFmpeg.wasm) dostaje gotowe klatki.
