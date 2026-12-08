# U.S. County Air Quality Dashboard (CS 571 Semester Project)

An interactive dashboard for exploring daily Air Quality Index (AQI) data for
U.S. counties from 1980 to 2025. It is designed for three users: a county
public-health official, a caregiver of an elderly person with lung disease,
and an environmental journalist.

## Data

**Source:** U.S. EPA Air Quality System (AQS), AirData pre-generated files,
`daily_aqi_by_county_{year}.zip` for 1980–2025
(<https://aqs.epa.gov/aqsweb/airdata/download_files.html>). Free, public
government data.

Each row is one county-day: the county's daily AQI (0–500), its category
(Good to Hazardous), the pollutant that set it (ozone, PM2.5, PM10, NO2, CO)
and the number of sites reporting. About 11.96 million county-days across
1,542 counties.

**Limitations:** a county's AQI often comes from a single monitor (median 1
site), so it may not represent the whole county. Monitor coverage changes
over time, so the dashboard shows data completeness and fades years with
under 75% of days reported. The smoke-likely flag is a proxy, not a confirmed
wildfire classification.

## Repo layout

```
prep/build_data.py    downloads the EPA files, combines them, writes summaries
data/raw/             zips + combined table (not committed; see .gitignore)
data/processed/       small summary files the dashboard reads (committed)
data/processed/calendar/  one daily CSV per county for the county profile
                      (not committed; built with --calendar-only)
app/                  dashboard code
```

## Rebuilding the data

```bash
pip install -r requirements.txt
python prep/build_data.py
```

This downloads 46 yearly zips into `data/raw/` (already-downloaded files are
skipped), combines them into `data/raw/daily_aqi_combined.parquet`, and
writes the summary files below. To rebuild from zips you already have:
`python prep/build_data.py --skip-download`.

To build only the county profile's `calendar/` folder (it is not committed,
so everyone builds it once) without touching the committed CSVs:

```bash
python prep/build_data.py --calendar-only
```

This takes about 40 seconds once the zips are downloaded.

## Processed files

| File | One row per | Used by |
|---|---|---|
| `counties.csv` | county | search box, labels |
| `county_year.csv` | county × year | map, comparison bar, yearly trend |
| `state_year.csv` | state × year | state average in comparison bar |
| `county_month.csv` | county × year × month | not used by the app (the profile computes months from the calendar files) |
| `worst_days.csv` | county-day (top 500 by AQI) | worst-days list |
| `calendar/{fips}.csv` | day with data (one file per county) | county profile: monthly bars, yearly trend, month calendar |

**Derived fields**

- `unhealthy_*`: days with AQI > 100, split by the defining pollutant
  (`ozone`, `pm25`, `other`).
- `pct_unhealthy`: unhealthy days ÷ days reported × 100.
- `completeness`: days reported ÷ days in the year.
- `state_avg_pct_unhealthy`: mean of the state's county percentages.
- `smoke_likely`: a PM2.5 day with AQI > 100, May–October, on a date when at
  least 10 counties are at that level.

**Calendar files.** One CSV per county, `calendar/{fips}.csv`, with one row
per day that has data: `date,aqi,pollutant` (for example
`2005-08-01,57,Ozone`). `pollutant` is the one that set the day's AQI. The
browser can't load all 12 million days at once, so the profile loads only the
selected county's file. AQI category is computed from the AQI value using the
EPA breakpoints (0–50, 51–100, 101–150, 151–200, 201–300, 301+).

## Running the dashboard

From the repo root:

```bash
python3 -m http.server 8000
# open http://localhost:8000/app/
```

The county profile needs `data/processed/calendar/`, which is not committed: run `python prep/build_data.py --calendar-only` once first (see above). See `app/README.md` for the views and how they link.

**Website.** `.github/workflows/pages.yml` builds the calendar files and
deploys the dashboard to GitHub Pages on every push to `main`
(<https://tsingh-04.github.io/571-datavisualization-project/>). Pull requests
run the same build without deploying. A repo admin turns it on once:
Settings → Pages → Source: GitHub Actions.

## Team

_TODO: names and who built which views._
