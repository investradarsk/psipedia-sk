import test from "node:test";
import assert from "node:assert/strict";
import { exactEditorialDisplay, editorialDisplayCells, proveDisplaySelectOptions, readStoredEditorialDisplay, readNotionEditorialDisplay } from "../lib/article-editorial-fixture-display.ts";

const display = {mode:"crop",x:0,y:100,zoom:2.5};
test("does not round, clamp, coerce or silently erase historical crop metadata", () => {
  assert.deepEqual(exactEditorialDisplay(display,"detail"),display);
  assert.equal(exactEditorialDisplay({...display,x:-1},"detail"),undefined);
  assert.equal(exactEditorialDisplay({...display,zoom:2.51},"detail"),undefined);
  assert.equal(exactEditorialDisplay({...display,zoom:"2.5"},"detail"),undefined);
  assert.equal(exactEditorialDisplay({...display,y:5.552},"detail"),undefined);
  assert.equal(exactEditorialDisplay({...display,mode:"auto"},"detail"),undefined);
  assert.equal(exactEditorialDisplay({...display,mode:"natural"},"thumbnail"),undefined);
  assert.equal(readStoredEditorialDisplay({detail:"",thumbnail:null}),undefined);
  assert.deepEqual(readStoredEditorialDisplay({detail:JSON.stringify(display),thumbnail:null}),{detail:display,thumbnail:null});
});
test("unset all four values is an explicit reset; incomplete settings are not", () => {
  const values = Object.fromEntries(Object.values(editorialDisplayCells).flatMap(fields=>
    fields.map((name,i)=>[name,i===0?{type:"select",select:null}:{type:"number",number:null}])));
  assert.deepEqual(readNotionEditorialDisplay(values),{thumbnail:null,detail:null});
  const [detailMode,detailX]=editorialDisplayCells.detail;
  values[detailX].number=0;
  assert.equal(readNotionEditorialDisplay(values),undefined);
  values[detailX].number=null;
  delete values[detailMode];
  assert.equal(readNotionEditorialDisplay(values),undefined);
});
test("uses existing options without inventing a select option", ()=>{
  const id="articles-source";
  const config={thumbnail:display,detail:null};
  const schema={object:"data_source",id,properties:Object.fromEntries(Object.values(editorialDisplayCells).flatMap(fields=>
    fields.map((name,i)=>[name,i===0?{type:"select",select:{options:[{name:"crop",id:"existing"}]}}:{type:"number"}])))};
  assert.deepEqual(proveDisplaySelectOptions(schema,id,config),{"Náhľad - režim":{id:"existing"},"Detail - režim":null});
  assert.equal(proveDisplaySelectOptions(schema,"other",config),undefined);
  schema.properties["Náhľad - režim"].select.options.push({name:"crop",id:"duplicate"});
  assert.equal(proveDisplaySelectOptions(schema,id,config),undefined);
});
