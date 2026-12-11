const { upsertEmbedding } = require('./ingestionService');
const Dossier = require('../../models/Dossier');

async function indexIfClosed(dossier) {
  try {
    if (dossier && dossier.statut === 'cloture') {
      await upsertEmbedding(dossier);
    }
  } catch (e) {
    console.error('RAG auto-index error:', e.message);
  }
}

module.exports = { indexIfClosed };
