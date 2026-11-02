# Atlas

Persönliche Reise-App: **Atlas** (besuchte Orte auf dem Globus, je bis zu 10 Lieblingsbilder) und **Reisen** (Flüge, Unterkünfte, Züge, Bestätigungen – offline griffbereit).

Läuft komplett kostenlos: GitHub Pages (Hosting), privates GitHub-Repo (Daten & Fotos), OpenFreeMap (Kartendetails), Photon/OpenStreetMap (Ortssuche).

## Einrichtung (einmalig, ca. 5 Minuten)

1. **App-Repo**: Auf github.com ein neues Repository `atlas` anlegen (**Public**). Alle Dateien aus diesem Ordner hochladen („Add file → Upload files“, Ordnerinhalt reinziehen).
2. **Pages aktivieren**: Repo → Settings → Pages → Source „Deploy from a branch“ → Branch `main`, Ordner `/ (root)` → Save. Nach ~1 Minute läuft die App unter `https://<benutzername>.github.io/atlas/`.
3. **Daten-Repo**: Ein zweites Repository `atlas-data` anlegen – **Private**, leer lassen.
4. **Token**: github.com → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate.
   - Repository access: *Only select repositories* → `atlas-data`
   - Permissions → Repository → **Contents: Read and write**
   - Ablauf: z. B. 1 Jahr
5. **App verbinden**: App öffnen → Menü oben rechts → Repository `benutzername/atlas-data` + Token eintragen → Verbinden.
6. **Aufs iPhone**: Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Token dort einmal eintragen.

Der Token bleibt nur auf deinem Gerät gespeichert. Das App-Repo enthält keine persönlichen Daten.

## Buchungen importieren (z. B. von Claude)

Menü → „Buchungen importieren“ akzeptiert dieses Format. Flughäfen reichen als IATA-Code – Koordinaten ergänzt die App selbst.

```json
{
  "trips": [{
    "title": "Lissabon & Porto",
    "items": [
      { "type": "flight", "date": "2027-03-12", "time": "07:15", "endTime": "09:20",
        "from": "FRA", "to": "LIS", "airline": "Lufthansa", "number": "LH 1166",
        "seat": "14A", "terminal": "1", "baggage": "23 kg", "booking": "X7K2LM" },
      { "type": "hotel", "title": "Casa Alfama", "date": "2027-03-12", "time": "15:00",
        "endDate": "2027-03-16", "endTime": "11:00", "booking": "48213",
        "place": { "label": "Alfama, Lissabon", "lat": 38.7114, "lon": -9.1301 } },
      { "type": "train", "date": "2027-03-16", "time": "11:39", "endTime": "14:28",
        "from": { "label": "Lissabon Santa Apolónia", "lat": 38.7137, "lon": -9.1225 },
        "to": { "label": "Porto Campanhã", "lat": 41.1486, "lon": -8.5856 },
        "number": "Alfa Pendular 133", "seat": "Wagen 3 · 41", "booking": "CP-99120" }
    ]
  }]
}
```

Typen: `flight`, `hotel`, `train`, `car`, `activity`. Gleiche Reise (Titel) wird ergänzt, doppelte Buchungen werden erkannt.
Daten (`date`, `endDate`) als `JJJJ-MM-TT`, Zeiten als `HH:MM` (Ortszeit).

## Datenformat im privaten Repo

- `data.json` – Orte & Reisen
- `photos/<id>.jpg`, `photos/<id>_t.jpg` – Fotos (max. 1800 px) und Vorschaubilder
- `docs/<id>.pdf` – Bestätigungen

## Lizenzen

MapLibre GL JS (BSD-3), Mona Sans & Instrument Serif (SIL OFL), Länderumrisse Natural Earth (gemeinfrei), Flughäfen OurAirports (gemeinfrei), Kartendaten © OpenStreetMap-Mitwirkende via OpenFreeMap.
