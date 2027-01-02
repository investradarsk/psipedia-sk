import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {decimalInput,energyDensityPerKg,convertEnergyDensityInput,dogEnergy,foodPortion,foodCosts,annualDogBudget} from "../lib/dog-calculators.ts";
test("energy uses RER and life-stage factors, rejects invalid weight",()=>{
 const e=dogEnergy(16,"adultNeutered");assert.equal(e.rer,560);assert.equal(e.daily,896);
 assert.equal(dogEnergy(16,"puppyYoung").daily,1680);assert.equal(dogEnergy(0,"adultNeutered"),null);
 assert.equal(dogEnergy(20,"unknown"),null);assert.equal(dogEnergy(NaN,"adultIntact"),null);
});
test("portion uses kcal per kg and excludes other calories",()=>{
 assert.equal(foodPortion(1000,4000,200),200);assert.equal(foodPortion(1000,4000),250);
 assert.equal(foodPortion(1000,0),null);assert.equal(foodPortion(1000,4000,1000),null);
});
test("food costs and annual budget use actual grams and 30/365 day periods",()=>{
 const c=foodCosts(12,60,300);assert.equal(c.days,40);assert.equal(c.daily,1.5);assert.equal(c.monthly,45);assert.equal(c.yearly,547.5);assert.equal(c.perKg,5);
 assert.equal(foodCosts(0,60,300),null);assert.equal(foodCosts(12,60,0),null);assert.equal(foodCosts(12,0,300).daily,0);
 assert.deepEqual(annualDogBudget(70,250,200),{annual:1090,firstYear:1290});
});
test("decimal inputs support Slovak comma and reject nonnumeric/infinite values",()=>{
 assert.equal(decimalInput("12,5",0,100),12.5);for(const v of ["","NaN","Infinity","1e2","-1","1,2,3"])assert.equal(decimalInput(v,0,100),null);
});
test("public route, source citations, no network, existing affiliate destinations",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 assert.match(read("lib/portal.ts"),/slug: "kalkulacky"/);
 assert.match(read("app/[section]/[slug]/page.tsx"),/<DogCalculatorsPage/);
 assert.match(read("components/dog-calculators.tsx"),/DOG_ENERGY_SOURCE/);
 assert.doesNotMatch(read("components/dog-calculators.tsx"),/fetch\(/);
 assert.match(read("components/dog-calculators-page.tsx"),/rel="sponsored noopener noreferrer"/);
});

test("public calculator and home age widget share the same visual frame",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 for(const file of ["app/page.tsx","components/dog-calculators.tsx"]){
  const source=read(file);
  assert.match(source,/dog-age-section\.module\.css/);
  assert.match(source,/ageStyles\.frame/);
  assert.match(source,/Koľko „ľudských rokov“ má tvoj pes/);
 }
 assert.match(read("components/dog-calculators-page.tsx"),/<PublicMagazineBanner compact visual="dark"/);
 assert.match(read("components/dog-health-calendar-page.tsx"),/<PublicMagazineBanner compact visual="dark"/);
});

test("switching density units preserves physical energy and dose exactly",()=>{
 const energy=dogEnergy(20,"adultNeutered").daily;
 const first=energyDensityPerKg("3500","kg");
 const converted=convertEnergyDensityInput("3500","kg","100g");
 assert.equal(converted,"350");
 assert.equal(energyDensityPerKg(converted,"100g"),first);
 assert.equal(convertEnergyDensityInput(converted,"100g","kg"),"3500");
 assert.equal(foodPortion(energy,first),foodPortion(energy,energyDensityPerKg(converted,"100g")));
 assert.equal(foodPortion(energy,first).toFixed(1),"302.6");
 assert.equal(convertEnergyDensityInput("00350,25","100g","kg"),"3502,5");
 assert.equal(convertEnergyDensityInput("3502.5","kg","100g"),"350,25");
 for (const raw of ["3500,01","4123,4567","0,100000000001","0000123.45"]) {
  const equivalent=convertEnergyDensityInput(raw,"kg","100g");
  assert.equal(energyDensityPerKg(equivalent,"100g"),energyDensityPerKg(raw,"kg"),raw);
  assert.equal(foodPortion(energy,energyDensityPerKg(equivalent,"100g")),foodPortion(energy,energyDensityPerKg(raw,"kg")),raw);
 }
 assert.equal(convertEnergyDensityInput("0,1","kg","100g"),"0,01");
 assert.equal(convertEnergyDensityInput("0,01","100g","kg"),"0,1");
 assert.equal(convertEnergyDensityInput("100000","kg","100g"),"10000");
 assert.equal(convertEnergyDensityInput("10000","100g","kg"),"100000");
 for(const [raw,unit] of [["","kg"],["0","kg"],["-1","kg"],["0,009","100g"],["10001","100g"],["100001","kg"],["3500 kcal","kg"],["1e3","kg"],["NaN","100g"]]){
  assert.equal(energyDensityPerKg(raw,unit),null,raw);
  assert.equal(convertEnergyDensityInput(raw,unit,unit==="kg"?"100g":"kg"),"",raw);
 }
 assert.equal(convertEnergyDensityInput("350,25","100g","100g"),"350,25");
});
