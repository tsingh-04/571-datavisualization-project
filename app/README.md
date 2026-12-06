# app/

Dashboard code goes here. It reads only the files in `../data/processed/`.

Views (from Deliverable 2):

| View | Reads |
|---|---|
| 1. County map + comparison bar (T2) | `county_year.csv`, `state_year.csv`, county shapes |
| 2. Worst-days list (T7) | `worst_days.csv` |
| 3. Monthly bars (T1, T5) | `county_month.csv` |
| 4. Yearly trend (T3, T6) | `county_year.csv` |
| 5. Month calendar (T4) | `calendar/{fips}.json` |

County shapes and neighbors: the `us-atlas` TopoJSON
(`https://cdn.jsdelivr.net/npm/us-atlas@3/counties-10m.json`) is built from
Census county boundaries and keys counties by the same 5-digit FIPS.
`topojson.neighbors()` gives each county's neighbors.
