# NMEA GPS World Visualizer

Interactive NMEA 0183 simulation + decode dashboard with a 3D Earth view.

## What this project does

- Generates valid NMEA sentences with checksums for:
  - GGA
  - ZDA
  - GSV
- Decodes those messages live and shows:
  - Exact location (lat/lon)
  - UTC time and date
  - Secured status
  - HDOP
  - Number of satellites tracked
  - Altitude (Geoid Calibrated)
  - Geoid Separation fixed at -17.1 M
  - Talker ID and message types
- Runs in two modes:
  - Random world mode (default), rapidly jumping all over Earth
  - Click-to-pin mode, where clicking the globe locks generation to that location
- Includes manual theme switching with persistence:
  - Use Light Mode / Use Dark Mode toggle in the header
  - Theme preference is saved in browser local storage

## Run it

Option 1 (recommended):

1. Open a terminal in this folder.
2. Run:
   python -m http.server 8080
3. Open:
   http://localhost:8080

Option 2:

- Open index.html directly in a modern browser.

## File layout

- index.html: App structure and data panels
- styles.css: Visual design and responsive layout
- app.js: Globe rendering, NMEA generation, checksum validation, decoding logic

## Notes

- The app uses Three.js from CDN (no npm install required).
- A random anomaly model is included to occasionally mark the stream as at risk.
