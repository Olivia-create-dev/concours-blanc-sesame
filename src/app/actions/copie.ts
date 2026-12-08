"use server";

import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";

export type Choix = "A" | "B" | "C" | "D";
export type ResultatEnregistrement = { ok: true } | { ok: false; erreur: string };

// Retrouve la copie si elle appartient à l'élève connecté et si le temps n'est pas écoulé
async function copieOuverte(copieId: number) {
  const session = await getSession();
  if (!session || session.role !== "eleve") return null;

  // 5 secondes de tolérance pour le temps de transmission du dernier clic
  const res = await pool.query(
    `SELECT cp.id, cp.epreuve_id
     FROM copies cp
     JOIN creneaux cr ON cr.id = cp.creneau_id
     JOIN epreuves e ON e.id = cp.epreuve_id
     WHERE cp.id = $1 AND cp.eleve_id = $2 AND cp.rendue_le IS NULL
       AND now() < cr.debut + e.duree_min * interval '1 minute' + interval '5 seconds'`,
    [copieId, session.userId]
  );
  return res.rows[0] ?? null;
}

// Enregistre (ou efface, si choix vaut null) la réponse à une question
export async function enregistrerReponse(
  copieId: number,
  questionId: number,
  choix: Choix | null
): Promise<ResultatEnregistrement> {
  if (choix !== null && !["A", "B", "C", "D"].includes(choix)) {
    return { ok: false, erreur: "Réponse invalide." };
  }

  const copie = await copieOuverte(copieId);
  if (!copie) {
    return { ok: false, erreur: "Temps écoulé ou copie déjà rendue : réponse non enregistrée." };
  }

  // La question doit appartenir à l'épreuve de la copie
  await pool.query(
    `INSERT INTO reponses (copie_id, question_id, choix)
     SELECT $1, q.id, $3 FROM questions q WHERE q.id = $2 AND q.epreuve_id = $4
     ON CONFLICT (copie_id, question_id) DO UPDATE SET choix = EXCLUDED.choix, enregistree_le = now()`,
    [copieId, questionId, choix, copie.epreuve_id]
  );
  return { ok: true };
}

// Rend la copie : par l'élève (manuel) ou à la fin du chrono (auto)
export async function rendreCopie(copieId: number, mode: "manuel" | "auto") {
  const session = await getSession();
  if (!session || session.role !== "eleve") redirect("/connexion");

  // L'heure de rendu ne dépasse jamais l'heure de fin
  await pool.query(
    `UPDATE copies cp
     SET rendue_le = LEAST(now(), cr.debut + e.duree_min * interval '1 minute'), mode_rendu = $3
     FROM creneaux cr, epreuves e
     WHERE cp.creneau_id = cr.id AND cp.epreuve_id = e.id
       AND cp.id = $1 AND cp.eleve_id = $2 AND cp.rendue_le IS NULL`,
    [copieId, session.userId, mode]
  );
  redirect("/eleve");
}
