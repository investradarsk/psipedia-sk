import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readShopShippingSettings,saveShopShippingSettings,ShopShippingConflict } from "../lib/shop-shipping-settings-store.ts";
import { applyShopShippingMutation,quoteShipping } from "../lib/private-shop-shipping.ts";
test("EUR shipping settings persist in D1 and concurrent or corrupted edits cannot silently change checkout rates",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  try{
    const db={prepare(sql){const stmt=sqlite.prepare(sql);function bind(...args){return{
      async first(){return stmt.get(...args)??null;},
      async run(){return{meta:{changes:Number(stmt.run(...args).changes)}};},bind,
    };}return bind();}};
    const initial=await readShopShippingSettings(db);
    assert.deepEqual(initial,{revision:0,methods:[]});
    const created=applyShopShippingMutation(initial,{revision:0,methods:[{id:null,country:"SK",title:"Test kuriér",enabled:true,priceCents:499,freeFromCents:5000,position:0}]},()=> "test-method");
    await saveShopShippingSettings(db,0,created,"admin@example.invalid");
    assert.deepEqual(await readShopShippingSettings(db),created);
    assert.equal(quoteShipping(created,"SK","test-method",4999).totalCents,5498);
    assert.equal(quoteShipping(created,"SK","test-method",5000).totalCents,5000);
    await assert.rejects(saveShopShippingSettings(db,0,created,"admin@example.invalid"),ShopShippingConflict);
    const disabled=applyShopShippingMutation(created,{revision:1,methods:[{...created.methods[0],enabled:false}]});
    await saveShopShippingSettings(db,1,disabled,"admin@example.invalid");
    assert.equal(quoteShipping(await readShopShippingSettings(db),"SK","test-method",5000),null);
    await assert.rejects(saveShopShippingSettings(db,1,disabled,"admin@example.invalid"),ShopShippingConflict);
    sqlite.prepare("UPDATE admin_shop_shipping_settings SET payload_json=?").run('{"revision":2,"methods":[{"id":"test-method","priceCents":null}]}');
    await assert.rejects(readShopShippingSettings(db));
  }finally{sqlite.close();}
});
