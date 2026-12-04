# Capital Friends · India Mutual Fund Data

**What every Indian mutual fund scheme holds, month by month — as plain JSON files with a free API. No key, no sign-up, no server.**

Built and maintained by **[Capital Friends](https://capitalfriends.in)**, the free, open-source family portfolio tracker for India.
[Open the app](https://capitalfriends.in) · [App source code](https://github.com/jagadeeshkmanne/capital-friends) · [Demo videos](https://www.youtube.com/@capitalfriendsin)

> **Status — December 2026: being set up.** The first release is the October 2026 portfolios. Anything marked *planned* below is
> not live yet, and file names can still change until this note is removed.

---

## Contents

- [What this is](#what-this-is)
- [Why it exists](#why-it-exists)
- [What you get](#what-you-get)
- [Use it in one minute](#use-it-in-one-minute)
- [The API](#the-api)
- [What one scheme looks like](#what-one-scheme-looks-like)
- [Coverage and quality](#coverage-and-quality)
- [How the data is made](#how-the-data-is-made)
- [Run it yourself](#run-it-yourself)
- [If the maintainer disappears](#if-the-maintainer-disappears)
- [Contributing](#contributing)
- [Sources and disclaimer](#sources-and-disclaimer)
- [Licence and credit](#licence-and-credit)

---

## What this is

Every month, each mutual fund house in India must publish what each of its schemes holds: every stock, bond, treasury bill and
unit, with its weight. This repo collects those disclosures from all the fund houses, reads them into one common shape, and
publishes the result as plain files:

- one JSON file per scheme per month, in a folder per fund house
- lookup files to find a scheme by its AMFI code or ISIN
- a reverse lookup: for any stock, which schemes hold it
- one CSV of everything, for spreadsheets and pandas

The files are served straight from GitHub, so the "API" is just a web address you can fetch. There is nothing to sign up for and
nothing that can be switched off for non-payment.

## Why it exists

**The data is public, but not usable.** About 50 fund houses publish their portfolios as Excel files on 50 different websites, in
50 different layouts. Some sites show the list only inside a web app. Names differ from the names AMFI uses. A scheme's total can
be written twice, or printed on the next section's heading. Reading all of it, every month, is weeks of work that every researcher,
blogger and app developer has had to repeat for themselves.

**NAVs are solved; holdings are not.** For NAVs there are good free sources already ([mfapi.in](https://www.mfapi.in/),
[mf.captnemo.in](https://mf.captnemo.in/), AMFI's own daily file). For *what a fund actually holds*, the complete, machine-readable
sources we know of are paid products or closed dashboards. This repo is meant to be the open one.

**Capital Friends needs it.** The app shows a family what they really own across all their funds combined: how much is in large,
mid and small companies, how much is equity and how much is debt, and which stocks they hold many times over through different
funds. That needs every scheme's holdings, so we built the reader - and opened it, because the same data is useful far beyond one
app.

## What you get

For every scheme, every month:

| | |
|---|---|
| **Every holding** | Name, ISIN, industry or rating, weight in the scheme |
| **Asset class of each holding** | Indian equity, foreign equity, debt, money market, cash, REIT / InvIT, gold, silver, fund units, derivative |
| **Asset split of the scheme** | The same classes added up - and they add up to 100% |
| **Large / mid / small split** | Each Indian stock classed with AMFI's own half-yearly list |
| **India / abroad split** | From the ISINs |
| **Arbitrage, counted honestly** | A stock hedged by a short future is shown as an arbitrage position, not as equity |
| **AMFI scheme codes** | Every plan and option of the scheme (direct, regular, growth, IDCW), so you can join with NAV data |
| **The source** | A link to the fund house's own file, so anyone can check a number |

Across schemes:

- **Which funds hold a stock** - for any ISIN, the schemes that hold it and how much
- **Everything in one file** - a CSV for Excel, pandas, R or DuckDB
- **History** - each month is kept, so you can see what a fund bought and sold

Planned next: quantity and market value of each holding, month-to-month changes worked out for you, and a look through
funds of funds to what they finally hold.

## Use it in one minute

*Planned - these addresses go live with the first release.*

```bash
# What does a fund hold? Use the AMFI code of any of its plans.
curl https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/latest/funds/122639.json
```

```js
// In a web page or Node
const base = 'https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/latest';
const fund = await (await fetch(`${base}/funds/122639.json`)).json();
console.log(fund.scheme, fund.marketCap, fund.holdings.slice(0, 5));
```

```python
# All holdings of all schemes, as a table
import pandas as pd
df = pd.read_csv('https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/latest/holdings.csv.gz')
df[df.isin == 'INE002A01018'].sort_values('weight', ascending=False).head(10)   # the biggest holders of one stock
```

The files allow requests from any website (CORS is open), so you can call them from the browser.

## The API

Base address: `https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1`

Every path is a static file. Use `latest` for the newest month, or a month such as `2026-10` in its place.

| You want | Fetch | Status |
|---|---|---|
| Which months exist, and which is the latest | `/index.json` | planned |
| All fund houses, with how many schemes each has | `/latest/fund-houses.json` | planned |
| The schemes of one fund house | `/latest/{fund-house}/index.json` | planned |
| One scheme: its splits and every holding | `/latest/{fund-house}/{scheme}.json` | planned |
| The same, found by AMFI scheme code (any plan) | `/latest/funds/{amfi-code}.json` | planned |
| Every scheme on one page: names, codes, splits | `/latest/schemes.json` | planned |
| AMFI code → scheme, for all codes | `/latest/amfi-codes.json` | planned |
| Fund ISIN (INF...) → scheme | `/latest/fund-isins.json` | planned |
| Which schemes hold a stock, by the stock's ISIN | `/latest/stocks/{isin}.json` | planned |
| Every stock held by any scheme, with how many hold it | `/latest/stocks.json` | planned |
| Everything in one file | `/latest/holdings.csv.gz` | planned |
| What was read and what is missing this month | `/latest/coverage.json` | planned |

Why files and not a server: files cost nothing to host, cannot go down under load, can be mirrored by anyone, and keep working
when nobody is looking after them. A second copy of every file is always available through jsDelivr:
`https://cdn.jsdelivr.net/gh/jagadeeshkmanne/capital-friends-india-mf-data@main/docs/v1/...`

## What one scheme looks like

The shape of `/latest/{fund-house}/{scheme}.json`. The numbers here are placeholders to show the shape, not real data.

```json
{
  "scheme": "Example Flexi Cap Fund",
  "fundHouse": "Example Mutual Fund",
  "month": "2026-10",
  "amfiCodes": [100001, 100002, 100003, 100004],
  "source": "https://www.example-amc.com/portfolio/october-2026.xlsx",
  "assets": {
    "equityIndia": 88.4, "equityAbroad": 3.1, "arbitrage": 0, "debt": 0.5, "moneyMarket": 1.2, "cash": 6.2,
    "reit": 0.6, "gold": 0, "silver": 0, "fundUnits": 0, "other": 0
  },
  "marketCap": { "large": 61.5, "mid": 14.2, "small": 12.7, "others": 0 },
  "geography": { "india": 96.9, "abroad": 3.1 },
  "stocks": 58,
  "holdings": [
    { "name": "Example Bank Ltd", "isin": "INE000A01001", "industry": "Banks", "asset": "Equity", "weight": 8.12, "cap": "Large" },
    { "name": "7.10% Government of India 2034", "isin": "IN0020240019", "industry": "Sovereign", "asset": "Debt", "weight": 0.5 }
  ],
  "credit": "Capital Friends - https://capitalfriends.in"
}
```

## Coverage and quality

*Numbers arrive with the first release; `/latest/coverage.json` will always carry the current ones.*

What is checked before a scheme is published:

- **It adds up.** A scheme whose holdings do not total about 100% is not published; it is listed in the coverage file instead.
- **It is the right month.** A file that says "as on 30 September" is not accepted as October.
- **It is matched to AMFI.** Each scheme is linked to AMFI's scheme codes by name. A scheme that cannot be matched is still
  published, without codes, and listed.
- **No scheme twice.** Two files for one scheme give one scheme.
- **Every reading rule has a test.** The reader has a few hundred tests, and is run against real fund house files before each
  change.

What is not there:

- Schemes of a fund house whose file could not be read that month (see the coverage file).
- Segregated portfolios ("side pockets") written down to nil.
- Anything a fund house itself did not disclose.

## How the data is made

```
fund house websites ──▶ fetch ──▶ read every layout ──▶ classify + check ──▶ match to AMFI codes ──▶ JSON + CSV in this repo
   (about 50)          (script)     (one reader)        (assets, cap, 100%)      (names → codes)        (served by GitHub)
```

1. **Fetch.** For each fund house, last month's portfolio files are found on its disclosure page and downloaded. Sites that
   show their list only inside a web app are opened in a real browser by the script.
2. **Read.** One reader understands all the layouts: one scheme per file, many schemes per workbook, many per sheet; weights as
   percentages or fractions; totals, sub-totals and footnotes in every style.
3. **Classify and check.** Each holding gets an asset class and, for Indian stocks, a size class from AMFI's list. Short futures
   are matched to the stocks they hedge. Totals are checked.
4. **Match.** Scheme names are matched to AMFI's scheme codes, old names and new.
5. **Publish.** The month's folder is written, `latest` is pointed at it, and the change is pushed.

## Run it yourself

*Planned - the commands arrive with the script.* The aim is one command a month on any laptop with Node and Chrome:

```bash
git clone https://github.com/jagadeeshkmanne/capital-friends-india-mf-data.git
cd capital-friends-india-mf-data
npm install
npm run month          # fetch, read, check and write last month's data
git add . && git commit -m "Add November 2026" && git push
```

## If the maintainer disappears

This repo is built so that it does not depend on one person:

- **Everything is here.** The reader, the rule for each fund house, the tests and the runbook are all in this repo. There is
  no private database and no secret key.
- **The data is plain files.** Every copy of the repo is a full copy of the data and its history.
- **Anyone can carry on.** Fork it, run one command a month, publish. Tell people where your fork is by opening an issue here.

## Contributing

- **A fund house changed its website** and its files are no longer found: fix its rule and send a pull request. That is the most
  useful contribution there is.
- **A number looks wrong:** open an issue with the scheme, the month and the fund house's own figure.
- **A month is missing:** run the script and send the data.

## Sources and disclaimer

The data is compiled from the monthly portfolio disclosures that each fund house publishes on its own website, from AMFI's daily
scheme list (names and codes) and from AMFI's half-yearly list of large, mid and small companies.

This is not investment advice. The data can contain mistakes - in the source files or in how they were read. For anything that
matters, check the fund house's own disclosure; each scheme file links to it. This project is not affiliated with AMFI, SEBI or
any fund house.

## Licence and credit

- **Data** (everything under `docs/`): [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Use it
  for anything, including commercial work, as long as you give credit.
- **Code:** [GNU AGPL v3](LICENSE), the same as the Capital Friends app.

**How to give credit** - a line like this, with the link, wherever you show or publish the data:

> Data: [Capital Friends](https://capitalfriends.in) open mutual fund data

---

**See your own family's funds this way.** [Capital Friends](https://capitalfriends.in) adds up what you hold across all your
mutual funds, stocks, deposits, gold and more - free, no ads, and your data stays in your own Google Drive.
