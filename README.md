# U.S. County Air Quality Dashboard

An interactive dashboard for exploring historical air quality patterns across U.S. counties from 1980 to 2025. The dashboard combines five coordinated visualizations to help users compare geographic differences, identify seasonal patterns, examine long-term trends, and investigate extreme air quality events.

The project is designed for county public-health officials, caregivers of individuals with respiratory conditions, and environmental journalists.

**Live Dashboard:** [U.S. County Air Quality Dashboard](https://tsingh-04.github.io/571-datavisualization-project/)

## Data Source

The project uses publicly available [U.S. EPA Air Quality System (AQS) AirData](https://aqs.epa.gov/aqsweb/airdata/download_files.html) daily county AQI files (`daily_aqi_by_county_{year}.zip`). The dataset contains **11,956,261 county-day records across 1,542 counties over 46 years (1980–2025)**.

Each record contains a county identifier, date, daily AQI, AQI category, defining pollutant (Ozone, PM2.5, PM10, NO2, or CO), and number of monitoring sites reporting. County boundaries are provided by Census-derived us-atlas geographic data.

## Dashboard Features

| Visualization | Purpose | Analytical tasks |
|---|---|---|
| County map and comparison bars | Compare unhealthy-day percentages across a selected county, its neighbors, and its state | T2 |
| Worst-days table | Explore extreme AQI events by year, defining pollutant, and smoke-likely status | T7 |
| Monthly stacked bars | Identify seasonal patterns and pollutant contributions | T1, T5 |
| Yearly stacked area chart | Examine historical trends and compare them with a selected baseline | T3, T6 |
| Monthly calendar heatmap | Explore daily AQI categories for a selected month across years | T4 |

The dashboard includes shared county search, year-range and pollutant filters, baseline selection, a count/percentage toggle for county profile charts, an AQI legend, and a data-completeness indicator.

## Running Locally

### Requirements

- Python 3 (developed with Python 3.11)
- Git
- A modern web browser and an internet connection (EPA downloads and JavaScript CDN dependencies)

### 1. Clone the repository

```bash
git clone https://github.com/tsingh-04/571-datavisualization-project.git
cd 571-datavisualization-project
```

### 2. Install dependencies

Create a virtual environment and install the Python packages:

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

On Windows, activate the environment with `venv\Scripts\activate` (Command Prompt) or `venv\Scripts\Activate.ps1` (PowerShell).

### 3. Download and prepare the data

The raw EPA files, full combined dataset, and generated county calendar files are intentionally not committed to GitHub. Users running the project locally download and preprocess the data on their own devices using the provided script.

The repository includes the processed summary CSVs. To generate the additional daily county files needed by the county profile without changing those summaries, run:

```bash
python prep/build_data.py --calendar-only
```

This automatically downloads the annual EPA ZIP files into `data/raw/`, combines the records, and generates one calendar CSV per county in `data/processed/calendar/`. Previously downloaded ZIP files are reused. The first run requires network access and sufficient local disk space.

To rebuild the entire dataset and all processed files instead, run:

```bash
python prep/build_data.py
```

The full rebuild also saves the combined dataset locally in Parquet format (compressed CSV fallback if PyArrow is unavailable).

If the complete set of raw ZIP files has already been downloaded, the following commands allow individual components to be regenerated without downloading the files again:

| Command | Output |
|---|---|
| `python prep/build_data.py --skip-download` | Full data rebuild |
| `python prep/build_data.py --skip-download --calendar-only` | County calendar files |
| `python prep/build_data.py --skip-download --county-year-only` | County-year and state-year summaries |
| `python prep/build_data.py --skip-download --worst-days-only` | Ranked extreme-event summary |

### 4. Launch the dashboard

From the repository root, run:

```bash
python3 -m http.server 8000
```

Open **[http://localhost:8000/app/](http://localhost:8000/app/)** in your browser.

Keep the server running while using the dashboard. Press `Ctrl+C` to stop it. The dashboard must be served through HTTP rather than opened directly as a local HTML file because it loads data using JavaScript.

## Project Structure

```text
571-datavisualization-project/
├── .github/workflows/
│   └── pages.yml          # GitHub Pages build and deployment
├── app/
│   ├── index.html         # Dashboard layout and shared controls container
│   ├── app.js             # Comparison views and shared filter integration
│   ├── profile.js         # County profile views and controls
│   ├── styles.css         # Dashboard styling
│   ├── profile.css        # County profile styling
│   └── counties-10m.json  # Geographic boundaries
├── data/
│   ├── raw/               # Downloaded EPA data (generated locally)
│   └── processed/         # Processed summary CSVs and generated calendars
├── prep/
│   └── build_data.py      # Data download and preprocessing pipeline
├── requirements.txt      # Python dependencies
└── README.md
```

### Processed Data

| File | Purpose |
|---|---|
| `counties.csv` | County lookup, search, and labels |
| `county_year.csv` | Annual county counts, pollutant-specific counts, and geographic comparisons |
| `state_year.csv` | Annual state summary statistics |
| `worst_days.csv` | Ranked extreme AQI event candidates |
| `calendar/{fips}.csv` | Daily county records used by the three profile views (generated locally) |
| `county_month.csv` | Optional generated monthly summary; the current profile computes monthly statistics from calendar files |

The frontend uses custom JavaScript events (`aqi:select` and `aqi:filters`) to coordinate county/date selections and shared year/pollutant filters between `app.js` and `profile.js`. County calendar files are loaded on demand rather than loading the entire historical dataset into the browser.

## Technologies

- **Frontend:** HTML, CSS, JavaScript, D3.js, TopoJSON, SVG
- **Data preprocessing:** Python, Pandas, PyArrow
- **Hosting:** GitHub Pages and GitHub Actions

## Limitations

- Monitoring coverage varies by county and year, and individual monitors may not represent conditions throughout an entire county. Counties and years with less than 75% completeness are faded, and missing data are explicitly indicated.
- Geographic neighbor comparisons are limited to counties sharing boundaries within the same state. State and neighbor averages include only counties with available monitoring data.
- The smoke-likely flag is a heuristic for potential wildfire smoke events and does not establish the cause of an individual event.
- Pollutant statistics refer to the pollutant defining the daily AQI rather than independent measurements of every pollutant.

## Deployment

The repository includes a GitHub Actions workflow (`.github/workflows/pages.yml`) for generating county calendar data and deploying the dashboard to GitHub Pages when changes are pushed to `main`. To enable deployment, a repository administrator selects **GitHub Actions** under **Settings → Pages → Build and deployment**.