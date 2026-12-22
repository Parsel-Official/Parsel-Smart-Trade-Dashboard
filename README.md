# Avenor Trading Intelligence

Avenor is an AI-powered market intelligence and trading workspace built by **Parsel**.

> **Naming:** Parsel is the brand and development team. Avenor is the product. **MDAI is the operational AI engine inside Avenor**, not the name of the platform.

## Current UI prototype

The first public UI/UX concept is a self-contained responsive web interface in `index.html`. Open the file in a browser or enable GitHub Pages to preview it as a static site.

Included screens:
- Overview: architecture health, AMD alerts and real-trading eligibility guard.
- Module 01 — Currency Training: asset selection, historical window/timeframe, learning history, SI validation and AMD drift alerts.
- Module 02 — Demo Trading: paper-trading terminal concept, risk configuration, TAA assessment and emotional-behavior test status.

All displayed market figures and model metrics are illustrative placeholders. No market data, model, broker, or MetaTrader 5 connection is implemented in this UI-only milestone. Buttons explicitly communicate when a backend action is not connected.

## System architecture

- **MDAI — Market/Model Decision AI:** operational AI engine responsible for market analysis and trading decisions.
- **SI — Supervising Instructor:** supervises MDAI training, reviews TAA findings and demo performance, recommends/authorizes learning corrections; operator approval is required to launch retraining.
- **TAA — Trade Assessment Arbiter:** evaluates MDAI in demo and (in a future approved phase) real trading, then routes errors and findings to SI.
- **AMD — AI Model Discretion:** monitors training history, market change/regime drift, data freshness and unpredictability/volatility to recommend retraining.

## Module 01 — Currency Training

The operator selects an asset and historical data range/timeframe. MDAI learns from historical market data. SI evaluates validation results and reports accuracy/error metrics. Failed validation leads to a retraining cycle; only assets that pass the defined acceptance gate become eligible for Module 02. The module retains per-asset learning history and AMD retraining alerts.

## Module 02 — Demo Trading

MDAI is evaluated in a realistic paper-trading environment, with a planned MetaTrader 5 demo integration. TAA evaluates trades and sends issues to SI. The module exposes demo P/L and configurable capital, stop loss, take profit, minimum holding time and maximum holding time.

The Assessment of Emotional Behavior process is expected to run on user/SI start and after retraining, send results to SI, and repeat training/retesting when required until the defined acceptance criteria are met.

**Safety gate:** MDAI must not be enabled for real-money trading until it has passed demo evaluation and emotional-behavior assessment and received the required operator/SI approval. The current UI keeps real trading marked as disabled.

## Next engineering milestones

1. Establish application framework, component system and design tokens.
2. Define backend API contracts and persistence for training runs, assessments and audit logs.
3. Implement historical market-data ingestion and reproducible validation.
4. Implement SI/TAA/AMD orchestration with explicit operator approvals.
5. Build a sandboxed MetaTrader 5 demo adapter and paper-trading ledger.
6. Add automated tests for safety gates, retraining loops and risk constraints.

## Brand

Built by **Parsel** · Product: **Avenor**.
