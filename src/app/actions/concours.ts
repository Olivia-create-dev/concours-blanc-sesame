"use server";

import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { classementDuConcours } from "@/lib/resultats";
import { finDesSessions } from "@/lib/verrou";

// Les 6 matières de base du SESAME, avec les durées, nombres de questions et coefficients du cas pratique
const MATIERES_DE_BASE = [
  { nom: "Compétences digitales", duree: 20, questions: 20 },
  { nom: "Enjeux contemporains", duree: 30, questions: 40 },
  { nom: "Mathématiques", duree: 40, questions: 20 },
  { nom: "Français", duree: 30, questions: 40 },
  { nom: "Anglais", duree: 30, questions: 40 },
  { nom: "Analyse documentaire", duree: 120, questions: 20 },
];
const COEFS_DE_BASE: Record<string, number[]> = {
  "BBA ESSEC": [5, 5, 14, 7, 7, 10],
  "BBA emlyon": [4, 6, 10, 7, 9, 9],
  "BBA SKEMA": [5, 10, 5, 5, 10, 10],
  "BBA NEOMA": [6, 8, 10, 8, 15, 8],
};

// Matière d'après son libellé : celle qui existe déjà, sinon une nouvelle
async function matiereParNom(client: PoolClient, nom: string): Promise<number> {
  const existante = (await client.query("SELECT id FROM matieres WHERE lower(nom) = lower($1)", [nom])).rows[0];
  if (existante) return existante.id;
  return (await client.query(
    "INSERT INTO matieres (nom, ordre) VALUES ($1, (SELECT COALESCE(MAX(ordre), 0) + 1 FROM matieres)) RETURNING id",
    [nom]
  )).rows[0].id;
}

// Crée un concours en brouillon avec les 6 matières de base ; horaires repris du précédent, aucun élève inscrit
// Écart minimal entre deux épreuves d'une même session
const ECART_EPREUVES_MS = 30 * 60_000;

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

    // Épreuves et coefficients de base, sans questions (elles viendront de l'import)
    const ecoles = (await client.query("SELECT id, nom FROM ecoles WHERE actif")).rows;
    for (const [i, m] of MATIERES_DE_BASE.entries()) {
      const matiereId = await matiereParNom(client, m.nom);
      await client.query(
        "INSERT INTO epreuves (concours_id, matiere_id, ordre, duree_min, nb_questions) VALUES ($1, $2, $3, $4, $5)",
        [nouveauId, matiereId, i + 1, m.duree, m.questions]
      );
      for (const e of ecoles) {
        await client.query(
          "INSERT INTO coefficients (concours_id, ecole_id, matiere_id, coef) VALUES ($1, $2, $3, $4)",
          [nouveauId, e.id, matiereId, COEFS_DE_BASE[e.nom]?.[i] ?? 1]
        );
      }
    }

    // Créneaux : mêmes heures que le concours précédent, dans 7 jours (principale) et 14 jours (rattrapage)
    if (precedent) {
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
    }
    // Une matière absente du concours précédent reçoit un horaire provisoire, après la dernière épreuve
    for (const ep of (await client.query("SELECT id FROM epreuves WHERE concours_id = $1 ORDER BY ordre", [nouveauId])).rows) {
      for (const s of ["principale", "rattrapage"]) {
        await client.query(
          `INSERT INTO creneaux (epreuve_id, session, debut)
           SELECT $1::int, $2::varchar, COALESCE(MAX(cr.debut + e.duree_min * interval '1 minute' + interval '30 minutes'),
                                   date_trunc('day', now()) + CASE $2::varchar WHEN 'principale' THEN interval '7 days 9 hours' ELSE interval '14 days 9 hours' END)
           FROM creneaux cr JOIN epreuves e ON e.id = cr.epreuve_id
           WHERE e.concours_id = $3::int AND cr.session = $2::varchar
           ON CONFLICT (epreuve_id, session) DO NOTHING`,
          [ep.id, s, nouveauId]
        );
      }
    }

    // Aucun chevauchement au départ : chaque épreuve commence au moins 30 min après la fin de la précédente
    for (const s of ["principale", "rattrapage"]) {
      const creneaux = (await client.query(
        `SELECT cr.id, cr.debut, e.duree_min FROM creneaux cr JOIN epreuves e ON e.id = cr.epreuve_id
         WHERE e.concours_id = $1::int AND cr.session = $2::varchar ORDER BY e.ordre`,
        [nouveauId, s]
      )).rows;
      let finPrecedente: number | null = null;
      for (const c of creneaux) {
        let debut = new Date(c.debut).getTime();
        if (finPrecedente !== null && debut < finPrecedente + ECART_EPREUVES_MS) {
          debut = finPrecedente + ECART_EPREUVES_MS;
          await client.query("UPDATE creneaux SET debut = $1 WHERE id = $2", [new Date(debut), c.id]);
        }
        finPrecedente = debut + c.duree_min * 60_000;
      }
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
     WHERE e.concours_id = $1 ORDER BY e.ordre`,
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

export type EtatMatiere = { ok?: boolean; message?: string } | undefined;

// Paramètres d'une matière saisis par l'équipe : libellé, durée et nombre de questions
function lireMatiere(formData: FormData) {
  const nom = String(formData.get("nom") ?? "").trim();
  const duree = Number(formData.get("duree"));
  const nbQuestions = Number(formData.get("nbQuestions"));
  if (nom.length < 2 || nom.length > 100) return { erreur: "Le libellé doit faire entre 2 et 100 caractères." };
  if (!Number.isInteger(duree) || duree < 1 || duree > 600) return { erreur: "Durée : un nombre entier de minutes entre 1 et 600." };
  if (!Number.isInteger(nbQuestions) || nbQuestions < 1 || nbQuestions > 200) return { erreur: "Nombre de questions : un entier entre 1 et 200." };
  return { nom, duree, nbQuestions };
}

// Les matières ne se modifient que sur un brouillon : une fois publié, plus rien ne bouge
async function brouillonOuErreur(concoursId: number) {
  const c = (await pool.query("SELECT statut FROM concours WHERE id = $1", [concoursId])).rows[0];
  if (!c) return "Concours introuvable.";
  if (c.statut !== "brouillon") return "Concours publié : les matières ne peuvent plus être modifiées.";
  return null;
}

// Ajoute une matière au concours : libellé, durée, nombre de questions, coefficient par école ; elle passe en dernier
export async function ajouterMatiere(_etat: EtatMatiere, formData: FormData): Promise<EtatMatiere> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));
  const refus = await brouillonOuErreur(concoursId);
  if (refus) return { ok: false, message: refus };

  const m = lireMatiere(formData);
  if ("erreur" in m) return { ok: false, message: m.erreur };
  const ecoles = (await pool.query("SELECT id, nom FROM ecoles WHERE actif ORDER BY id")).rows;
  const coefs: { ecoleId: number; coef: number }[] = [];
  for (const e of ecoles) {
    const coef = Number(formData.get(`coef_${e.id}`));
    if (!Number.isInteger(coef) || coef < 0 || coef > 50) return { ok: false, message: `${e.nom} : coefficient entier entre 0 et 50 attendu.` };
    coefs.push({ ecoleId: e.id, coef });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const matiere = { id: await matiereParNom(client, m.nom) };
    const deja = await client.query("SELECT 1 FROM epreuves WHERE concours_id = $1 AND matiere_id = $2", [concoursId, matiere.id]);
    if (deja.rowCount) {
      await client.query("ROLLBACK");
      return { ok: false, message: "Cette matière fait déjà partie du concours." };
    }
    const epreuve = (await client.query(
      `INSERT INTO epreuves (concours_id, matiere_id, ordre, duree_min, nb_questions)
       VALUES ($1, $2, (SELECT COALESCE(MAX(ordre), 0) + 1 FROM epreuves WHERE concours_id = $1), $3, $4) RETURNING id`,
      [concoursId, matiere.id, m.duree, m.nbQuestions]
    )).rows[0];
    // Horaires par défaut : juste après la dernière épreuve de chaque session, à ajuster ensuite
    for (const s of ["principale", "rattrapage"]) {
      await client.query(
        `INSERT INTO creneaux (epreuve_id, session, debut)
         SELECT $1::int, $2::varchar, COALESCE(MAX(cr.debut + e.duree_min * interval '1 minute' + interval '30 minutes'), date_trunc('minute', now()) + interval '7 days')
         FROM creneaux cr JOIN epreuves e ON e.id = cr.epreuve_id
         WHERE e.concours_id = $3::int AND cr.session = $2::varchar AND e.id <> $1::int`,
        [epreuve.id, s, concoursId]
      );
    }
    for (const c of coefs) {
      await client.query(
        "INSERT INTO coefficients (concours_id, ecole_id, matiere_id, coef) VALUES ($1, $2, $3, $4)",
        [concoursId, c.ecoleId, matiere.id, c.coef]
      );
    }
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, 'ajout_matiere', $3, $4)",
      [session.userId, concoursId, m.nom, `${m.duree} min, ${m.nbQuestions} questions, coefficients ${coefs.map((c) => c.coef).join(" / ")}`]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return { ok: false, message: "Erreur pendant l'enregistrement : rien n'a été modifié." };
  } finally {
    client.release();
  }
  revalidatePath(`/equipe/concours/${concoursId}`);
  return { ok: true, message: `${m.nom} ajoutée en dernière position. Réglez son horaire, puis importez son sujet et son corrigé.` };
}

// Modifie le libellé, la durée ou le nombre de questions d'une matière du concours
export async function modifierMatiere(_etat: EtatMatiere, formData: FormData): Promise<EtatMatiere> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));
  const epreuveId = Number(formData.get("epreuveId"));
  const refus = await brouillonOuErreur(concoursId);
  if (refus) return { ok: false, message: refus };
  const m = lireMatiere(formData);
  if ("erreur" in m) return { ok: false, message: m.erreur };

  const avant = (await pool.query(
    `SELECT e.matiere_id, e.duree_min, e.nb_questions, ma.nom FROM epreuves e JOIN matieres ma ON ma.id = e.matiere_id
     WHERE e.id = $1 AND e.concours_id = $2`,
    [epreuveId, concoursId]
  )).rows[0];
  if (!avant) return { ok: false, message: "Matière introuvable dans ce concours." };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE epreuves SET duree_min = $2, nb_questions = $3 WHERE id = $1", [epreuveId, m.duree, m.nbQuestions]);

    // Renommage propre à ce concours : les autres concours gardent leur libellé
    if (m.nom !== avant.nom) {
      const autres = await client.query("SELECT 1 FROM epreuves WHERE matiere_id = $1 AND concours_id <> $2", [avant.matiere_id, concoursId]);
      const homonyme = (await client.query("SELECT id FROM matieres WHERE lower(nom) = lower($1) AND id <> $2", [m.nom, avant.matiere_id])).rows[0];
      if (!autres.rowCount && !homonyme) {
        await client.query("UPDATE matieres SET nom = $2 WHERE id = $1", [avant.matiere_id, m.nom]);
      } else {
        const nouvelleId = await matiereParNom(client, m.nom);
        const dejaLa = await client.query("SELECT 1 FROM epreuves WHERE concours_id = $1 AND matiere_id = $2", [concoursId, nouvelleId]);
        if (dejaLa.rowCount) throw new Error("libelle_pris");
        await client.query("UPDATE epreuves SET matiere_id = $2 WHERE id = $1", [epreuveId, nouvelleId]);
        await client.query("UPDATE coefficients SET matiere_id = $3 WHERE concours_id = $1 AND matiere_id = $2", [concoursId, avant.matiere_id, nouvelleId]);
      }
    }
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'modification_matiere', $3, $4, $5)",
      [session.userId, concoursId, m.nom, `${avant.nom}, ${avant.duree_min} min, ${avant.nb_questions} questions`, `${m.nom}, ${m.duree} min, ${m.nbQuestions} questions`]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    if (err instanceof Error && err.message === "libelle_pris") return { ok: false, message: "Ce libellé est déjà utilisé par une autre matière de ce concours." };
    console.error(err);
    return { ok: false, message: "Erreur pendant l'enregistrement : rien n'a été modifié." };
  } finally {
    client.release();
  }
  revalidatePath(`/equipe/concours/${concoursId}`);
  return { ok: true, message: "Matière modifiée." };
}

// Retire une matière du concours, avec son sujet, son corrigé, ses horaires et ses coefficients
export async function supprimerMatiere(formData: FormData): Promise<{ erreur?: string }> {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/connexion");
  const concoursId = Number(formData.get("concoursId"));
  const epreuveId = Number(formData.get("epreuveId"));
  const refus = await brouillonOuErreur(concoursId);
  if (refus) return { erreur: refus };

  const nb = Number((await pool.query("SELECT COUNT(*) AS n FROM epreuves WHERE concours_id = $1", [concoursId])).rows[0].n);
  if (nb <= 1) return { erreur: "Un concours garde au moins une matière." };
  const ep = (await pool.query(
    "SELECT e.matiere_id, m.nom FROM epreuves e JOIN matieres m ON m.id = e.matiere_id WHERE e.id = $1 AND e.concours_id = $2",
    [epreuveId, concoursId]
  )).rows[0];
  if (!ep) return { erreur: "Matière introuvable dans ce concours." };

  // Questions, imports, horaires partent avec l'épreuve ; les coefficients sont retirés à part
  await pool.query("DELETE FROM coefficients WHERE concours_id = $1 AND matiere_id = $2", [concoursId, ep.matiere_id]);
  await pool.query("DELETE FROM epreuves WHERE id = $1", [epreuveId]);
  await pool.query(
    "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant) VALUES ($1, $2, 'suppression_matiere', $3, 'dans le concours')",
    [session.userId, concoursId, ep.nom]
  );
  revalidatePath(`/equipe/concours/${concoursId}`);
  return {};
}
