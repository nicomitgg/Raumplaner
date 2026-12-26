# Raumplaner

Web-App, um Räume in 3D nachzubauen, Wände zu streichen, Möbel umzustellen und sich neue Anordnungen vorschlagen zu lassen. Läuft im Browser auf iPhone und PC und lässt sich auf dem Homescreen installieren.

## Funktionen

- **Grundriss:** Foto laden, Maßstab setzen, Ecken nachzeichnen. Türen, Fenster und Durchgänge auf Wände setzen.
- **Scan-Import:**

  | Datei | Ergebnis |
  |---|---|
  | RoomPlan-JSON | Wände, Türen, Fenster, Durchgänge und Möbel werden übernommen |
  | GLB, GLTF, USDZ mit benannten Wandobjekten (z. B. `Wall0`, `Door0`) | Wände und Öffnungen werden übernommen |
  | GLB, GLTF, USDZ als Gesamtmodell | Maßstäbliche Draufsicht zum Nachzeichnen |

  Der Import wurde bisher nur mit künstlich erzeugten Dateien getestet, nicht mit echten Polycam- oder RoomPlan-Exporten. USDZ ist noch gar nicht getestet.
- **Möbel:** GLB/GLTF importieren und auf echte Maße skalieren, oder Platzhalter anlegen.
- **Vorschläge:** bis zu vier bewertete Anordnungen. Türen, Durchgänge und Fenster bleiben frei, fixierte Möbel stehen.
- **Teilen:** verschlüsselter Link (90 Tage gültig) oder Projektdatei.

Projekte liegen nur im Browser des jeweiligen Geräts. iOS kann diese Daten löschen, deshalb ab und zu eine Projektdatei sichern.

## Entwicklung

```sh
npm install
npm run dev          # App ohne Teilen-Funktion
npm run preview:cf   # gebaute App mit Teilen-Funktion auf http://localhost:8788
npm test             # Unit-Tests
npm run build && npm run e2e   # Ende-zu-Ende, braucht Playwright mit Chromium
```

## Veröffentlichen mit Cloudflare Workers

1. Kostenloses Konto bei Cloudflare anlegen.
2. Unter **Storage & Databases → KV** mit **Create instance** einen Speicher `raumplaner-shares` anlegen. Dessen ID in `wrangler.toml` bei `id` eintragen, committen und pushen.
3. Unter **Workers & Pages → Create application** dieses Repository verbinden. Name: `raumplaner`, Production branch: der Branch mit der App, Build command: `npm run build`, Deploy command: `npx wrangler deploy`.
4. Die Adresse unter **Domains** (`https://raumplaner.<konto>.workers.dev`) in Safari öffnen, **Teilen → Zum Home-Bildschirm**.

Die Menünamen bei Cloudflare können leicht abweichen. Die App ist unter ihrer Adresse öffentlich erreichbar, und jeder Besucher kann Teilen-Links anlegen. Wer das begrenzen will, richtet in Cloudflare eine Rate-Limiting-Regel für `/api/share` ein.

## Aufbau

- `src/model`: Datenformat (Meter, geprüft mit zod) und Geometrie
- `src/arrange`: Aufstellregeln und Vorschläge
- `src/import`: Scans und 3D-Modelle
- `src/plan`, `src/scene`: 2D-Grundriss und 3D-Ansicht
- `src/share`, `worker`: Verschlüsselung und Link-Speicher
