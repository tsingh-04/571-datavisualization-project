"""Build the dashboard's data files from the EPA AirData daily county AQI files.

Steps:
  1. Download daily_aqi_by_county_{year}.zip for 1980-2025 into data/raw/
     (files already present are skipped).
  2. Combine them into one table: data/raw/daily_aqi_combined.parquet
     (falls back to .csv.gz if pyarrow is not installed).
  3. Write small summary files for each dashboard view into data/processed/.

Usage (from the repo root):
  python prep/build_data.py                 # download + build everything
  python prep/build_data.py --skip-download # build from zips already in data/raw/
  python prep/build_data.py --start 2005 --end 2025
"""

from __future__ import annotations

import argparse
import json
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
WORST_N = 500            # rows kept for the worst-days list
SMOKE_MIN_COUNTIES = 10  # smoke-likely: >= this many counties at PM2.5 AQI > 100 that day
SMOKE_MONTHS = range(5, 11)  # May-October

# One-letter codes for the defining pollutant, used in the calendar files.
PARAM_CODE = {"Ozone": "O", "PM2.5": "P", "PM10": "M", "NO2": "N", "CO": "C"}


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
    g["days_in_year"] = days_in_year(g["year"])
    g["completeness"] = (g["days_reported"] / g["days_in_year"]).round(3)
    g["pct_unhealthy"] = (100 * g["unhealthy_days"] / g["days_reported"]).round(2)
    int_cols = ["unhealthy_days", "unhealthy_ozone", "unhealthy_pm25", "unhealthy_other"]
    g[int_cols] = g[int_cols].astype(int)
    g.to_csv(OUT / "county_year.csv", index=False)

    # State average = mean of county percentages (as in the Deliverable 2 mockup).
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
    """Rows for the worst-days list: the WORST_N highest days overall, per defining
    pollutant, and among smoke-likely days. Keeping each group separately means the
    pollutant and smoke filters rank within the filter instead of filtering a list that
    only holds one kind of day (PM10 dust events dwarf every other pollutant).
    Ranked on the uncapped AQI: after the 0-500 cap hundreds of days tie at 500."""
    cols = ["fips", "state", "county", "date", "aqi", "aqi_raw", "category", "param", "smoke_likely"]
    parts = [df.nlargest(WORST_N, "aqi_raw")]
    parts += [g.nlargest(WORST_N, "aqi_raw") for _, g in df.groupby("param")]
    parts.append(df[df["smoke_likely"]].nlargest(WORST_N, "aqi_raw"))
    w = pd.concat(parts).drop_duplicates(["fips", "date"])
    return w.sort_values("aqi_raw", ascending=False)[cols]


def write_worst_days(df: pd.DataFrame) -> None:
    """Worst-days list (view 2)."""
    w = select_worst(df).copy()
    w["date"] = w["date"].dt.strftime("%Y-%m-%d")
    w.to_csv(OUT / "worst_days.csv", index=False)


def write_calendars(df: pd.DataFrame) -> None:
    """Month calendar (view 5): one compact JSON per county.

    {"fips": "13121", "start": "1980-01-01",
     "aqi":   [int or null, ...]   one entry per day from start to 2025-12-31,
     "param": "OOPP.M..."          one character per day (O ozone, P PM2.5,
                                   M PM10, N NO2, C CO, X other, . no data),
     "smoke": [day_index, ...]}    indexes of smoke-likely days
    The AQI category is derived from the AQI number in the front end.
    """
    cal_dir = OUT / "calendar"
    cal_dir.mkdir(parents=True, exist_ok=True)
    end = df["date"].max()
    for fips, d in df.groupby("fips", sort=False):
        start = d["date"].min()
        idx = pd.date_range(start, end, freq="D")
        d = d.set_index("date").reindex(idx)
        aqi = [None if pd.isna(v) else int(v) for v in d["aqi"]]
        param = "".join("." if pd.isna(p) else PARAM_CODE.get(p, "X") for p in d["param"])
        smoke = [i for i, s in enumerate(d["smoke_likely"].fillna(False)) if s]
        payload = {"fips": fips, "start": start.strftime("%Y-%m-%d"),
                   "aqi": aqi, "param": param, "smoke": smoke}
        (cal_dir / f"{fips}.json").write_text(json.dumps(payload, separators=(",", ":")))


# --------------------------------------------------------------------------- #
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--start", type=int, default=1980)
    ap.add_argument("--end", type=int, default=2025)
    ap.add_argument("--skip-download", action="store_true")
    args = ap.parse_args()
    years = range(args.start, args.end + 1)

    if not args.skip_download:
        print("1/3 Downloading EPA files")
        download(years)
    print("2/3 Combining")
    df = combine(years)
    print(f"  {len(df):,} county-days, {df['fips'].nunique():,} counties")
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
