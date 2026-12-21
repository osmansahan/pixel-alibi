# Real Satellite Dataset Provenance — EuroSAT (Copernicus Sentinel-2)

Pixel Alibi's **Real Satellite Lab** bundles **192 distinct Copernicus Sentinel-2 RGB patches** drawn deterministically from the official EuroSAT benchmark so judges can verify data leakage on real satellite imagery offline, with zero external runtime fetches.

## Citation & Licensing

- **Dataset:** EuroSAT — Helber, P., Bischke, B., Dengel, A., & Borth, D. (2019). *EuroSAT: A Novel Dataset and Deep Learning Benchmark for Land Use and Land Cover Classification.* IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing.
- **Official archive:** [Zenodo DOI 10.5281/zenodo.7711810](https://zenodo.org/records/7711810) (`EuroSAT_RGB`)
- **Parquet mirror used for deterministic extraction:** [`blanchon/EuroSAT_RGB`](https://huggingface.co/datasets/blanchon/EuroSAT_RGB) (`test` split, 5,400 rows)
- **License:** MIT License (EuroSAT). Underlying satellite imagery: *Contains modified Copernicus Sentinel data* (free and open under the Copernicus Sentinel Data Terms and Conditions).

## Deterministic Extraction & Quantization

1. **Class stratification:** For each of the 10 EuroSAT land-cover classes, filenames in the `test` split were sorted lexicographically. Twenty evenly spaced patches were chosen from classes 0–1 and 19 evenly spaced patches from classes 2–9 (`20×2 + 19×8 = 192` unique patches, zero duplicates).
2. **Round-robin interleaving:** Patches were interleaved round-robin across `sourceId = 0..191` so `test` (`0..63`), `base train` (`64..127`), and `unseen train` (`128..191`) share balanced land-cover representation.
3. **2:1 strip downsampling:** From each 64×64 Sentinel-2 RGB patch, the centered 64×32 horizontal strip (preserving exact 2:1 aspect ratio) was BOX area-average downsampled to 20×10 8-bit RGB (`600` bytes/source, `115,200` bytes raw total).
4. **Zero-corpus-fitting 64-bin quantizer:** Each RGB pixel maps deterministically to `0..63` via:
   - `y = Math.round(0.299 * R + 0.587 * G + 0.114 * B)`
   - `bin = (Math.min(15, y >> 4) << 2) | ((R >= G ? 1 : 0) << 1) | (B >= G ? 1 : 0)`
   No dataset statistics or thresholds are fitted across images.
5. **Label protocols.** The coin-flip experiment assigns one independent binary label to each patch with `generateLabels(labelSeed, labelRound)`. The 10-class experiment uses the original EuroSAT class IDs as targets. Both use the same pixel data.
6. **Original 64×64 preview sprite.** For visual inspection alongside the 20×10 model input, `assets/eurosat-64-sprite.webp` bundles all 192 authentic 64×64 RGB patches in a 12×16 grid (`768×1024 px`, WebP q=92, ~191 KiB). Re-applying step 3 (centered 64×32 crop + `PIL.Image.Resampling.BOX` resize to 20×10) matches `REAL_SATELLITE_RGB_BASE64` bit-for-bit across all 192 patches (192/192 exact match, max absolute channel error = 0).

## Full 192-Patch Source List

The role column describes the fixed coin-flip experiment. In the land-cover experiment, three blocks of 64 patches rotate through the test role. Each patch supplies one test crop per condition across the three folds.

| sourceId | Role | EuroSAT class | Original filename |
|---:|---|---|---|
| 0 | test | Annual Crop | `AnnualCrop_1002.tif` |
| 1 | test | Forest | `Forest_100.tif` |
| 2 | test | Herbaceous Vegetation | `HerbaceousVegetation_10.tif` |
| 3 | test | Highway | `Highway_100.tif` |
| 4 | test | Industrial Buildings | `Industrial_10.tif` |
| 5 | test | Pasture | `Pasture_1002.tif` |
| 6 | test | Permanent Crop | `PermanentCrop_100.tif` |
| 7 | test | Residential Buildings | `Residential_1003.tif` |
| 8 | test | River | `River_100.tif` |
| 9 | test | SeaLake | `SeaLake_1023.tif` |
| 10 | test | Annual Crop | `AnnualCrop_1135.tif` |
| 11 | test | Forest | `Forest_1125.tif` |
| 12 | test | Herbaceous Vegetation | `HerbaceousVegetation_1131.tif` |
| 13 | test | Highway | `Highway_1165.tif` |
| 14 | test | Industrial Buildings | `Industrial_1119.tif` |
| 15 | test | Pasture | `Pasture_1117.tif` |
| 16 | test | Permanent Crop | `PermanentCrop_1121.tif` |
| 17 | test | Residential Buildings | `Residential_117.tif` |
| 18 | test | River | `River_1113.tif` |
| 19 | test | SeaLake | `SeaLake_1159.tif` |
| 20 | test | Annual Crop | `AnnualCrop_1281.tif` |
| 21 | test | Forest | `Forest_1228.tif` |
| 22 | test | Herbaceous Vegetation | `HerbaceousVegetation_1282.tif` |
| 23 | test | Highway | `Highway_1279.tif` |
| 24 | test | Industrial Buildings | `Industrial_1205.tif` |
| 25 | test | Pasture | `Pasture_1217.tif` |
| 26 | test | Permanent Crop | `PermanentCrop_1225.tif` |
| 27 | test | Residential Buildings | `Residential_1334.tif` |
| 28 | test | River | `River_1224.tif` |
| 29 | test | SeaLake | `SeaLake_128.tif` |
| 30 | test | Annual Crop | `AnnualCrop_1422.tif` |
| 31 | test | Forest | `Forest_1356.tif` |
| 32 | test | Herbaceous Vegetation | `HerbaceousVegetation_1377.tif` |
| 33 | test | Highway | `Highway_1372.tif` |
| 34 | test | Industrial Buildings | `Industrial_1288.tif` |
| 35 | test | Pasture | `Pasture_1313.tif` |
| 36 | test | Permanent Crop | `PermanentCrop_1310.tif` |
| 37 | test | Residential Buildings | `Residential_1487.tif` |
| 38 | test | River | `River_1349.tif` |
| 39 | test | SeaLake | `SeaLake_141.tif` |
| 40 | test | Annual Crop | `AnnualCrop_154.tif` |
| 41 | test | Forest | `Forest_1450.tif` |
| 42 | test | Herbaceous Vegetation | `HerbaceousVegetation_1513.tif` |
| 43 | test | Highway | `Highway_1486.tif` |
| 44 | test | Industrial Buildings | `Industrial_1408.tif` |
| 45 | test | Pasture | `Pasture_1394.tif` |
| 46 | test | Permanent Crop | `PermanentCrop_1471.tif` |
| 47 | test | Residential Buildings | `Residential_1644.tif` |
| 48 | test | River | `River_1491.tif` |
| 49 | test | SeaLake | `SeaLake_1565.tif` |
| 50 | test | Annual Crop | `AnnualCrop_1668.tif` |
| 51 | test | Forest | `Forest_157.tif` |
| 52 | test | Herbaceous Vegetation | `HerbaceousVegetation_171.tif` |
| 53 | test | Highway | `Highway_1593.tif` |
| 54 | test | Industrial Buildings | `Industrial_1532.tif` |
| 55 | test | Pasture | `Pasture_1480.tif` |
| 56 | test | Permanent Crop | `PermanentCrop_1588.tif` |
| 57 | test | Residential Buildings | `Residential_1758.tif` |
| 58 | test | River | `River_1613.tif` |
| 59 | test | SeaLake | `SeaLake_1693.tif` |
| 60 | test | Annual Crop | `AnnualCrop_1782.tif` |
| 61 | test | Forest | `Forest_1703.tif` |
| 62 | test | Herbaceous Vegetation | `HerbaceousVegetation_1813.tif` |
| 63 | test | Highway | `Highway_1710.tif` |
| 64 | base train | Industrial Buildings | `Industrial_1715.tif` |
| 65 | base train | Pasture | `Pasture_1556.tif` |
| 66 | base train | Permanent Crop | `PermanentCrop_1702.tif` |
| 67 | base train | Residential Buildings | `Residential_188.tif` |
| 68 | base train | River | `River_1703.tif` |
| 69 | base train | SeaLake | `SeaLake_1852.tif` |
| 70 | base train | Annual Crop | `AnnualCrop_1910.tif` |
| 71 | base train | Forest | `Forest_1898.tif` |
| 72 | base train | Herbaceous Vegetation | `HerbaceousVegetation_1967.tif` |
| 73 | base train | Highway | `Highway_18.tif` |
| 74 | base train | Industrial Buildings | `Industrial_1835.tif` |
| 75 | base train | Pasture | `Pasture_1634.tif` |
| 76 | base train | Permanent Crop | `PermanentCrop_1828.tif` |
| 77 | base train | Residential Buildings | `Residential_2048.tif` |
| 78 | base train | River | `River_1817.tif` |
| 79 | base train | SeaLake | `SeaLake_1982.tif` |
| 80 | base train | Annual Crop | `AnnualCrop_204.tif` |
| 81 | base train | Forest | `Forest_2069.tif` |
| 82 | base train | Herbaceous Vegetation | `HerbaceousVegetation_2119.tif` |
| 83 | base train | Highway | `Highway_1910.tif` |
| 84 | base train | Industrial Buildings | `Industrial_1946.tif` |
| 85 | base train | Pasture | `Pasture_172.tif` |
| 86 | base train | Permanent Crop | `PermanentCrop_1958.tif` |
| 87 | base train | Residential Buildings | `Residential_2189.tif` |
| 88 | base train | River | `River_1914.tif` |
| 89 | base train | SeaLake | `SeaLake_2125.tif` |
| 90 | base train | Annual Crop | `AnnualCrop_2155.tif` |
| 91 | base train | Forest | `Forest_2225.tif` |
| 92 | base train | Herbaceous Vegetation | `HerbaceousVegetation_2212.tif` |
| 93 | base train | Highway | `Highway_2029.tif` |
| 94 | base train | Industrial Buildings | `Industrial_2068.tif` |
| 95 | base train | Pasture | `Pasture_1829.tif` |
| 96 | base train | Permanent Crop | `PermanentCrop_2045.tif` |
| 97 | base train | Residential Buildings | `Residential_2313.tif` |
| 98 | base train | River | `River_2031.tif` |
| 99 | base train | SeaLake | `SeaLake_229.tif` |
| 100 | base train | Annual Crop | `AnnualCrop_2305.tif` |
| 101 | base train | Forest | `Forest_235.tif` |
| 102 | base train | Herbaceous Vegetation | `HerbaceousVegetation_2365.tif` |
| 103 | base train | Highway | `Highway_2177.tif` |
| 104 | base train | Industrial Buildings | `Industrial_2181.tif` |
| 105 | base train | Pasture | `Pasture_1903.tif` |
| 106 | base train | Permanent Crop | `PermanentCrop_212.tif` |
| 107 | base train | Residential Buildings | `Residential_2462.tif` |
| 108 | base train | River | `River_215.tif` |
| 109 | base train | SeaLake | `SeaLake_2446.tif` |
| 110 | base train | Annual Crop | `AnnualCrop_2472.tif` |
| 111 | base train | Forest | `Forest_25.tif` |
| 112 | base train | Herbaceous Vegetation | `HerbaceousVegetation_2497.tif` |
| 113 | base train | Highway | `Highway_2273.tif` |
| 114 | base train | Industrial Buildings | `Industrial_2294.tif` |
| 115 | base train | Pasture | `Pasture_201.tif` |
| 116 | base train | Permanent Crop | `PermanentCrop_2292.tif` |
| 117 | base train | Residential Buildings | `Residential_2632.tif` |
| 118 | base train | River | `River_2286.tif` |
| 119 | base train | SeaLake | `SeaLake_2577.tif` |
| 120 | base train | Annual Crop | `AnnualCrop_26.tif` |
| 121 | base train | Forest | `Forest_2642.tif` |
| 122 | base train | Herbaceous Vegetation | `HerbaceousVegetation_2624.tif` |
| 123 | base train | Highway | `Highway_2397.tif` |
| 124 | base train | Industrial Buildings | `Industrial_2419.tif` |
| 125 | base train | Pasture | `Pasture_296.tif` |
| 126 | base train | Permanent Crop | `PermanentCrop_2395.tif` |
| 127 | base train | Residential Buildings | `Residential_2751.tif` |
| 128 | unseen train | River | `River_2434.tif` |
| 129 | unseen train | SeaLake | `SeaLake_2697.tif` |
| 130 | unseen train | Annual Crop | `AnnualCrop_2731.tif` |
| 131 | unseen train | Forest | `Forest_2769.tif` |
| 132 | unseen train | Herbaceous Vegetation | `HerbaceousVegetation_2794.tif` |
| 133 | unseen train | Highway | `Highway_263.tif` |
| 134 | unseen train | Industrial Buildings | `Industrial_264.tif` |
| 135 | unseen train | Pasture | `Pasture_40.tif` |
| 136 | unseen train | Permanent Crop | `PermanentCrop_261.tif` |
| 137 | unseen train | Residential Buildings | `Residential_2882.tif` |
| 138 | unseen train | River | `River_284.tif` |
| 139 | unseen train | SeaLake | `SeaLake_2844.tif` |
| 140 | unseen train | Annual Crop | `AnnualCrop_2834.tif` |
| 141 | unseen train | Forest | `Forest_2879.tif` |
| 142 | unseen train | Herbaceous Vegetation | `HerbaceousVegetation_2916.tif` |
| 143 | unseen train | Highway | `Highway_392.tif` |
| 144 | unseen train | Industrial Buildings | `Industrial_406.tif` |
| 145 | unseen train | Pasture | `Pasture_492.tif` |
| 146 | unseen train | Permanent Crop | `PermanentCrop_408.tif` |
| 147 | unseen train | Residential Buildings | `Residential_2992.tif` |
| 148 | unseen train | River | `River_396.tif` |
| 149 | unseen train | SeaLake | `SeaLake_2962.tif` |
| 150 | unseen train | Annual Crop | `AnnualCrop_2979.tif` |
| 151 | unseen train | Forest | `Forest_336.tif` |
| 152 | unseen train | Herbaceous Vegetation | `HerbaceousVegetation_356.tif` |
| 153 | unseen train | Highway | `Highway_5.tif` |
| 154 | unseen train | Industrial Buildings | `Industrial_528.tif` |
| 155 | unseen train | Pasture | `Pasture_59.tif` |
| 156 | unseen train | Permanent Crop | `PermanentCrop_510.tif` |
| 157 | unseen train | Residential Buildings | `Residential_438.tif` |
| 158 | unseen train | River | `River_530.tif` |
| 159 | unseen train | SeaLake | `SeaLake_403.tif` |
| 160 | unseen train | Annual Crop | `AnnualCrop_402.tif` |
| 161 | unseen train | Forest | `Forest_471.tif` |
| 162 | unseen train | Herbaceous Vegetation | `HerbaceousVegetation_50.tif` |
| 163 | unseen train | Highway | `Highway_651.tif` |
| 164 | unseen train | Industrial Buildings | `Industrial_632.tif` |
| 165 | unseen train | Pasture | `Pasture_669.tif` |
| 166 | unseen train | Permanent Crop | `PermanentCrop_618.tif` |
| 167 | unseen train | Residential Buildings | `Residential_613.tif` |
| 168 | unseen train | River | `River_675.tif` |
| 169 | unseen train | SeaLake | `SeaLake_547.tif` |
| 170 | unseen train | Annual Crop | `AnnualCrop_531.tif` |
| 171 | unseen train | Forest | `Forest_611.tif` |
| 172 | unseen train | Herbaceous Vegetation | `HerbaceousVegetation_69.tif` |
| 173 | unseen train | Highway | `Highway_768.tif` |
| 174 | unseen train | Industrial Buildings | `Industrial_757.tif` |
| 175 | unseen train | Pasture | `Pasture_754.tif` |
| 176 | unseen train | Permanent Crop | `PermanentCrop_707.tif` |
| 177 | unseen train | Residential Buildings | `Residential_737.tif` |
| 178 | unseen train | River | `River_755.tif` |
| 179 | unseen train | SeaLake | `SeaLake_738.tif` |
| 180 | unseen train | Annual Crop | `AnnualCrop_728.tif` |
| 181 | unseen train | Forest | `Forest_742.tif` |
| 182 | unseen train | Herbaceous Vegetation | `HerbaceousVegetation_88.tif` |
| 183 | unseen train | Highway | `Highway_898.tif` |
| 184 | unseen train | Industrial Buildings | `Industrial_888.tif` |
| 185 | unseen train | Pasture | `Pasture_903.tif` |
| 186 | unseen train | Permanent Crop | `PermanentCrop_864.tif` |
| 187 | unseen train | Residential Buildings | `Residential_861.tif` |
| 188 | unseen train | River | `River_886.tif` |
| 189 | unseen train | SeaLake | `SeaLake_85.tif` |
| 190 | unseen train | Annual Crop | `AnnualCrop_859.tif` |
| 191 | unseen train | Forest | `Forest_868.tif` |
