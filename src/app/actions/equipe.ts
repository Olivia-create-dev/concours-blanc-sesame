"use server";

import { revalidatePath } from "next/cache";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { concoursClos, dejaPublie } from "@/lib/verrou";

export type EtatFormulaire = { ok?: boolean; message?: string } | undefined;

// Modifie l'heure de début d'un créneau, saisie à l'heure de Paris, et le note dans le journal
export async function modifierCreneau(_etat: EtatFormulaire, formData: FormData): Promise<EtatFormulaire> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { ok: false, message: "Accès réservé à l'équipe." };

  const creneauId = Number(formData.get("creneauId"));
  const debut = String(formData.get("debut") ?? ""); // format du champ : 2026-12-09T15:00
  if (!creneauId || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(debut)) {
    return { ok: false, message: "Date ou heure invalide." };
  }

  // Interdit si des élèves ont déjà composé sur ce créneau
  const copies = await pool.query("SELECT COUNT(*) AS n FROM copies WHERE creneau_id = $1", [creneauId]);
  if (Number(copies.rows[0].n) > 0) {
    return { ok: false, message: "Des élèves ont déjà composé sur ce créneau : horaire verrouillé." };
  }

  const avant = await pool.query(
    `SELECT cr.debut, cr.session, m.nom AS matiere, e.concours_id
     FROM creneaux cr JOIN epreuves e ON e.id = cr.epreuve_id JOIN matieres m ON m.id = e.matiere_id
     WHERE cr.id = $1`,
    [creneauId]
  );
  if (!avant.rows[0]) return { ok: false, message: "Créneau introuvable." };
  if (await dejaPublie(avant.rows[0].concours_id)) {
    return { ok: false, message: "Corrigé déjà publié : les horaires ne peuvent plus être modifiés." };
  }

  // La saisie est une heure de Paris : PostgreSQL la convertit en date avec fuseau
  const apres = await pool.query(
    "UPDATE creneaux SET debut = ($2::timestamp AT TIME ZONE 'Europe/Paris') WHERE id = $1 RETURNING debut",
    [creneauId, debut]
  );

  const c = avant.rows[0];
  await pool.query(
    "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'modification_horaire', $3, $4, $5)",
    [session.userId, c.concours_id, `${c.matiere} (session ${c.session})`, new Date(c.debut).toISOString(), new Date(apres.rows[0].debut).toISOString()]
  );

  revalidatePath(`/equipe/concours/${c.concours_id}`);
  return { ok: true, message: "Horaire enregistré." };
}

// Inscrit un ou plusieurs élèves absents à la session de rattrapage, avec une ligne de journal par élève
export async function inscrireRattrapage(formData: FormData) {
  const session = await getSession();
  if (!session || session.role !== "admin") return;

  const concoursId = Number(formData.get("concoursId"));
  const eleveIds = formData.getAll("eleveId").map(Number).filter(Boolean);
  if (eleveIds.length === 0 || (await dejaPublie(concoursId))) return;

  const res = await pool.query(
    `UPDATE inscriptions i SET session = 'rattrapage'
     FROM users u
     WHERE u.id = i.eleve_id AND i.concours_id = $1 AND i.eleve_id = ANY($2::int[]) AND i.session = 'principale'
     RETURNING u.prenom, u.nom`,
    [concoursId, eleveIds]
  );

  for (const eleve of res.rows) {
    await pool.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'inscription_rattrapage', $3, 'principale', 'rattrapage')",
      [session.userId, concoursId, `${eleve.prenom} ${eleve.nom}`]
    );
  }
  // Inscription individuelle : le bouton affiche « ✅ Inscrit » quelques secondes, puis recharge lui-même la page
  if (!formData.get("differer")) revalidatePath(`/equipe/concours/${concoursId}`);
}

// Enregistre les coefficients du concours (un par école et par matière), avec une ligne de journal par changement
export async function modifierCoefficients(_etat: EtatFormulaire, formData: FormData): Promise<EtatFormulaire> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { ok: false, message: "Accès réservé à l'équipe." };
  const concoursId = Number(formData.get("concoursId"));
  if (await concoursClos(concoursId)) return { ok: false, message: "Concours clos : rouvrez-le pour modifier les coefficients." };

  const actuels = (await pool.query(
    `SELECT co.ecole_id, co.matiere_id, co.coef, ec.nom AS ecole, m.nom AS matiere
     FROM coefficients co JOIN ecoles ec ON ec.id = co.ecole_id JOIN matieres m ON m.id = co.matiere_id
     WHERE co.concours_id = $1`,
    [concoursId]
  )).rows;

  // Vérifie toutes les valeurs avant d'enregistrer quoi que ce soit
  const changements: { ecoleId: number; matiereId: number; avant: number; apres: number; cible: string }[] = [];
  for (const c of actuels) {
    const valeur = Number(formData.get(`c_${c.ecole_id}_${c.matiere_id}`));
    if (!Number.isInteger(valeur) || valeur < 0 || valeur > 50) {
      return { ok: false, message: `${c.ecole}, ${c.matiere} : coefficient entier entre 0 et 50 attendu.` };
    }
    if (valeur !== c.coef) changements.push({ ecoleId: c.ecole_id, matiereId: c.matiere_id, avant: c.coef, apres: valeur, cible: `${c.ecole}, ${c.matiere}` });
  }
  if (changements.length === 0) return { ok: true, message: "Aucune modification." };

  for (const ch of changements) {
    await pool.query(
      "UPDATE coefficients SET coef = $4 WHERE concours_id = $1 AND ecole_id = $2 AND matiere_id = $3",
      [concoursId, ch.ecoleId, ch.matiereId, ch.apres]
    );
    await pool.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'modification_coefficient', $3, $4, $5)",
      [session.userId, concoursId, ch.cible, String(ch.avant), String(ch.apres)]
    );
  }
  revalidatePath(`/equipe/concours/${concoursId}`);
  return { ok: true, message: `${changements.length} coefficient${changements.length > 1 ? "s" : ""} modifié${changements.length > 1 ? "s" : ""} : moyennes et rangs recalculés.` };
}
