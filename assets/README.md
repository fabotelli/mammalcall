# assets/

Drop real media here. Filenames must match the `audio` / `image` fields in
`../data/manifest.json`.

```
assets/audio/<species_id>.mp3     e.g. gray_wolf.mp3
assets/images/<species_id>.jpg    e.g. gray_wolf.jpg
```

Missing audio → the app synthesizes a placeholder call (Web Audio).
Missing image → the species emoji is shown instead.

See the root `README.md` for licensing and good CC sources
(Macaulay Library, Tierstimmenarchiv, Watkins Marine Mammal Sound Database,
freesound.org). Do **not** scrape or bundle copyrighted audio.
