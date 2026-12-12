import { readFile, writeFile } from 'node:fs/promises';

const token = process.env.TMDB_READ_TOKEN;
if (!token) throw new Error('Set TMDB_READ_TOKEN to a TMDB API read access token.');

const recentId = 'recent';
const maxTitles = 30;
const today = new Date();
const from = new Date(today);
from.setUTCDate(from.getUTCDate() - 90);
const date = (value) => value.toISOString().slice(0, 10);

const catalogPath = process.argv[2] ?? 'movies.json';
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
catalog.levels = catalog.levels.filter(({ id }) => id !== recentId);
const titleKey = (title) => title.normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const baseTitles = new Map(
  catalog.levels.flatMap(({ movies }) => movies.map((title) => [titleKey(title), title])),
);
const seen = new Set();
const movies = [];

const url = new URL('https://api.themoviedb.org/3/discover/movie');
url.search = new URLSearchParams({
  language: 'es-AR',
  region: 'AR',
  sort_by: 'popularity.desc',
  include_adult: 'false',
  with_release_type: '2|3|4',
  'release_date.gte': date(from),
  'release_date.lte': date(today),
});

for (let page = 1; page <= 5 && movies.length < maxTitles; page++) {
  url.searchParams.set('page', page);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`TMDB returned HTTP ${response.status} for page ${page}.`);
  const { results, total_pages: totalPages } = await response.json();
  if (!Array.isArray(results) || !Number.isInteger(totalPages)) {
    throw new Error('TMDB returned an invalid discovery response.');
  }

  for (const { title } of results) {
    if (typeof title !== 'string') continue;
    const key = titleKey(title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    movies.push(baseTitles.get(key) ?? title.trim());
    if (movies.length === maxTitles) break;
  }
  if (page >= totalPages) break;
}

if (!movies.length) throw new Error('TMDB returned no usable recent releases.');
catalog.levels.push({ id: recentId, name: 'Estrenos recientes', movies });
await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
