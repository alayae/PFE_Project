const Dossier = require('../../models/Dossier');
const DossierEmbedding = require('../models/DossierEmbedding');
const Document = require('../../models/Document');
const User = require('../../models/User');
const { embed } = require('../../services/ai/embeddingClient');
const { extractKeywords, calculateSimilarityScore } = require('../../services/textAnalysisService');

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // normalized
}

function reciprocalRankFusion(ranks, k = 60) {
  const scores = new Map();
  for (const rankList of ranks) {
    for (let i = 0; i < rankList.length; i++) {
      const id = rankList[i].id;
      const rrf = 1 / (k + i + 1);
      scores.set(id, (scores.get(id) || 0) + rrf);
    }
  }
  return scores;
}

async function getMetricsForDossiers(dossierIds) {
  if (!dossierIds.length) return new Map();
  const dossiers = await Dossier.find({ _id: { $in: dossierIds } })
    .populate('assigneA', 'nom prenom')
    .lean();
  const map = new Map();
  for (const d of dossiers) {
    let dureeReelleJours = null;
    if (d.dateCloture && d.dateCreation) {
      const diff = d.dateCloture - d.dateCreation;
      if (diff > 0) dureeReelleJours = Math.ceil(diff / (1000 * 60 * 60 * 24));
    }
    const nbDocuments = await Document.countDocuments({ dossierId: d._id });
    map.set(d._id.toString(), {
      dossier: d,
      dureeReelleJours,
      nbDocuments,
      avocat: d.assigneA ? `${d.assigneA.nom || ''} ${d.assigneA.prenom || ''}`.trim() : null,
      issue: d.resultat || null
    });
  }
  return map;
}

async function getAvocatsByType(typeAffaire) {
  if (!typeAffaire) return [];
  const dossiers = await Dossier.find({
    statut: 'cloture',
    typeAffaire,
    assigneA: { $ne: null }
  })
    .populate('assigneA', 'nom prenom')
    .lean();

  const map = new Map();
  for (const d of dossiers) {
    if (!d.assigneA || !d.assigneA._id) continue;
    const id = d.assigneA._id.toString();
    if (!map.has(id)) {
      map.set(id, {
        avocatId: id,
        nom: d.assigneA.nom || '',
        prenom: d.assigneA.prenom || '',
        nomComplet: `${d.assigneA.nom || ''} ${d.assigneA.prenom || ''}`.trim(),
        nbDossiersClotures: 0,
        nbGagnes: 0,
        nbPerdus: 0,
        nbTransaction: 0,
        durees: []
      });
    }
    const a = map.get(id);
    a.nbDossiersClotures++;
    if (d.resultat === 'gagne') a.nbGagnes++;
    else if (d.resultat === 'perdu') a.nbPerdus++;
    else if (d.resultat === 'transaction') a.nbTransaction++;
    if (d.dateCloture && d.dateCreation) {
      const diff = d.dateCloture - d.dateCreation;
      if (diff > 0) a.durees.push(Math.ceil(diff / (1000 * 60 * 60 * 24)));
    }
  }

  return Array.from(map.values())
    .map(a => {
      const decided = a.nbGagnes + a.nbPerdus;
      return {
        avocatId: a.avocatId,
        nom: a.nom,
        prenom: a.prenom,
        nomComplet: a.nomComplet,
        nbDossiersClotures: a.nbDossiersClotures,
        nbGagnes: a.nbGagnes,
        nbPerdus: a.nbPerdus,
        nbTransaction: a.nbTransaction,
        tauxGagne: decided ? Math.round((a.nbGagnes / decided) * 100) : null,
        dureeMoyenneJours: a.durees.length
          ? Math.round(a.durees.reduce((s, x) => s + x, 0) / a.durees.length)
          : null
      };
    })
    .sort((x, y) => y.nbDossiersClotures - x.nbDossiersClotures || (y.tauxGagne || 0) - (x.tauxGagne || 0));
}

async function findSimilarDossiers(input, opts = {}) {
  const { texte, typeAffaire, k = 10, excludeDossierId } = input || {};
  if (!texte || texte.trim().length < 3) {
    return { voisins: [], stats: {}, mode: 'empty' };
  }

  let queryEmbedding;
  try {
    [queryEmbedding] = await embed([texte]);
  } catch (err) {
    // fallback lexical only
    return findSimilarLexicalOnly(texte, typeAffaire, k);
  }

  let candidates = await DossierEmbedding.find({}).lean();
  if (excludeDossierId) {
    candidates = candidates.filter(c => c.dossierId.toString() !== excludeDossierId.toString());
  }

  const vectorRanked = candidates
    .map(c => ({ id: c.dossierId.toString(), scoreVectoriel: cosine(queryEmbedding, c.embedding), typeAffaire: c.typeAffaire }))
    .sort((a, b) => b.scoreVectoriel - a.scoreVectoriel);

  // lexical rank
  const allDossiers = await Dossier.find({ _id: { $in: vectorRanked.map(v => v.id) } })
    .select('titre description typeAffaire')
    .lean();
  const dossierMap = new Map(allDossiers.map(d => [d._id.toString(), d]));
  const qk = extractKeywords(texte);
  const lexicalRanked = vectorRanked
    .map(v => {
      const d = dossierMap.get(v.id);
      if (!d) return { id: v.id, scoreLexical: 0 };
      const dk = extractKeywords(`${d.titre} ${d.description || ''}`);
      return { id: v.id, scoreLexical: calculateSimilarityScore(qk, dk) };
    })
    .filter(x => x.scoreLexical >= 0)
    .sort((a, b) => b.scoreLexical - a.scoreLexical);

  // RRF fusion
  const rrf = reciprocalRankFusion([vectorRanked, lexicalRanked], 60);
  let merged = Array.from(rrf.entries())
    .map(([id, rrfScore]) => {
      const vr = vectorRanked.find(x => x.id === id);
      const lr = lexicalRanked.find(x => x.id === id);
      return { id, rrfScore, scoreVectoriel: vr ? vr.scoreVectoriel : 0, scoreLexical: lr ? lr.scoreLexical : 0, typeAffaire: vr ? vr.typeAffaire : null };
    })
    .sort((a, b) => b.rrfScore - a.rrfScore);

  // filter by typeAffaire if possible, else crossType
  let crossType = false;
  if (typeAffaire) {
    const sameType = merged.filter(m => m.typeAffaire === typeAffaire);
    if (sameType.length >= Math.min(k, 3)) {
      merged = sameType;
    } else {
      crossType = true;
    }
  }

  const top = merged.slice(0, k);
  const metricsMap = await getMetricsForDossiers(top.map(t => t.id));

  const voisins = top.map(t => {
    const m = metricsMap.get(t.id);
    const d = m ? m.dossier : {};
    return {
      dossierId: d._id,
      numero: d.numero,
      titre: d.titre,
      typeAffaire: d.typeAffaire,
      scoreVectoriel: Math.round(t.scoreVectoriel * 1000) / 10,
      scoreLexical: Math.round(t.scoreLexical * 10) / 10,
      score: Math.round((t.scoreVectoriel * 0.7 + (t.scoreLexical / 100) * 0.3) * 1000) / 10,
      similarite: Math.round((t.scoreVectoriel * 0.7 + (t.scoreLexical / 100) * 0.3) * 100),
      dureeReelleJours: m ? m.dureeReelleJours : null,
      issue: m ? m.issue : null,
      avocat: m ? m.avocat : null,
      nbDocuments: m ? m.nbDocuments : 0,
      dateCloture: d.dateCloture
    };
  });

  const withDuree = voisins.filter(v => v.dureeReelleJours);
  const dureeMoyenneJours = withDuree.length ? Math.round(withDuree.reduce((s, v) => s + v.dureeReelleJours, 0) / withDuree.length) : null;
  const withIssue = voisins.filter(v => v.issue && ['gagne', 'perdu', 'transaction'].includes(v.issue));
  const tauxReussite = withIssue.length ? Math.round((withIssue.filter(v => v.issue === 'gagne').length / withIssue.length) * 100) : null;
  const avocatCounts = {};
  voisins.forEach(v => { if (v.avocat) avocatCounts[v.avocat] = (avocatCounts[v.avocat] || 0) + 1; });
  const avocatFrequent = Object.keys(avocatCounts).length ? Object.entries(avocatCounts).sort((a,b)=>b[1]-a[1])[0][0] : null;
  const avocatsDuType = await getAvocatsByType(typeAffaire);

  return {
    voisins,
    stats: {
      count: voisins.length,
      dureeMoyenneJours,
      tauxReussite,
      echantillonDuree: withDuree.length,
      echantillonIssue: withIssue.length,
      avocatFrequent,
      avocatsDuType,
      crossType
    },
    mode: 'rag'
  };
}

async function findSimilarLexicalOnly(texte, typeAffaire, k = 10) {
  const qk = extractKeywords(texte);
  const query = typeAffaire ? { typeAffaire } : {};
  const all = await Dossier.find(query).populate('assigneA','nom prenom').select('titre description typeAffaire dateCreation dateCloture assigneA resultat').limit(200).lean();
  const scored = all.map(d => {
    const dk = extractKeywords(`${d.titre} ${d.description || ''}`);
    const sim = calculateSimilarityScore(qk, dk);
    return { d, sim };
  }).filter(x => x.sim > 0).sort((a,b)=>b.sim-a.sim).slice(0,k);
  const voisins = scored.map(x => ({
    dossierId: x.d._id, numero: x.d.numero, titre: x.d.titre, typeAffaire: x.d.typeAffaire,
    score: Math.round(x.sim), similarite: Math.round(x.sim),
    dureeReelleJours: x.d.dateCloture && x.d.dateCreation ? Math.ceil((x.d.dateCloture - x.d.dateCreation)/(1000*60*60*24)) : null,
    issue: x.d.resultat || null,
    avocat: x.d.assigneA ? `${x.d.assigneA.nom||''} ${x.d.assigneA.prenom||''}`.trim() : null,
    nbDocuments: 0, dateCloture: x.d.dateCloture
  }));
  return { voisins, stats: { count: voisins.length, avocatsDuType: await getAvocatsByType(typeAffaire), crossType: !typeAffaire }, mode: 'fallback_lexical' };
}

module.exports = { findSimilarDossiers, getAvocatsByType, cosine };
