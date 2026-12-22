# Avenor Trading Intelligence

Avenor is an AI-powered market intelligence and trading workspace built by **Parsel**. MDAI is the operational AI engine inside Avenor, not the platform name.

## UI prototype

React + TypeScript + Vite implementation of the current UI/UX concept.

### Screens
- **Overview:** architecture health, AMD alerts and real-trading eligibility guard.
- **Module 01 — Currency Training:** asset selection, historical window/timeframe, learning history, SI validation and AMD drift alerts.
- **Module 02 — Demo Trading:** paper-trading terminal concept, risk configuration, TAA assessment and emotional-behavior test status.

### Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173).

Production build: `npm run build` and `npm run preview`.

## Architecture
- **MDAI:** operational AI engine responsible for market analysis and trading decisions.
- **SI — Supervising Instructor:** supervises MDAI training, reviews TAA findings and demo performance, and coordinates retraining subject to operator approval.
- **TAA — Trade Assessment Arbiter:** evaluates MDAI in demo trading and routes findings to SI.
- **AMD — AI Model Discretion:** monitors training history and market drift to recommend retraining.

All displayed market figures and model metrics are illustrative placeholders. No market data, model, broker, or MetaTrader 5 connection is implemented in this UI-only milestone. The real-trading gate remains disabled.

Built by **Parsel** · Product: **Avenor**.
