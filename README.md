# Solana Long-Tail Radar

**Track:** Analytics, Data & Media — Superteam × CoinGecko **Long Tail** hackathon (1–15 Dec 2026)
**Live demo:** https://ethenxuy.github.io/long-tail-radar/
**Demo video:** https://youtube.com/shorts/LFThaex4f1o (2:01)

A radar for Solana's long tail: small-cap tokens, trending DEX pools and brand-new pools, read straight from the CoinGecko API. It answers three questions in one glance: **what's moving, what's new, and what's too thin to touch.**

## Screenshots

![Top — LIVE DATA badge](screenshots/01-top-live.png)
![Radar readout](screenshots/02-readout.png)
![Screener, Micro band, sorted by 24h gain](screenshots/03-screener-micro.png)
![Token detail — 7-day chart](screenshots/04-ita-chart.png)

## What it does

- **Radar readout** — live-computed stats, not hand-written copy: tokens scanned, how many sit in the $100k–$100M FDV band, up vs down in 24h, median 24h move, top gainer, band volume, and new pools in the last hour.
- **Long-tail screener** — Solana-ecosystem tokens sorted by 24h gain/loss, volume or size, with filters for FDV band, minimum 24h volume, text search, and a hide-thin-volume toggle. Every row carries rule-based risk flags: *Thin volume* (24h vol < 2% of FDV), *−90% from ATH*, *Low turnover*.
- **Token detail** — tap any row for a 7-day price chart, 24h range, ATH drawdown and a CoinGecko link.
- **Onchain pools** — trending Solana DEX pools and newest Solana pools from CoinGecko's onchain API, with FDV, 24h volume, 24h change and pool age, linking out to GeckoTerminal.
- **Trending searches** — what people are actually looking up on CoinGecko right now.
- **Honest data states** — a LIVE/SAMPLE badge on every load. If the free API is unreachable or rate-limited, the app falls back to a bundled snapshot of *real* CoinGecko responses (captured 7 Dec 2026, `sample-data.json`) and labels it SAMPLE. Nothing is invented.

## How CoinGecko API is used

All calls go to the public demo endpoint `https://api.coingecko.com/api/v3` — **no API key, no backend**. Calls are spaced ~1.5s apart to stay inside the demo rate limit, and market data is cached locally for 5 minutes.

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?category=solana-ecosystem&order=market_cap_asc&per_page=250` | Screener + radar readout |
| `GET /search/trending` | Trending searches strip |
| `GET /onchain/networks/solana/trending_pools` | Trending pools panel |
| `GET /onchain/networks/solana/new_pools` | New pools panel |
| `GET /coins/{id}/market_chart?days=7` | Token detail chart (on demand) |

Two things we verified live on 7 Dec 2026 and built around:

1. **Market cap is 0 for the long tail.** For `category=solana-ecosystem`, the API returns `market_cap: 0.0` on all 250 rows — circulating supply is unreported for these tokens. `fully_diluted_valuation` *is* populated (239/250 rows), so **FDV is the size proxy** everywhere in the app, and the UI says so.
2. **Onchain endpoints are flaky without a key.** `trending_pools` and `new_pools` answer 200 sometimes and 401 other times on the demo API, and adding *any* query parameter — even `?page=1` — makes them fail outright. The app calls them with zero parameters, retries once, and degrades gracefully: an empty panel explains why instead of breaking the page. The free Analyst key (claim by 12 Dec) unlocks them properly.

Market data is attributed to CoinGecko wherever it is shown, per the CoinGecko attribution guide.

## How Solana is used

Solana onchain data is the product's core: the screener covers the Solana ecosystem, and both pool panels read live Solana DEX pools (network `solana`) from CoinGecko's onchain API — pool creation, FDV, volume and transactions on Solana DEXes. No wallet connection is needed: this is a read-only analytics tool, which the track rules accept ("Solana onchain data").

## How to run

No build step, no dependencies, no key.

```bash
# Option 1: open the file
open index.html

# Option 2: serve locally
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Project structure

- `index.html` — page structure
- `styles.css` — dark, mobile-first styling (no frameworks)
- `app.js` — all logic: fetching, caching, filters, charts, fallback
- `sample-data.json` — real CoinGecko snapshot (7 Dec 2026) used only as labelled fallback
- `.env.example` — documents that no key is needed
- `demo-script.md` — ≤3-minute demo video script

## Built during the hackathon

Built from scratch on 7 Dec 2026, inside the 1–15 Dec build window, for this hackathon. New project, one track (Analytics, Data & Media).

## Submission checklist

- [x] Public GitHub repo: https://github.com/ethenxuy/long-tail-radar
- [x] Live demo (GitHub Pages): https://ethenxuy.github.io/long-tail-radar/
- [x] Demo video ≤ 3 min (2:01): https://youtube.com/shorts/LFThaex4f1o
- [ ] CoinGecko Analyst API access form — fill by **12 Dec 2026, 23:59 UTC**: https://tally.so/r/4arjxO (needs the Superteam Earn profile)
- [ ] Submit on Superteam Earn before **15 Dec 2026, 23:59 UTC**: https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/
- [x] Screenshots (4) — captured from the live demo during the 2:01 demo video, in `screenshots/` and shown above

## Notes

- Hackathon-track submissions on Superteam Earn **do not consume submission credits** (stated on Superteam's own pages: "Hackathon tracks on Earn don't consume submission credits").
- No payment, no card, no KYC anywhere in this project.
