import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HISTORICAL_FCI_BY_SLUG } from "../lib/breed-fci-historical-reference.ts";

test("historical FCI audit matches every originally recorded source row",async()=>{
  const csv=await readFile(new URL("../docs/audits/breeds-2026-09-07.csv",import.meta.url),"utf8");
  const lines=csv.trim().split(/\r?\n/).slice(1);
  assert.equal(lines.length,343);
  for(const line of lines){
    const m=/^(\d+),([^,]+),/.exec(line);
    assert.ok(m);
    assert.equal(HISTORICAL_FCI_BY_SLUG[m[2]],Number(m[1]),m[2]);
  }
});
