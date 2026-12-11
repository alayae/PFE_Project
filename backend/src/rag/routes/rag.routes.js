const express = require('express');
const router = express.Router();
const ragController = require('../controllers/ragController');
const { auth, authorize } = require('../../middleware/auth');

/**
 * @swagger
 * tags:
 *   name: RAG
 *   description: Recherche sémantique + Prédiction RAG+LLM (Groq)
 */

/**
 * @swagger
 * /api/rag/similar:
 *   post:
 *     summary: Trouver des dossiers similaires
 *     tags: [RAG]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - titre
 *               - description
 *             properties:
 *               titre:
 *                 type: string
 *               description:
 *                 type: string
 *               typeAffaire:
 *                 type: string
 *               limit:
 *                 type: number
 *                 default: 10
 *     responses:
 *       200:
 *         description: Liste des dossiers similaires
 */
router.post('/similar', auth, ragController.findSimilar);

/**
 * @swagger
 * /api/rag/similar/{dossierId}:
 *   get:
 *     summary: Trouver des dossiers similaires à un dossier existant
 *     tags: [RAG]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: dossierId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Liste des dossiers similaires
 */
router.get('/similar/:dossierId', auth, ragController.findSimilarByDossier);

/**
 * @swagger
 * /api/rag/predict:
 *   post:
 *     summary: Prédiction RAG + LLM (Groq) basée uniquement sur les dossiers clôturés similaires
 *     tags: [RAG]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - titre
 *               - description
 *             properties:
 *               titre:
 *                 type: string
 *               description:
 *                 type: string
 *               typeAffaire:
 *                 type: string
 *               priorite:
 *                 type: number
 *                 default: 3
 *     responses:
 *       200:
 *         description: Prédiction structurée + voisins RAG
 */
router.post('/predict', auth, ragController.predictWithRag);

/**
 * @swagger
 * /api/rag/reindex:
 *   post:
 *     summary: Réindexer un dossier (admin)
 *     tags: [RAG]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - dossierId
 *             properties:
 *               dossierId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Réindexation effectuée
 */
router.post('/reindex', auth, authorize('admin'), ragController.reindexOne);

/**
 * @swagger
 * /api/rag/backfill:
 *   post:
 *     summary: Backfill des embeddings (admin)
 *     tags: [RAG]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               statut:
 *                 type: string
 *     responses:
 *       200:
 *         description: Backfill terminé
 */
router.post('/backfill', auth, authorize('admin'), ragController.backfill);

module.exports = router;
