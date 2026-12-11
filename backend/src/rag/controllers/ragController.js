const { findSimilarDossiers } = require('../services/retrievalService');
const { upsertEmbedding } = require('../services/ingestionService');
const { predictWithRag } = require('../services/ragPredictService');
const Dossier = require('../../models/Dossier');
const DossierEmbedding = require('../models/DossierEmbedding');

exports.findSimilar = async (req, res) => {
  try {
    const { titre, description, typeAffaire, limit } = req.body || {};
    const texte = `${titre || ''} ${description || ''}`.trim();
    if (!texte) {
      return res.status(400).json({ success: false, message: 'titre ou description requis' });
    }
    const result = await findSimilarDossiers({ texte, typeAffaire, k: limit || 10 });
    res.json({ success: true, data: result });
  } catch (error) {
    console.error('rag findSimilar error:', error);
    res.status(500).json({ success: false, message: 'Erreur RAG similarité', error: error.message });
  }
};

exports.findSimilarByDossier = async (req, res) => {
  try {
    const dossier = await Dossier.findById(req.params.dossierId).lean();
    if (!dossier) return res.status(404).json({ success: false, message: 'Dossier introuvable' });
    const { buildDossierText } = require('../services/ingestionService');
    const texte = buildDossierText(dossier);
    const result = await findSimilarDossiers({ texte, typeAffaire: dossier.typeAffaire, k: 10, excludeDossierId: dossier._id });
    res.json({ success: true, data: result });
  } catch (error) {
    console.error('rag findSimilarByDossier error:', error);
    res.status(500).json({ success: false, message: 'Erreur RAG similarité', error: error.message });
  }
};

exports.reindexOne = async (req, res) => {
  try {
    const { dossierId } = req.body || {};
    if (!dossierId) return res.status(400).json({ success: false, message: 'dossierId requis' });
    const doc = await upsertEmbedding(dossierId);
    res.json({ success: true, data: doc ? { dossierId: doc.dossierId, updatedAt: doc.updatedAt } : null });
  } catch (error) {
    console.error('rag reindexOne error:', error);
    res.status(500).json({ success: false, message: 'Erreur réindexation', error: error.message });
  }
};

exports.backfill = async (req, res) => {
  try {
    const { statut } = req.body || {};
    const query = statut ? { statut } : {};
    const dossiers = await Dossier.find(query).lean();
    let ok = 0, skip = 0, err = 0;
    for (const d of dossiers) {
      try {
        const r = await upsertEmbedding(d);
        if (r) ok++; else skip++;
      } catch (e) {
        err++;
      }
    }
    const byType = await DossierEmbedding.aggregate([
      { $group: { _id: '$typeAffaire', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);
    res.json({ success: true, data: { total: dossiers.length, indexed: ok, skipped: skip, errors: err, byType } });
  } catch (error) {
    console.error('rag backfill error:', error);
    res.status(500).json({ success: false, message: 'Erreur backfill', error: error.message });
  }
};

exports.predictWithRag = async (req, res) => {
  try {
    const { titre, description, typeAffaire, priorite } = req.body || {};
    if (!titre || !description) {
      return res.status(400).json({ success: false, message: 'titre et description requis' });
    }
    const result = await predictWithRag({ titre, description, typeAffaire, priorite });
    res.json(result);
  } catch (error) {
    console.error('rag predictWithRag error:', error);
    res.status(500).json({ success: false, message: 'Erreur prédiction RAG+LLM', error: error.message });
  }
};
