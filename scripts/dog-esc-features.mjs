import { canineSpectrum } from "../lib/dog-voice-spectrum.ts";
import { prepareDogAudioWindow } from "../lib/dog-voice-lab.ts";
import { readFileSync, readdirSync } from "node:fs";
const dir = process.argv[2];
for (const name of readdirSync(dir)) {
  const data = readFileSync(dir + "/" + name);
  const samples = new Float32Array(data.buffer, data.byteOffset, data.length / 4);
  const windows = [];
  for (let offset = 0; offset < samples.length; offset += 7800) {
    const begin = Math.max(0, offset - 3900);
    const { clean, energy } = prepareDogAudioWindow(samples.subarray(begin, begin + 15600));
    const spectrum = canineSpectrum(clean);
    if (spectrum) windows.push({ begin, energy, spectrum });
  }
  console.log(JSON.stringify({ name, windows }));
}
