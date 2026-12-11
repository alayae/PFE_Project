const crypto = require('crypto');
const Dossier = require('../../models/Dossier');
const DossierEmbedding = require('../models/DossierEmbedding');
const Tache = require('../../models/Tache');
const Document = require('../../models/Document');
const { embed, EMBEDDING_MODEL, EMBEDDING_DIMS } = require('../../services/ai/embeddingClient');

async function buildDossierText(dossier) {
  const parts = [];
  if (dossier.titre) parts.push(dossier.titre);
  if (dossier.description) parts.push(dossier.description);
  if (dossier.typeAffaire) parts.push(dossier.typeAffaire);
  if (dossier.sousType) parts.push(dossier.sousType);
  if (dossier.juridiction) parts.push(dossier.juridiction);
  if (dossier.numeroRG) parts.push(dossier.numeroRG);

  try {
    const [taches, documents] = await Promise.all([
      Tache.find({ dossierId: dossier._id }).select('titre description statut').lean().catch(() => []),
      Document.find({ dossierId: dossier._id }).select('nom type tags').lean().catch(() => [])
    ]);

    if (taches && taches.length) {
      for (const t of taches) {
        if (t.titre) parts.push(t.titre);
        if (t.description) parts.push(t.description);
      }
    }
    if (documents && documents.length) {
      for (const d of documents) {
        if (d.nom) parts.push(d.nom);
        if (d.type) parts.push(d.type);
        if (Array.isArray(d.tags)) parts.push(d.tags.join(' '));
      }
    }
  } catch (e) {
    // ignore enrichment errors
  }

  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function hashText(text) {
  return crypto.createHash('sha256').update(String(text || '')).digest('hex');
}

async function upsertEmbedding(dossierOrId, opts = {}) {
  let dossier = dossierOrId;
  if (typeof dossierOrId === 'string' || dossierOrId instanceof require('mongoose').Types.ObjectId) {
    dossier = await Dossier.findById(dossierOrId).lean();
  }
  if (!dossier || !dossier._id) return null;

  const texteSource = await buildDossierText(dossier);
  if (!texteSource) return null;

  const texteHash = hashText(texteSource);
  const existing = await DossierEmbedding.findOne({ dossierId: dossier._id }).lean();
  if (existing && existing.texteHash === texteHash && existing.modele === EMBEDDING_MODEL) {
    return existing;
  }

  let embedding;
  try {
    const [vec] = await embed([texteSource]);
    embedding = vec;
  } catch (err) {
    if (opts.fallbackToMock) {
      const { embed: embedMock } = require('../../services/ai/embeddingClient');
      process.env.EMBEDDING_PROVIDER = 'mock';
      const [vec] = await embedMock([texteSource]);
      embedding = vec;
      delete process.env.EMBEDDING_PROVIDER;
    } else {
      throw err;
    }
  }

  const doc = await DossierEmbedding.findOneAndUpdate(
    { dossierId: dossier._id },
    {
      dossierId: dossier._id,
      texteSource,
      texteHash,
      embedding,
      typeAffaire: dossier.typeAffaire,
      modele: EMBEDDING_MODEL,
      dims: embedding.length || EMBEDDING_DIMS,
      updatedAt: new Date()
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return doc;
}

async function removeEmbedding(dossierId) {
  if (!dossierId) return null;
  return DossierEmbedding.deleteOne({ dossierId });
}

module.exports = { buildDossierText, upsertEmbedding, removeEmbedding, hashText };
