require('dotenv').config();
const mongoose = require('mongoose');
const { findSimilarDossiers } = require('../src/rag/services/retrievalService');
const { buildDossierText } = require('../src/rag/services/ingestionService');
const Dossier = require('../src/models/Dossier');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/avocat-pro');
  const id = process.argv[2];
  let dossier;
  if (id) dossier = await Dossier.findById(id).lean();
  else dossier = await Dossier.findOne({ statut: 'nouveau' }).lean() || await Dossier.findOne().lean();
  if (!dossier) { console.log('no dossier'); process.exit(0); }
  const texte = buildDossierText(dossier);
  console.log('Testing with:', dossier.titre, dossier.typeAffaire);
  const res = await findSimilarDossiers({ texte, typeAffaire: dossier.typeAffaire, k: 5, excludeDossierId: dossier._id });
  console.log(JSON.stringify(res, null, 2));
  await mongoose.disconnect();
}
run().catch(e => { console.error(e); process.exit(1); });
