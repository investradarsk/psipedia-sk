import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SHOW_DIARY_KEY, SHOW_DIARY_HREF, before24Months, calculateShowProgress, emptyShowDiary,
  parseShowDiary, removeShowDog, safeShowEventHref, showAwardExclusion, showFingerprint, validShowDate,
} from "../lib/dog-show-diary.ts";

const dog = { id:"dog", name:"Testovací pes", birthDate:"2024-01-01", workingBreed:false, workingCertificate:false };
const today = "2028-12-22";
const award = (id, date, kind="CAC", international=true, judge="Jana Nováková", extras={}) => ({
  id, dogId:dog.id,date,show:"Výstava "+id,judge,type:international?"international":"club",
  showClass:kind==="CAJC"?"junior":"open",grade:kind==="reserve"?"V2":"V1",award:kind,
  skj:true,assignment:"default",extraTitles:"",notes:"",eventHref:"",...extras,
});
const progress = (rows, d=dog) => calculateShowProgress(d, rows, today);

test("Junior: three actual CAJC, minimum two international shows and two judges", () => {
  const rows = [award("a","2024-11-02","CAJC"), award("b","2024-12-02","CAJC",true,"Jan Nový"), award("c","2025-01-02","CAJC",false)];
  assert.equal(progress(rows).junior.ready,true);
  assert.equal(progress(rows.map(row=>({...row,judge:"Nováková Jana"}))).junior.ready,false);
  assert.equal(progress(rows.map((row,index)=>({...row,type:index===0?"international":"national"}))).junior.ready,false);
  assert.equal(progress(rows.slice(0,2)).junior.ready,false);
});

test("Junior CAC substitution before 24 months is explicit, at most one, never included for adults", () => {
  const rows = [award("a","2024-11-02","CAJC"),award("b","2024-12-02","CAJC",false,"Jan Nový"),
    award("c","2025-05-01","CAC",true,"Jan Nový",{assignment:"junior"}),award("d","2025-08-01","CAC",true,"Jan Nový",{assignment:"junior"})];
  const p = progress(rows);
  assert.equal(p.junior.ready,true);assert.equal(p.junior.substitution,1);assert.equal(p.junior.count,3);assert.equal(p.adult.cac,0);
  assert.equal(progress(rows.map(row=>row.award==="CAC"?{...row,assignment:"default"}:row)).junior.ready,false);
  assert.equal(before24Months("2024-01-01","2025-12-31"),true);
  assert.equal(before24Months("2024-01-01","2026-01-01"),false);
  assert.equal(before24Months("2024-02-29","2026-02-27"),true);
  assert.equal(before24Months("2024-02-29","2026-02-28"),false);
});

test("Adult: four CAC, at least two judges and calendar seasons, international quota; no double use", () => {
  const rows=[award("a","2025-12-31"),award("b","2026-01-01","CAC",true,"Jan Nový"),award("c","2026-01-02","CAC",false),award("d","2026-01-03","CAC",false)];
  const p=progress(rows);
  assert.equal(p.adult.ready,true);assert.equal(p.adult.seasons,2);assert.equal(p.adult.international,2);
  assert.equal(progress(rows.map(row=>({...row,assignment:row.id==="a"?"other":"default"}))).adult.ready,false);
  assert.equal(progress(rows.map(row=>({...row,date:row.date.replace("2025","2026")}))).adult.ready,false);
  assert.equal(progress(rows.map(row=>({...row,judge:"J. Nováková"}))).adult.ready,false);
});

test("Adult: three reserve CAC replace only one; international replacement requires three international reserves", () => {
  const rows=[award("a","2025-12-01"),award("b","2026-01-01","CAC",false,"Jan Nový"),award("c","2026-02-01","CAC",false)];
  const reserves=[award("d","2026-03-01","reserve"),award("e","2026-04-01","reserve"),award("f","2026-05-01","reserve")];
  assert.equal(progress([...rows,...reserves]).adult.ready,true);
  assert.equal(progress([...rows,...reserves.map((row,i)=>i===0?{...row,type:"club"}:row)]).adult.ready,false);
  const six=[...reserves,...["g","h","i"].map((id,i)=>award(id,`2026-06-0${i+1}`,"reserve"))];
  assert.equal(progress([...rows.slice(0,2),...six]).adult.ready,false);
  assert.equal(progress([...rows,...six]).adult.reserveReplacement,1);
});

test("Working path needs actual FCI-eligible breed and international certificate, no reserve replacement", () => {
  const rows=[award("a","2025-12-31"),award("b","2026-01-01","CAC",false,"Jan Nový")];
  assert.equal(progress(rows).working.ready,false);
  assert.equal(progress(rows,{...dog,workingBreed:true,workingCertificate:false}).working.ready,false);
  assert.equal(progress(rows,{...dog,workingBreed:true,workingCertificate:true}).working.ready,true);
  assert.equal(progress([rows[0],award("c","2026-01-01","reserve",true,"Jan Nový"),award("d","2026-01-02","reserve"),award("e","2026-01-03","reserve")],{...dog,workingBreed:true,workingCertificate:true}).working.ready,false);
});

test("Official award and class validation; breeder class amendment begins 1 January 2027", () => {
  assert.match(showAwardExclusion(dog,award("a","2025-01-01","CAJC",true,"A",{grade:"V2"}),today),/V1/);
  assert.match(showAwardExclusion(dog,award("b","2025-01-01","CAC",true,"A",{skj:false}),today),/SKJ/);
  assert.match(showAwardExclusion(dog,award("c","2025-01-01","CAC",true,"A",{type:"other"}),today),/SKJ/);
  assert.match(showAwardExclusion(dog,award("d","2026-12-31","CAC",true,"A",{showClass:"breeder"}),today),/trieda/);
  assert.equal(showAwardExclusion(dog,award("e","2027-01-01","CAC",true,"A",{showClass:"breeder"}),today),null);
  assert.match(showAwardExclusion(dog,award("young","2024-07-01","CAJC"),today),/veku/);
  assert.match(showAwardExclusion(dog,award("too-young","2025-01-01","CAC"),today),/15 mesiacov/);
  assert.match(showAwardExclusion(dog,award("f","2029-01-01","CAC"),today),/budúcnosti/);
  assert.equal(validShowDate("2028-02-29"),true);assert.equal(validShowDate("2027-02-29"),false);
});

test("Local data sanitization removes invalid/orphan records and duplicates; internal event links only", () => {
  const first=award("a","2026-01-01","CAC",true,"A",{show:"NITRADOG"});
  const dupe=award("b","2026-01-01","CAC",true,"B",{show:"nitradog"});
  const orphan=award("x","2026-01-01","CAC",true,"A",{dogId:"missing"});
  const data=parseShowDiary(JSON.stringify({dogs:[dog,{...dog,name:"Duplicate"}],results:[first,dupe,orphan,{...first,id:"bad",date:"2026-02-30"}]}));
  assert.equal(data.dogs.length,1);assert.equal(data.results.length,1);
  assert.equal(showFingerprint(first),showFingerprint(dupe));assert.equal(progress([first,dupe]).adult.cac,1);
  assert.deepEqual(removeShowDog(data,dog.id),emptyShowDiary());assert.deepEqual(parseShowDiary("{"),emptyShowDiary());
  assert.equal(safeShowEventHref("https://psipedia.sk/podujatia/nitradog"),"/podujatia/nitradog");
  assert.equal(safeShowEventHref("https://evil.example/podujatia/nitradog"),"");
  assert.equal(safeShowEventHref("javascript:alert(1)"),"");
  assert.equal(safeShowEventHref("/podujatia/vystavny-dennik"),"");
});

test("Public route is discoverable, links verified rules and uses browser-local persistence/export/deletion only", () => {
  const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const ui=read("components/dog-show-diary.tsx");
  assert.equal(SHOW_DIARY_HREF,"/podujatia/vystavny-dennik");
  assert.equal(SHOW_DIARY_KEY,"psipedia-show-diary-v1");
  assert.match(read("app/podujatia/vystavny-dennik/page.tsx"),/<DogShowDiary\/>/);
  assert.match(read("components/events-page.tsx"),/href=\{SHOW_DIARY_HREF\}/);
  assert.match(read("app/sitemap.ts"),/sitemapEntry\(SHOW_DIARY_HREF/);
  assert.match(ui,/SHOW_DIARY_SOURCES.junior/);assert.match(ui,/SHOW_DIARY_SOURCES.adult/);
  assert.match(ui,/localStorage.setItem\(SHOW_DIARY_KEY/);assert.match(ui,/localStorage.removeItem\(SHOW_DIARY_KEY/);
  assert.match(ui,/new Blob/);assert.match(ui,/URL.createObjectURL/);assert.match(ui,/confirmDelete/);
  assert.doesNotMatch(ui,/fetch\(|XMLHttpRequest|sendBeacon|cloudflare:workers|document\.cookie/);
  assert.match(read("components/dog-show-diary.module.css"),/@media\(max-width:720px\)/);
});
