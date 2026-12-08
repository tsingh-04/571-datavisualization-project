"""Build the dashboard's data files from the EPA AirData daily county AQI files.

Steps:
  1. Download daily_aqi_by_county_{year}.zip for 1980-2025 into data/raw/
     (files already present are skipped).
  2. Combine them into one table: data/raw/daily_aqi_combined.parquet
     (falls back to .csv.gz if pyarrow is not installed).
  3. Write small summary files for each dashboard view into data/processed/,
     plus data/processed/calendar/ (one daily CSV per county for the county
     profile; not committed, so each person builds it once).

Usage (from the repo root):
  python prep/build_data.py                 # download + build everything
  python prep/build_data.py --skip-download # build from zips already in data/raw/
  python prep/build_data.py --calendar-only # only data/processed/calendar/; leaves the committed CSVs alone
  python prep/build_data.py --start 2005 --end 2025
"""

from __future__ import annotations

import argparse
import sys
import time
import urllib.request
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "processed"
URL = "https://aqs.epa.gov/aqsweb/airdata/daily_aqi_by_county_{year}.zip"

UNHEALTHY = 100          # a day is unhealthy when AQI > 100
WORST_N = 100            # maximum ranked events retained per year and filter combination
SMOKE_MIN_COUNTIES = 10  # smoke-likely: >= this many counties at PM2.5 AQI > 100 that day
SMOKE_MONTHS = range(5, 11)  # May-October


# --------------------------------------------------------------------------- #
# 1. Download
# --------------------------------------------------------------------------- #
def download(years: range) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    for year in years:
        dest = RAW / f"daily_aqi_by_county_{year}.zip"
        if dest.exists() and dest.stat().st_size > 0:
            continue
        url = URL.format(year=year)
        for attempt in range(1, 4):
            try:
                print(f"  downloading {year} ...", flush=True)
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=120) as r:
                    data = r.read()
                tmp = dest.with_suffix(".part")
                tmp.write_bytes(data)
                tmp.rename(dest)
                break
            except Exception as e:  # network hiccup: retry a couple of times
                print(f"    attempt {attempt} failed: {e}", file=sys.stderr)
                time.sleep(3 * attempt)
        else:
            sys.exit(f"Could not download {url}")


# --------------------------------------------------------------------------- #
# 2. Combine
# --------------------------------------------------------------------------- #
def combine(years: range) -> pd.DataFrame:
    frames = []
    for year in years:
        path = RAW / f"daily_aqi_by_county_{year}.zip"
        if not path.exists():
            sys.exit(f"Missing {path}. Run without --skip-download first.")
        frames.append(pd.read_csv(path, dtype={"State Code": str, "County Code": str}))
    df = pd.concat(frames, ignore_index=True)

    df = df.rename(columns={
        "State Name": "state", "county Name": "county", "County Name": "county",
        "State Code": "state_code", "County Code": "county_code",
        "Date": "date", "AQI": "aqi", "Category": "category",
        "Defining Parameter": "param", "Defining Site": "site",
        "Number of Sites Reporting": "sites",
    })
    df["fips"] = df["state_code"].str.zfill(2) + df["county_code"].str.zfill(3)
    df["date"] = pd.to_datetime(df["date"])
    df["aqi_raw"] = df["aqi"]  # uncapped AirData value; worst days are ranked on this
    df["aqi"] = df["aqi"].clip(upper=500)
    df["year"] = df["date"].dt.year
    df["month"] = df["date"].dt.month
    df["unhealthy"] = df["aqi"] > UNHEALTHY
    df["pollutant_group"] = df["param"].map(
        {"Ozone": "ozone", "PM2.5": "pm25"}).fillna("other")

    # Smoke-likely proxy (not a confirmed wildfire classification).
    pm_bad = (df["param"] == "PM2.5") & df["unhealthy"] & df["month"].isin(SMOKE_MONTHS)
    counties_per_day = df[pm_bad].groupby("date")["fips"].nunique()
    smoke_dates = set(counties_per_day[counties_per_day >= SMOKE_MIN_COUNTIES].index)
    df["smoke_likely"] = pm_bad & df["date"].isin(smoke_dates)

    df = df.drop_duplicates(["fips", "date"]).sort_values(["fips", "date"])
    return df.reset_index(drop=True)


def save_combined(df: pd.DataFrame) -> None:
    try:
        df.to_parquet(RAW / "daily_aqi_combined.parquet", index=False)
        print("  wrote data/raw/daily_aqi_combined.parquet")
    except ImportError:
        df.to_csv(RAW / "daily_aqi_combined.csv.gz", index=False)
        print("  pyarrow not installed; wrote data/raw/daily_aqi_combined.csv.gz")


# --------------------------------------------------------------------------- #
# 3. Summary files
# --------------------------------------------------------------------------- #
def days_in_year(year: pd.Series) -> pd.Series:
    leap = (year % 4 == 0) & ((year % 100 != 0) | (year % 400 == 0))
    return 365 + leap.astype(int)


def write_counties(df: pd.DataFrame) -> None:
    """Lookup table: one row per county."""
    c = (df.groupby("fips")
           .agg(state=("state", "first"), county=("county", "first"),
                first_year=("year", "min"), last_year=("year", "max"))
           .reset_index())
    c.to_csv(OUT / "counties.csv", index=False)


def write_county_year(df: pd.DataFrame) -> None:
    """Map, comparison bar, yearly trend (views 1 and 4)."""
    g = (df.groupby(["fips", "year"])
           .agg(days_reported=("aqi", "size"),
                unhealthy_days=("unhealthy", "sum"),
                max_aqi=("aqi", "max"))
           .reset_index())
    by_pol = (df[df["unhealthy"]]
              .pivot_table(index=["fips", "year"], columns="pollutant_group",
                           values="aqi", aggfunc="size", fill_value=0)
              .reindex(columns=["ozone", "pm25", "other"], fill_value=0)
              .add_prefix("unhealthy_")
              .reset_index())
    g = g.merge(by_pol, on=["fips", "year"], how="left").fillna(0)
    
    # calculate individual unhealthy-day counts for PM10, NO2, and CO
    by_individual = (
        df[df["unhealthy"]]
        .pivot_table(
            index=["fips", "year"],
            columns="param",
            values="aqi",
            aggfunc="size",
            fill_value=0
        )
        .reindex(columns=["PM10", "NO2", "CO"], fill_value=0)
        .rename(columns={
            "PM10": "unhealthy_pm10",
            "NO2": "unhealthy_no2",
            "CO": "unhealthy_co"
        })
        .reset_index()
    )

    # merge individual pollutant counts into county-year summary
    g = g.merge(
        by_individual,
        on=["fips", "year"],
        how="left"
    ).fillna(0)
   
    g["days_in_year"] = days_in_year(g["year"])
    g["completeness"] = (g["days_reported"] / g["days_in_year"]).round(3)
    g["pct_unhealthy"] = (100 * g["unhealthy_days"] / g["days_reported"]).round(2)
    # ensure all unhealthy-day counts stored as integers
    int_cols = [
        "unhealthy_days",
        "unhealthy_ozone",
        "unhealthy_pm25",
        "unhealthy_other",
        "unhealthy_pm10",
        "unhealthy_no2",
        "unhealthy_co"
    ]
    g[int_cols] = g[int_cols].astype(int)
    g.to_csv(OUT / "county_year.csv", index=False)

    # state average = mean of county percentages
    s = (g.assign(state_code=g["fips"].str[:2])
           .groupby(["state_code", "year"])
           .agg(state_avg_pct_unhealthy=("pct_unhealthy", "mean"),
                counties=("fips", "nunique"))
           .round(2)
           .reset_index())
    s.to_csv(OUT / "state_year.csv", index=False)


def write_county_month(df: pd.DataFrame) -> None:
    """Monthly stacked bars (view 3): per county x year x month."""
    g = (df.groupby(["fips", "year", "month"])
           .agg(days_reported=("aqi", "size"))
           .reset_index())
    by_pol = (df[df["unhealthy"]]
              .pivot_table(index=["fips", "year", "month"], columns="pollutant_group",
                           values="aqi", aggfunc="size", fill_value=0)
              .reindex(columns=["ozone", "pm25", "other"], fill_value=0)
              .add_prefix("unhealthy_")
              .reset_index())
    g = g.merge(by_pol, on=["fips", "year", "month"], how="left").fillna(0)
    cols = ["unhealthy_ozone", "unhealthy_pm25", "unhealthy_other"]
    g[cols] = g[cols].astype(int)
    g.to_csv(OUT / "county_month.csv", index=False)


def select_worst(df: pd.DataFrame) -> pd.DataFrame:
    """Retain the highest AQI events per year and filter combination.

    Supports accurate ranking across selected year ranges,
    individual pollutants, and smoke-likely events.
    """
    cols = [
        "fips", "state", "county", "date", "aqi",
        "aqi_raw", "category", "param", "smoke_likely"
    ]

    parts = []

    # rank by uncapped AQI with consistent tie-breaking
    def top_events(group):
        return group.sort_values(
            ["aqi_raw", "date", "fips"],
            ascending=[False, True, True]
        ).head(WORST_N)

    # retain highest AQI events for each year
    for _, yearly in df.groupby("year"):
        parts.append(top_events(yearly))

        # retain highest events for each pollutant within the year
        for _, pollutant in yearly.groupby("param"):
            parts.append(top_events(pollutant))

        # retain highest smoke-likely events within the year
        smoke = yearly[yearly["smoke_likely"]]

        if not smoke.empty:
            parts.append(top_events(smoke))

            # support combined smoke-likely and pollutant filters
            for _, pollutant in smoke.groupby("param"):
                parts.append(top_events(pollutant))

    w = pd.concat(parts).drop_duplicates(["fips", "date"])

    return w.sort_values(
        ["aqi_raw", "date", "fips"],
        ascending=[False, True, True]
    )[cols]

def write_worst_days(df: pd.DataFrame) -> None:
    """Worst-days list (view 2)."""
    w = select_worst(df).copy()
    w["date"] = w["date"].dt.strftime("%Y-%m-%d")
    w.to_csv(OUT / "worst_days.csv", index=False)


def write_calendars(df: pd.DataFrame) -> None:
    """County profile (views 3-5): one CSV per county, calendar/{fips}.csv.

    One row per day with data:  date,aqi,pollutant
                                2005-08-01,57,Ozone
    pollutant is the one that set the day's AQI (Ozone, PM2.5, PM10, NO2, CO).
    Days without data are left out. The front end loads one county at a time.
    """
    cal_dir = OUT / "calendar"
    cal_dir.mkdir(parents=True, exist_ok=True)
    days = df[["fips", "date", "aqi", "param"]].sort_values(["fips", "date"])
    for fips, d in days.groupby("fips", sort=False):
        out = pd.DataFrame({"date": d["date"].dt.strftime("%Y-%m-%d"),
                            "aqi": d["aqi"].astype(int),
                            "pollutant": d["param"]})
        out.to_csv(cal_dir / f"{fips}.csv", index=False)


# --------------------------------------------------------------------------- #
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--start", type=int, default=1980)
    ap.add_argument("--end", type=int, default=2025)
    ap.add_argument("--skip-download", action="store_true")
    ap.add_argument("--calendar-only", action="store_true",
                    help="only write data/processed/calendar/ (county profile files)")
    # allow annual summaries to be regenerated independently
    ap.add_argument("--county-year-only", action="store_true",
                    help="only write county-year and state-year summaries")
   # allow worst-days data to be regenerated independently
    ap.add_argument("--worst-days-only", action="store_true",
                    help="only write the worst-days summary")
    args = ap.parse_args()
    years = range(args.start, args.end + 1)

    if not args.skip_download:
        print("1/3 Downloading EPA files")
        download(years)
    print("2/3 Combining")
    df = combine(years)
    print(f"  {len(df):,} county-days, {df['fips'].nunique():,} counties")

    if args.calendar_only:
        print("3/3 Writing calendar files to data/processed/calendar/")
        write_calendars(df)
        print("Done.")
        return

    # regenerate annual summaries without modifying other processed datasets
    if args.county_year_only:
        print("3/3 Writing county-year and state-year summaries")
        OUT.mkdir(parents=True, exist_ok=True)
        write_county_year(df)
        print("Done.")
        return

    # regenerate ranked extreme events without modifying other datasets
    if args.worst_days_only:
        print("3/3 Writing worst-days summary")
        OUT.mkdir(parents=True, exist_ok=True)
        write_worst_days(df)
        print("Done.")
        return
    
    save_combined(df)
    print("3/3 Writing summary files to data/processed/")
    OUT.mkdir(parents=True, exist_ok=True)
    write_counties(df)
    write_county_year(df)
    write_county_month(df)
    write_worst_days(df)
    write_calendars(df)
    print("Done.")


if __name__ == "__main__":
    main()
