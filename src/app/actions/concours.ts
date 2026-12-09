"use server";

import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";

// Crée un concours en brouillon en reprenant le précédent : épreuves, coefficients, horaires et élèves
export async function creerConcours() {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");

  const client = await pool.connect();
  let nouveauId: number;
  try {
    await client.query("BEGIN");

    const precedent = (await client.query("SELECT id FROM concours ORDER BY cree_le DESC LIMIT 1")).rows[0];
    const nb = Number((await client.query("SELECT COUNT(*) AS n FROM concours")).rows[0].n);

    const concours = await client.query(
      "INSERT INTO concours (nom, statut) VALUES ($1, 'brouillon') RETURNING id",
      [`Concours blanc SESAME n°${nb + 2}`]
    );
    nouveauId = concours.rows[0].id;

    if (precedent) {
      // Épreuves : mêmes matières, durées et nombres de questions, sans questions (elles viendront de l'import)
      await client.query(
        `INSERT INTO epreuves (concours_id, matiere_id, duree_min, nb_questions, points_bonne, points_mauvaise)
         SELECT $1, matiere_id, duree_min, nb_questions, points_bonne, points_mauvaise FROM epreuves WHERE concours_id = $2`,
        [nouveauId, precedent.id]
      );

      // Créneaux : mêmes heures, dans 7 jours (principale) et 14 jours (rattrapage)
      await client.query(
        `INSERT INTO creneaux (epreuve_id, session, debut)
         SELECT en.id, cr.session,
                ((current_date + CASE cr.session WHEN 'principale' THEN 7 ELSE 14 END)
                 + date_trunc('minute', cr.debut AT TIME ZONE 'Europe/Paris')::time) AT TIME ZONE 'Europe/Paris'
         FROM creneaux cr
         JOIN epreuves ea ON ea.id = cr.epreuve_id AND ea.concours_id = $2
         JOIN epreuves en ON en.matiere_id = ea.matiere_id AND en.concours_id = $1`,
        [nouveauId, precedent.id]
      );

      await client.query(
        `INSERT INTO coefficients (concours_id, ecole_id, matiere_id, coef)
         SELECT $1, ecole_id, matiere_id, coef FROM coefficients WHERE concours_id = $2`,
        [nouveauId, precedent.id]
      );

      // Tous les élèves du concours précédent, en session principale
      await client.query(
        `INSERT INTO inscriptions (concours_id, eleve_id, session)
         SELECT $1, eleve_id, 'principale' FROM inscriptions WHERE concours_id = $2`,
        [nouveauId, precedent.id]
      );
    }

    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible) VALUES ($1, $2, 'creation_concours', 'Concours créé')",
      [session.userId, nouveauId]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  redirect(`/equipe/concours/${nouveauId}`);
}
