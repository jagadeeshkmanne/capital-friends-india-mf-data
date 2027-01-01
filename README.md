# Capital Friends · India Mutual Fund Data

**What every Indian mutual fund holds, month by month, as free and open data.**

🌐 The app this is built for: **[capitalfriends.in](https://capitalfriends.in)** · [Guides](https://capitalfriends.in/guides/) · [App source](https://github.com/jagadeeshkmanne/capital-friends)

> [!TIP]
> **Try it now, nothing to install:**
> **[API explorer (Swagger)](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/api/)** · [Look a fund up](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/) · [OpenAPI file](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/openapi.json)

```
https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/
```

Plain JSON and CSV files, served by GitHub Pages. No key, no sign-up, no limits, readable from any website. Every scheme's full portfolio, read each month from the fund houses' own disclosures.

As of December 2026: **52 fund houses, 2,166 schemes, 9,313 AMFI fund codes** — 98.3% of the funds AMFI publishes a NAV for. [`coverage.json`](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/coverage.json) always has the current figures.

## Contents

- [What you get](#what-you-get)
- [Use it in one minute](#use-it-in-one-minute)
- [The files](#the-files)
- [NPS prices and bonds](#nps-prices-and-bonds)
- [RBI and SEBI news](#rbi-and-sebi-news)
- [What one scheme looks like](#what-one-scheme-looks-like)
- [Keeping a copy up to date](#keeping-a-copy-up-to-date)
- [Coverage and quality](#coverage-and-quality)
- [Capital Friends, the app](#capital-friends-the-app)
- [Running it yourself](#running-it-yourself)
- [Sources and disclaimer](#sources-and-disclaimer)
- [Licence and credit](#licence-and-credit)

## What you get

For every scheme:

- **Every holding**: name, ISIN, industry or credit rating, what kind of asset it is, and its weight.
- **The split**: Indian equity, foreign equity, arbitrage, debt, money market, cash, REIT / InvIT, gold, silver, units of other funds.
- **Large / mid / small cap**, by AMFI's own half-yearly list.
- **India and abroad.**
- **Its AMFI codes**, direct and regular plans alike, so you can look a fund up by the code you already have.
- **For a fund of funds, the look-through split**: what it really holds once you go inside the funds it owns.

Across schemes:

- **Who holds a stock**: every scheme holding an ISIN, with its weight.
- **One CSV per month** with every holding of every scheme, for research.

## Use it in one minute

```bash
BASE=https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1

# A fund by its AMFI code: its split, and which scheme it belongs to
curl $BASE/latest/funds/122639.json

# Every holding of that scheme
curl $BASE/latest/ppfas/parag-parikh-flexi-cap-fund.json

# Every scheme that holds HDFC Bank
curl $BASE/latest/stocks/INE040A01034.json
```

In a web page (the files can be fetched from any site):

```js
const BASE = 'https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1';
const fund = await fetch(`${BASE}/latest/funds/122639.json`).then(r => r.json());
console.log(fund.scheme.name, fund.assets.equityIndia, fund.marketCap.large);
const scheme = await fetch(`${BASE}/${fund.scheme.path}`).then(r => r.json());
console.log(scheme.holdings.slice(0, 10));
```

A whole month in Python:

```python
import pandas as pd
df = pd.read_csv('https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/2026-10/holdings.csv.gz')
df[df.isin == 'INE040A01034'].sort_values('weight', ascending=False).head(10)
```

A fund that is not covered answers 404. [`v1/latest/amfi-codes.json`](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1/latest/amfi-codes.json) lists every code that is.

## The files

All under `https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/v1`.

| File | What it is |
| --- | --- |
| `/index.json` | Start here: the months, the fund houses with the month each is at, and the mark of every list (see "Keeping a copy up to date") |
| `/latest/funds/{amfi-code}.json` | One fund by AMFI code: its name, plan, ISIN, its scheme, the scheme's split |
| `/latest/{fund-house}/{scheme}.json` | One scheme: its funds, its split and every holding |
| `/latest/{fund-house}/index.json` | One fund house: its schemes with their splits |
| `/latest/schemes.json` | Every scheme with its split and AMFI codes (no holdings) |
| `/latest/amfi-codes.json` | AMFI code → scheme, for every fund covered |
| `/latest/stocks/{isin}.json` | One stock: every scheme that holds it, biggest weight first |
| `/latest/stocks.json` | Every stock held, with how many schemes and fund houses hold it |
| `/latest/fund-isins.json` | A fund's own ISIN → its AMFI code (to follow a fund of funds into the funds it holds) |
| `/{month}/holdings.csv.gz` | Every holding of every scheme for a month such as `2026-10`, one line each |
| `/{month}/schemes.json` | Every scheme of that month with its split |
| `/coverage.json` | Per fund house: how many of AMFI's funds have holdings, and which schemes are missing |

Beside them, at the top of the site: [`/api/`](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/api/) is the API explorer and [`/openapi.json`](https://jagadeeshkmanne.github.io/capital-friends-india-mf-data/openapi.json) describes every file and field for tools such as Postman or a code generator.

"Latest" is each fund's most recent month, the way a package's "latest" is its newest version. Fund houses publish on different days in the first ten days of a month, so for a few days some are a month ahead of others, and a fund house's files can come in a few at a time: a fund its newest month does not have yet keeps the month before, as long as AMFI still lists it. Every file states its month.

A scheme's address is its name (`ppfas/parag-parikh-flexi-cap-fund`), so it changes if the fund is renamed. An AMFI code never changes: use the code to find a fund, and the address it gives you to fetch the scheme.

## NPS prices and bonds

Beside the funds, two feeds that change every working day:

| File | What it is |
| --- | --- |
| `/nps/prices.json` | Every NPS scheme of every pension fund with its latest price (NAV): Tier I and II, equity, corporate, government and the rest |
| `/nps/{year}.json` | The prices of a year, day by day |
| `/bonds/{two characters}.json` | Bonds by ISIN: company, interest rate, how often it pays, face value, maturity date |
| `/bonds/companies.json` | Every company with bonds, and how its ISINs start: to search by name |
| `/bonds/index.json` | The date of the list and the files |

A bond's file is characters 4 and 5 of its ISIN, so an app reads one small file:

```js
const isin = 'INE148I07QX7';
const { bonds } = await fetch(`${BASE}/bonds/${isin.slice(3, 5)}.json`).then(r => r.json());
bonds[isin];   // { name: 'SAMMAAN CAPITAL LIMITED', rate: 10.03, pays: 'Monthly', matures: '2030-11-09', face: 571.42, issued: '2023-11-09' }
```

About 30,000 bonds in demat form, all with a maturity date or marked `perpetual`. About one in four has no `rate`: it is linked to an index, reset from time to time, or not in the list. There is no market price here: a bond's price is on the holder's own demat statement.

## RBI and SEBI news

`/news/latest.json` has the releases of the last 90 days that can matter to a family, the newest first, read six times a day from the official feeds of [RBI](https://rbi.org.in/pressreleases_rss.xml) and [SEBI](https://www.sebi.gov.in/rss.html):

| `kind` | What it is | Facts beside the title, the day and the link |
|---|---|---|
| `gold` | RBI's price for a government gold bond (SGB), final or early redemption | `series`, `what`, `price`, `due` |
| `bank` | RBI against a bank or a finance company | `act` (fined, limits, closed, lifted), `name` |
| `rate` | RBI's rate decision | `repo`, `move` (up, down, same) |
| `savings` | The interest of RBI's Floating Rate Savings Bonds | `rate` |
| `order` | A SEBI order that names a company | `names` |
| `caution`, `rule` | A SEBI warning; a SEBI circular on funds, demat accounts or nominees | |

`read` has the last day each feed could be read. (RBI's feed has answered "not found" since 1 January 2027; it is asked again at every run.) Auctions, statistics and recoveries from persons are left out. Only titles, days, links and these few facts are kept: the titles are RBI's and SEBI's, and what a release says is on its own page.

## What one scheme looks like

`/latest/ppfas/parag-parikh-flexi-cap-fund.json`, shortened:

```json
{
  "id": "ppfas/parag-parikh-flexi-cap-fund",
  "name": "Parag Parikh Flexi Cap Fund",
  "fundHouse": { "id": "ppfas", "name": "PPFAS Mutual Fund" },
  "month": "2026-10",
  "category": "Equity Scheme - Flexi Cap Fund",
  "funds": [
    { "amfiCode": 122639, "name": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth", "plan": "direct", "isin": "INF879O01027" },
    { "amfiCode": 122640, "name": "Parag Parikh Flexi Cap Fund - Regular Plan - Growth", "plan": "regular", "isin": "INF879O01019" }
  ],
  "assets": { "equityIndia": 75.25, "equityAbroad": 10.07, "arbitrage": 1.34, "debt": 0, "moneyMarket": 3.79,
              "cash": 3.26, "reit": 5.9, "gold": 0, "silver": 0, "fundUnits": 0.39, "other": 0 },
  "marketCap": { "large": 67.22, "mid": 8.43, "small": 5.5, "others": 0 },
  "geography": { "india": 89.93, "abroad": 10.07 },
  "stocks": 37,
  "total": 100,
  "holdings": [
    { "name": "HDFC Bank Limited", "isin": "INE040A01034", "industry": "Banks", "asset": "Equity", "weight": 7.49, "cap": "Large" },
    { "name": "Alphabet Inc A", "isin": "US02079K3059", "industry": "Computer Software: Programming, Data Processing ##", "asset": "Foreign Equity", "weight": 3.42 }
  ],
  "source": "https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFCF_PPFAS_Monthly_Portfolio_Report_October_31_2026.xlsx",
  "credit": "Data: Capital Friends (https://capitalfriends.in) - free to use with this credit, CC BY 4.0"
}
```

What the fields mean:

- **weight** is the percentage of the scheme's net assets. **total** is what the holdings add up to, close to 100.
- **asset** is one of `Equity`, `Foreign Equity`, `Debt`, `Money Market`, `Cash`, `REIT/InvIT`, `Gold`, `Silver`, `Fund Units`, `Derivative`, `Other`.
- **hedged** appears on a stock that the scheme has sold futures against. That part is counted under `arbitrage`, not equity, because it earns interest-like returns, not stock returns.
- **Derivative** lines (the futures themselves) are listed for completeness. They are not part of the 100%.
- **cap** is `Large`, `Mid` or `Small` from AMFI's list. In `marketCap`, **others** is equity that is not on AMFI's list, such as a newly listed company.
- **category** is AMFI's own category for the scheme.
- **plan** is `direct` or `regular`, read from the fund's name. It is empty for an ETF.
- **lookThrough** appears only on a scheme that holds other funds. A fund of funds reports "95% fund units", which says nothing; `lookThrough` has the same `assets`, `marketCap` and `geography`, worked out by going inside each fund it holds, in proportion. `followed` is the share of its fund units that could be followed (100 when all could), and `funds` lists them. Use `lookThrough` in place of the plain split whenever it is there:

  ```js
  const split = fund.lookThrough || fund;   // split.assets, split.marketCap, split.geography
  ```

## Keeping a copy up to date

Holdings change once a month, so an app should keep what it has fetched and ask again only for what changed. Two things make that easy:

1. **Every list carries a mark, `v`, for each thing it points to.** `index.json` has a mark for each fund house and for each list. A fund house's `index.json` has a mark for each of its schemes. `stocks.json` has one for each stock. A mark changes only when that file's content changes.
2. **A file whose content did not change is not rewritten.**

So the whole routine for an app is:

```
once a day:  fetch /index.json
             for each fund house you care about: is its "v" the one you saved?
                 yes -> keep using what you have
                 no  -> fetch its index, and re-fetch only the schemes whose "v" changed
```

If only one fund house publishes today, only that fund house's files are fetched again.

## Coverage and quality

- **Covered:** 52 of the 56 fund houses AMFI lists, and 98.3% of the funds AMFI gives a NAV for. Not covered: ASK, AlphaGrep, Lakshya and IL&FS — about 20 funds whose monthly files have not been found on their sites.
- **Checked:** a scheme whose holdings do not add up to between 90% and 110% is not published at all. `coverage.json` lists the few that are published but more than 2% off.
- **Named by AMFI:** a scheme is matched to its AMFI codes by name, across every plan and option of it. One that cannot be matched (mostly segregated portfolios and closed plans) is still published, with no codes, and is listed in `coverage.json`. The months already published are matched again on every run, so a renamed scheme or a new plan is picked up without re-reading anything.
- **What is left out:** the ~1.7% without holdings is mostly side pockets (which have their own portfolios), Franklin's six wound-up debt schemes, and schemes a fund house left out of its own monthly file.
- **Funds of funds:** followed into the funds they hold (`lookThrough`). A foreign fund, or one that is not covered, cannot be followed and stays under `fundUnits`; `followed` says how much could be.
- **Not in the 100%:** options a scheme has bought are left out of its split.
- **As published:** the numbers are the fund house's own. A mistake in its file is a mistake here.

If a number looks wrong, open the scheme's `source` and compare, then [open an issue](https://github.com/jagadeeshkmanne/capital-friends-india-mf-data/issues).

**Planned:** what changed since last month (bought, sold, new, gone) · expense ratio (TER) of every fund · fund size (AUM).

## Capital Friends, the app

This data exists because of [**capitalfriends.in**](https://capitalfriends.in) — a free, open-source tracker for everything an Indian family owns and owes. Your data stays in a Google Sheet in your own Google Drive: no passwords, no server database, no ads, no paid tier.

| Area | What you get |
| --- | --- |
| Mutual funds | Import each member's CAMS and KFintech statement: every purchase, SIP, switch and redemption, with XIRR per fund, portfolio, member and family |
| Stocks and the rest | Stocks from a broker file, fixed deposits, PPF, EPF, NPS, bonds, gold and silver by weight, property, loans with EMI, insurance with nominees |
| Family | Every member on their own and the whole family together, each able to sign in with their own Google account |
| Where you really are | Net worth and allocation in one dashboard, funds below their own all-time high, portfolios that have drifted from their target — using this data to see through every fund to what it actually holds |
| Goals and retirement | Goals funded from the money you already have, with a glide path; retirement buckets for income, stability and growth |
| Health check | Seven questions most families miss (term and health cover, emergency fund, nominees, a will) turned into action items |

[Open the app](https://capitalfriends.in) · [Guides](https://capitalfriends.in/guides/) · [Source](https://github.com/jagadeeshkmanne/capital-friends) · [Videos](https://www.youtube.com/@capitalfriendsin)

## Running it yourself

Everything here is made by one command, `npm run month`, which anyone can run: it fetches each fund house's files, reads them and publishes the data. There is no server, no database and no secret key, so this project can outlive whoever maintains it.

**→ [RUNNING.md](RUNNING.md)** has it all: running the month, letting GitHub run it, fixing a fund house whose site has changed, the tests, and how to take the project over.

## Sources and disclaimer

- Holdings: each fund house's monthly portfolio disclosure, published on its own website as SEBI requires.
- Fund names, codes and ISINs: [AMFI](https://www.amfiindia.com)'s daily NAV file.
- Large, mid and small cap: AMFI's half-yearly categorisation of stocks.
- NPS prices: [NPS Trust](https://npstrust.org.in)'s daily list of scheme NAVs.
- Bonds: [NSDL's list of debt instruments](https://nsdl.com/resources/data/detailed-list-debt-instruments), which SEBI asked the depositories to give the public free of charge. NSDL compiles it from what the issuers send: check with the issuer before relying on a detail.

This is information, not advice. It is provided as it is, with no promise that it is complete or correct. Before acting on a number, check it against the fund house's own document, linked as `source` in every scheme file. This project is not connected to AMFI, SEBI, NPS Trust, NSDL or any fund house.

## Licence and credit

- **Code:** [MIT](LICENSE). Use it for anything.
- **Data:** [CC BY 4.0](LICENSE-DATA.md). Use it for anything, including commercial work, as long as you give credit:

  > Data: [Capital Friends](https://capitalfriends.in)
