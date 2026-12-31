// Downloads the speech and translation models into mobile/modules/tnt-engine/models. Files already there are kept.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const FOLDER = fileURLToPath(new URL('../mobile/modules/tnt-engine/models/', import.meta.url));

// Apache-2.0. Silero VAD, repackaged there, is MIT.
const TINYASR = 'https://github.com/dkaraush/tinyasr/raw/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models';
// MPL-2.0
const FIREFOX = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models';

// Folder, then the sha256 of each file once unpacked. mobile/engine/src/models.rs says what needs which.
const MODELS = {
  [TINYASR]: {
    'silero_vad.onnx': 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31',
    'tinylid.bin': 'fd4535843d26625a3267b5ca269e145007c62188da718672930bb409653e64bc',
    'en-fa.tzf': '35464d05b0f542c898a1194fb7d5abcb99f2743760abcf4dc48934e08a0583c8',
    'tr-az.tzf': '7026d94521e77c9a85daa14a24a5b255cb27fce9455de2bb4d1c92a3ff2cd3e6',
    'ar.tzf': '9d7104277ee5cb5e6e2b66ad135ea1eea841ea43b1eb4108227e1ad47bcfaf41',
  },
  [`${FIREFOX}/en-tr/spring-2024_LiFGeNrEQpKdNlziG2qP_A/exported`]: {
    'model.entr.intgemm.alphas.bin': 'ea3cd4ee09de190df265c78d84260e277a9a8a3ddff05eb55d72afe7fc0fdbf4',
    'vocab.entr.spm': 'a220363d60391f7ce3df8ec9785424dbc00c24d5786d1a4308cf8ca3ed3385c2',
  },
  [`${FIREFOX}/tr-en/statmt_xxxxxxxxRxSxxxxxxxxxxA/exported`]: {
    'model.tren.intgemm.alphas.bin': 'bd18594ac5a7f1d9997e7ea5bd80272082219cf8b1ce604766e4f207eb86abbf',
    'vocab.tren.spm': 'ed328e589a3ccd70fd3ce7773fc3c01d8b7b18c687464cacf17fd40a8c0daadd',
  },
  [`${FIREFOX}/en-fa/h1-2025_c_TYU1BOTByxOnnkAunO7g/exported`]: {
    'model.enfa.intgemm.alphas.bin': '456ad3952bcc59d208c76baba4dcef340ee4239416bd760d6fec27f9a16228f8',
    'vocab.enfa.spm': '6435d3d9d766159fe192ab90892540b438ad7adb7ab4ea4049f68d0b4cdea3bd',
  },
  [`${FIREFOX}/fa-en/h1-2025_dyvKzoMQToKWHx7bbP-TtQ/exported`]: {
    'model.faen.intgemm.alphas.bin': 'aa326306c177e11129de5bfeba518abc499c0b6005492766748a9c9ea6f4c712',
    'vocab.faen.spm': 'bf36943053883d6c0fc98c2985f676a0a37042e796bad0e3df0a813d9d5393f4',
  },
  [`${FIREFOX}/en-ar/retrain_base-memory_G3CmhwG_TZext3cys-udHg/exported`]: {
    'model.enar.intgemm.alphas.bin': 'ae659d7045fc2e5d6ba50583586a5d94ee4358d92c019847e37b57a0e627faa8',
    'vocab.enar.spm': '8d93c54aa5e2044c416ec680b5ff9af0227bd698521666e8b1a1ea1b041fbae8',
  },
  [`${FIREFOX}/ar-en/retrain_base-memory_X9fDxFreTOCslPKzb1CXTg/exported`]: {
    'model.aren.intgemm.alphas.bin': '7b7af0282dc5f4d8805b9a298c2fa828967e3f09ca10f1942ebeea0b2cfc12fa',
    'vocab.aren.spm': '51b4ee3f828d10015464523d0b4f5a6c086b0b2a9bde716a581001cf6c260366',
  },
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${error.message}`);
      await new Promise((done) => setTimeout(done, attempt * 2000));
    }
  }
}

await mkdir(FOLDER, { recursive: true });
const wanted = Object.entries(MODELS).flatMap(([from, files]) =>
  Object.entries(files).map(([name, hash]) => ({ url: `${from}/${name}.gz`, name, hash })),
);

// Everything in this folder goes into the app, so what no language needs any more has to go.
for (const name of await readdir(FOLDER)) {
  if (!wanted.some((file) => file.name === name)) await rm(join(FOLDER, name), { recursive: true });
}

let total = 0;
for (const { url, name, hash } of wanted) {
  const path = join(FOLDER, name);
  const present = await readFile(path).catch(() => null);
  if (present && sha256(present) === hash) {
    total += present.length;
    continue;
  }
  const bytes = gunzipSync(await download(url));
  if (sha256(bytes) !== hash) throw new Error(`${url} does not have the expected contents (sha256 ${sha256(bytes)})`);
  await writeFile(`${path}.part`, bytes);
  await rename(`${path}.part`, path);
  total += bytes.length;
  console.log(`${name}: ${(bytes.length / 1e6).toFixed(1)} MB`);
}
console.log(`${wanted.length} models, ${(total / 1e6).toFixed(1)} MB, in ${FOLDER}`);
