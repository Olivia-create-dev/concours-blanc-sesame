"use server";

import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { concoursClos, dejaPublie, inscriptionsFermees } from "@/lib/verrou";
import { extraireTextePdf } from "@/lib/ia";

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
  // Concours publié : une épreuve déjà commencée garde son horaire
  const statut = (await pool.query("SELECT statut FROM concours WHERE id = $1", [avant.rows[0].concours_id])).rows[0]?.statut;
  if (statut !== "brouillon" && new Date(avant.rows[0].debut).getTime() <= Date.now()) {
    return { ok: false, message: "Cette épreuve a déjà commencé : horaire verrouillé." };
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

export type EtatAjoutEleve = { ok?: boolean; message?: string; code?: string } | undefined;

// Code d'accès lisible, sans les caractères faciles à confondre (0/O, 1/I/L)
function nouveauCode() {
  const lettres = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return "SESAME-" + Array.from({ length: 6 }, () => lettres[randomInt(lettres.length)]).join("");
}

// Ajoute un élève au concours avec un nouveau code d'accès ; un élève déjà connu reçoit simplement un nouveau code
export async function ajouterEleve(_etat: EtatAjoutEleve, formData: FormData): Promise<EtatAjoutEleve> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { ok: false, message: "Accès réservé à l'équipe." };

  const concoursId = Number(formData.get("concoursId"));
  const prenom = String(formData.get("prenom") ?? "").trim();
  const nom = String(formData.get("nom") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!prenom || !nom || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: "Renseignez le prénom, le nom et un email valide." };
  }
  const existant = (await pool.query("SELECT id, role, prenom, nom FROM users WHERE email = $1", [email])).rows[0];
  if (existant?.role === "admin") return { ok: false, message: "Cet email appartient à un compte de l'équipe." };

  // Inscriptions closes : seul un élève déjà inscrit peut encore recevoir un nouveau code (code perdu)
  if (await inscriptionsFermees(concoursId)) {
    const inscrit = existant && (await pool.query(
      "SELECT 1 FROM inscriptions WHERE concours_id = $1 AND eleve_id = $2", [concoursId, existant.id]
    )).rowCount;
    if (!inscrit) return { ok: false, message: "Inscriptions closes : la session principale a déjà commencé." };
  }

  // Le code n'est affiché qu'une fois : seule sa version hachée est enregistrée
  const code = nouveauCode();
  const hash = await bcrypt.hash(code, 10);

  const client = await pool.connect();
  let eleve: { id: number; prenom: string; nom: string };
  let dejaInscrit = false;
  try {
    await client.query("BEGIN");
    if (existant) {
      await client.query("UPDATE users SET code_acces_hash = $2 WHERE id = $1", [existant.id, hash]);
      eleve = existant;
    } else {
      eleve = (await client.query(
        "INSERT INTO users (email, nom, prenom, role, code_acces_hash) VALUES ($1, $2, $3, 'eleve', $4) RETURNING id, prenom, nom",
        [email, nom, prenom, hash]
      )).rows[0];
    }
    const inscription = await client.query(
      "INSERT INTO inscriptions (concours_id, eleve_id, session) VALUES ($1, $2, 'principale') ON CONFLICT DO NOTHING",
      [concoursId, eleve.id]
    );
    dejaInscrit = inscription.rowCount === 0;
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, $3, $4, $5)",
      [session.userId, concoursId, existant ? "nouveau_code_eleve" : "ajout_eleve", `${eleve.prenom} ${eleve.nom}`,
        dejaInscrit ? "nouveau code d'accès" : "inscrit en session principale"]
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
  const quoi = !existant ? "ajouté(e) et inscrit(e)" : dejaInscrit ? "déjà inscrit(e) : nouveau code créé" : "déjà connu(e), inscrit(e) avec un nouveau code";
  return { ok: true, message: `${eleve.prenom} ${eleve.nom} ${quoi}.`, code };
}

type Participant = { prenom: string; nom: string; email: string };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Modifie le prénom, le nom ou l'email d'un élève (son compte, donc dans tous ses concours)
export async function modifierEleve(_etat: EtatFormulaire, formData: FormData): Promise<EtatFormulaire> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { ok: false, message: "Accès réservé à l'équipe." };

  const concoursId = Number(formData.get("concoursId"));
  const eleveId = Number(formData.get("eleveId"));
  const apres: Participant = {
    prenom: String(formData.get("prenom") ?? "").trim(),
    nom: String(formData.get("nom") ?? "").trim(),
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
  };
  if (!apres.prenom || !apres.nom || !EMAIL.test(apres.email)) return { ok: false, message: "Prénom, nom et email valide obligatoires." };

  const avant = (await pool.query("SELECT prenom, nom, email FROM users WHERE id = $1 AND role = 'eleve'", [eleveId])).rows[0];
  if (!avant) return { ok: false, message: "Élève introuvable." };
  if (avant.prenom === apres.prenom && avant.nom === apres.nom && avant.email === apres.email) return { ok: true, message: "Aucune modification." };

  const doublon = await pool.query("SELECT 1 FROM users WHERE email = $1 AND id <> $2", [apres.email, eleveId]);
  if (doublon.rowCount) return { ok: false, message: "Cet email est déjà utilisé par un autre compte." };

  await pool.query("UPDATE users SET prenom = $2, nom = $3, email = $4 WHERE id = $1", [eleveId, apres.prenom, apres.nom, apres.email]);
  await pool.query(
    "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant, valeur_apres) VALUES ($1, $2, 'modification_eleve', $3, $4, $5)",
    [session.userId, concoursId, `${apres.prenom} ${apres.nom}`,
      `${avant.prenom} ${avant.nom}, ${avant.email}`, `${apres.prenom} ${apres.nom}, ${apres.email}`]
  );
  revalidatePath(`/equipe/concours/${concoursId}`);
  return { ok: true, message: "Modification enregistrée." };
}

// Retire un élève de ce concours seulement ; refusé s'il y a déjà composé, pour ne pas effacer ses notes
export async function retirerEleve(formData: FormData): Promise<{ erreur?: string }> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { erreur: "Accès réservé à l'équipe." };
  const concoursId = Number(formData.get("concoursId"));
  const eleveId = Number(formData.get("eleveId"));
  if (await concoursClos(concoursId)) return { erreur: "Concours clos : plus aucune modification possible." };

  const copies = await pool.query(
    "SELECT 1 FROM copies cp JOIN epreuves e ON e.id = cp.epreuve_id WHERE e.concours_id = $1 AND cp.eleve_id = $2",
    [concoursId, eleveId]
  );
  if (copies.rowCount) return { erreur: "Cet élève a déjà composé dans ce concours : il ne peut plus en être retiré." };

  const res = await pool.query(
    `DELETE FROM inscriptions i USING users u WHERE u.id = i.eleve_id AND i.concours_id = $1 AND i.eleve_id = $2
     RETURNING u.prenom, u.nom, i.session`,
    [concoursId, eleveId]
  );
  if (res.rows[0]) {
    const r = res.rows[0];
    await pool.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_avant) VALUES ($1, $2, 'retrait_eleve', $3, $4)",
      [session.userId, concoursId, `${r.prenom} ${r.nom}`, `inscrit (session ${r.session})`]
    );
  }
  revalidatePath(`/equipe/concours/${concoursId}`);
  return {};
}

export type LigneListe = Participant & { erreur?: string };

// Lit une liste d'élèves dans un PDF, sans IA : une ligne par élève, avec son email en fin de ligne
export async function lireListeEleves(formData: FormData): Promise<{ lignes?: LigneListe[]; erreur?: string }> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { erreur: "Accès réservé à l'équipe." };
  const fichier = formData.get("fichier");
  if (!(fichier instanceof File) || fichier.type !== "application/pdf") return { erreur: "Choisissez un fichier PDF." };

  const texte = await extraireTextePdf(fichier);
  const lignes: LigneListe[] = [];
  for (const brute of texte.split("\n")) {
    const mots = brute.trim().split(/\s+/);
    const iEmail = mots.findIndex((m) => m.includes("@"));
    if (iEmail === -1) continue; // titre, en-tête du tableau ou ligne vide
    const avant = mots.slice(0, iEmail);
    const email = mots[iEmail].toLowerCase();
    // Premier mot = prénom, la suite = nom ; l'équipe corrige à l'écran les prénoms composés
    lignes.push({ prenom: avant[0] ?? "", nom: avant.slice(1).join(" "), email });
  }
  if (lignes.length === 0) return { erreur: "Aucun élève trouvé : le PDF doit contenir une ligne par élève, avec son email." };
  return { lignes: verifierLignes(lignes) };
}

// Contrôles du code sur chaque ligne : champs remplis, email valide, pas de doublon dans la liste
function verifierLignes(lignes: LigneListe[]): LigneListe[] {
  return lignes.map((l, i) => {
    let erreur: string | undefined;
    if (!l.prenom || !l.nom) erreur = "Prénom ou nom manquant.";
    else if (!EMAIL.test(l.email)) erreur = "Email invalide.";
    else if (lignes.findIndex((x) => x.email === l.email) !== i) erreur = "Email en double dans la liste.";
    return { ...l, erreur };
  });
}

export type ResultatInscription = { prenom: string; nom: string; email: string; statut: string; code?: string };

// Inscrit au concours la liste relue par l'équipe ; seuls les nouveaux élèves reçoivent un code
export async function inscrireEleves(concoursId: number, liste: Participant[]): Promise<{ resultats?: ResultatInscription[]; erreur?: string }> {
  const session = await getSession();
  if (!session || session.role !== "admin") return { erreur: "Accès réservé à l'équipe." };
  if (await inscriptionsFermees(concoursId)) return { erreur: "Inscriptions closes : la session principale a déjà commencé." };

  const lignes = verifierLignes(liste.map((l) => ({
    prenom: l.prenom.trim(), nom: l.nom.trim(), email: l.email.trim().toLowerCase(),
  })));
  const fausse = lignes.find((l) => l.erreur);
  if (fausse) return { erreur: `${fausse.email || "Une ligne"} : ${fausse.erreur} Rien n'a été inscrit.` };

  const resultats: ResultatInscription[] = [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const l of lignes) {
      const existant = (await client.query("SELECT id, role, prenom, nom FROM users WHERE email = $1", [l.email])).rows[0];
      if (existant?.role === "admin") throw new Error(`${l.email} appartient à un compte de l'équipe.`);

      let eleveId = existant?.id as number | undefined;
      let code: string | undefined;
      if (!eleveId) {
        code = nouveauCode();
        eleveId = (await client.query(
          "INSERT INTO users (email, nom, prenom, role, code_acces_hash) VALUES ($1, $2, $3, 'eleve', $4) RETURNING id",
          [l.email, l.nom, l.prenom, await bcrypt.hash(code, 10)]
        )).rows[0].id;
      }
      const ins = await client.query(
        "INSERT INTO inscriptions (concours_id, eleve_id, session) VALUES ($1, $2, 'principale') ON CONFLICT DO NOTHING",
        [concoursId, eleveId]
      );
      const statut = code ? "Nouvel élève, inscrit" : ins.rowCount ? "Déjà connu, inscrit (code inchangé)" : "Déjà inscrit";
      resultats.push({ prenom: existant?.prenom ?? l.prenom, nom: existant?.nom ?? l.nom, email: l.email, statut, code });
    }
    const nbNouveaux = resultats.filter((r) => r.code).length;
    const nbInscrits = resultats.filter((r) => r.statut !== "Déjà inscrit").length;
    await client.query(
      "INSERT INTO journal (user_id, concours_id, action, cible, valeur_apres) VALUES ($1, $2, 'import_eleves', 'Liste d''élèves (PDF)', $3)",
      [session.userId, concoursId, `${nbInscrits} inscrits, dont ${nbNouveaux} nouveaux comptes`]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return { erreur: err instanceof Error && err.message.includes("@") ? `${err.message} Rien n'a été inscrit.` : "Erreur pendant l'enregistrement : rien n'a été inscrit." };
  } finally {
    client.release();
  }
  revalidatePath(`/equipe/concours/${concoursId}`);
  return { resultats };
}
