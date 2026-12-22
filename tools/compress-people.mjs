/**
 * Recompress the resident models for the 3D view.
 *   node tools/compress-people.mjs <folder of source .glb files> public/models/people
 * Source: Quaternius "Ultimate Animated Character Pack" (CC0) as GLB. Every model shares one
 * skeleton, so the clips the game uses go into one animations.glb and are stripped from the
 * characters; meshes are simplified, quantized and meshopt-compressed.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, quantize, resample, getBounds, weld, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import fs from 'fs';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const [src, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const KEEP = ['Idle', 'Walk', 'SitDown', 'PickUp', 'Jump', 'Punch', 'Victory', 'Defeat', 'Run'];
const compress = (doc) => doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
for (const f of fs.readdirSync(src).filter(f => f.endsWith('.glb'))) {
  const doc = await io.read(`${src}/${f}`);
  if (f === 'Casual_Male.glb') {
    // The shared clips: same skeleton everywhere, meshes removed.
    const a = await io.read(`${src}/${f}`);
    for (const an of a.getRoot().listAnimations()) if (!KEEP.includes(an.getName())) { for (const c of an.listChannels()) c.dispose(); for (const sm of an.listSamplers()) { sm.dispose(); } an.dispose(); }
    for (const m of a.getRoot().listMeshes()) m.dispose();
    await a.transform(resample(), prune({ keepLeaves: true }), dedup());
    compress(a);
    await io.write(`${out}/animations.glb`, a);
  }
  for (const an of doc.getRoot().listAnimations()) { for (const c of an.listChannels()) c.dispose(); for (const sm of an.listSamplers()) { sm.dispose(); } an.dispose(); }
  const b = getBounds(doc.getRoot().listScenes()[0]);
  await doc.transform(prune(), dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Number(process.env.RATIO || 0.5), error: 0.002 }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeWeight: 8 }));
  compress(doc);
  await io.write(`${out}/${f}`, doc);
  console.log(f, 'height', b.max[1].toFixed(2));
}
