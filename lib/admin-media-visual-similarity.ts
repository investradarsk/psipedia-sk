/** Perceptual comparison for review only. Never use it to authorize deletion. */
export function differenceHash(pixels: Uint8ClampedArray): string {
  if(pixels.length!==9*8*4)throw Error("Expected a 9 × 8 RGBA thumbnail");
  const luminance=(i:number)=>{const a=pixels[i+3]/255;return (pixels[i]*.299+pixels[i+1]*.587+pixels[i+2]*.114)*a+255*(1-a);};
  let bits="";
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    const i=(y*9+x)*4;bits+=luminance(i)>luminance(i+4)?"1":"0";
  }
  return bits;
}
export function compareVisualHashes(rows:{key:string;hash:string}[],threshold=5){
  if(rows.length>48||!Number.isInteger(threshold)||threshold<0||threshold>8)throw Error("Comparison limit exceeded");
  const unique=[...new Map(rows.map(row=>[row.key,row])).values()];
  const pairs:{left:string;right:string;distance:number}[]=[];
  for(let i=0;i<unique.length;i++){
    if(!/^[01]{64}$/.test(unique[i].hash))throw Error("Invalid visual hash");
    for(let j=i+1;j<unique.length;j++){
      const left=unique[i],right=unique[j];
      let distance=0;for(let p=0;p<64;p++)if(left.hash[p]!==right.hash[p])distance++;
      if(distance<=threshold)pairs.push({left:left.key,right:right.key,distance});
    }
  }
  pairs.sort((a,b)=>a.distance-b.distance||a.left.localeCompare(b.left)||a.right.localeCompare(b.right));
  return {pairs:pairs.slice(0,40),truncated:pairs.length>40,total:pairs.length};
}
