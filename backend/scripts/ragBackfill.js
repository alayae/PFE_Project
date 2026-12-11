require('dotenv').config();
const mongoose = require('mongoose');
const { upsertEmbedding } = require('../src/rag/services/ingestionService');
const Dossier = require('../src/models/Dossier');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/avocat-pro');
  const statuts = process.argv.slice(2);
  const query = statuts.length ? { statut: { $in: statuts } } : {};
  const dossiers = await Dossier.find(query).lean();
  console.log(`Found ${dossiers.length} dossiers`);
  let ok = 0, skip = 0, err = 0;
  for (let i = 0; i < dossiers.length; i++) {
    try {
      const r = await upsertEmbedding(dossiers[i]);
      if (r) ok++; else skip++;
      if ((i+1) % 10 === 0) console.log(`... ${i+1}/${dossiers.length}`);
    } catch (e) {
      err++; console.error('err', dossiers[i]._id.toString(), e.message);
    }
  }
  console.log({ ok, skip, err });
  await mongoose.disconnect();
}
run().catch(e => { console.error(e); process.exit(1); });
