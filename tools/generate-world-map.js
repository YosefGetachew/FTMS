/*
  Builds frontend/src/components/destinationMap/worldMapData.js.
  Run outside the app (the packages are not app dependencies):
    mkdir /tmp/geo && cd /tmp/geo && npm i d3-geo topojson-client world-atlas i18n-iso-countries
    NODE_PATH=/tmp/geo/node_modules node tools/generate-world-map.js frontend/src/components/destinationMap/worldMapData.js
*/
const w=require('world-atlas/countries-110m.json');const t=require('topojson-client');const d3=require('d3-geo');
const iso=require('i18n-iso-countries');iso.registerLocale(require('i18n-iso-countries/langs/en.json'));
let f=t.feature(w,w.objects.countries).features.filter(x=>x.properties.name!=='Antarctica');
const W=960,H=470;
const proj=d3.geoNaturalEarth1().fitExtent([[8,8],[W-8,H-8]],{type:'FeatureCollection',features:f});
const path=d3.geoPath(proj).digits(1);
const r1=v=>Math.round(v*10)/10;
// Centroid of the largest polygon, so overseas territories do not drag a marker off the mainland.
function anchor(g){
  if(g.geometry.type!=='MultiPolygon')return proj(d3.geoCentroid(g));
  let best=null,ba=-1;for(const p of g.geometry.coordinates){const poly={type:'Polygon',coordinates:p};const a=d3.geoArea(poly);if(a>ba){ba=a;best=poly}}
  return proj(d3.geoCentroid(best));
}
const NAME_FIX={'W. Sahara':'Western Sahara','Dem. Rep. Congo':'DR Congo','Dominican Rep.':'Dominican Republic','Falkland Is.':'Falkland Islands','Fr. S. Antarctic Lands':'French Southern Lands','Central African Rep.':'Central African Republic','Eq. Guinea':'Equatorial Guinea','Solomon Is.':'Solomon Islands','N. Cyprus':'Northern Cyprus','Bosnia and Herz.':'Bosnia and Herzegovina','Macedonia':'North Macedonia','S. Sudan':'South Sudan','eSwatini':'Eswatini','United States of America':'United States','Congo':'Republic of the Congo'};
const countries=f.map((g,i)=>{const name=NAME_FIX[g.properties.name]||g.properties.name;const id=g.id?String(g.id).padStart(3,'0'):'X'+i;
  const a2=g.id?iso.numericToAlpha2(id):undefined;const names=new Set([name,g.properties.name]);
  if(a2){const n=iso.getName(a2,'en',{select:'all'})||[];n.forEach(x=>names.add(x));names.add(iso.alpha2ToAlpha3(a2));}
  const c=anchor(g);return {id,name,a2:a2||null,names:[...names],d:path(g),c:[r1(c[0]),r1(c[1])]};});
// Countries too small for the 110m map: shown as a marker only. [name, lon, lat]
const SMALL=[['Singapore',103.82,1.35],['Bahrain',50.56,26.07],['Mauritius',57.55,-20.35],['Seychelles',55.45,-4.68],['Malta',14.38,35.94],['Hong Kong',114.17,22.32],['Comoros',43.33,-11.65],['Cabo Verde',-23.6,15.1],['Sao Tome and Principe',6.61,0.19],['Maldives',73.22,3.2],['Barbados',-59.54,13.19],['Monaco',7.42,43.74],['Liechtenstein',9.55,47.16],['Andorra',1.52,42.51],['San Marino',12.46,43.94],['Holy See',12.45,41.9],['Grenada',-61.68,12.12],['Saint Lucia',-60.98,13.91],['Samoa',-172.1,-13.76],['Tonga',-175.2,-21.18],['Mauritius',57.55,-20.35],['Antigua and Barbuda',-61.8,17.06],['Dominica',-61.37,15.41],['Saint Kitts and Nevis',-62.78,17.36],['Saint Vincent and the Grenadines',-61.2,13.25],['Micronesia',158.2,6.9],['Marshall Islands',171.18,7.13],['Kiribati',173.0,1.45],['Palau',134.58,7.51],['Nauru',166.93,-0.52],['Tuvalu',179.2,-8.52],['Macao',113.54,22.2]];
const seen=new Set();
const points=SMALL.filter(([n])=>!seen.has(n)&&seen.add(n)).map(([name,lon,lat])=>{const a2=iso.getAlpha2Code(name,'en')||null;const names=new Set([name]);if(a2){(iso.getName(a2,'en',{select:'all'})||[]).forEach(x=>names.add(x));names.add(iso.alpha2ToAlpha3(a2));}const c=proj([lon,lat]);return {id:'P'+(a2||name),name,a2,names:[...names],d:null,c:[r1(c[0]),r1(c[1])]};});
const addis=proj([38.7578,9.0301]).map(r1);
const out=`/* Generated from world-atlas (Natural Earth 1:110m, public domain) with d3-geo's
   Natural Earth projection. Paths are pre-projected so the app needs no map library
   and no map service. Regenerate rather than editing by hand. */
export const MAP_WIDTH = ${W};
export const MAP_HEIGHT = ${H};
export const ORIGIN = { name: "Addis Ababa", country: "Ethiopia", c: ${JSON.stringify(addis)} };
export const COUNTRIES = ${JSON.stringify(countries)};
export const SMALL_COUNTRIES = ${JSON.stringify(points)};
`;
require('fs').writeFileSync(process.argv[2]||'worldMapData.js',out);
console.log(`Wrote ${countries.length} countries and ${points.length} small countries.`);
