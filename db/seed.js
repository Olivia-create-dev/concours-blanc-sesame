// Remplit la base avec les données de démo
// Lancement : node --env-file=.env.local db/seed.js
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const questionsDemo = require("./questions-demo.json");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Écoles et coefficients de l'annexe du cas, dans l'ordre des matières
const ECOLES = [
  { nom: "BBA ESSEC", coefs: [5, 5, 14, 7, 7, 10] },
  { nom: "BBA emlyon", coefs: [4, 6, 10, 7, 9, 9] },
  { nom: "BBA SKEMA", coefs: [5, 10, 5, 5, 10, 10] },
  { nom: "BBA NEOMA", coefs: [6, 8, 10, 8, 15, 8] },
];

// Heure de début de chaque épreuve (session principale), dans l'ordre des matières
const HORAIRES = ["09:00", "09:35", "10:20", "11:15", "13:30", "14:15"];
const DATE_PRINCIPALE = "2026-12-12";
const DATE_RATTRAPAGE = "2026-12-19";

// 15 élèves en session principale, puis 2 retardataires
const ELEVES = [
  ["Emma", "Martin"], ["Lucas", "Bernard"], ["Chloé", "Dubois"], ["Hugo", "Thomas"],
  ["Léa", "Robert"], ["Nathan", "Richard"], ["Manon", "Petit"], ["Louis", "Durand"],
  ["Camille", "Leroy"], ["Jules", "Moreau"], ["Inès", "Simon"], ["Adam", "Laurent"],
  ["Sarah", "Lefebvre"], ["Gabriel", "Michel"], ["Jade", "Garcia"],
  ["Yanis", "David"], ["Lina", "Bertrand"],
];
const NB_RETARDATAIRES = 2;

const COMPTE_EQUIPE = { email: "equipe@demo.fr", motDePasse: "Equipe2026!" };

async function seed() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Vide toutes les tables pour pouvoir relancer le script
    await client.query(`TRUNCATE journal, resultats_ecoles, resultats_notes, reponses, copies, imports_ia,
      questions, contextes, inscriptions, creneaux, epreuves, coefficients, concours, matieres, ecoles, users
      RESTART IDENTITY CASCADE`);

    // Matières, dans l'ordre de passage
    const matiereIds = [];
    for (const [i, m] of questionsDemo.entries()) {
      const res = await client.query("INSERT INTO matieres (nom, ordre) VALUES ($1, $2) RETURNING id", [m.matiere, i + 1]);
      matiereIds.push(res.rows[0].id);
    }

    // Écoles
    const ecoleIds = [];
    for (const e of ECOLES) {
      const res = await client.query("INSERT INTO ecoles (nom) VALUES ($1) RETURNING id", [e.nom]);
      ecoleIds.push(res.rows[0].id);
    }

    // Compte de l'équipe pédagogique
    const hashEquipe = await bcrypt.hash(COMPTE_EQUIPE.motDePasse, 10);
    await client.query(
      "INSERT INTO users (email, nom, prenom, role, mot_de_passe_hash) VALUES ($1, 'Pédagogie', 'Équipe', 'admin', $2)",
      [COMPTE_EQUIPE.email, hashEquipe]
    );

    // Comptes élèves, avec un code d'accès personnel
    const eleves = [];
    for (const [i, [prenom, nom]] of ELEVES.entries()) {
      const email = `${prenom}.${nom}@demo.fr`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      const code = `SESAME-${String(i + 1).padStart(2, "0")}`;
      const hashCode = await bcrypt.hash(code, 10);
      const res = await client.query(
        "INSERT INTO users (email, nom, prenom, role, code_acces_hash) VALUES ($1, $2, $3, 'eleve', $4) RETURNING id",
        [email, nom, prenom, hashCode]
      );
      eleves.push({ id: res.rows[0].id, email, code, retardataire: i >= ELEVES.length - NB_RETARDATAIRES });
    }

    // Le concours blanc
    const concours = await client.query(
      "INSERT INTO concours (nom, statut) VALUES ('Concours blanc SESAME n°2', 'publie') RETURNING id"
    );
    const concoursId = concours.rows[0].id;

    // Coefficients de chaque école pour ce concours
    for (const [e, ecole] of ECOLES.entries()) {
      for (const [m, coef] of ecole.coefs.entries()) {
        await client.query(
          "INSERT INTO coefficients (concours_id, ecole_id, matiere_id, coef) VALUES ($1, $2, $3, $4)",
          [concoursId, ecoleIds[e], matiereIds[m], coef]
        );
      }
    }

    // Épreuves, créneaux, textes partagés et questions
    for (const [m, matiere] of questionsDemo.entries()) {
      const epreuve = await client.query(
        "INSERT INTO epreuves (concours_id, matiere_id, ordre, duree_min, nb_questions, statut) VALUES ($1, $2, $3, $4, $5, 'valide') RETURNING id",
        [concoursId, matiereIds[m], m + 1, matiere.duree_min, matiere.nb_questions]
      );
      const epreuveId = epreuve.rows[0].id;

      await client.query(
        "INSERT INTO creneaux (epreuve_id, session, debut) VALUES ($1, 'principale', $2), ($1, 'rattrapage', $3)",
        [epreuveId, `${DATE_PRINCIPALE}T${HORAIRES[m]}:00+01:00`, `${DATE_RATTRAPAGE}T${HORAIRES[m]}:00+01:00`]
      );

      let contexteId = null;
      if (matiere.contexte) {
        const ctx = await client.query(
          "INSERT INTO contextes (epreuve_id, titre, contenu) VALUES ($1, $2, $3) RETURNING id",
          [epreuveId, matiere.contexte.titre, matiere.contexte.contenu]
        );
        contexteId = ctx.rows[0].id;
      }

      for (const q of matiere.questions) {
        const avecContexte = matiere.contexte && matiere.contexte.questions.includes(q.numero);
        await client.query(
          `INSERT INTO questions (epreuve_id, numero, contexte_id, enonce, choix_a, choix_b, choix_c, choix_d, bonne_reponse, explication)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [epreuveId, q.numero, avecContexte ? contexteId : null, q.enonce,
            q.choix.A, q.choix.B, q.choix.C, q.choix.D, q.bonne_reponse, q.explication]
        );
      }
    }

    // Inscriptions : session principale ou rattrapage
    for (const e of eleves) {
      await client.query(
        "INSERT INTO inscriptions (concours_id, eleve_id, session) VALUES ($1, $2, $3)",
        [concoursId, e.id, e.retardataire ? "rattrapage" : "principale"]
      );
    }

    await client.query("COMMIT");

    // Identifiants de démo affichés dans le terminal
    console.log("Base remplie.");
    console.log(`Équipe : ${COMPTE_EQUIPE.email} / ${COMPTE_EQUIPE.motDePasse}`);
    console.table(eleves.map((e) => ({ email: e.email, code: e.code, session: e.retardataire ? "rattrapage" : "principale" })));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Erreur, rien n'a été enregistré :", err.message);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
