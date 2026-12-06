"""Precompute Starship Landing Site Scout data (data/plan/landing/) from public NASA/PSI datasets.

Raw inputs (download URLs in docs/landing-scout.md): MOLA MEGDR megt90n000eb.img, SWIM4MIM Ci_0_1 / Ci_1_5 / Ci_5
GeoTIFFs. Set LANDING_RAW to their folder. Needs numpy, scipy, pillow, tifffile. No paid APIs."""
import json, math, numpy as np, tifffile
from PIL import Image
import os, sys
D=os.environ.get('LANDING_RAW', '/workspace/landing-scout-data/')  # raw downloads (see docs/landing-scout.md)
OUT=os.environ.get('LANDING_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data', 'plan', 'landing'))+'/'
# ---------- MOLA MEGDR 16 ppd topography (m, relative to areoid). lon 0..360E, lat 90..-90
mola=np.fromfile(D+'megt90n000eb.img','>i2').reshape(2880,5760).astype(np.float32)
mola=np.roll(mola,-2880,axis=1)  # -> lon -180..180
PPD=16
# slope at 16ppd (~3.7 km baseline)
R=3396190.0
lat_c=90-(np.arange(2880)+0.5)/PPD
dy=R*math.radians(1/PPD)
dx=dy*np.cos(np.radians(lat_c))[:,None]
gy,gx=np.gradient(mola)
slope=np.degrees(np.arctan(np.hypot(gx/dx,gy/dy)))
# ---------- SWIM4MIM ice consistency, 0.05 deg, lon -180..180, lat 60..-60, nodata -30
def swim(n):
    a=tifffile.imread(D+f'swim4_{n}/SWIM4MIM_{n}.tif').astype(np.float32)
    a[a<-5]=np.nan; return a
ci01,ci15,ci5=swim('Ci_0_1'),swim('Ci_1_5'),swim('Ci_5')
print('swim',ci01.shape,np.nanmin(ci01),np.nanmax(ci01))
# ---------- insolation: annual mean of diurnal mean TOA insolation vs latitude
S0=1361.0; a_au=1.52368; e=0.0934; eps=math.radians(25.19); Lsp=math.radians(251.0)
def insol(lat_deg):
    phi=math.radians(lat_deg); tot=0; n=3600
    for i in range(n):  # uniform in mean anomaly = uniform in time
        M=2*math.pi*(i+0.5)/n; E=M
        for _ in range(8): E=E-(E-e*math.sin(E)-M)/(1-e*math.cos(E))
        nu=2*math.atan2(math.sqrt(1+e)*math.sin(E/2),math.sqrt(1-e)*math.cos(E/2))
        r=a_au*(1-e*math.cos(E)); Ls=(nu+Lsp)%(2*math.pi)
        dec=math.asin(math.sin(eps)*math.sin(Ls))
        x=-math.tan(phi)*math.tan(dec); h0=math.pi if x<-1 else (0 if x>1 else math.acos(x))
        Q=S0/r**2/math.pi*(h0*math.sin(phi)*math.sin(dec)+math.cos(phi)*math.cos(dec)*math.sin(h0))
        tot+=Q
    return tot/n
lat_tab=np.arange(-90,90.01,0.5); ins_tab=np.array([insol(l) for l in lat_tab])
INS_MAX=ins_tab.max()
print('insol eq',insol(0),'40N',insol(40),'max',INS_MAX)
# ---------- scoring functions (0..1)
def s_elev(e_m): return float(np.clip((-1000-e_m)/3000,0,1))
def s_slope(sd): return float(np.clip(1-sd/3.0,0,1))
def s_relief(rm): return float(np.clip(1-rm/1000.0,0,1))
def ice_combo(a,b,c):
    v=[(x,w) for x,w in ((a,.5),(b,.3),(c,.2)) if x is not None and np.isfinite(x)]
    if not v: return None
    return sum(x*w for x,w in v)/sum(w for _,w in v)
def s_ice(v): return None if v is None else float(np.clip(v,0,1))
def s_power(lat): return float(np.interp(lat,lat_tab,ins_tab)/INS_MAX)
# ---------- per-site sampling
def mola_win(lat,lon,rad_km):
    r=int((90-lat)*PPD); c=int((lon+180)*PPD)%5760
    ry=int(math.ceil(rad_km/(dy/1000))); rx=int(math.ceil(rad_km/(dy/1000*math.cos(math.radians(lat)))))
    yy,xx=np.mgrid[-ry:ry+1,-rx:rx+1]
    m=(yy*dy/1000)**2+(xx*dy/1000*math.cos(math.radians(lat)))**2<=rad_km**2
    rows=np.clip(r+yy,0,2879); cols=(c+xx)%5760
    return mola[rows,cols][m], slope[rows,cols][m], float(mola[r,c])
def g05_win(arr,lat,lon,rad_km):
    if abs(lat)>59.9: return None
    r=int((60-lat)/0.05); c=int((lon+180)/0.05)%7200
    px=2963.7/1000; ry=int(math.ceil(rad_km/px)); rx=int(math.ceil(rad_km/(px*math.cos(math.radians(lat)))))
    yy,xx=np.mgrid[-ry:ry+1,-rx:rx+1]
    m=(yy*px)**2+(xx*px*math.cos(math.radians(lat)))**2<=rad_km**2
    rows=np.clip(r+yy,0,2399); cols=(c+xx)%7200
    return arr[rows,cols][m], float(arr[r,c])
def fin(x,nd=3):
    return None if x is None or not np.isfinite(x) else round(float(x),nd)
STUDY={'starship-primary':1.0,'starship-secondary':0.8,'human-ez':0.5,'reference':1.0}
sites=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'landing_sites_src.json')))
for s in sites:
    lat=s['lat']; lon=s['lon_e'] if s['lon_e']<=180 else s['lon_e']-360
    s['lon']=round(lon,4)
    el,sl,e0=mola_win(lat,lon,10)
    f={'elevation_m':round(e0),'elevation_mean10_m':round(float(el.mean())),
       'slope_mean10_deg':fin(sl.mean(),2),'slope_max10_deg':fin(sl.max(),2),
       'relief10_m':round(float(el.max()-el.min())),
       'insolation_wm2':round(float(np.interp(lat,lat_tab,ins_tab)),1)}
    for nm,arr in (('ice_0_1',ci01),('ice_1_5',ci15),('ice_5',ci5)):
        w=g05_win(arr,lat,lon,10)
        if w is None: f[nm]=None; f[nm+'_max10']=None
        else:
            vals,v0=w; f[nm]=fin(v0); f[nm+'_max10']=fin(np.nanmax(vals)) if np.isfinite(vals).any() else None
    ic=ice_combo(f['ice_0_1_max10'],f['ice_1_5_max10'],f['ice_5_max10'])
    sc={'elevation':s_elev(e0),'slope':s_slope(f['slope_mean10_deg']),'relief':s_relief(f['relief10_m']),
        'study':STUDY[s['group']],'ice':s_ice(ic),'power':s_power(lat)}
    s['factors']=f; s['scores']={k:(None if v is None else round(v,3)) for k,v in sc.items()}
    s['ice_index']=fin(ic)
    flags=[]
    if e0>-2000: flags.append('Above the -2 km elevation limit used for Starship site selection')
    if 40<abs(lat)<=40.5: flags.append('At the edge of the 40 degree latitude limit used for Starship solar power and thermal design')
    elif abs(lat)>40.5: flags.append('Poleward of the 40 degree latitude limit used for Starship solar power and thermal design')
    if f['ice_0_1'] is None: flags.append('Outside SWIM ice-map coverage (60S-60N)')
    s['flags']=flags
    print(s['id'],f,s['scores'],flags)
json.dump(sites,open(OUT+'sites.json','w'),indent=1)
# ---------- 0.5 deg grids for heatmap, lat 60..-60 (240 rows), lon -180..180 (720 cols)
def block(arr,fac,fn):
    h,w=arr.shape; a=arr[:h//fac*fac,:w//fac*fac].reshape(h//fac,fac,w//fac,fac)
    return fn(a,axis=(1,3))
import warnings; warnings.filterwarnings('ignore')
mb=mola[480:2400]  # 60..-60 at 16ppd -> 1920 rows
g_elev=block(mb,8,np.nanmean); g_relief=block(mb,8,np.nanmax)-block(mb,8,np.nanmin)
g_slope=block(slope[480:2400],8,np.nanmean)
ice=np.nansum(np.stack([ci01*.5,ci15*.3,ci5*.2]),0)/np.nansum(np.stack([np.isfinite(ci01)*.5,np.isfinite(ci15)*.3,np.isfinite(ci5)*.2]),0)
g_ice=block(ice,10,np.nanmax)
glat=60-(np.arange(240)+0.5)*0.5
S={}
S['elevation']=np.clip((-1000-g_elev)/3000,0,1)
S['slope']=np.clip(1-g_slope/3,0,1)
S['relief']=np.clip(1-g_relief/3000,0,1)  # 0.5deg cell (~30km) relief; harsher baseline than site 10km radius
S['ice']=np.clip(g_ice,0,1)
S['power']=np.repeat((np.interp(glat,lat_tab,ins_tab)/INS_MAX)[:,None],720,1)
import os; os.makedirs(OUT+'grid',exist_ok=True)
meta={'bounds':[[-60,-180],[60,180]],'cell_deg':0.5,'rows':240,'cols':720,'encoding':'PNG LA: L=round(score*254)+1 (0 = no data), A=255 data / 0 no data','layers':{}}
for k,a in S.items():
    L=np.where(np.isfinite(a),np.round(np.nan_to_num(a)*254)+1,0).astype(np.uint8)
    A=np.where(np.isfinite(a),255,0).astype(np.uint8)
    Image.fromarray(np.stack([L,A],2),'LA').save(OUT+f'grid/{k}.png',optimize=True)
    meta['layers'][k]={'file':f'grid/{k}.png','valid_fraction':round(float(np.isfinite(a).mean()),3)}
meta['insolation_table']={'lat':lat_tab[::4].tolist(),'wm2':[round(x,1) for x in ins_tab[::4]]}
json.dump(meta,open(OUT+'grid.json','w'),indent=1)
print('done')
