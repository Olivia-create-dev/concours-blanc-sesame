"use server";

import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { classementDuConcours } from "@/lib/resultats";
import { finDesSessions } from "@/lib/verrou";

// Crée un concours en brouillon en reprenant le précédent : épreuves, coefficients et horaires ; aucun élève inscrit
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

// Clôture : notes et rangs définitifs enregistrés dans les tables de résultats, concours verrouillé
export async function cloreConcours(formData: FormData): Promise<{ erreur?: string }> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));

  // Pas de clôture tant qu'une session (rattrapage compris) n'est pas terminée
  const fin = await finDesSessions(concoursId);
  if (fin && fin.getTime() > Date.now()) {
    return { erreur: "Clôture impossible : des élèves doivent encore composer (session de rattrapage en cours ou à venir)." };
  }

  const { notes, parEcole, nbClasses } = await classementDuConcours(concoursId);
  const inscrits = (await pool.query("SELECT eleve_id FROM inscriptions WHERE concours_id = $1", [concoursId]))
    .rows.map((r) => r.eleve_id as number);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM resultats_notes WHERE concours_id = $1", [concoursId]);
    await client.query("DELETE FROM resultats_ecoles WHERE concours_id = $1", [concoursId]);

    // Notes définitives de chaque copie rendue
    for (const [eleveId, notesEleve] of notes) {
      for (const [matiereId, note] of notesEleve) {
        await client.query(
          "INSERT INTO resultats_notes (concours_id, eleve_id, matiere_id, note) VALUES ($1, $2, $3, $4)",
          [concoursId, eleveId, matiereId, note]
        );
      }
    }

    // Moyenne et rang définitifs par école ; un élève sans toutes ses notes est « non classé »
    for (const [ecoleId, ecole] of parEcole) {
      for (const eleveId of inscrits) {
        const classe = ecole.moyennes.has(eleveId);
        await client.query(
          "INSERT INTO resultats_ecoles (concours_id, eleve_id, ecole_id, moyenne, rang, statut) VALUES ($1, $2, $3, $4, $5, $6)",
          [concoursId, eleveId, ecoleId, ecole.moyennes.get(eleveId) ?? null, ecole.rangs.get(eleveId) ?? null, classe ? "classe" : "non_classe"]
        );
      }
    }

    await client.query("UPDATE concours SET statut = 'clos', clos_le = now() WHERE id = $1", [concoursId]);
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, 'cloture_concours', 'Concours clos', $3)",
      [session.userId, concoursId, `${nbClasses} élèves classés, ${inscrits.length - nbClasses} non classés`]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  revalidatePath(`/equipe/concours/${concoursId}`);
  return {};
}

// Réouverture : les résultats redeviennent provisoires, et les modifications sont de nouveau possibles
export async function rouvrirConcours(formData: FormData) {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));

  // clos_le est conservé : il rappelle que le corrigé a déjà été publié
  await pool.query("UPDATE concours SET statut = 'publie' WHERE id = $1 AND statut = 'clos'", [concoursId]);
  await pool.query("DELETE FROM resultats_notes WHERE concours_id = $1", [concoursId]);
  await pool.query("DELETE FROM resultats_ecoles WHERE concours_id = $1", [concoursId]);
  await pool.query(
    "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'reouverture_concours', 'Concours rouvert', 'clos', 'publié')",
    [session.userId, concoursId]
  );
  revalidatePath(`/equipe/concours/${concoursId}`);
}

// Publication : le concours devient visible par les élèves inscrits, seulement s'il est complet
export async function publierConcours(formData: FormData): Promise<{ erreurs?: string[] }> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));

  const concours = (await pool.query("SELECT statut FROM concours WHERE id = $1", [concoursId])).rows[0];
  if (concours?.statut !== "brouillon") return { erreurs: ["Ce concours est déjà publié."] };

  // Chaque épreuve : sujet complet, corrigé complet, horaire de la session principale encore à venir
  const epreuves = (await pool.query(
    `SELECT m.nom, e.nb_questions,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id) AS nb_questions_validees,
            (SELECT COUNT(*) FROM questions q WHERE q.epreuve_id = e.id AND q.bonne_reponse IS NOT NULL) AS nb_corrigees,
            (SELECT cr.debut FROM creneaux cr WHERE cr.epreuve_id = e.id AND cr.session = 'principale') AS debut, e.duree_min
     FROM epreuves e JOIN matieres m ON m.id = e.matiere_id
     WHERE e.concours_id = $1 ORDER BY m.ordre`,
    [concoursId]
  )).rows;

  const erreurs: string[] = [];
  for (const e of epreuves) {
    if (Number(e.nb_questions_validees) !== e.nb_questions) erreurs.push(`${e.nom} : sujet incomplet.`);
    else if (Number(e.nb_corrigees) !== e.nb_questions) erreurs.push(`${e.nom} : corrigé manquant.`);
    if (!e.debut || new Date(e.debut).getTime() <= Date.now()) erreurs.push(`${e.nom} : l'horaire de la session principale doit être à venir.`);
  }
  // Les épreuves s'enchaînent dans l'ordre du concours, sans se chevaucher
  for (let i = 1; i < epreuves.length; i++) {
    const prec = epreuves[i - 1];
    const finPrec = prec.debut ? new Date(prec.debut).getTime() + prec.duree_min * 60_000 : 0;
    if (epreuves[i].debut && new Date(epreuves[i].debut).getTime() < finPrec) {
      erreurs.push(`${epreuves[i].nom} commence avant la fin de ${prec.nom}.`);
    }
  }
  const inscrits = Number((await pool.query("SELECT COUNT(*) AS n FROM inscriptions WHERE concours_id = $1", [concoursId])).rows[0].n);
  if (inscrits === 0) erreurs.push("Aucun élève inscrit.");
  if (erreurs.length) return { erreurs };

  await pool.query("UPDATE concours SET statut = 'publie' WHERE id = $1 AND statut = 'brouillon'", [concoursId]);
  await pool.query(
    "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'publication_concours', 'Concours publié', 'brouillon', $3)",
    [session.userId, concoursId, `publié pour ${inscrits} élèves`]
  );
  revalidatePath(`/equipe/concours/${concoursId}`);
  return {};
}

// Suppression d'un concours resté en brouillon : tout ce qui lui appartient disparaît avec lui
export async function supprimerConcours(formData: FormData): Promise<{ erreur?: string }> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));

  const concours = (await pool.query("SELECT nom, statut FROM concours WHERE id = $1", [concoursId])).rows[0];
  if (!concours) return { erreur: "Concours introuvable." };
  if (concours.statut !== "brouillon") return { erreur: "Seul un concours en brouillon peut être supprimé." };

  // Épreuves, questions, imports, horaires, inscriptions, coefficients et journal du concours partent en cascade
  await pool.query("DELETE FROM concours WHERE id = $1", [concoursId]);
  // La trace de la suppression reste dans le journal général (sans concours rattaché)
  await pool.query(
    "INSERT INTO journal (user_id, action, cible, valeur_avant) VALUES ($1, 'suppression_concours', $2, 'brouillon')",
    [session.userId, concours.nom]
  );
  redirect("/equipe");
}

// Renomme un concours (sauf s'il est clos) et garde l'ancien nom dans le journal
export async function renommerConcours(_etat: { erreur?: string; ok?: boolean } | undefined, formData: FormData): Promise<{ erreur?: string; ok?: boolean }> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));
  const nom = String(formData.get("nom") ?? "").trim();
  if (nom.length < 3 || nom.length > 120) return { erreur: "Le nom doit faire entre 3 et 120 caractères." };

  const avant = (await pool.query("SELECT nom, statut FROM concours WHERE id = $1", [concoursId])).rows[0];
  if (!avant) return { erreur: "Concours introuvable." };
  if (avant.statut === "clos") return { erreur: "Concours clos : rouvrez-le pour le renommer." };
  if (avant.nom === nom) return { ok: true };

  await pool.query("UPDATE concours SET nom = $2 WHERE id = $1", [concoursId, nom]);
  await pool.query(
    "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'renommage_concours', 'Nom du concours', $3, $4)",
    [session.userId, concoursId, avant.nom, nom]
  );
  revalidatePath(`/equipe/concours/${concoursId}`);
  return { ok: true };
}
