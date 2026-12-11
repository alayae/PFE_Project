import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface RagPredictPayload {
  titre: string;
  description: string;
  typeAffaire?: string;
  priorite?: number;
}

export interface RagVoisin {
  dossierId: string;
  numero: string;
  titre: string;
  typeAffaire: string;
  similarite: number;
  scoreVectoriel?: number;
  scoreLexical?: number;
  dureeReelleJours?: number | null;
  issue?: string | null;
  avocat?: string | null;
  avocatId?: string | null;
  nbDocuments?: number;
  dateCloture?: string | Date | null;
}

export interface RagAvocatDuType {
  avocatId: string;
  nomComplet: string;
  nbDossiersClotures: number;
  nbGagnes: number;
  nbPerdus: number;
  nbTransaction: number;
  tauxGagne: number | null;
  dureeMoyenneJours: number | null;
}

export interface RagStats {
  count: number;
  dureeMoyenneJours: number | null;
  tauxReussite: number | null;
  echantillonDuree: number;
  echantillonIssue: number;
  avocatFrequent: string | null;
  avocatsDuType?: RagAvocatDuType[];
  crossType?: boolean;
}

export interface RagPredictionResult {
  dureeEstimee: { jours: number | null; mois: number | null; fourchetteMin: number | null; fourchetteMax: number | null; confiance: number };
  probabiliteSucces: { taux: number | null; confiance: number; argument: string };
  avocatRecommande: { nom: string | null; avocatId?: string | null; justification: string; stats?: any };
  documentsSuggere: string[];
  planningSuggere: Array<{ ordre: number; etape: string; delaiJours: number | null }>;
  justificationGlobale: string;
  sources: Array<{ numero: string; titre: string; similarite: number }>;
}

export interface RagPredictResponse {
  success: boolean;
  data: {
    input: RagPredictPayload;
    rag: { voisins: RagVoisin[]; stats: RagStats; mode: string };
    prediction: RagPredictionResult;
    llm: { provider: string; model: string };
  };
}

@Injectable({
  providedIn: 'root'
})
export class RagService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/api/rag`;

  predict(data: RagPredictPayload): Observable<RagPredictResponse> {
    return this.http.post<RagPredictResponse>(`${this.apiUrl}/predict`, data);
  }

  findSimilar(data: { titre: string; description: string; typeAffaire?: string; limit?: number }): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/similar`, data);
  }
}
