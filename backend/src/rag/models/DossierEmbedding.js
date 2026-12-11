const mongoose = require('mongoose');

const dossierEmbeddingSchema = new mongoose.Schema({
  dossierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dossier', required: true, unique: true, index: true },
  texteSource: { type: String },
  texteHash: { type: String, index: true },
  embedding: { type: [Number], required: true },
  typeAffaire: { type: String, index: true },
  modele: { type: String },
  dims: { type: Number },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

dossierEmbeddingSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

module.exports = mongoose.model('DossierEmbedding', dossierEmbeddingSchema);
