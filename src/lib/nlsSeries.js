// National Library of Scotland georeferenced historic OS map series.
// Tiles served from AWS S3 bucket — no API key required.
// Attribution: © National Library of Scotland (maps.nls.uk)
//
// Series with multiple sources (e.g. Popular Edition) need two separate tile
// URLs because NLS splits Scotland and England/Wales into different tilesets.
// MapContainer adds one raster source + layer per entry in `sources`.

export const NLS_SERIES = [
  {
    id: 'os6inch2nd',
    label: 'OS 6-inch 2nd Edition',
    date: 'c.1888–1913',
    coverage: 'Great Britain',
    sources: [
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/os/6inchsecond/{z}/{x}/{y}.png' },
    ],
    maxzoom: 17,
  },
  {
    id: 'popular',
    label: 'Popular Edition 1-inch',
    date: 'c.1919–1947',
    coverage: 'Great Britain',
    sources: [
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/popular/{z}/{x}/{y}.png' },
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/os/popular-england/{z}/{x}/{y}.png' },
    ],
    maxzoom: 15,
  },
  {
    id: '1inch3rdcol',
    label: 'OS 1-inch 3rd Ed. (Colour)',
    date: 'c.1902–1923',
    coverage: 'Great Britain',
    sources: [
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/1inch_3rd_col/{z}/{x}/{y}.png' },
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/1inch_3rd_col_eng/{z}/{x}/{y}.png' },
    ],
    maxzoom: 17,
  },
  {
    id: 'natgrid10k',
    label: 'OS 1:10,560 National Grid',
    date: 'c.1940s–1960s',
    coverage: 'Great Britain',
    sources: [
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/os/britain10knatgrid/{z}/{x}/{y}.png' },
    ],
    maxzoom: 16,
  },
  {
    id: '25inch-scotland',
    label: 'County Series 25-inch',
    date: 'c.1892–1905',
    coverage: 'Scotland (settled areas)',
    sources: [
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/25_inch/scotland_1/{z}/{x}/{y}.png' },
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/25_inch/scotland_2/{z}/{x}/{y}.png' },
    ],
    maxzoom: 18,
  },
  {
    id: 'composite',
    label: 'Historic Composite (multi-scale)',
    date: 'c.1920s–1940s',
    coverage: 'Great Britain & Ireland',
    sources: [
      { url: 'https://mapseries-tilesets.s3.amazonaws.com/api/nls/{z}/{x}/{y}.jpg' },
    ],
    maxzoom: 14,
  },
]
