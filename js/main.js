// ================== VARIABLES ==================
let rows = [], filtered = [];
let heatLayer = null;
let filteredData = [];   // para exportaciones si lo necesitas
const group = L.featureGroup();
const diag = document.getElementById('diag');

// ======== THEME CHART.JS + Ejes ========
function setChartTheme(){
  Chart.defaults.responsive = true;
  Chart.defaults.maintainAspectRatio = false;

  Chart.defaults.font.family = "'Inter', system-ui, -apple-system, Segoe UI, Roboto, Arial";
  Chart.defaults.color = '#111827';
  Chart.defaults.backgroundColor = '#ffffff';
  Chart.defaults.borderColor = '#e5e7eb';

  Chart.defaults.plugins.legend.position = 'top';
  Chart.defaults.plugins.legend.labels.boxWidth = 12;
  Chart.defaults.plugins.legend.labels.color = '#111827';
  Chart.defaults.plugins.title.color = '#111827';
  Chart.defaults.plugins.tooltip.backgroundColor = '#111827';
  Chart.defaults.plugins.tooltip.borderColor = '#e5e7eb';
  Chart.defaults.plugins.tooltip.borderWidth = 1;
  Chart.defaults.plugins.tooltip.titleColor = '#ffffff';
  Chart.defaults.plugins.tooltip.bodyColor = '#ffffff';

  Chart.defaults.elements.line.tension = .35;
  Chart.defaults.elements.point.radius = 3;
  Chart.defaults.elements.point.hoverRadius = 5;

  window.__makeGradient = (ctx, color) => {
    const g = ctx.createLinearGradient(0,0,0,260);
    g.addColorStop(0, color.replace('1)', '.28)'));
    g.addColorStop(1, 'rgba(255,255,255,0)');
    return g;
  };
  window.__palette = ['#2563eb','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#84cc16'];
}
setChartTheme();

const axisStyle = {
  ticks: { color: '#111827', font: { size: 12 } },
  grid:  { color: '#e5e7eb', drawBorder: false }
};

// ======== Helpers de formato ========
function avg(a){ return a.length? a.reduce((x,y)=>x+(Number(y)||0),0)/a.length : 0; }
function clamp(n,min,max){ return Math.max(min, Math.min(max, n)); }

// ================== MAPAS ==================
const map = L.map('map').setView([19.405587,-99.173155], 11);
const mapHeat = L.map('mapHeat').setView([19.405587,-99.173155], 11);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(mapHeat);

group.addTo(map);

// Control de capas
const overlays = {};
const controlLayers = L.control.layers(null, overlays, {collapsed:false}).addTo(map);

// ================== PESTAÑAS ==================
document.querySelectorAll('.tab').forEach(btn=>{
  btn.onclick=()=>{
    document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
    document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.target).classList.add('active');

    if(btn.dataset.target==='chartsView' && rows.length){ buildCharts(filtered.length ? filtered : rows); }
    if(btn.dataset.target==='alcView'   && rows.length){ buildAlcaldiaAnalysis(filtered.length ? filtered : rows); }
    if(btn.dataset.target==='mapView'){ map.invalidateSize(); }
    if(btn.dataset.target==='heatView'){
      mapHeat.invalidateSize();
      rebuildHeat(); // 🔥 construir/actualizar heatmap solo cuando está visible
    }
  };
});

// ================== MAPAS BASE ==================
const baseLayers = {
  "🗺️ OSM": L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', 
    { maxZoom: 19, attribution: '© OpenStreetMap'}),
  "🌍 Satélite": L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 
    { attribution: '© Esri, Maxar'}),
  "📐 Topográfico": L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', 
    { maxZoom: 17, attribution: '© OpenTopoMap'}),
  "🌌 Nocturno": L.tileLayer('https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png', 
    { maxZoom: 20, attribution: '© Stadia Maps'})
};
baseLayers["🗺️ OSM"].addTo(map);
L.control.layers(baseLayers, overlays, {collapsed:false, position:"topright"}).addTo(map);

// marcador de oficina
const officeLatLng = [19.405587,-99.173155];
L.marker(officeLatLng).bindPopup('Oficina: Altata 35').addTo(map);

// --- Leyenda Estatus ---
function renderStatusLegend(){
  const lg = document.getElementById('legendStatus');
  if(!lg) return;
  lg.innerHTML = `
    <div class="item"><span class="dot" style="background:#10b981"></span> Activo</div>
    <div class="item"><span class="dot" style="background:#9ca3af"></span> Inactivo</div>
    <div class="item"><span class="dot" style="background:#4cc9f0"></span> N/D</div>
  `;
}
renderStatusLegend();

// ================== CARGAR GEOJSON ==================
async function loadGeoJSON(){
  let resp = await fetch('data/BaseD.geojson');
  if(!resp.ok){ diag.innerHTML='<b>Diagnóstico</b> No se encontró BaseD.geojson'; return; }
  
  const data = await resp.json();
  rows = data.features || [];
  if(!rows.length){ diag.innerHTML='<b>Diagnóstico</b> GeoJSON vacío'; return; }

  // Select de Modo
  const selModo = document.getElementById('fltModo');
  if(selModo){
    const uniqueModes = Array.from(new Set(rows.map(f=>(f.properties.MTU_IDA || f.properties.Especifique || 'Otro'))));
    selModo.innerHTML = '';
    uniqueModes.forEach(m=>{
      const opt = document.createElement('option');
      opt.value = m; opt.textContent = m;
      selModo.appendChild(opt);
    });
  }

  // --- Select de Estatus (Act_Inac) NORMALIZADO ---
  const selStatus = document.getElementById('fltStatus');
  if(selStatus){
    const uniqueStatus = Array.from(new Set(
      rows.map(f => ((f.properties?.Act_Inac ?? 'N/D') + '').trim().toUpperCase())
    )).sort();
    selStatus.innerHTML = '';
    uniqueStatus.forEach(s=>{
      const opt = document.createElement('option');
      opt.value = s; opt.textContent = s;
      selStatus.appendChild(opt);
    });
    selStatus.addEventListener('change', applyFilters);
  }

  drawMaps(rows);
  buildCharts(rows);
  buildAlcaldiaAnalysis(rows);

  diag.innerHTML = `<b>Diagnóstico</b><br>Registros: <b>${rows.length}</b>`;
}

// ================== HEATMAP (solo visible) ==================
function isHeatVisible(){
  return document.getElementById('heatView')?.classList.contains('active');
}
function rebuildHeat(){
  if(!isHeatVisible()) return;
  if(heatLayer){ mapHeat.removeLayer(heatLayer); heatLayer = null; }

  const heat = [];
  (filtered.length ? filtered : rows).forEach(f=>{
    const c = f.geometry?.coordinates;
    if(!c) return;
    const lon = Number(c[0]), lat = Number(c[1]);
    if(isNaN(lat) || isNaN(lon)) return;
    heat.push([lat, lon, 0.5]);
  });

  if(heat.length){
    heatLayer = L.heatLayer(heat, { radius:22, blur:10, maxZoom:14 }).addTo(mapHeat);
  }
}

// ================== MAPAS (puntos) ==================
function drawMaps(data){
  group.clearLayers();
  data.forEach(f=>{
    const coords = f.geometry?.coordinates;
    if(!coords) return;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if(isNaN(lat) || isNaN(lon)) return;

    // --- Color por Estatus ---
    const raw = (f.properties?.Act_Inac ?? '').toString().trim().toLowerCase();
    const isInactive = /\binactivo\b/.test(raw) || raw === '0' || raw === 'no';
    const isActive   = /\bactivo\b/.test(raw)   || raw === '1' || raw === 'si' || raw === 'sí';

    let stroke = '#0b4a82', fill = '#4cc9f0'; // N/D
    if (isInactive) { stroke = '#6b7280'; fill = '#9ca3af'; }
    else if (isActive) { stroke = '#065f46'; fill = '#10b981'; }

    L.circleMarker([lat,lon],{
      radius:7, color:stroke, fillColor:fill, fillOpacity:.7, weight:1
    })
    .addTo(group)
    .bindPopup(`
      <b>${f.properties.Name || 'Registro'}</b><br>
      Sexo: ${f.properties.Sexo || 'N/D'}<br>
      Edad: ${f.properties.Edad || 'N/D'}<br>
      Alcaldía: ${f.properties.Alc_Mpio || 'N/D'}<br>
      Modo: ${f.properties.MTU_IDA || f.properties.Especifique || 'N/D'}<br>
      Costo ida: ${f.properties.Costo_D_IDA || 'N/D'} MXN<br>
      Vehículo particular: ${f.properties.Veh_Part || 'N/D'}<br>
      MXN/mes: ${f.properties["MXN/mes"] || 'N/D'}<br>
      Estatus: ${f.properties.Act_Inac || 'N/D'}
    `);
  });

  if(group.getLayers().length) map.fitBounds(group.getBounds().pad(0.1));
}

//================== CAPAS DE RUTAS Y ESTACIONES ==================
function addMetroLines(url){
  const colores = {"1":"#e71d73","2":"#0039a6","3":"#9bbf3b","4":"#a45a2a","5":"#f5a800","6":"#d52b1e","7":"#ff7f00","8":"#00985f","9":"#9d2449","12":"#c6b12f"};
  fetch(url).then(res=>res.json()).then(data=>{
    const layer = L.geoJSON(data, {
      style: f=>({ color: colores[f.properties.LINEA] || "gray", weight: 7, opacity: 0.9 }),
      onEachFeature: (feature, layer)=>{
        let info = feature.properties ? Object.entries(feature.properties).map(([k,v])=>`<b>${k}</b>: ${v}`).join("<br>") : "Sin datos";
        layer.bindPopup(`<h4>Línea ${feature.properties.LINEA}</h4><br>${info}`);
      }
    }).addTo(map);
    overlays["🚇 Metro"] = layer;
    controlLayers.addOverlay(layer, "🚇 Metro");
  });
}
function addMetroStations(url, name, color){
  fetch(url).then(res=>res.json()).then(data=>{
    const layer = L.geoJSON(data, {
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, { radius: 5, color, fillColor: color, fillOpacity: 0.8 }),
      onEachFeature: (feature, layer)=>{
        let info = feature.properties ? Object.entries(feature.properties).map(([k,v])=>`<b>${k}</b>: ${v}`).join("<br>") : "Sin datos";
        layer.bindPopup(`<h4>${name}</h4><br>${info}`);
      }
    }).addTo(map);
    overlays["📍 Estaciones Metro"] = layer;
    controlLayers.addOverlay(layer,"📍 Estaciones Metro");
  });
}
function addMetrobusLines(url){
  fetch(url).then(res=>res.json()).then(data=>{
    const layer = L.geoJSON(data, {
      style: { color: "#cc0000", weight: 3, opacity: 0.9 },
      onEachFeature: (feature, layer)=>{
        let info = feature.properties ? Object.entries(feature.properties).map(([k,v])=>`<b>${k}</b>: ${v}`).join("<br>") : "Sin datos";
        layer.bindPopup(`<h4>Línea de Metrobús</h4><br>${info}`);
      }
    }).addTo(map);
    overlays["🚌 Líneas Metrobús"] = layer;
    controlLayers.addOverlay(layer, "🚌 Líneas Metrobús");
  });
}
function addMetrobusStations(url){
  fetch(url).then(res=>res.json()).then(data=>{
    const layer = L.geoJSON(data, {
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, { radius: 5, color: "green", fillColor: "green", fillOpacity: 0.8 }),
      onEachFeature: (feature, layer)=>{
        let info = feature.properties ? Object.entries(feature.properties).map(([k,v])=>`<b>${k}</b>: ${v}`).join("<br>") : "Sin datos";
        layer.bindPopup(`<h4>Estación de Metrobús</h4><br>${info}`);
      }
    }).addTo(map);
    overlays["📍 Estaciones Metrobús"] = layer;
    controlLayers.addOverlay(layer, "📍 Estaciones Metrobús");
  });
}

// ================== FILTROS ==================
function passes(f){
  const props = f.properties;

  const modoSel = Array.from(document.getElementById('fltModo').selectedOptions).map(o=>o.value);
  const modo = props.MTU_IDA || props.Especifique;
  if(modoSel.length && !modoSel.includes(modo)) return false;

  const alc = document.getElementById('fltAlc').value.trim().toLowerCase();
  if(alc && !((props.Alc_Mpio||'')+'').toLowerCase().includes(alc)) return false;

  const cmax = Number(document.getElementById('fltCosto').value);
  if(cmax && (Number(props.Costo_D_IDA)||0) > cmax) return false;

  const elStatus = document.getElementById('fltStatus');
  if(elStatus){
    const selected = Array.from(elStatus.selectedOptions).map(o=>o.value.toString().trim().toUpperCase());
    if(selected.length){
      const val = ((props.Act_Inac ?? '') + '').trim().toUpperCase();
      if(!selected.includes(val)) return false;
    }
  }

  return true;
}

function applyFilters(){
  filtered = rows.filter(passes);
  drawMaps(filtered);
  buildCharts(filtered);
  buildAlcaldiaAnalysis(filtered);
  if(isHeatVisible()) rebuildHeat();
}
document.getElementById('aplicar').onclick = applyFilters;
document.getElementById('limpiar').onclick = ()=>{
  document.getElementById('fltModo').selectedIndex=-1;
  document.getElementById('fltAlc').value='';
  document.getElementById('fltCosto').value='';
  const selStatus2 = document.getElementById('fltStatus');
  if(selStatus2){ Array.from(selStatus2.options).forEach(o => o.selected = false); }
  applyFilters();
};

// =============== EMISIONES (CO₂) =================
// Factores simples (g CO2 / km) por modo (ajustables si quieres)
const EMISSION_FACTORS = {
  'auto': 192, 'automóvil':192, 'coche':192, 'vehículo particular':192, 'vehiculo particular':192,
  'taxi': 170, 'uber':170, 'didi':170, 'cabify':170, 'rideshare':170,
  'moto': 103,
  'bus': 82, 'camion':82, 'camión':82,'autobús':82,'autobus':82, 'pesero':82, 'microbus':82, 'microbús':82, 'rtp':82, 'trolebus':50, 'trolebús':50,
  'metrobus': 70, 'metrobús':70,
  'metro': 25, 'tren':25, 'subte':25,
  'bici': 0, 'bicicleta':0, 'patin':0, 'patín':0, 'caminar':0, 'a pie':0, 'peaton':0, 'peatón':0,
  'otro': 120
};
function getModeKey(props){
  const m = (props.MTU_IDA || props.Especifique || 'otro')+'';
  const k = m.trim().toLowerCase();
  // coincidencias aproximadas
  if(/metrobus|metrob[uú]s/.test(k)) return 'metrobus';
  if(/metro|subte|tren/.test(k)) return 'metro';
  if(/(taxi|uber|didi|cabify|ride)/.test(k)) return 'taxi';
  if(/(bici|bicicleta)/.test(k)) return 'bici';
  if(/(caminar|pie|peat[oó]n)/.test(k)) return 'caminar';
  if(/(moto|motocicleta)/.test(k)) return 'moto';
  if(/(bus|cam[ií]on|autob[uú]s|pesero|microb[uú]s|rtp|troleb[uú]s)/.test(k)) return 'bus';
  if(/(auto|coche|veh[ií]culo particular)/.test(k)) return 'auto';
  return 'otro';
}

// ======== Parámetros ambientales + cálculo de CO₂ ========
function readEnvParams(){
  // Distancia (km por viaje), viajes/sem y si es redondo (x2)
  const d = Number(document.getElementById('envDist')?.value);
  const t = Number(document.getElementById('envTrips')?.value);
  const round = !!document.getElementById('envRound')?.checked;

  const distKm = isNaN(d) || d < 0 ? 0 : d;
  const trips  = isNaN(t) || t < 0 ? 0 : t;
  const legMultiplier = round ? 2 : 1;

  return { distKm, trips, legMultiplier };
}

/**
 * CO₂ en kg/semana para un registro (feature).
 * factor(g/km) * distancia(km) * viajes/sem * (x2 si redondo) / 1000 → kg
 */
function computeEmissionsFor(feature){
  if(!feature || !feature.properties) return 0;

  const { distKm, trips, legMultiplier } = readEnvParams();
  const gPerKm = getCO2Factor(feature.properties);      // g CO₂ / km según modo (UI o fallback)

  // g → kg
  const kg = (gPerKm * distKm * trips * legMultiplier) / 1000;

  // no-negativo y rango razonable
  return clamp(kg, 0, 1e6);
}


function getCO2Factor(props){
  const key = getModeKey(props);

  // Intenta leer valor desde inputs (si existen). Si no, usa EMISSION_FACTORS.
  const uiMap = {
    'auto':  document.getElementById('ef_auto'),
    'taxi':  document.getElementById('ef_taxi'),
    'moto':  document.getElementById('ef_moto'),
    'bus':   document.getElementById('ef_bus'),
    'metro': document.getElementById('ef_metro'),
    'bici':  document.getElementById('ef_bici')
  };
  
  // ======== Parámetros ambientales + cálculo de CO₂ ========
function readEnvParams(){
  // Distancia (km por viaje), viajes/sem y si es redondo (x2)
  const d = Number(document.getElementById('envDist')?.value);
  const t = Number(document.getElementById('envTrips')?.value);
  const round = !!document.getElementById('envRound')?.checked;

  const distKm = isNaN(d) || d < 0 ? 0 : d;
  const trips  = isNaN(t) || t < 0 ? 0 : t;
  const legMultiplier = round ? 2 : 1;

  return { distKm, trips, legMultiplier };
}

/**
 * Devuelve CO₂ en kg/semana para un registro (feature)
 * Fórmula: factor(g/km) * distancia(km) * viajes/sem * (x2 si redondo) / 1000 → kg
 */
function computeEmissionsFor(feature){
  if(!feature || !feature.properties) return 0;

  const { distKm, trips, legMultiplier } = readEnvParams();
  const gPerKm = getCO2Factor(feature.properties);      // g CO₂ / km según modo (UI o fallback)

  // g → kg
  const kg = (gPerKm * distKm * trips * legMultiplier) / 1000;

  // Asegura no-negativo y limita a un rango razonable
  return clamp(kg, 0, 1e6);
}



  // Mapear claves “familia” a su input base
  const family = {
    'auto':'auto', 'automóvil':'auto', 'coche':'auto', 'vehículo particular':'auto', 'vehiculo particular':'auto',
    'taxi':'taxi', 'uber':'taxi','didi':'taxi','cabify':'taxi','rideshare':'taxi',
    'moto':'moto',
    'bus':'bus','camion':'bus','camión':'bus','autobús':'bus','autobus':'bus','pesero':'bus','microbus':'bus','microbús':'bus','rtp':'bus','trolebus':'bus','trolebús':'bus',
    'metrobus':'bus','metrobús':'bus',   // si prefieres separarlo, usa su propio input
    'metro':'metro','tren':'metro','subte':'metro',
    'bici':'bici','bicicleta':'bici','patin':'bici','patín':'bici','caminar':'bici','a pie':'bici','peaton':'bici','peatón':'bici',
    'otro':'auto' // fallback razonable
  };

  const famKey = family[key] || 'auto';
  const el = uiMap[famKey];
  const fromUI = el ? Number(el.value) : NaN;
  if(!isNaN(fromUI) && fromUI >= 0) return fromUI;

  // Fallback a la constante
  return EMISSION_FACTORS[key] ?? EMISSION_FACTORS['otro'];
}


// ================== GRÁFICAS ==================
let pieChart, barsChart, radarChart, scatterChart, barEmissionsChart;
function buildCharts(data = rows){
  const costos = data.map(f => Number(f.properties.Costo_D_IDA)||0);
  const edades = data.map(f => Number(f.properties.Edad)||0);
  const gastos = data.map(f => Number(f.properties["MXN/mes"])||0);
  const sexos = data.reduce((acc,f)=>{ const s=f.properties.Sexo||'N/D'; acc[s]=(acc[s]||0)+1; return acc; }, {});
  const emissions = data.map(f => computeEmissionsFor(f)); // kg/sem por registro

  // KPIs
  const co2Total = emissions.reduce((a,b)=>a+b,0);
  const co2Prom  = emissions.length ? co2Total / emissions.length : 0;

  document.getElementById('kpiGlobal').innerHTML = `
    <div class="card">👥 <b>Registros</b><div>${data.length}</div></div>
    <div class="card">🎂 <b>Edad prom</b><div>${avg(edades).toFixed(1)} años</div></div>
    <div class="card">💰 <b>Costo prom</b><div>${avg(costos).toFixed(2)} MXN</div></div>
    <div class="card">🚘 <b>Gasto mensual</b><div>${avg(gastos).toFixed(2)} MXN</div></div>
    <div class="card">🌱 <b>CO₂ total (kg/sem)</b><div>${co2Total.toFixed(1)}</div></div>
    <div class="card">🌿 <b>CO₂ prom (kg/sem)</b><div>${co2Prom.toFixed(2)}</div></div>
  `;

  // Donut de sexo
  if(pieChart) pieChart.destroy();
  pieChart = new Chart(document.getElementById('pie'),{
    type:'doughnut',
    data:{
      labels:Object.keys(sexos),
      datasets:[{ data:Object.values(sexos),
        backgroundColor:[__palette[0],__palette[3],__palette[1],__palette[2]], hoverOffset:6 }]
    },
    options:{
      cutout:'58%',
      plugins:{ title:{display:true,text:'Distribución por sexo'}, legend:{labels:{usePointStyle:true}} }
    }
  });

  // Barras: costo por registro
  if(barsChart) barsChart.destroy();
  const barsCtx = document.getElementById('bars').getContext('2d');
  barsChart = new Chart(barsCtx,{
    type:'bar',
    data:{
      labels:data.map((f,i)=> f.properties.Name || `#${i+1}`),
      datasets:[{
        label:'Costo ida (MXN)',
        data:costos,
        backgroundColor:__makeGradient(barsCtx,'rgba(37,99,235,1)'),
        borderColor:'#2563eb', borderWidth:1, borderRadius:6
      }]
    },
    options:{
      plugins:{ title:{display:true,text:'Costo de ida por registro'}, legend:{display:false} },
      scales:{ x: axisStyle, y: {...axisStyle, beginAtZero:true} }
    }
  });

  // Radar: promedios
  if(radarChart) radarChart.destroy();
  radarChart = new Chart(document.getElementById('radar'),{
    type:'radar',
    data:{
      labels:['Edad','Costo ida','Gasto mensual'],
      datasets:[{
        label:'Promedio',
        data:[avg(edades),avg(costos),avg(gastos)],
        backgroundColor:'rgba(37,99,235,.18)', borderColor:'#2563eb', pointBackgroundColor:'#2563eb'
      }]
    },
    options:{
      plugins:{ title:{display:true,text:'Promedios de variables clave'} },
      scales:{ 
        r:{
          angleLines:{color:'#e5e7eb'},
          grid:{color:'#e5e7eb'},
          pointLabels:{color:'#111827'},
          ticks:{ backdropColor:'#ffffff', color:'#111827' }
        }
      }
    }
  });

  // Scatter: Edad vs Costo
  if(scatterChart) scatterChart.destroy();
  const scCtx = document.getElementById('scatter').getContext('2d');
  scatterChart = new Chart(scCtx,{
    type:'scatter',
    data:{
      datasets:[{
        label:'Edad vs Costo',
        data:data.map(f=>({x:+(f.properties.Edad||0), y:+(f.properties.Costo_D_IDA||0)})),
        backgroundColor:__makeGradient(scCtx,'rgba(37,99,235,1)'),
        borderColor:'#2563eb', pointRadius:3, pointHoverRadius:5
      }]
    },
    options:{
      plugins:{ title:{display:true,text:'Relación Edad – Costo de ida'} },
      scales:{
        x:{ ...axisStyle, title:{display:true,text:'Edad'} },
        y:{ ...axisStyle, title:{display:true,text:'Costo Ida (MXN)'}, beginAtZero:true }
      }
    }
  });

  // 🌱 Emisiones por registro
  if(barEmissionsChart) barEmissionsChart.destroy();
  const emCtx = document.getElementById('barEmissions').getContext('2d');
  barEmissionsChart = new Chart(emCtx,{
    type:'bar',
    data:{
      labels:data.map((f,i)=> f.properties.Name || `#${i+1}`),
      datasets:[{
        label:'CO₂ (kg/sem)',
        data:emissions,
        backgroundColor:__makeGradient(emCtx,'rgba(16,185,129,1)'),
        borderColor:'#10b981', borderWidth:1, borderRadius:6
      }]
    },
    options:{
      plugins:{ title:{display:true,text:'Emisiones por registro (kg/sem)'}, legend:{display:false} },
      scales:{ x: axisStyle, y: {...axisStyle, beginAtZero:true} }
    }
  });
}

// ================== ANÁLISIS POR ALCALDÍA ==================
let alcCharts = [];
function buildAlcaldiaAnalysis(data = rows) {
  // Agrupar
  const grouped = {};
  data.forEach(f=>{
    const a = f.properties.Alc_Mpio || "Desconocido";
    if(!grouped[a]) grouped[a] = {reg:0, edad:[], costo:[], gasto:[], co2:[]};
    grouped[a].reg++;
    grouped[a].edad.push(Number(f.properties.Edad)||0);
    grouped[a].costo.push(Number(f.properties.Costo_D_IDA)||0);
    grouped[a].gasto.push(Number(f.properties["MXN/mes"])||0);
    grouped[a].co2.push(computeEmissionsFor(f)); // kg/sem
  });

  const labels = Object.keys(grouped);
  const regs   = labels.map(a=>grouped[a].reg);
  const edades = labels.map(a=>avg(grouped[a].edad));
  const costos = labels.map(a=>avg(grouped[a].costo));
  const gastos = labels.map(a=>avg(grouped[a].gasto));
  const co2    = labels.map(a=>avg(grouped[a].co2));

  // Tabla
  let html = `
    <table class="alc-table">
      <thead>
        <tr>
          <th>Alcaldía</th>
          <th>Registros</th>
          <th>Edad prom.</th>
          <th>Costo prom.</th>
          <th>Gasto mensual prom.</th>
          <th>CO₂/sem prom. (kg)</th>
        </tr>
      </thead>
      <tbody>
  `;
  labels.forEach((a,i)=>{
    html += `
      <tr>
        <td>${a}</td>
        <td>${regs[i]}</td>
        <td>${edades[i].toFixed(1)} años</td>
        <td>$ ${costos[i].toFixed(2)}</td>
        <td>$ ${gastos[i].toFixed(2)}</td>
        <td>${co2[i].toFixed(2)}</td>
      </tr>
    `;
  });
  html += "</tbody></table>";
  document.getElementById("alcTable").innerHTML = html;

  // Limpiar y crear charts
  alcCharts.forEach(c => c.destroy());
  alcCharts = [];

  alcCharts.push(new Chart(document.getElementById("alcBarRegistros"), {
    type:"bar",
    data:{labels, datasets:[{label:"Registros",data:regs, backgroundColor:"#3b82f6"}]},
    options:{ responsive:true, plugins:{ legend:{display:false}, title:{display:true,text:'Registros por alcaldía'} },
      scales:{ x: axisStyle, y:{...axisStyle, beginAtZero:true} } }
  }));
  alcCharts.push(new Chart(document.getElementById("alcBarCosto"), {
    type:"bar",
    data:{labels, datasets:[{label:"Costo prom. (MXN)",data:costos, backgroundColor:"#10b981"}]},
    options:{ responsive:true, plugins:{ legend:{display:false}, title:{display:true,text:'Costo promedio (MXN)'} },
      scales:{ x: axisStyle, y:{...axisStyle, beginAtZero:true} } }
  }));
  alcCharts.push(new Chart(document.getElementById("alcBarTiempo"), {
    type:"bar",
    data:{labels, datasets:[{label:"Edad prom.",data:edades, backgroundColor:"#f59e0b"}]},
    options:{ responsive:true, plugins:{ legend:{display:false}, title:{display:true,text:'Edad promedio'} },
      scales:{ x: axisStyle, y:{...axisStyle, beginAtZero:true} } }
  }));
  alcCharts.push(new Chart(document.getElementById("alcBarEmisiones"), {
    type:"bar",
    data:{labels, datasets:[{label:"Gasto mensual prom. (MXN)",data:gastos, backgroundColor:"#ef4444"}]},
    options:{ responsive:true, plugins:{ legend:{display:false}, title:{display:true,text:'Gasto mensual promedio (MXN)'} },
      scales:{ x: axisStyle, y:{...axisStyle, beginAtZero:true} } }
  }));
  // 🌱 CO2
  alcCharts.push(new Chart(document.getElementById("alcBarCO2"), {
    type:"bar",
    data:{labels, datasets:[{label:"CO₂/sem prom. (kg)",data:co2, backgroundColor:"#10b981"}]},
    options:{ responsive:true, plugins:{ legend:{display:false}, title:{display:true,text:'CO₂ por alcaldía (kg/semana)'} },
      scales:{ x: axisStyle, y:{...axisStyle, beginAtZero:true} } }
  }));
}

// ================== EXPORTAR CSV ==================
function buildCSVFromFeatures(features){
  if(!features || !features.length) return '';

  // Unión de llaves
  const keysSet = new Set();
  features.forEach(f=>{
    Object.keys(f.properties||{}).forEach(k=>keysSet.add(k));
  });
  const keys = Array.from(keysSet);

  const headers = ['lat','lon', ...keys, 'CO2_kg_semana'];
  const lines = [headers.join(',')];

  features.forEach(f=>{
    const c = f.geometry?.coordinates || [null,null];
    const lon = c[0], lat = c[1];
    const co2 = computeEmissionsFor(f);

    const row = [
      (lat??''),
      (lon??''),
      ...keys.map(k=>{
        const v = (f.properties||{})[k];
        if(v===null || v===undefined) return '';
        const s = String(v).replace(/"/g,'""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      }),
      co2.toFixed(3)
    ];
    lines.push(row.join(','));
  });

  return lines.join('\n');
}

function buildCSVAlcaldiasResumen(data){
  // agrupar
  const grouped = {};
  data.forEach(f=>{
    const a = (f.properties.Alc_Mpio || 'Desconocido')+'';
    if(!grouped[a]) grouped[a] = {reg:0, edad:[], costo:[], gasto:[], co2:[]};
    grouped[a].reg++;
    grouped[a].edad.push(Number(f.properties.Edad)||0);
    grouped[a].costo.push(Number(f.properties.Costo_D_IDA)||0);
    grouped[a].gasto.push(Number(f.properties["MXN/mes"])||0);
    grouped[a].co2.push(computeEmissionsFor(f));
  });

  const rowsA = Object.entries(grouped).map(([a,v])=>({
    Alcaldia:a,
    Registros:v.reg,
    Edad_Prom: avg(v.edad),
    Costo_Prom_MXN: avg(v.costo),
    Gasto_Mensual_Prom_MXN: avg(v.gasto),
    CO2_Prom_kg_semana: avg(v.co2)
  })).sort((x,y)=>y.Registros-x.Registros);

  const headers = ['Alcaldia','Registros','Edad_Prom','Costo_Prom_MXN','Gasto_Mensual_Prom_MXN','CO2_Prom_kg_semana'];
  const lines = [headers.join(',')];
  rowsA.forEach(r=>{
    lines.push([
      r.Alcaldia.replace(/"/g,'""'),
      r.Registros,
      r.Edad_Prom.toFixed(2),
      r.Costo_Prom_MXN.toFixed(2),
      r.Gasto_Mensual_Prom_MXN.toFixed(2),
      r.CO2_Prom_kg_semana.toFixed(3)
    ].map(v=>{
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s}"` : s;
    }).join(','));
  });
  return lines.join('\n');
}

function downloadCSV(filename, csv){
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
  const url  = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{ URL.revokeObjectURL(url); a.remove(); }, 0);
}

// Botón exportar
const exportBtn = document.getElementById('btnExport');
if(exportBtn){
  exportBtn.addEventListener('click', (e)=>{
    const data = (filtered.length ? filtered : rows);
    if(!data.length){ alert('No hay datos para exportar.'); return; }

    if(e.altKey){
      const csv = buildCSVAlcaldiasResumen(data);
      downloadCSV('alcaldias_resumen.csv', csv);
    }else{
      const csv = buildCSVFromFeatures(data);
      downloadCSV('movilidad_registros.csv', csv);
    }
  });
}

// Recalcular al cambiar parámetros ambientales
['envDist','envTrips','envRound'].forEach(id=>{
  const el = document.getElementById(id);
  if(el){
    el.addEventListener('input', ()=>{
      const data = (filtered.length ? filtered : rows);
      buildCharts(data);
      buildAlcaldiaAnalysis(data);
    });
  }
});

// Recalcular al cambiar factores de emisión (inputs ef_*)
['ef_auto','ef_taxi','ef_moto','ef_bus','ef_metro','ef_bici'].forEach(id=>{
  const el = document.getElementById(id);
  if(el){
    el.addEventListener('input', ()=>{
      const data = (filtered.length ? filtered : rows);
      buildCharts(data);
      buildAlcaldiaAnalysis(data);
    });
  }
});


// ================== INIT ==================
addMetroLines("geo/Metro.geojson");
addMetroStations("geo/MetroEst.geojson");
addMetrobusLines("geo/Metrobus.geojson");
addMetrobusStations("geo/MetrobusEst.geojson");
loadGeoJSON();
