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

## Processed files

| File | One row per | Used by |
|---|---|---|
| `counties.csv` | county | search box, labels |
| `county_year.csv` | county × year | map, comparison bar, yearly trend |
| `state_year.csv` | state × year | state average in comparison bar |
| `county_month.csv` | county × year × month | monthly stacked bars |
| `worst_days.csv` | county-day (top 500 by AQI) | worst-days list |
| `calendar/{fips}.json` | county (every day) | month calendar |

**Derived fields**

- `unhealthy_*`: days with AQI > 100, split by the defining pollutant
  (`ozone`, `pm25`, `other`).
- `pct_unhealthy`: unhealthy days ÷ days reported × 100.
- `completeness`: days reported ÷ days in the year.
- `state_avg_pct_unhealthy`: mean of the state's county percentages.
- `smoke_likely`: a PM2.5 day with AQI > 100, May–October, on a date when at
  least 10 counties are at that level.

**Calendar file format.** One compact JSON per county:
`aqi` is a list with one entry per day from `start` to 2025-12-31 (`null` = no
data); `param` is a string with one character per day (`O` ozone, `P` PM2.5,
`M` PM10, `N` NO2, `C` CO, `X` other, `.` no data); `smoke` lists the day
indexes flagged smoke-likely. AQI category is computed from the AQI value
using the EPA breakpoints (0–50, 51–100, 101–150, 151–200, 201–300, 301+).

## Running the dashboard

_TODO: add once the app stack is set._

## Team

_TODO: names and who built which views._
