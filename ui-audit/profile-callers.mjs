#!/usr/bin/env node
/* profile-callers — read a .cpuprofile (from perf-pii-session.mjs --profile or any CDP Profiler.stop) and say which of OUR functions the time under a library (Clipper, React) was spent FOR.
 * Source-mapped with the build's own .map files:  node ui-audit/profile-callers.mjs <file.cpuprofile> <dist dir built with --sourcemap> */
import fs from "node:fs"; import { SourceMapConsumer } from "source-map-js";
const [,, profPath, dist] = process.argv;
const prof = JSON.parse(fs.readFileSync(profPath,"utf8"));
const nodes = new Map(prof.nodes.map(n=>[n.id,n])); const parent = new Map();
for (const n of prof.nodes) for (const c of n.children||[]) parent.set(c,n.id);
const dt = prof.timeDeltas; const self = new Map();
prof.samples.forEach((id,i)=>self.set(id,(self.get(id)||0)+(dt[i]||0)));
const smc = {}; const orig = (url,l,c)=>{ const f=url.split("/").pop(); if(!fs.existsSync(`${dist}/assets/${f}.map`)) return `${f}:${l}`; smc[f]??=new SourceMapConsumer(JSON.parse(fs.readFileSync(`${dist}/assets/${f}.map`,"utf8"))); const o=smc[f].originalPositionFor({line:l+1,column:c}); return o.source?`${o.source.replace(/^.*planyr\//,"")}:${o.line} ${o.name||""}`:`${f}:${l}`; };
const isVendor = (cf)=>/geo-vendor|\(native\)|^$/.test(cf.url||"") || !cf.url;
// attribute each node's self time to chain: first 4 non-vendor ancestors
const agg = new Map();
for (const [id,t] of self) { let cur=id, chain=[]; while(cur!=null && chain.length<4){ const n=nodes.get(cur); const cf=n.callFrame; if(!isVendor(cf)&&!/index-FHyNXVhG|react/.test(cf.url)) chain.push(orig(cf.url,cf.lineNumber,cf.columnNumber)); cur=parent.get(cur);} if(!chain.length) continue; const k=chain.slice(0,3).join("  <-  "); agg.set(k,(agg.get(k)||0)+t); }
const out=[...agg].sort((a,b)=>b[1]-a[1]).slice(0,14); for(const [k,v] of out) console.log((v/1000).toFixed(0).padStart(7),"ms ",k);
