# Seer

A focused, local stock tracking web app. Search symbols, inspect a quote and price chart, and keep a browser-local watchlist. No framework, build step, or package installation is needed; Node.js 18 or newer runs the static UI and a small API proxy.

![Desktop preview of Seer's document interface](./preview-document.png)

[Document mobile](./preview-document-mobile.png) · [Terminal desktop](./preview-research.png) · [Terminal mobile](./preview-research-mobile.png)

Use **View: Document / Terminal** in the header to compare the two styles without changing stock data.

## Clone and start

```powershell
git clone https://github.com/sreevardhang/seer.git
cd seer
npm start
```

Open <http://127.0.0.1:3000>. The only runtime requirement is Node.js 18 or newer; there are no package dependencies to install. Without a key, the app runs in **sample mode** with six explicitly illustrative US stocks. Sample figures are invented for interface testing and are not market prices.

For API-backed quotes and arbitrary symbol search, create a [free Twelve Data account](https://twelvedata.com/pricing), then:

```powershell
Copy-Item .env.example .env
```

Set `TWELVE_DATA_API_KEY` in `.env` and restart the server. The key stays on the local server and is not sent to the browser.

## Free-tier design

- [Twelve Data's Basic plan](https://twelvedata.com/pricing) currently lists 8 API credits per minute and 800 per day. The app conservatively caps itself at 7 per rolling minute and 780 per UTC day.
- [Symbol search, quote, and time series](https://twelvedata.com/docs) each cost one credit per symbol or request. A new stock view typically costs two credits. Search results are cached for 24 hours; quotes for 60 seconds; chart history for 2 minutes to 3 hours depending on range.
- Only the selected stock is queried in live mode. The watchlist uses the last quote seen in this browser; it does not silently spend credits in the background. Refresh is manual. When limits or provider outages occur, the server returns saved data when available and labels it stale.
- Free-plan symbol availability and intraday history vary. The app shows an error or leaves the chart empty when an endpoint is unavailable; it does not invent live values.

This is a local prototype. Twelve Data's current Basic plan describes **internal non-display usage**; its paid tiers specify display access. Check the provider's [pricing](https://twelvedata.com/pricing) and [terms](https://twelvedata.com/terms) before sharing or deploying an API-backed version. Display and redistribution rights may require a different plan or data source.

## Project structure

| File | Purpose |
| --- | --- |
| `server.mjs` | Local web server, API proxy, rate guard, in-memory cache, sample mode |
| `public/index.html` | Semantic page structure |
| `public/styles.css` | Original cool-tone layout, retained as a base |
| `public/styles-document.css` | Active plain document theme |
| `public/styles-research.css` | Optional warm research-terminal theme |
| `public/app.js` | Search, watchlist, quote, and SVG chart interactions |

Run `npm test` for the API and cache checks.
