import { useEffect, useMemo, useState } from 'react';
import { MapContainer, Polyline, Circle, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import { CloudRain, Clock3, Crosshair, Gauge, MapPinned, Navigation, Package, Route, ShieldAlert } from 'lucide-react';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);

const API = import.meta.env.VITE_API_URL || '/api';
const COLORS = { Low:'#35aa82', Moderate:'#e4b74e', High:'#ef8a45', Severe:'#db5361', 'No Travel':'#922d45', Unavailable:'#8894a0' };
const DEMO = {origin:'Denver, Colorado',destination:'Salt Lake City, Utah',loadWeight:'36000',sampleMiles:25};
function formatDuration(seconds){const h=Math.floor(seconds/3600),m=Math.round((seconds%3600)/60);return `${h} hr ${m} min`;}
function fmtEta(iso){return new Date(iso).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'});}
function windAt(cp, hour, start, routeDuration, totalDistance, load){
 const f=cp.forecastHourly;if(!f?.time?.length)return {risk:'Unavailable',weather:null};
 const checkpointHours=(cp.distanceMiles/(totalDistance||1))*routeDuration/3600;
 const target=new Date(new Date(start).getTime()+(hour+checkpointHours)*3600000);target.setUTCHours(target.getUTCHours()+(target.getUTCMinutes()>=30?1:0),0,0,0);
 const stamp=target.toISOString().slice(0,16);let idx=f.time.indexOf(stamp);
 if(idx<0)return {risk:'Unavailable',weather:null};
 const wind=Number(f.windMph[idx]||0),rain=Number(f.rainInPerHour[idx]||0),snow=Number(f.snowCmPerHour[idx]||0)/2.54;
 const classify=(v,limits)=>limits.find(([max])=>v<max)?.[1]||'No Travel';
 let wr=classify(wind,[[25,'Low'],[35,'Moderate'],[45,'High'],[55,'Severe']]);
 if(wind>=55||(wind>=45&&load>30000))wr='No Travel';else if(wind>=35&&wind<45&&load>40000)wr='Severe';
 const rr=rain<.10?'Low':rain<.25?'Moderate':rain<.50?'High':rain<=1?'Severe':'No Travel';
 const sr=classify(snow,[[.5,'Low'],[1,'Moderate'],[2,'High'],[3.000001,'Severe']]);
 const rank={Low:0,Moderate:1,High:2,Severe:3,'No Travel':4};
 const risk=[wr,rr,sr].sort((a,b)=>rank[b]-rank[a])[0];
 return {risk,weather:{windMph:wind,rainInPerHour:rain,snowInPerHour:snow}};
}
function Fit({routes}){const map=useMap();useEffect(()=>{const pts=routes.flatMap(r=>r.geometry.coordinates.map(([lng,lat])=>[lat,lng]));if(pts.length)map.fitBounds(pts,{padding:[32,32],maxZoom:8});},[routes,map]);return null;}
function BaseMap(){const map=useMap();useEffect(()=>{const layer=maplibreGL({style:'https://tiles.openfreemap.org/styles/liberty'}).addTo(map);return()=>map.removeLayer(layer);},[map]);return null;}
function Checkpoint({cp,routeActive,selected,hour,start,duration,totalDistance,loadWeight,onSelect}){
 const data=windAt(cp,hour,start,duration,totalDistance,loadWeight);const color=COLORS[data.risk]||COLORS.Unavailable;
 return <CircleMarker center={[cp.coordinate[1],cp.coordinate[0]]} radius={selected?7:(routeActive?5:4)} pathOptions={{color:'#fff',weight:1.5,fillColor:color,fillOpacity:.93}} eventHandlers={{click:onSelect}}>
   <Tooltip direction="top"><b>{data.risk}</b> · mile {Math.round(cp.distanceMiles)}{data.weather?` · ${Math.round(data.weather.windMph)} mph wind · ${data.weather.rainInPerHour.toFixed(2)} in/hr rain`:''}</Tooltip>
 </CircleMarker>;
}
function App(){
 const [form,setForm]=useState({origin:'',destination:'',departure:'',loadWeight:'',sampleMiles:25});
 const [result,setResult]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[hour,setHour]=useState(0),[active,setActive]=useState(null);
 const [details,setDetails]=useState(null);
 useEffect(()=>{const d=new Date(Date.now()+60*60*1000);d.setMinutes(0,0,0);const local=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);setForm(f=>({...f,departure:local}));},[]);
 const routes=result?.routes||[];const recommended=result?.recommendedRouteId;
 const loadWeight=Number(result?.loadWeight||form.loadWeight||0);
 const chosen=routes.find(r=>r.id===active)||routes.find(r=>r.id===recommended)||routes[0];
 const activePoint=details?.checkpoint;
 const weatherNow=activePoint?windAt(activePoint,hour,result?.departure,details.duration,details.totalDistance,loadWeight):null;
 const submit=async(e)=>{e.preventDefault();setError('');setLoading(true);setResult(null);setDetails(null);try{const response=await fetch(`${API}/routes/`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,departure:new Date(form.departure).toISOString(),loadWeight:Number(form.loadWeight)})});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not plan this route.');setResult(data);setActive(data.recommendedRouteId||data.routes?.[0]?.id||null);setHour(0);}catch(err){setError(err.message||'Could not connect to the routing service. Is the Django API running?');}finally{setLoading(false);}};
 const routeStats=useMemo(()=>routes.map(r=>({...r,selected:r.id===active})),[routes,active]);
 return <main className="app-shell">
  <header className="topbar"><div className="brand"><div className="brand-mark"><CloudRain size={19}/></div><div><strong>STORMLINE</strong><span>TRUCK ROUTE INTELLIGENCE</span></div></div><div className="top-context"><span className="live-dot"/> Weather-aware planning <span className="top-divider">/</span> North America</div><div className="github">WEATHER ROUTE PLANNER <Navigation size={13}/></div></header>
  <div className="workspace">
   <aside className="sidebar">
    <div className="eyebrow">ROUTE PLANNER <span>01 / PLAN</span></div><h1>Plan for the<br/><em>conditions ahead.</em></h1><p className="intro">Compare road options against checkpoint forecasts, truck load and arrival time.</p>
    <form className="form" onSubmit={submit}>
      <label>ORIGIN<div className="input-wrap"><span className="origin-pin"/><input required minLength={2} placeholder="City, address, or ZIP" value={form.origin} onChange={e=>setForm({...form,origin:e.target.value})}/></div></label>
      <label>DESTINATION<div className="input-wrap"><span className="dest-pin"/><input required minLength={2} placeholder="City, address, or ZIP" value={form.destination} onChange={e=>setForm({...form,destination:e.target.value})}/></div></label>
      <div className="form-row"><label>DEPARTURE<div className="input-wrap icon-input"><Clock3 size={15}/><input type="datetime-local" required value={form.departure} onChange={e=>setForm({...form,departure:e.target.value})}/></div></label><label>LOAD WEIGHT<div className="input-wrap icon-input"><Package size={15}/><input type="number" min="0" max="100000" step="100" required placeholder="lb" value={form.loadWeight} onChange={e=>setForm({...form,loadWeight:e.target.value})}/><small>lb</small></div></label></div>
      <label>WEATHER CHECKPOINT SPACING<div className="segmented">{[10,25,50].map(n=><button type="button" key={n} className={form.sampleMiles===n?'selected':''} onClick={()=>setForm({...form,sampleMiles:n})}>{n} mi</button>)}</div></label>
      {error&&<div className="error"><ShieldAlert size={16}/>{error}</div>}
      <button className="plan-button" disabled={loading}>{loading?<><span className="spinner"/> Checking routes & forecasts</>:<>Compare route options <Navigation size={16}/></>}</button>
    </form>
    <div className="rules-note"><ShieldAlert size={15}/><span>Wind restrictions adjust with load weight. Risk labels use the supplied wind, rain and snow thresholds.</span></div>
    {result?.notice&&<div className="notice">{result.notice}</div>}
    <div className="route-results">
     <div className="section-line"><span>{routes.length?`${routes.length} ROUTE OPTIONS`:'ROUTE OPTIONS'}</span>{routes.length>0&&<span>RANKED BY WEATHER RISK</span>}</div>
     {routes.length===0?<div className="empty-routes"><Route size={21}/><p>Your route options and safety summaries will appear here.</p><button type="button" onClick={()=>setForm({...form,...DEMO})}>Try sample trip <span>Denver → Salt Lake City</span></button></div>:routeStats.map((r,i)=><button className={`route-card ${r.selected?'route-active':''}`} key={r.id} onClick={()=>{setActive(r.id);setDetails(null)}}>
       <div className="route-head"><span className="route-num">0{i+1}</span><span className="route-title">{r.summary||r.label}</span>{r.id===recommended&&<span className="best-tag">BEST</span>}</div>
       <div className="route-metrics"><span><Route size={13}/>{r.distanceMiles} mi</span><span><Clock3 size={13}/>{formatDuration(r.durationSeconds)}</span><span><Gauge size={13}/>{r.averageRisk===null?'No forecast':`Risk ${r.averageRisk.toFixed(1)}`}</span></div>
       <div className="route-riskline"><span style={{background:COLORS.High}}>{r.highMiles} high mi</span><span style={{background:COLORS.Severe}}>{r.severeMiles} severe+ mi</span><span>{r.weatherCoverage}% forecast</span></div>
     </button>)}
    </div>
    {chosen&&<div className="checkpoint-list"><div className="section-line"><span>SELECTED ROUTE CHECKPOINTS</span><span>{chosen.checkpoints.length} POINTS · {result.sampleMiles} MI SPACING</span></div><div className="checkpoint-scroll">{chosen.checkpoints.map((cp,i)=>{const current=windAt(cp,hour,result.departure,chosen.durationSeconds,chosen.distanceMiles,loadWeight);return <button className="checkpoint-row" key={i} onClick={()=>setDetails({checkpoint:cp,totalDistance:chosen.distanceMiles,duration:chosen.durationSeconds,routeId:chosen.id,index:i})}><span className="checkpoint-mile">{Math.round(cp.distanceMiles)}<small>mi</small></span><span className="checkpoint-eta">{fmtEta(new Date(new Date(cp.eta).getTime()+hour*3600000).toISOString())}</span><span className="checkpoint-risk"><i style={{background:COLORS[current.risk]||COLORS.Unavailable}}/>{current.risk}</span></button>})}</div></div>}    <div className="legend-block"><div className="section-line"><span>RISK SCALE</span><span>CHECKPOINT WEATHER</span></div><div className="risk-legend">{Object.entries(COLORS).filter(([k])=>k!=='Unavailable').map(([k,v])=><span key={k}><i style={{background:v}}/>{k}</span>)}</div></div>
   </aside>
   <section className="map-panel"><div className="map-topline"><div><span className="eyebrow">LIVE ROUTE MAP</span><strong>{chosen?`${chosen.distanceMiles} miles · ETA ${fmtEta(chosen.arrival)}`:'Your journey, in context'}</strong></div><div className="map-layer"><span className="layer-dot"/> WEATHER LAYER ACTIVE</div></div>
    <div className="map-wrap"><MapContainer center={[39.5,-103]} zoom={4} scrollWheelZoom className="leaflet-map"><BaseMap/>
    {routes.map((r,i)=><Polyline key={r.id} positions={r.geometry.coordinates.map(([lng,lat])=>[lat,lng])} pathOptions={{color:r.id===recommended?'#de744d':r.id===active?'#477a98':'#8997a1',weight:r.id===active?5:3,opacity:r.id===active?.9:.55,dashArray:r.id===active?undefined:'7 7'}} eventHandlers={{click:()=>setActive(r.id)}}/>)}
    {routes.flatMap(r=>r.checkpoints.flatMap((cp,i)=>{const risk=windAt(cp,hour,result?.departure,r.durationSeconds,r.distanceMiles,loadWeight).risk;const center=[cp.coordinate[1],cp.coordinate[0]];return [<Circle key={`heat-${r.id}-${i}`} center={center} radius={Math.max(4000,Number(result.sampleMiles)*1609.34*.5)} pathOptions={{stroke:false,fillColor:COLORS[risk]||COLORS.Unavailable,fillOpacity:r.id===active ? .16 : .07}}/>,<Checkpoint key={`${r.id}-${i}`} cp={cp} routeActive={r.id===active} selected={details?.routeId===r.id&&details?.index===i} hour={hour} start={result?.departure} duration={r.durationSeconds} totalDistance={r.distanceMiles} loadWeight={loadWeight} onSelect={()=>setDetails({checkpoint:cp,totalDistance:r.distanceMiles,duration:r.durationSeconds,routeId:r.id,index:i})}/>]}))}
    {result&&<Fit routes={routes}/>}</MapContainer>
    {!routes.length&&<div className="map-empty"><div className="map-empty-icon"><MapPinned size={24}/></div><b>Weather along the way</b><span>Enter your trip to see route options<br/>and forecast checkpoints on the map.</span></div>}
    <div className="map-credit">ROUTE · OSRM &nbsp; / &nbsp; MAP · OPENFREEMAP · OPENMAPTILES · OPENSTREETMAP</div>
    </div>
    <div className="forecast-panel"><div className="forecast-head"><div><span className="eyebrow">FORECAST EXPLORER</span><strong>See how conditions shift over time</strong></div><div className="forecast-stamp"><Clock3 size={14}/>{result?`Departure + ${hour} hr`:'0–48 hour window'}</div></div>
     <div className="slider-row"><span>NOW</span><input type="range" min="0" max="48" step="1" value={hour} onChange={e=>setHour(Number(e.target.value))} style={{'--progress':`${hour/48*100}%`}}/><span>+48H</span><output>+{hour}h</output></div>
     <div className="forecast-foot"><div className="heat-ramp"><span/> <span/> <span/> <span/> <span/></div><span>Lower risk</span><span className="heat-label">Weather risk along selected route</span><span>Higher risk</span></div>
     {details&&<div className="checkpoint-detail"><div className="detail-icon" style={{color:COLORS[weatherNow?.risk]||COLORS.Unavailable}}><Crosshair size={17}/></div><div><b>Mile {Math.round(activePoint.distanceMiles)} · {weatherNow?.risk||activePoint.risk}</b><span>{weatherNow?.weather?`${weatherNow.weather.windMph.toFixed(0)} mph wind · ${weatherNow.weather.rainInPerHour.toFixed(2)} in/hr rain · ${weatherNow.weather.snowInPerHour.toFixed(2)} in/hr snow`: 'Forecast unavailable for this checkpoint and time.'} · ETA {fmtEta(new Date(new Date(activePoint.eta).getTime()+hour*3600000).toISOString())}</span></div><button onClick={()=>setDetails(null)}>×</button></div>}
    </div>
   </section>
  </div>
  <footer><span>STORMLINE <i>·</i> ROUTE RISK IS AN ESTIMATE, NOT A SAFETY GUARANTEE.</span><span>Forecasts by Open-Meteo <i>·</i> Routes by OSRM</span></footer>
 </main>;
}
export default App;










