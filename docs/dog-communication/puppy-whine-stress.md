# Puppy whine acoustic reference (2026)

Source: Philippe, Massenet & Reby (2026), [Vocal Signatures of Stress Relief dataset](https://doi.org/10.5281/zenodo.19050512), CC BY 4.0. Original spreadsheet and R analysis script downloaded from Zenodo, both MD5s matched the publisher.

- Offline SQLite importer preserves 140 session rows (35 puppies, seven dam groups, four conditions per puppy), 39 numeric acoustic/whine fields per session, 5,444 recorded numeric cells and 16 missing cells.
- Source reports 69,851 total whines across sessions. This is the sum of session counts, not a count of downloaded audio files or independent call annotations. The labelled-count field is fractional (sum 13,969.8; source sampling field 20%), and is retained as provided.
- Includes measured pitch, intensity, harmonic-to-noise ratio, entropy, jitter, shimmer and nonlinear-phenomena counts/ratios. No session audio is provided.
- Condition labels represent harness/pheromone/control experimental assignments, not actual emotions or efficacy. No treatment guidance inferred. Use dog AND dam groups rather than random rows to avoid leakage; no production training.
- IDs re-keyed locally; original dates, dog names, filenames and original owner-related data excluded from the reference database.
- To reproduce: `python scripts/import-puppy-whine-stress.py database.xlsx /local/puppy-whine-stress-reference` (openpyxl). Keep the original data and generated DB local; cite source.
