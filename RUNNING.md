# Running and maintaining the data

How the data in this repository is made, how to run it yourself, and what to do when a fund house changes its site.
For what the data is and how to use it, see [README.md](README.md).

- [How the data is made](#how-the-data-is-made)
- [Run it on your own machine](#run-it-on-your-own-machine)
- [Let GitHub run it](#let-github-run-it)
- [When a fund house changes its site](#when-a-fund-house-changes-its-site)
- [What the code is](#what-the-code-is)
- [Tests](#tests)
- [Contributing](#contributing)
- [Taking the project over](#taking-the-project-over)

## How the data is made

One command, three stages:

```
npm run month
   1. fetch     each fund house's files for last month          ->  raw/2026-10/hdfc/...            (not in git)
   2. read      every workbook into schemes and holdings        ->  docs/v1/2026-10/schemes.json, holdings.csv.gz
   3. publish   the files people read, from the saved months    ->  docs/v1/latest/..., docs/v1/index.json
```

- **Fetch** uses the rule for each fund house in [`fund-houses.json`](fund-houses.json): where its files are and how they are named. A site that refuses a plain request is opened in Chrome instead, with the same rule.
- **Read** is [`src/core.js`](src/core.js). Every fund house lays out its workbook differently, and each difference is handled there with a comment beside it and a check in the tests.
- **Publish** is made only from what is saved in `docs/v1/<month>/`, so it can be run again at any time, with nothing downloaded.
- **Before publishing**, two things are checked over the months already saved, both without fetching anything. Every month is matched to AMFI's funds again (`src/relink.js`), because AMFI renames schemes and adds plans to old ones; it only ever adds, so a scheme that matches nothing keeps the codes it has. And every scheme's market cap buckets are checked against its own equity and corrected from the holdings saved beside them when they do not match (`src/recap.js`); a scheme that already adds up is left alone.

Two safeguards mean a run can never quietly spoil what is already there: data that has not changed is not rewritten at all, and a read that covers clearly fewer funds than what is saved is refused (`--force` takes it anyway).

## Run it on your own machine

You need [Node.js](https://nodejs.org) 18 or newer and, for the sites that need a browser, Google Chrome.

```bash
git clone https://github.com/jagadeeshkmanne/capital-friends-india-mf-data.git
cd capital-friends-india-mf-data
npm install
npm run month
git add -A && git commit -m "Add Nov 2026 holdings" && git push
```

Or just `./month.sh`: it gets what GitHub has published, runs the tests, runs `npm run month`, then commits and pushes what is new. It takes the same choices, e.g. `./month.sh --house=sbi`.

`npm run month` can be run as often as you like. A file that is already there is not fetched again, a fund house whose month is already saved is left alone, one that has not published yet is picked up by the next run, and at the end it says which fund houses are still missing. One whose saved month has clearly fewer funds than its month before (under 90%: its files were still coming in when it was read) is downloaded again on every run until it is complete; a read that is no better changes nothing.

```bash
npm run month -- 2026-10              # a month of your choice
npm run month -- --house=hdfc,axis    # only these fund houses
npm run month -- --only=build         # read and publish what is in raw/, fetch nothing
npm run month -- --only=relink        # match the saved months to AMFI's funds again, download nothing
npm run month -- --only=recap         # correct the saved months' market cap buckets, download nothing
npm run month -- --refetch            # download again what is already there or already saved
npm run month -- --no-browser         # skip the sites that need Chrome
npm run month -- --headless           # let Chrome work out of sight
npm run month -- --force              # take a new read even when it covers fewer funds than what is saved
npm run month -- --verbose            # say more, and list every request made
```

The run's whole output is also left in `raw/last-run.log`.

**When a site will not let the run in**, do by hand what the run could not:

- download the fund house's workbook (or a zip of them) into `raw/<month>/<fund house id>/`, for example `raw/2026-11/axis/`, **or**
- put the links to its files, one per line, in `raw/<month>/<fund house id>/links.txt`

and run `npm run month` again. Whatever is in the folder is read, whoever put it there.

## Let GitHub run it

The same run also works on GitHub's own machines, so nobody's laptop is needed for most fund houses. [`.github/workflows/monthly.yml`](.github/workflows/monthly.yml) runs it every morning from the 2nd to the 16th of each month, commits whatever is new and lets GitHub Pages publish it. The **Run workflow** button on the [Actions page](../../actions) starts it at any other time, for any month or a few fund houses.

Some fund house sites refuse requests that come from a data centre. For those, run `./month.sh` on your own machine (it also pushes); from the 11th the GitHub run fails, so GitHub emails you, while a fund house is still on an older month ([`src/missing.js`](src/missing.js)); the two ways can be mixed freely, because unchanged data is never rewritten and a smaller read never replaces a fuller one.

GitHub Pages serves the `docs/` folder of the `main` branch: **Settings → Pages → Deploy from a branch → `main` / `docs`**.

## NPS prices and bonds, every working day

`npm run daily` (`src/daily.js`) reads two public lists and publishes them under `docs/v1/nps` and `docs/v1/bonds`. GitHub runs it every morning from Monday to Saturday (`.github/workflows/daily.yml`), or from the "Run workflow" button.

```bash
npm run daily                                   # both
npm run daily -- --only=nps                     # one of them: nps or bonds
npm run daily -- --bonds-file=list.xls          # from a list you downloaded (--nps-file= the same way)
```

A list that looks cut short, has other columns, or is older than the one published changes nothing: the last good one stays, and the run fails so GitHub emails you.

## When a fund house changes its site

Sooner or later a fund house renames its files or rebuilds its site, and its line in the run says "could not be fetched". The fix is almost always one entry in [`fund-houses.json`](fund-houses.json):

| Field | Meaning |
| --- | --- |
| `id` | Its short name in addresses and folders. Never change it. |
| `name` | Its name exactly as AMFI writes it. |
| `site` | The page where a person would download its monthly portfolio. |
| `format` | How its file addresses look, with placeholders for the parts that change every month. Or `auto`: take the links on the page that name the month and look like a monthly portfolio. Two formats can be given as `A \| B`. |
| `page` | Where the links are looked for: one or more addresses, with the same placeholders. |
| `browser` | The recipe in [`src/browser.js`](src/browser.js) for a site that needs Chrome. `page` simply opens the fund house's own pages in the browser and applies the rule to them; the others work a site's dropdowns, tabs or download buttons first. |
| `codes` | For a format with `{CODE}`: each scheme's code and its name. |
| `names` | A scheme the fund house names differently from AMFI: the code or name in its file → AMFI's name. |
| `note` | What is unusual about it. |

Placeholders in `format` and `page`, for October 2026:

| | | | |
| --- | --- | --- | --- |
| `{YYYY}` 2026 | `{YY}` 26 | `{MM}` 10 | `{M}` 10 |
| `{Month}` October | `{Mon}` Oct | `{mon}` oct | `{month}` october |
| `{DD}` 31 | `{D}` 31 | `{Dth}` 31st | `{FY}` 2026-2027 |
| `{CODE}` a scheme's code | `{*}` any text | | |

`page` can also carry a few notes after the address: `POST:<address>?<body>` asks with a POST, `BASE:<prefix>` and `HOST:<site>` say where relative or moved links are served from, `NEAR` means the month is written beside the link and not in it, and `EOM` accepts only the month's last day.

To try a change on one fund house:

```bash
npm run month -- 2026-10 --house=hdfc --refetch --verbose
```

If it still fails, the run leaves a picture of what the browser saw in `raw/<month>/<id>/_browser-failed.png`.

## What the code is

| File | What it does |
| --- | --- |
| `src/month.js` | The command: the three stages, and what it tells you |
| `src/core.js` | The reader: a workbook into schemes and holdings, and the links on a disclosure page. The tested heart of the project |
| `src/runtime.js` | What the reader needs from the machine: web requests, zip files, old-format `.xls` |
| `src/fetch.js` | Stage 1 without a browser; `src/browser.js` is stage 1 with Chrome |
| `src/read.js` | Stage 2: the files in a folder into a fund house's schemes |
| `src/archive.js` | How a month is saved and read back, and the rule for replacing a fund house's data |
| `src/publish.js` | Stage 3: every file people read, their marks, and the look-through split of a fund of funds |
| `src/relink.js`, `src/recap.js` | The saved months matched to AMFI's funds again, and their market cap buckets corrected |
| `src/amfi.js` | AMFI's fund list and market cap list |
| `src/houses.js`, `src/paths.js` | The rules file, and where everything lives |

`src/core.js` began as a Google Apps Script job and is kept in that style on purpose: plain functions, no classes, everything a fund house does differently written down beside the line that handles it.

## Tests

```bash
npm test               # the reader, the parts around it, a whole run against a pretend fund house site, and the published files
npm run test:browser   # the browser step against the same pretend site (opens a browser)
```

- [`test/reader.test.js`](test/reader.test.js) has a section for each thing a fund house does differently. If you change how a workbook is read, add a check there.
- [`test/pipeline.test.js`](test/pipeline.test.js) runs fetch, read and publish against a pretend fund house site in a scratch folder, then does it again to prove nothing changes.
- [`test/api.test.js`](test/api.test.js) checks every published file against [`docs/openapi.json`](docs/openapi.json). If you add a field in `src/publish.js`, describe it there too.

## Contributing

Fixes to a fund house's rule, a rule for one that is not covered, and corrections to a scheme's name are all welcome. Please run `npm test` first, and say in the pull request which month you tried it on.

## Taking the project over

This project is built so that anyone can keep it going:

1. Fork the repo. Every month ever published comes with it.
2. In your fork: **Settings → Pages → Deploy from a branch → `main`, `/docs`**.
3. Once a month, after the 10th: let the workflow run, or `npm install && npm run month`, then commit and push.

There is no server, no database, no account and no secret key. If a fund house's rule breaks, the section above is all there is to it.

## RBI and SEBI news

`npm run news` (`src/news.js`) reads the two official feeds and adds what can matter to a family to `docs/v1/news/latest.json`. GitHub runs it six times a day from Monday to Saturday (`.github/workflows/news.yml`). It prints each release it added. If one feed cannot be read, the other is still used. When SEBI's cannot be read the run fails, so GitHub emails you; RBI's has answered "not found" since 1 January 2027, so that alone does not fail the run.
