#!/usr/bin/env python3
"""Bake the compact data grids used by plan/base.html (dev-time only; the site itself is static).

Inputs (download first; see docs/base-planner.md for URLs):
  WORK/dust/dustscenario_MY24..36_*.nc        Montabone et al. column dust optical depth scenarios (CC BY-SA 3.0)
  WORK/swim4/SWIM4MIM_Ci_{0_1,1_5,5}.tif      NASA SWIM combined ice consistency (Morgan, Putzig et al.)
  WORK/ti/mgst_9001/data/global_ti_night_2007.img   Putzig & Mellon 2007 TES nightside thermal inertia
  WORK/albedo.tif                              TES bolometric albedo (Christensen et al.), USGS Astropedia
  MOLA DEM (USGS Astrogeology COG over HTTPS)
Outputs: data/base/*.bin.gz + data/base/manifest.json
"""
import glob, gzip, json, sys
from pathlib import Path
import numpy as np, netCDF4 as nc, rasterio
from rasterio.enums import Resampling

WORK = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.')
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else WORK / 'out'
OUT.mkdir(parents=True, exist_ok=True)
man = {}

def save(name, arr, meta):
    raw = np.ascontiguousarray(arr).tobytes()
    with gzip.GzipFile(OUT / f'{name}.bin.gz', 'wb', compresslevel=9, mtime=0) as f:
        f.write(raw)
    meta.update(file=f'{name}.bin.gz', dtype=str(arr.dtype), shape=list(arr.shape))
    man[name] = meta
    print(name, arr.shape, arr.dtype, len(raw) // 1024, 'KB raw ->', (OUT / f'{name}.bin.gz').stat().st_size // 1024, 'KB gz')

# ---- dust: [year 24..36][lat 60 (90N..90S, 3 deg)][lon 60 (-180..180, 6 deg)][Ls bin 72 (5 deg)] uint8, c = 10.2*(v/255)^2 (IR 9.3um abs CDOD @610 Pa)
CMAX = 10.2
files = sorted(glob.glob(str(WORK / 'dust/dustscenario_MY*.nc')), key=lambda s: int(s.split('MY')[1][:2]))
years = []
D = np.zeros((len(files), 60, 60, 72), 'uint8')
for yi, f in enumerate(files):
    d = nc.Dataset(f)
    years.append(int(f.split('MY')[1][:2]))
    c = np.ma.filled(d['cdod610'][:].astype('f4'), np.nan)       # (669,60,120)
    c = 0.5 * (c[:, :, 0::2] + c[:, :, 1::2])                    # 6 deg lon
    ls = d['Ls'][:].astype('f8')
    b = np.minimum((ls // 5).astype(int), 71)
    for k in range(72):
        m = b == k
        v = np.nanmean(c[m], axis=0) if m.any() else np.full((60, 60), np.nan)
        D[yi, :, :, k] = np.clip(np.round(np.sqrt(np.clip(v, 0, CMAX) / CMAX) * 254), 0, 254)
        D[yi, :, :, k][np.isnan(v)] = 255
save('dust', D, dict(years=years, lat_res=3, lon_res=6, ls_res=5, encode='c = 10.2*(v/254)^2; 255 = nodata', cmax=CMAX,
                     what='IR 9.3 um absorption column dust optical depth normalised to 610 Pa (Montabone et al.)'))

# ---- ice: SWIM4MIM combined ice consistency, 0.25 deg, lat 60N..60S, lon -180..180; byte = round(100*Ci)+100, 255 nodata
layers = []
for n in ['0_1', '1_5', '5']:
    with rasterio.open(WORK / f'swim4/SWIM4MIM_Ci_{n}.tif') as ds:
        a = ds.read(1)
        nd = ds.nodata
    assert a.shape == (2400, 7200), a.shape
    valid = (a != nd) & np.isfinite(a)
    av = np.where(valid, a, 0).astype('f8')
    s = av.reshape(480, 5, 1440, 5).sum(axis=(1, 3)); c = valid.reshape(480, 5, 1440, 5).sum(axis=(1, 3))
    m = np.where(c >= 13, s / np.maximum(c, 1), np.nan)           # need >half of the 25 pixels mapped
    out = np.where(np.isnan(m), 255, np.clip(np.round(m * 100) + 100, 0, 200)).astype('uint8')
    layers.append(out)
save('ice', np.stack(layers), dict(lat_max=60, res=0.25, layers=['0-1 m', '1-5 m', '>5 m'], encode='Ci = (v-100)/100; 255 = not mapped'))

# ---- surface: nightside TES thermal inertia (1 deg, uint16, tiu) and TES albedo (1 deg, uint8 = albedo*500)
ti = np.fromfile(WORK / 'ti/mgst_9001/data/global_ti_night_2007.img', dtype='>i2').reshape(3600, 7200).astype('f8')
tv = ti > 0
s = np.where(tv, ti, 0).reshape(180, 20, 360, 20).sum(axis=(1, 3)); c = tv.reshape(180, 20, 360, 20).sum(axis=(1, 3))
TI = np.where(c > 40, s / np.maximum(c, 1), 0).round().astype('uint16')
with rasterio.open(WORK / 'albedo.tif') as ds:
    A = ds.read(1, out_shape=(180, 360), resampling=Resampling.average).astype('f8')
    print('albedo raster', ds.shape, ds.bounds, ds.nodata, np.nanmin(A), np.nanmax(A))
AL = np.clip(np.round(np.nan_to_num(A, nan=0.25) * 500), 0, 255).astype('uint8')
save('surf', np.stack([TI.astype('uint16'), AL.astype('uint16')]), dict(res=1, layers=['thermal inertia nightside (tiu)', 'albedo*500'], note='0 = no data'))

# ---- topo: MOLA 0.5 deg mean elevation (m, int16)
DEM = ("/vsicurl/https://asc-pds-services.s3.us-west-2.amazonaws.com/wms_basemaps3/Mars/MOLA/"
       "mola128_mola64_merge_90Nto90S_SimpleC_clon0_cog.tif")
with rasterio.open(DEM) as ds:
    print('dem', ds.shape, ds.bounds)
    E = ds.read(1, out_shape=(360, 720), resampling=Resampling.average).astype('f8')
save('topo', np.round(E).astype('int16'), dict(res=0.5, what='MOLA elevation relative to the MOLA areoid, 0.5 deg block mean (m)'))
(OUT / 'manifest.json').write_text(json.dumps(man, indent=1))
