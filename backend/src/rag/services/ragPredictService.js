const { findSimilarDossiers } = require('../services/retrievalService');
const { generateChat } = require('../../services/ai/llmClient');

function buildContext(voisins, avocatsDuType) {
  const lines = [];
  if (voisins && voisins.length > 0) {
    lines.push('=== DOSSIERS CLOTURÉS LES PLUS SIMILAIRES (VOISINS RAG) ===');
    const gagnants = voisins.filter(v => v.issue === 'gagne');
    if (gagnants.length > 0) {
      lines.push('EXEMPLES VÉRIFIÉS (GAGNÉS) À PRIVILÉGIER:');
      for (let i = 0; i < gagnants.length; i++) {
        const v = gagnants[i];
        lines.push(
          `  [GAGNÉ] ${v.numero} | ${v.titre} | Type:${v.typeAffaire} | Similarité:${v.similarite}% | Durée_réelle:${v.dureeReelleJours || 'N/A'} jours | Avocat:${v.avocat || 'N/A'}`
        );
      }
      lines.push('');
    }
    lines.push('TOUS LES VOISINS:');
    for (let i = 0; i < voisins.length; i++) {
      const v = voisins[i];
      lines.push(
        `#${i + 1} | N°:${v.numero} | Titre:${v.titre} | Type:${v.typeAffaire} | Similarité:${v.similarite}% | Durée_réelle:${v.dureeReelleJours || 'N/A'} jours | Issue:${v.issue || 'inconnue'} | Avocat:${v.avocat || 'N/A'} | NbPièces:${v.nbDocuments} | Clôturé:${v.dateCloture ? new Date(v.dateCloture).toISOString().slice(0,10) : 'N/A'}`
      );
    }
    lines.push('');
  } else {
    lines.push('=== DOSSIERS CLOTURÉS LES PLUS SIMILAIRES (VOISINS RAG) ===');
    lines.push('AUCUN DOSSIER SIMILAIRE TROUVÉ DANS LE CONTEXTE.');
    lines.push('');
  }

  if (avocatsDuType && avocatsDuType.length > 0) {
    lines.push('=== AVOCATS AYANT DÉJÀ TRAITÉ CE TYPE D\'AFFAIRE (DOSSIERS CLOTURÉS) ===');
    for (let i = 0; i < avocatsDuType.length; i++) {
      const a = avocatsDuType[i];
      lines.push(
        `- ${a.nomComplet} | NbDossiersClôturés:${a.nbDossiersClotures} | Gagnés:${a.nbGagnes} | Perdus:${a.nbPerdus} | Transaction:${a.nbTransaction} | TauxGagné:${a.tauxGagne !== null ? a.tauxGagne + '%' : 'N/A'} | DuréeMoyenne:${a.dureeMoyenneJours || 'N/A'} jours`
      );
    }
    lines.push('');
  } else {
    lines.push('=== AVOCATS AYANT DÉJÀ TRAITÉ CE TYPE D\'AFFAIRE (DOSSIERS CLOTURÉS) ===');
    lines.push('AUCUN AVOCAT TROUVÉ POUR CE TYPE D\'AFFAIRE.');
    lines.push('');
  }

  return lines.join('\n');
}

async function predictWithRag({ titre, description, typeAffaire, priorite = 3 }) {
  const texte = `${titre || ''} ${description || ''}`.trim();
  if (!texte) throw new Error('titre ou description requis');

  const rag = await findSimilarDossiers({ texte, typeAffaire, k: 8 });
  const voisins = rag.voisins || [];
  const avocatsDuType = rag.stats?.avocatsDuType || [];
  const contexte = buildContext(voisins, avocatsDuType);

  const system = `Tu es un moteur de prédiction pour un cabinet d'avocats tunisien.
RÈGLE ABSOLUE: N'utilise QUE les données présentes dans le CONTEXTE (voisins RAG + avocats du même type). N'invente JAMAIS de chiffres, de noms ou d'événements non présents.
Si l'information n'existe pas dans le contexte, indique "N/A" ou baisse la confiance.
Réponds UNIQUEMENT en JSON valide, sans texte hors JSON.`;

  const user = `NOUVEAU DOSSIER À PRÉDIRE:
- Titre: ${titre}
- Description: ${description}
- Type d'affaire: ${typeAffaire || 'inconnu'}
- Priorité: ${priorite}

${contexte}

STATS RAG:
- Nb voisins: ${rag.stats?.count || 0}
- Durée moyenne (jours): ${rag.stats?.dureeMoyenneJours ?? 'N/A'}
- Taux réussite: ${rag.stats?.tauxReussite !== null && rag.stats?.tauxReussite !== undefined ? rag.stats?.tauxReussite + '%' : 'N/A'}
- Avocat fréquent parmi voisins: ${rag.stats?.avocatFrequent || 'N/A'}
- Nb avocats ayant traité ce type: ${avocatsDuType.length}
- Cross-type: ${rag.stats?.crossType ? 'oui' : 'non'}
- Mode: ${rag.mode}

GÉNÈRE LE JSON SUIVANT (SCHÉMA STRICT):
{
  "dureeEstimee": { "jours": number|null, "mois": number|null, "fourchetteMin": number|null, "fourchetteMax": number|null, "confiance": number },
  "probabiliteSucces": { "taux": number|null, "confiance": number, "argument": string },
  "avocatRecommande": { "nom": string|null, "avocatId": string|null, "justification": string, "stats": { "nbDossiersClotures": number|null, "tauxGagne": number|null, "dureeMoyenneJours": number|null } },
  "documentsSuggere": ["string"],
  "planningSuggere": [{"ordre": number, "etape": string, "delaiJours": number|null}],
  "justificationGlobale": string,
  "sources": [{"numero": string, "titre": string, "similarite": number}]
}

CONTRAINTES:
- Base-toi PRIORITAIREMENT sur les durées réelles des voisins les plus similaires.
- Si des "EXEMPLES VÉRIFIÉS (GAGNÉS)" existent, inspire-toi EN PRIORITÉ de ces cas pour argumenter ta probabilité de succès.
- Pour avocatRecommande: choisis parmi la liste "AVOCATS AYANT DÉJÀ TRAITÉ CE TYPE D'AFFAIRE". Préfère celui qui a le plus de dossiers clôturés pour ce type, ou le meilleur tauxGagné si équivalent. Justifie clairement avec ses stats.
- Si aucun voisin avec durée réelle -> donne fourchette prudente et confiance basse (10-40).
- documentsSuggere: 3-6 maximum, pertinents pour ce type d'affaire.
- planningSuggere: 4-6 étapes concrètes.
- sources: UNIQUEMENT les voisins utilisés (ceux du contexte).
- confiance: 0-100.
- Ne rajoute AUCUNE connaissance externe.`

  const content = await generateChat({ system, user, temperature: 0.1, maxTokens: 2000, responseFormatJson: true });
  let raw;
  try {
    raw = JSON.parse(content);
  } catch (e) {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Réponse LLM non-JSON: ' + content.slice(0, 200));
    raw = JSON.parse(match[0]);
  }

  const prediction = normalizePrediction(raw, voisins, avocatsDuType, rag.stats);

  return {
    success: true,
    data: {
      input: { titre, description, typeAffaire, priorite },
      rag,
      prediction,
      llm: { provider: process.env.LLM_PROVIDER || 'groq', model: process.env.LLM_MODEL || 'openai/gpt-oss-120b' }
    }
  };
}

function normalizePrediction(raw, voisins, avocatsDuType, stats) {
  const p = raw && typeof raw === 'object' ? raw : {};

  const d = p.dureeEstimee || {};
  const dureeEstimee = {
    jours: Number.isFinite(d.jours) ? d.jours : (stats?.dureeMoyenneJours ?? null),
    mois: Number.isFinite(d.mois) ? d.mois : (d.jours ? Math.round(d.jours / 30) : null),
    fourchetteMin: Number.isFinite(d.fourchetteMin) ? d.fourchetteMin : null,
    fourchetteMax: Number.isFinite(d.fourchetteMax) ? d.fourchetteMax : null,
    confiance: Number.isFinite(d.confiance) ? d.confiance : 20
  };

  const ps = p.probabiliteSucces || {};
  const hasOutcomes = (stats?.echantillonIssue || 0) > 0;
  const probabiliteSucces = {
    taux: hasOutcomes && Number.isFinite(ps.taux) ? ps.taux : null,
    confiance: Number.isFinite(ps.confiance) ? ps.confiance : (hasOutcomes ? 40 : 15),
    argument: typeof ps.argument === 'string' && ps.argument.trim()
      ? ps.argument
      : (hasOutcomes
        ? 'Estimation basee sur les issues connues des dossiers clotures similaires.'
        : "Aucune issue (gagne/perdu/transaction) n'est enregistree pour les dossiers similaires : le taux de succes ne peut pas etre calcule de facon fiable.")
  };

  const ar = p.avocatRecommande || {};
  const fallbackAvocat = (avocatsDuType && avocatsDuType[0]) || null;
  const avocatRecommande = {
    nom: ar.nom || (fallbackAvocat ? fallbackAvocat.nomComplet : null),
    avocatId: ar.avocatId || (fallbackAvocat ? fallbackAvocat.avocatId : null),
    justification: typeof ar.justification === 'string' && ar.justification.trim()
      ? ar.justification
      : (fallbackAvocat
        ? `${fallbackAvocat.nomComplet} a traite ${fallbackAvocat.nbDossiersClotures} dossier(s) cloture(s) de ce type.`
        : 'Aucun avocat ne dispose de dossiers clotures pour ce type d\'affaire.'),
    stats: ar.stats || (fallbackAvocat ? {
      nbDossiersClotures: fallbackAvocat.nbDossiersClotures,
      tauxGagne: fallbackAvocat.tauxGagne,
      dureeMoyenneJours: fallbackAvocat.dureeMoyenneJours
    } : null)
  };

  const documentsSuggere = Array.isArray(p.documentsSuggere)
    ? p.documentsSuggere.filter(x => typeof x === 'string').slice(0, 8)
    : [];

  const planningSuggere = Array.isArray(p.planningSuggere)
    ? p.planningSuggere.slice(0, 8).map((s, i) => ({
        ordre: Number.isFinite(s?.ordre) ? s.ordre : i + 1,
        etape: typeof s?.etape === 'string' ? s.etape : 'Etape',
        delaiJours: Number.isFinite(s?.delaiJours) ? s.delaiJours : null
      }))
    : [];

  let sources = Array.isArray(p.sources)
    ? p.sources.filter(s => s && (s.numero || s.titre))
    : [];
  if (!sources.length && voisins && voisins.length) {
    sources = voisins.slice(0, 3).map(v => ({ numero: v.numero, titre: v.titre, similarite: v.similarite }));
  }

  const justificationGlobale = typeof p.justificationGlobale === 'string' && p.justificationGlobale.trim()
    ? p.justificationGlobale
    : (voisins && voisins.length
      ? `Estimation basee sur ${voisins.length} dossier(s) cloture(s) similaire(s).`
      : 'Aucun dossier cloture similaire disponible.');

  return { dureeEstimee, probabiliteSucces, avocatRecommande, documentsSuggere, planningSuggere, justificationGlobale, sources };
}

module.exports = { predictWithRag };
